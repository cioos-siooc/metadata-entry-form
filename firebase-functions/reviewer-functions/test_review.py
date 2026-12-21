"""review.py against an in-memory RTDB and a stubbed reviewer: `uv run pytest test_review.py`."""

import types

import pytest
from firebase_functions import https_fn

import collection_check
import review
from conftest import FakeRef, calls, collections_seen, extra_findings

REC_PATH = "pacific/users/u1/records/r1"


@pytest.fixture
def store(monkeypatch):
    data = {
        "admin": {
            "pacific": {
                "permissions": {
                    "admins": "boss@x.ca",
                    "reviewers": "Rev@x.ca, other@x.ca",
                }
            }
        },
        "pacific": {
            "users": {
                "u1": {
                    "records": {
                        "r1": {"title": "t", "status": "submitted"},
                        "r2": {"title": "d", "status": ""},
                    }
                }
            }
        },
    }
    monkeypatch.setattr(review.db, "reference", lambda path: FakeRef(data, path))
    calls.clear()
    collections_seen.clear()
    extra_findings.clear()
    collection_check.clear_cache()
    return data


def _auth(email):
    return types.SimpleNamespace(token={"email": email})


def test_roles(store):
    assert review.require_role("pacific", _auth("rev@x.ca")) == "rev@x.ca"
    with pytest.raises(https_fn.HttpsError):
        review.require_role("pacific", _auth("rev@x.ca"), admin_only=True)
    with pytest.raises(https_fn.HttpsError):
        review.require_role("pacific", _auth("owner@x.ca"))
    with pytest.raises(https_fn.HttpsError):
        review.require_role("pacific", None)


def test_review_one_skips_unchanged_keeps_statuses_drops_rejected(store):
    ref = FakeRef(store, REC_PATH)
    ref.set({**ref.get(), "qa": {"statuses": {"b": {"status": "rejected"}}}})

    qa = review.review_one("pacific", "u1", "r1", ref.get())
    assert [f["id"] for f in qa["findings"]] == ["a"]
    assert qa["findings"][0]["suggested"] == {"title": "a"}
    assert (
        ref.get()["qa"]["suggested"] is None
    )  # rejected "b"'s fix isn't offered record-wide
    assert ref.get()["qa"]["statuses"] == {
        "b": {"status": "rejected"}
    }  # update, not set

    qa = review.review_one("pacific", "u1", "r1", ref.get())
    assert calls == ["r1"]  # unchanged hash: skipped
    assert (
        qa["checked"] == ref.get()["qa"]["checked"]
    )  # ...but stamped as still current
    review.review_one("pacific", "u1", "r1", ref.get(), force=True)
    assert calls == ["r1", "r1"]

    ref.set({**ref.get(), "title": "edited"})
    review.review_one("pacific", "u1", "r1", ref.get())
    assert calls == ["r1", "r1", "r1"]


def test_review_one_doesnt_recreate_a_deleted_record(store, monkeypatch):
    # e.g. a region run's snapshot: the record was deleted while it was being reviewed
    stale = FakeRef(store, REC_PATH).get()

    async def delete_then_review(region, uid, rid, rec, **_):
        FakeRef(store, REC_PATH).delete()
        return [{"id": "a"}]

    monkeypatch.setattr(review, "review_record", delete_then_review)
    review.review_one("pacific", "u1", "r1", stale)
    assert "r1" not in store["pacific"]["users"]["u1"]["records"]

    review.review_one("pacific", "u1", "r1", stale)  # unchanged hash: mark_checked path
    assert "r1" not in store["pacific"]["users"]["u1"]["records"]


def test_review_one_drops_findings_rejected_during_the_review(store, monkeypatch):
    stale = FakeRef(store, REC_PATH).get()

    async def reject_then_review(region, uid, rid, rec, **_):
        FakeRef(store, REC_PATH + "/qa/statuses/b").set({"status": "rejected"})
        return [{"id": "a"}, {"id": "b"}]

    monkeypatch.setattr(review, "review_record", reject_then_review)
    qa = review.review_one("pacific", "u1", "r1", stale)
    assert [f["id"] for f in qa["findings"]] == ["a"]
    assert qa["statuses"] == {"b": {"status": "rejected"}}


