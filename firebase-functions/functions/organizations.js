/**
 * The organization list, with cioos-commons as its single source of truth.
 *
 * - `organizations/<slug>` and `organizationsIndex/<slug>` in the database mirror
 *   `organizations/records/` of cioos-commons. Only these functions write them.
 * - Reviewers and admins of any region review the list (`reviewOrganization`) and the
 *   requests users submit for missing organizations (`decideOrganizationRequest`).
 *   Every decision is committed to cioos-commons first, then mirrored.
 * - `syncOrganizations` (on demand and daily) pulls whatever changed in cioos-commons
 *   by other means, such as a pull request.
 */
const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");
const axios = require("axios");
const { Octokit } = require("octokit");
const { defineSecret, defineString } = require("firebase-functions/params");
const Ajv2020 = require("ajv/dist/2020");
const addFormats = require("ajv-formats");
const {
  buildIndexEntry,
  slugify,
  applyReview,
  applyEdits,
  addAlias,
  recordFromRequest,
  emailKey,
  reviewerEmails,
  isRegionReviewer,
} = require("./organizationRecords");

const commonsToken = defineSecret("CIOOS_COMMONS_TOKEN");
const commonsRepo = defineString("CIOOS_COMMONS_REPO", {
  default: "cioos-siooc/cioos-commons",
});
const commonsBranch = defineString("CIOOS_COMMONS_BRANCH", { default: "main" });

const RECORDS_DIR = "organizations/records";
const SCHEMA_PATH = "organizations/organization.schema.json";
const LOGOS_DIR = "organizations/logos";
const LOGO_TYPES = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/svg+xml": "svg",
};
const MAX_LOGO_BYTES = 1024 * 1024;

const runtime = { secrets: [commonsToken], timeoutSeconds: 300 };

function commons() {
  const [owner, repo] = commonsRepo.value().split("/");
  return {
    octokit: new Octokit({ auth: commonsToken.value() }),
    owner,
    repo,
    branch: commonsBranch.value(),
    rawBaseUrl: `https://raw.githubusercontent.com/${owner}/${repo}/${commonsBranch.value()}`,
  };
}

/**
 * A callable handler whose GitHub failures reach the reviewer as a message they can
 * act on, instead of the bare "INTERNAL" an unhandled Octokit error becomes.
 */
function onCommonsCall(handler) {
  return functions.runWith(runtime).https.onCall(async (data, context) => {
    try {
      return await handler(data, context);
    } catch (error) {
      if (error instanceof functions.https.HttpsError || !error.status)
        throw error;
      functions.logger.error("cioos-commons request failed", error);
      const repo = `${commonsRepo.value()}@${commonsBranch.value()}`;
      if ([401, 403, 404].includes(error.status))
        throw new functions.https.HttpsError(
          "failed-precondition",
          `The form could not reach the organization list in cioos-commons (${repo}, GitHub ${error.status}). Its access token or repository settings need fixing; nothing was saved.`,
        );
      throw new functions.https.HttpsError(
        "unavailable",
        `GitHub did not respond as expected (${error.status}); nothing was saved. Try again in a few minutes.`,
      );
    }
  });
}

const recordPath = (slug) => `${RECORDS_DIR}/${slug}.json`;
const slugOfPath = (path) =>
  path.slice(RECORDS_DIR.length + 1, -".json".length);
const db = () => admin.database();

/** The reviewer's identity, after checking they review or administer `region`. */
async function requireReviewer(context, region) {
  if (!context.auth)
    throw new functions.https.HttpsError("unauthenticated", "Sign in first.");
  const { email, name } = context.auth.token;
  const node = (await db().ref(`admin/${region}`).once("value")).val();
  if (!region || !isRegionReviewer(node, email))
    throw new functions.https.HttpsError(
      "permission-denied",
      "Only reviewers and admins of a region can review organizations.",
    );
  // cioos-commons is shared well beyond reviewers: record who approved by name, not by email.
  return {
    by: name || `${region} reviewer`,
    at: new Date().toISOString(),
    region,
  };
}

async function readRecord(gh, slug) {
  try {
    const { data } = await gh.octokit.rest.repos.getContent({
      owner: gh.owner,
      repo: gh.repo,
      path: recordPath(slug),
      ref: gh.branch,
    });
    return JSON.parse(Buffer.from(data.content, "base64").toString("utf8"));
  } catch (error) {
    if (error.status === 404)
      throw new functions.https.HttpsError(
        "not-found",
        `No organization record "${slug}" in cioos-commons.`,
      );
    throw error;
  }
}

