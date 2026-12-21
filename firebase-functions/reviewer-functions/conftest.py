"""Shared test setup: stubs for the reviewer library (heavy LLM deps) and an in-memory RTDB.

pytest imports this before any test module, so the stubs are in `sys.modules` before
`review` (or anything else that imports the library) is imported.
"""

import re
import sys
import types

# --- stub the reviewer package -------------------------------------------------------------
calls = []  # record ids the fake reviewer was asked about; tests clear it in their fixture
collections_seen = []  # the `collections` index each call was given; cleared like `calls`
extra_findings = []  # raw findings a test wants the fake reviewer to add (e.g. Collection ones)


async def _fake_review_record(region, uid, rid, rec, collections=None):
    calls.append(rid)
    collections_seen.append(collections)
    return [{"id": "a"}, {"id": "b"}, *extra_findings]


def _fake_to_patch(raw, data):
    ((region, tree),) = data.items()
    ((uid, u),) = tree["users"].items()
    ((rid, _),) = u["records"].items()
    qa = {
        "generated": "now",
        "findings": [
            {"id": f["id"], "suggested": {"title": f["id"]}}
            | ({"agent": f["agent"]} if "agent" in f else {})
            for f in raw
        ],
        "suggested": {
            "title": "b"
        },  # record-wide merge, includes the rejected finding's fix
    }
    return {region: {"users": {uid: {"records": {rid: {"qa": qa}}}}}}


_DOI_RE = re.compile(r"\b(10\.\d{4,9}/[^\s\"'<>]+)", re.IGNORECASE)


def _fake_target_key(code):
    """Like the real one for DOIs (any form -> `doi:<doi>`); anything else just lowercased."""
    code = (code or "").strip()
    if match := _DOI_RE.search(code):
        return "doi:" + match.group(1).rstrip("/.").lower()
    return code.lower()


for name, attrs in {
    "cioos_metadata_reviewer": {},
    "cioos_metadata_reviewer.agents": {},
    "cioos_metadata_reviewer.agents.cache": {"_default": None},
    "cioos_metadata_reviewer.firebase": {
        "to_patch": _fake_to_patch,
        # like the real one: only content the specialists read, no bookkeeping
        "to_package": lambda region, uid, rid, rec: {
            "title": rec.get("title"),
            "status": rec.get("status"),
        },
    },
    "cioos_metadata_reviewer.relations": {"target_key": _fake_target_key},
    "cioos_metadata_reviewer.review": {"review_record": _fake_review_record},
}.items():
    sys.modules[name] = types.SimpleNamespace(**attrs)
sys.modules["cioos_metadata_reviewer.agents"].cache = sys.modules[
    "cioos_metadata_reviewer.agents.cache"
]
sys.modules["cioos_metadata_reviewer"].relations = sys.modules[
    "cioos_metadata_reviewer.relations"
]


# --- in-memory RTDB ------------------------------------------------------------------------
class FakeRef:
    def __init__(self, store, path):
        self.store, self.keys = store, [k for k in path.split("/") if k]

    def child(self, path):
        return FakeRef(self.store, "/".join(self.keys) + "/" + path)

    def get(self, shallow=False):
        node = self.store
        for k in self.keys:
            if not isinstance(node, dict) or k not in node:
                return None
            node = node[k]
        if shallow and isinstance(node, dict):
            return {k: True for k in node}
        return node

    def set(self, value):
        node = self.store
        for k in self.keys[:-1]:
            node = node.setdefault(k, {})
        node[self.keys[-1]] = value

    def update(self, values):
        current = self.get() or {}
        self.set({**current, **{k: v for k, v in values.items()}})

    def delete(self):
        parent = FakeRef(self.store, "/".join(self.keys[:-1])).get()
        if parent:
            parent.pop(self.keys[-1], None)

    def transaction(self, fn):
        value = fn(self.get())
        self.set(value)
        return value