def test_review_region_one_run_at_a_time(store):
    run_id = review.review_region("pacific", "rev@x.ca")
    assert calls == ["r1"]  # drafts skipped
    run = store["pacific"]["qaRuns"][run_id]
    assert (run["status"], run["total"], run["done"]) == ("done", 1, 1)
    assert (run["reviewed"], run["skipped"]) == (1, 0)
    assert store["pacific"]["qaRuns"]["last"] == run_id
    assert "active" not in store["pacific"]["qaRuns"]

    run_id = review.review_region(
        "pacific", "rev@x.ca"
    )  # unchanged: skipped, not reviewed
    run = store["pacific"]["qaRuns"][run_id]
    assert (run["reviewed"], run["skipped"], calls) == (0, 1, ["r1"])

    store["pacific"]["qaRuns"]["active"] = {
        "runId": "other",
        "started": review.time.time(),
    }
    with pytest.raises(https_fn.HttpsError):
        review.review_region("pacific", "rev@x.ca")


def test_review_region_reviews_records_concurrently(store, monkeypatch):
    records = store["pacific"]["users"]["u1"]["records"]
    for i in range(review.REGION_CONCURRENCY * 2):
        records[f"c{i}"] = {"title": f"c{i}", "status": "published"}

    async def slow_review(region, uid, rid, rec, **_):
        await review.asyncio.sleep(0.2)
        calls.append(rid)
        return [{"id": "a"}]

    monkeypatch.setattr(review, "review_record", slow_review)
    started = review.time.time()
    run_id = review.review_region("pacific", "rev@x.ca")
    elapsed = review.time.time() - started

    n = review.REGION_CONCURRENCY * 2 + 1  # + r1
    run = store["pacific"]["qaRuns"][run_id]
    assert (run["status"], run["done"], run["reviewed"], run["failed"]) == (
        "done",
        n,
        n,
        0,
    )
    assert run.get("current") is None
    assert sorted(calls) == sorted(["r1", *(f"c{i}" for i in range(n - 1))])
    assert elapsed < 0.2 * n / 2  # one at a time would take 0.2 * n


def test_count_region(store):
    assert review.count_region("pacific") == {"total": 1, "toReview": 1}
    review.review_one("pacific", "u1", "r1", FakeRef(store, REC_PATH).get())
    assert review.count_region("pacific") == {"total": 1, "toReview": 0}
    assert review.count_region("pacific", force=True) == {"total": 1, "toReview": 1}
    assert "qaRuns" not in store["pacific"]  # a dry run claims nothing


def test_review_region_records_failures(store, monkeypatch):
    async def boom(*_, **__):
        raise ValueError("bad record")

    monkeypatch.setattr(review, "review_record", boom)
    run_id = review.review_region("pacific", "rev@x.ca")
    run = store["pacific"]["qaRuns"][run_id]
    assert (run["status"], run["failed"], run["done"]) == ("done", 1, 1)
    assert run["failedRecords"]["u1_r1"] == {
        "uid": "u1",
        "rid": "r1",
        "title": "t",
        "error": "bad record",
    }


def test_review_region_cancel(store, monkeypatch):
    # Cancel arrives before the first record: nothing is reviewed.
    real_child = FakeRef.child
    monkeypatch.setattr(
        FakeRef,
        "child",
        lambda self, path: (
            types.SimpleNamespace(get=lambda: True)
            if path == "cancel"
            else real_child(self, path)
        ),
    )
    run_id = review.review_region("pacific", "rev@x.ca")
    run = store["pacific"]["qaRuns"][run_id]
    assert (run["status"], run["done"], calls) == ("cancelled", 0, [])
    assert "active" not in store["pacific"]["qaRuns"]


