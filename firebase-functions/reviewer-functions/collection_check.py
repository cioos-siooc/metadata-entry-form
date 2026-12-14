"""The index of Collections the reviewer's collection check runs against.

A dataset joins a Collection by linking to it as a related work; whether it may join depends on
the Collection's `membershipPolicy`. The check itself lives in cioos-metadata-reviewer, which
never reads the database, so this module builds what it needs: every Collection in every
region, keyed the way the reviewer keys a link's `code` (`relations.target_key`), by DOI and by
form identifier (the related-works search links a DOI-less Collection by its catalogue page,
which carries the identifier). Contacts are left out: the custodian is looked up when notified.
"""

import threading
import time

from firebase_admin import db

from cioos_metadata_reviewer.relations import target_key

# A draft Collection isn't in the catalogue yet, so no dataset can have found and linked it.
COLLECTION_STATUSES = ("submitted", "published")

# Long enough that a Review-all run reads the regions once, short enough that a new or edited
# Collection is seen within minutes.
CACHE_SECONDS = 600

_lock = threading.Lock()
_cached = None  # (built at, index)


def _title(rec):
    title = rec.get("title")
    if isinstance(title, dict):
        return title.get("en") or title.get("fr") or ""
    return title if isinstance(title, str) else ""


def _build():
    index = {}
    for region in db.reference("admin").get(shallow=True) or {}:
        users = db.reference(f"{region}/users").get() or {}
        for uid, user in users.items():
            records = (user or {}).get("records") if isinstance(user, dict) else None
            for rid, rec in (records or {}).items():
                if (
                    not isinstance(rec, dict)
                    or rec.get("metadataScopeIso") != "initiative"
                    or rec.get("status") not in COLLECTION_STATUSES
                ):
                    continue
                entry = {
                    "policy": rec.get("membershipPolicy") or None,
                    "title": _title(rec),
                    "region": region,
                    "userID": uid,
                    "recordID": rid,
                }
                for value in (rec.get("datasetIdentifier"), rec.get("identifier")):
                    if value:
                        index[target_key(value)] = entry
    return index


def collection_index():
    """Target key → {policy, title, region, userID, recordID} for every submitted or published
    Collection, cached."""
    global _cached
    with _lock:
        if _cached is None or time.monotonic() - _cached[0] > CACHE_SECONDS:
            _cached = (time.monotonic(), _build())
        return _cached[1]


def clear_cache():
    """Forget the index, so the next call rebuilds it (tests; an admin who just edited one)."""
    global _cached
    with _lock:
        _cached = None