async function recordFiles(gh) {
  const { data: ref } = await gh.octokit.rest.git.getRef({
    owner: gh.owner,
    repo: gh.repo,
    ref: `heads/${gh.branch}`,
  });
  const { data: tree } = await gh.octokit.rest.git.getTree({
    owner: gh.owner,
    repo: gh.repo,
    tree_sha: ref.object.sha,
    recursive: "true",
  });
  return {
    commit: ref.object.sha,
    files: tree.tree.filter(
      (item) =>
        item.type === "blob" &&
        item.path.startsWith(`${RECORDS_DIR}/`) &&
        item.path.endsWith(".json"),
    ),
  };
}

let schemaValidator;
async function validateRecord(gh, record) {
  if (!schemaValidator) {
    const { data } = await gh.octokit.rest.repos.getContent({
      owner: gh.owner,
      repo: gh.repo,
      path: SCHEMA_PATH,
      ref: gh.branch,
    });
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    addFormats(ajv);
    schemaValidator = ajv.compile(
      JSON.parse(Buffer.from(data.content, "base64").toString("utf8")),
    );
  }
  if (!schemaValidator(record)) {
    const problems = schemaValidator.errors
      .map((e) => `${e.instancePath || "/"} ${e.message}`)
      .join("; ");
    throw new functions.https.HttpsError(
      "invalid-argument",
      `The organization record does not match the cioos-commons schema: ${problems}`,
    );
  }
}

/**
 * Commit `files` ({ path, content, encoding? }) on top of the branch, retrying when
 * someone else moved it in the meantime.
 */
async function commitFiles(gh, files, message) {
  const { octokit, owner, repo, branch } = gh;
  const tree = [];
  for (const file of files) {
    if (file.encoding === "base64") {
      // Binary content has to go through a blob; inline tree content is text only.
      const { data: blob } = await octokit.rest.git.createBlob({
        owner,
        repo,
        content: file.content,
        encoding: "base64",
      });
      tree.push({
        path: file.path,
        mode: "100644",
        type: "blob",
        sha: blob.sha,
      });
    } else {
      tree.push({
        path: file.path,
        mode: "100644",
        type: "blob",
        content: file.content,
      });
    }
  }

  const attempts = 5;
  for (let attempt = 1; ; attempt += 1) {
    try {
      const { data: ref } = await octokit.rest.git.getRef({
        owner,
        repo,
        ref: `heads/${branch}`,
      });
      const { data: parent } = await octokit.rest.git.getCommit({
        owner,
        repo,
        commit_sha: ref.object.sha,
      });
      const { data: newTree } = await octokit.rest.git.createTree({
        owner,
        repo,
        base_tree: parent.tree.sha,
        tree,
      });
      const { data: commit } = await octokit.rest.git.createCommit({
        owner,
        repo,
        message,
        tree: newTree.sha,
        parents: [ref.object.sha],
      });
      await octokit.rest.git.updateRef({
        owner,
        repo,
        ref: `heads/${branch}`,
        sha: commit.sha,
      });
      return commit.sha;
    } catch (error) {
      const moved = error.status === 409 || error.status === 422;
      if (!moved || attempt >= attempts) throw error;
      await new Promise((resolve) =>
        setTimeout(resolve, 500 * 2 ** attempt + Math.random() * 500),
      );
    }
  }
}

const UNSAFE_SVG = /<script|<foreignObject|\son\w+\s*=|javascript:/i;

/**
 * Download the record's remote logos so cioos-commons keeps its own copy. A logo
 * that cannot be fetched, is not a PNG, JPEG or SVG, is over 1 MB or is an SVG
 * carrying script keeps its remote URL; the approval goes through either way.
 */