def test_hash_ignores_bookkeeping_but_not_content(store):
    rec = {"title": "t", "status": "submitted", "created": "2026-01-01"}
    h = review.input_hash("pacific", "u1", "r1", rec)
    saved_again = {**rec, "created": "2026-02-02", "lastEditedBy": {"email": "x"}}
    assert review.input_hash("pacific", "u1", "r1", saved_again) == h
    assert review.input_hash("pacific", "u1", "r1", {**rec, "title": "new"}) != h


def test_fingerprint_hashes_review_code_only(monkeypatch):
    class F(str):
        def read_binary(self):
            return contents[self].encode()

    contents = {
        "cioos_metadata_reviewer/rules/base.py": "rule v1",
        "cioos_metadata_reviewer/prompts/coherence.md": "prompt v1",
        "cioos_metadata_reviewer/report.py": "report v1",
        "cioos_metadata_reviewer-0.1.0.dist-info/direct_url.json": "commit abc",
    }
    dist = types.SimpleNamespace(files=None)
    monkeypatch.setattr(review, "distribution", lambda name: dist)

    def fingerprint():
        dist.files = [F(k) for k in contents]
        review._reviewer_fingerprint.cache_clear()
        return review._reviewer_fingerprint()

    base = fingerprint()
    contents["cioos_metadata_reviewer/report.py"] = "report v2"
    contents["cioos_metadata_reviewer-0.1.0.dist-info/direct_url.json"] = "commit def"
    assert fingerprint() == base  # report and commit-only changes: no re-review
    contents["cioos_metadata_reviewer/prompts/coherence.md"] = "prompt v2"
    assert fingerprint() != base
    review._reviewer_fingerprint.cache_clear()


def test_review_on_submit(store, monkeypatch):
    on_submit = review.review_on_submit
    assert not on_submit("pacific", "u1", "r1", "", "published")  # not a submit
    assert not on_submit("pacific", "u1", "r1", "submitted", "submitted")
    assert calls == []

    assert on_submit("pacific", "u1", "r1", "", "submitted")
    assert calls == ["r1"]
    assert not on_submit("pacific", "u1", "r1", "", "submitted")  # unchanged: skipped
    assert calls == ["r1"]

    # status moved on before the trigger ran: don't review a record that isn't submitted
    FakeRef(store, f"{REC_PATH}/title").set("edited")
    FakeRef(store, f"{REC_PATH}/status").set("")
    assert not on_submit("pacific", "u1", "r1", "", "submitted")
    assert calls == ["r1"]

    def boom(*a, **k):
        raise RuntimeError("cohere down")

    FakeRef(store, f"{REC_PATH}/status").set("submitted")
    monkeypatch.setattr(review, "review_one", boom)
    assert not on_submit("pacific", "u1", "r1", "", "submitted")  # logged, not raised


# ── Collection findings ─────────────────────────────────────────────────────────────────────


def _collection_finding(fid):
    return {"id": fid, "agent": "collection"}


def test_review_one_passes_the_collection_index(store, monkeypatch):
    index = {"doi:10.5072/c": {"policy": "open"}}
    monkeypatch.setattr(review, "collection_index", lambda: index)
    extra_findings.append(_collection_finding("c1"))
    qa = review.review_one("pacific", "u1", "r1", FakeRef(store, REC_PATH).get())
    assert collections_seen == [index]
    assert [f["id"] for f in qa["findings"]] == ["a", "b", "c1"]  # after the library's


def test_rejected_collection_finding_is_not_written_back(store):
    ref = FakeRef(store, REC_PATH)
    ref.set({**ref.get(), "qa": {"statuses": {"c1": {"status": "rejected"}}}})
    extra_findings.append(_collection_finding("c1"))
    qa = review.review_one("pacific", "u1", "r1", ref.get())
    assert "c1" not in [f["id"] for f in qa["findings"]]
    assert ref.get()["qa"]["statuses"]["c1"] == {"status": "rejected"}
