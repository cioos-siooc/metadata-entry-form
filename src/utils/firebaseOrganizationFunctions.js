import { useEffect, useState } from "react";
import { getDatabase, ref, onValue, push, set } from "firebase/database";
import firebase from "../firebase";

/**
 * Read access to the organization list (`organizationsIndex`, `organizations`,
 * `organizationsMeta`) and to new-organization requests (`organizationRequests`).
 * The list is written only by the organization Cloud Functions; the only thing the
 * form writes itself is a new request.
 */

const EMPTY = Object.freeze({});

/** The value at `path`, kept current; `undefined` while loading, `fallback` when absent. */
function useValue(path, fallback) {
  const [value, setValue] = useState(undefined);
  useEffect(() => {
    if (!path) {
      setValue(undefined);
      return undefined;
    }
    return onValue(
      ref(getDatabase(firebase), path),
      (snapshot) => setValue(snapshot.val() ?? fallback),
      () => setValue(fallback),
    );
  }, [path, fallback]);
  return value;
}

/** Every organization's index entry by slug; `undefined` while loading. */
export function useOrganizationsIndex() {
  return useValue("organizationsIndex", EMPTY);
}

/** The full record of one organization. */
export function useOrganizationRecord(slug) {
  return useValue(slug ? `organizations/${slug}` : null, null);
}

/** Last sync with cioos-commons: `{ commit, syncedAt }`. */
export function useOrganizationsMeta() {
  return useValue("organizationsMeta", EMPTY);
}

/** One request, readable by anyone signed in who has its id. */
export function useOrganizationRequest(requestId) {
  return useValue(requestId ? `organizationRequests/${requestId}` : null, null);
}

/** Every request; only reviewers and admins can read the whole list. */
export function useOrganizationRequests(enabled = true) {
  return useValue(enabled ? "organizationRequests" : null, EMPTY);
}

/**
 * Ask for an organization the list does not have. `draft` is the flat shape of
 * `blankOrganizationDraft()`. Returns the request id, which the contact keeps as
 * `orgRequestId` until a reviewer decides.
 */
export async function submitOrganizationRequest(draft, user, region) {
  const requestRef = push(ref(getDatabase(firebase), "organizationRequests"));
  await set(requestRef, {
    ...draft,
    status: "pending",
    region,
    requestedBy: user.uid,
    requestedByEmail: user.email || "",
    requestedAt: new Date().toISOString(),
  });
  return requestRef.key;
}