async function storeLogos(record) {
  const files = [];
  const warnings = [];
  const logos = [];
  for (const logo of record.cioos.logos || []) {
    if (!/^https?:\/\//.test(logo.value)) {
      logos.push(logo);
      continue;
    }
    try {
      const response = await axios.get(logo.value, {
        responseType: "arraybuffer",
        timeout: 15000,
        maxContentLength: MAX_LOGO_BYTES,
      });
      const type = String(response.headers["content-type"] || "")
        .split(";")[0]
        .trim();
      const extension = LOGO_TYPES[type];
      const bytes = Buffer.from(response.data);
      if (!extension) throw new Error(`unsupported type ${type || "unknown"}`);
      if (extension === "svg" && UNSAFE_SVG.test(bytes.toString("utf8")))
        throw new Error("the SVG contains script");
      const name = `${record.slug}${logo.lang ? `-${logo.lang}` : ""}.${extension}`;
      files.push({
        path: `${LOGOS_DIR}/${name}`,
        content: bytes.toString("base64"),
        encoding: "base64",
      });
      logos.push({ value: `logos/${name}`, lang: logo.lang });
    } catch (error) {
      warnings.push(`Logo ${logo.value} kept as a link: ${error.message}`);
      logos.push(logo);
    }
  }
  return {
    record: { ...record, cioos: { ...record.cioos, logos } },
    files,
    warnings,
  };
}

/** Write records into the database mirror (full record and index entry). */
async function mirror(gh, records, extra = {}) {
  const updates = { ...extra };
  records.forEach((record) => {
    updates[`organizations/${record.slug}`] = record;
    updates[`organizationsIndex/${record.slug}`] = buildIndexEntry(record, {
      rawBaseUrl: gh.rawBaseUrl,
    });
  });
  await db().ref().update(updates);
}

async function recordCommitted(gh, records, files, message, extra) {
  for (const record of records) await validateRecord(gh, record);
  const recordFilesToCommit = records.map((record) => ({
    path: recordPath(record.slug),
    content: `${JSON.stringify(record, null, 2)}\n`,
  }));
  const sha = await commitFiles(
    gh,
    [...files, ...recordFilesToCommit],
    message,
  );
  await mirror(gh, records, extra);
  return sha;
}

/** Rebuild `organizationReviewers` from every region's admins and reviewers. */
async function syncReviewers() {
  const adminNode = (await db().ref("admin").once("value")).val();
  const reviewers = {};
  reviewerEmails(adminNode).forEach((email) => {
    reviewers[emailKey(email)] = true;
  });
  await db().ref("organizationReviewers").set(reviewers);
}

/**
 * Pull cioos-commons into the mirror. Only records whose file changed since the last
 * sync are downloaded; records whose file is gone are removed.
 */
async function syncFromCommons() {
  const gh = commons();
  const { commit, files } = await recordFiles(gh);
  const known =
    (await db().ref("organizationsMeta/blobs").once("value")).val() || {};
  const present = new Set();
  const changed = files.filter((file) => {
    const slug = slugOfPath(file.path);
    present.add(slug);
    return known[slug] !== file.sha;
  });

  const updates = {};
  for (let i = 0; i < changed.length; i += 10) {
    const batch = changed.slice(i, i + 10);
    const blobs = await Promise.all(
      batch.map((file) =>
        gh.octokit.rest.git.getBlob({
          owner: gh.owner,
          repo: gh.repo,
          file_sha: file.sha,
        }),
      ),
    );
    blobs.forEach(({ data }, j) => {
      const slug = slugOfPath(batch[j].path);
      const record = JSON.parse(
        Buffer.from(data.content, "base64").toString("utf8"),
      );
      updates[`organizations/${slug}`] = record;
      updates[`organizationsIndex/${slug}`] = buildIndexEntry(record, {
        rawBaseUrl: gh.rawBaseUrl,
      });
      updates[`organizationsMeta/blobs/${slug}`] = batch[j].sha;
    });
  }
  const removed = Object.keys(known).filter((slug) => !present.has(slug));
  removed.forEach((slug) => {
    updates[`organizations/${slug}`] = null;
    updates[`organizationsIndex/${slug}`] = null;
    updates[`organizationsMeta/blobs/${slug}`] = null;
  });
  updates["organizationsMeta/commit"] = commit;
  updates["organizationsMeta/syncedAt"] = new Date().toISOString();
  await db().ref().update(updates);
  await syncReviewers();
  return {
    commit,
    updated: changed.length,
    removed: removed.length,
    total: present.size,
  };
}

exports.syncOrganizations = onCommonsCall(async (data, context) => {
  await requireReviewer(context, data?.region);
  return syncFromCommons();
});

