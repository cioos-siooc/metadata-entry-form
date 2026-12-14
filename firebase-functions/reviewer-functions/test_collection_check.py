"""collection_check.collection_index against an in-memory RTDB: `uv run pytest test_collection_check.py`."""

import pytest

import collection_check
from conftest import FakeRef

OPEN_ID = "11111111-1111-4111-8111-111111111111"


def _collection(policy=None, doi="", identifier="", title="C", status="published"):
    rec = {
        "metadataScopeIso": "initiative",
        "status": status,
        "title": {"en": title, "fr": ""},
        "datasetIdentifier": doi,
        "identifier": identifier,
    }
    if policy:
        rec["membershipPolicy"] = policy
    return rec


@pytest.fixture
def store(monkeypatch):
    data = {
        "admin": {"pacific": {"permissions": {}}, "atlantic": {"permissions": {}}},
        "pacific": {
            "users": {
                "u1": {
                    "userinfo": {"email": "u1@example.com"},
                    "records": {
                        "c-open": _collection(
                            "open", "https://doi.org/10.5072/OPEN", OPEN_ID, "Open"
                        ),
                        "c-none": _collection(
                            identifier="no-policy-id", title="None", status="submitted"
                        ),
                        "c-draft": _collection(
                            "open", identifier="draft-id", status=""
                        ),
                        "dataset": {
                            "metadataScopeIso": "dataset",
                            "datasetIdentifier": "https://doi.org/10.5072/dataset",
                            "identifier": "dataset-id",
                        },
                    },
                }
            }
        },
        "atlantic": {
            "users": {
                "u2": {
                    "records": {
                        "c-closed": _collection(
                            "closed", "10.5072/closed", "closed-id", "Closed"
                        )
                    }
                }
            }
        },
    }
    monkeypatch.setattr(
        collection_check.db, "reference", lambda path: FakeRef(data, path)
    )
    collection_check.clear_cache()
    yield data
    collection_check.clear_cache()


def test_indexes_every_region_by_doi_and_identifier(store):
    index = collection_check.collection_index()
    open_entry = {
        "policy": "open",
        "title": "Open",
        "region": "pacific",
        "userID": "u1",
        "recordID": "c-open",
    }
    assert index["doi:10.5072/open"] == open_entry
    assert index[OPEN_ID] == open_entry
    assert index["doi:10.5072/closed"]["region"] == "atlantic"
    assert index["closed-id"]["recordID"] == "c-closed"


def test_missing_policy_is_kept_as_none(store):
    assert collection_check.collection_index()["no-policy-id"]["policy"] is None


def test_only_collections_are_indexed(store):
    index = collection_check.collection_index()
    assert "doi:10.5072/dataset" not in index and "dataset-id" not in index
    assert {e["recordID"] for e in index.values()} == {"c-open", "c-none", "c-closed"}


def test_index_is_cached_until_cleared(store):
    first = collection_check.collection_index()
    store["pacific"]["users"]["u1"]["records"]["c-open"]["membershipPolicy"] = "closed"
    assert collection_check.collection_index() is first  # served from the cache
    collection_check.clear_cache()
    assert collection_check.collection_index()["doi:10.5072/open"]["policy"] == "closed"


def test_cache_expires(store, monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(collection_check.time, "monotonic", lambda: now[0])
    first = collection_check.collection_index()
    now[0] += collection_check.CACHE_SECONDS + 1
    assert collection_check.collection_index() is not first


def test_only_submitted_or_published_collections_are_indexed(store):
    index = collection_check.collection_index()
    assert "draft-id" not in index  # a draft Collection can't be linked to yet
    assert index["no-policy-id"]["recordID"] == "c-none"  # submitted counts