exports.syncOrganizationsDaily = functions
  .runWith(runtime)
  .pubsub.schedule("every 24 hours")
  .onRun(() => syncFromCommons());

exports.syncOrganizationReviewers = functions.database
  .ref("admin/{region}/permissions")
  .onWrite(() => syncReviewers());

const VERBS = { approve: "Approve", merge: "Merge", reject: "Reject" };

exports.reviewOrganization = onCommonsCall(async (data, context) => {
  const { region, action, slug, edits, mergeInto, note } = data || {};
  const who = await requireReviewer(context, region);
  if (!VERBS[action])
    throw new functions.https.HttpsError("invalid-argument", "Unknown action.");
  const gh = commons();
  const record = await readRecord(gh, slug);
  if (action === "merge") {
    const target = await readRecord(gh, mergeInto);
    if (target.cioos?.curation?.state === "merged")
      throw new functions.https.HttpsError(
        "failed-precondition",
        `"${mergeInto}" is itself merged; merge into ${target.cioos.curation.mergedInto} instead.`,
      );
  }
  let next;
  try {
    next = applyReview(record, action, { ...who, edits, mergeInto, note });
  } catch (error) {
    throw new functions.https.HttpsError("invalid-argument", error.message);
  }
  let files = [];
  let warnings = [];
  if (action === "approve")
    ({ record: next, files, warnings } = await storeLogos(next));
  const commit = await recordCommitted(
    gh,
    [next],
    files,
    `${VERBS[action]} organization ${slug} (${region}, metadata form)`,
  );
  return { slug, commit, warnings };
});

exports.decideOrganizationRequest = onCommonsCall(async (data, context) => {
  const { region, requestId, action, slug, edits, note } = data || {};
  const who = await requireReviewer(context, region);
  const requestRef = db().ref(`organizationRequests/${requestId}`);
  const request = (await requestRef.once("value")).val();
  if (!request || request.status !== "pending")
    throw new functions.https.HttpsError(
      "failed-precondition",
      "This request is not pending any more.",
    );
  const decided = { decidedAt: who.at, decidedRegion: region };

  if (action === "reject") {
    await requestRef.update({
      ...decided,
      status: "rejected",
      note: note || "",
    });
    return { requestId, status: "rejected" };
  }

  const gh = commons();
  if (action === "alias") {
    const record = await readRecord(gh, slug);
    const next = [request.nameEn, request.nameFr].reduce(addAlias, record);
    const commit = await recordCommitted(
      gh,
      [next],
      [],
      `Add a name to organization ${slug} (${region}, metadata form)`,
      {
        [`organizationRequests/${requestId}/status`]: "aliased",
        [`organizationRequests/${requestId}/slug`]: slug,
        [`organizationRequests/${requestId}/decidedAt`]: who.at,
        [`organizationRequests/${requestId}/decidedRegion`]: region,
      },
    );
    return { requestId, status: "aliased", slug, commit };
  }

  if (action === "create") {
    // The reviewer picks the slug (the form proposes one from the official name);
    // it is permanent, so a taken one is refused rather than silently suffixed.
    const newSlug = slugify(slug);
    if (!newSlug)
      throw new functions.https.HttpsError(
        "invalid-argument",
        "The organization needs an identifier (slug).",
      );
    const { files } = await recordFiles(gh);
    if (files.some((f) => slugOfPath(f.path) === newSlug))
      throw new functions.https.HttpsError(
        "already-exists",
        `Another organization already uses the identifier "${newSlug}"; choose another one.`,
      );
    // The reviewer's edits (same shape as reviewOrganization's) complete the request.
    const record = applyEdits(recordFromRequest(request, newSlug, who), edits);
    const stored = await storeLogos(record);
    const commit = await recordCommitted(
      gh,
      [stored.record],
      stored.files,
      `Add organization ${newSlug} (${region}, metadata form)`,
      {
        [`organizationRequests/${requestId}/status`]: "approved",
        [`organizationRequests/${requestId}/slug`]: newSlug,
        [`organizationRequests/${requestId}/decidedAt`]: who.at,
        [`organizationRequests/${requestId}/decidedRegion`]: region,
      },
    );
    return {
      requestId,
      status: "approved",
      slug: newSlug,
      commit,
      warnings: stored.warnings,
    };
  }

  throw new functions.https.HttpsError("invalid-argument", "Unknown action.");
});
