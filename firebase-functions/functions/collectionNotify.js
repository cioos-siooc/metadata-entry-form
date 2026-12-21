// Notify a Collection's custodian that a dataset is linked to their Collection, which
// accepts new datasets only with their approval. Reviewers and admins only. Recipients
// are read from the Collection record when sending, never taken from the request.
const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");
const {
  regionNames,
  mailOptionsCollectionCustodian,
} = require("./mailoutText");
const transporter = require("./mailer");

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// One email a day per finding, whoever sends it: custodians get reminders, not spam
const RESEND_AFTER_MS = 24 * 60 * 60 * 1000;

// RTDB returns arrays as objects keyed by index
const asList = (value) =>
  Array.isArray(value) ? value : Object.values(value || {});

const fail = (code, message) => {
  throw new functions.https.HttpsError(code, message);
};

const read = async (path) =>
  (await admin.database().ref(path).once("value")).val();

// Lower-cased, valid and in first-seen order, each address once
const cleanEmails = (emails) => [
  ...new Set(
    emails
      .map((e) =>
        String(e || "")
          .trim()
          .toLowerCase(),
      )
      .filter((e) => EMAIL_RE.test(e)),
  ),
];

// indEmail and orgEmail of every contact whose role includes custodian
const custodianEmails = (record) =>
  cleanEmails(
    asList(record.contacts)
      .filter((c) => c && asList(c.role).includes("custodian"))
      .flatMap((c) => [c.indEmail, c.orgEmail]),
  );

async function requireReviewer(region, email) {
  const permissions = (await read(`admin/${region}/permissions`)) || {};
  const allowed = [permissions.admins, permissions.reviewers]
    .filter(Boolean)
    .flatMap((list) => list.split(",").map((e) => e.trim().toLowerCase()));
  if (!allowed.includes(String(email || "").toLowerCase())) {
    fail("permission-denied", "User must be an admin or reviewer.");
  }
}

exports.notifyCollectionCustodian = functions.https.onCall(
  async (data, context) => {
    if (!context.auth) {
      fail(
        "unauthenticated",
        "The function must be called while authenticated.",
      );
    }
    const { token } = context.auth;
    // preview: return the email as it would be sent, without sending or logging it
    const { region, userID, recordID, findingId, preview } = data || {};
    if (!regionNames[region]) fail("invalid-argument", "Unknown region.");
    if (!userID || !recordID || !findingId) {
      fail("invalid-argument", "userID, recordID and findingId are required.");
    }
    await requireReviewer(region, token.email);

    const recordPath = `${region}/users/${userID}/records/${recordID}`;
    const record = await read(recordPath);
    if (!record) fail("not-found", "Record not found.");

    const finding = asList(record.qa && record.qa.findings).find(
      (f) => f && f.id === findingId,
    );
    if (!finding) fail("not-found", "Finding not found.");
    const collection = finding.collection || {};
    // Only a Needs-approval Collection has a custodian to ask
    if (
      finding.issueType !== "collection_link" ||
      collection.policy !== "byRequest"
    ) {
      fail(
        "failed-precondition",
        "Only a Needs-approval Collection link can notify a custodian.",
      );
    }
    if (
      !regionNames[collection.region] ||
      !collection.userID ||
      !collection.recordID
    ) {
      fail("not-found", "Collection not found.");
    }

    const collectionRecord = await read(
      `${collection.region}/users/${collection.userID}/records/${collection.recordID}`,
    );
    if (!collectionRecord) fail("not-found", "Collection not found.");

    let to = custodianEmails(collectionRecord);
    if (!to.length) {
      const owner = await read(
        `${collection.region}/users/${collection.userID}/userinfo`,
      );
      to = cleanEmails([owner && owner.email]);
    }
    if (!to.length) {
      fail("failed-precondition", "The Collection has no email to notify.");
    }

    const reviewerEmail = String(token.email).toLowerCase();
    const mail = mailOptionsCollectionCustodian({
      to,
      reviewerEmail,
      record,
      collectionTitle:
        collection.title ||
        (collectionRecord.title &&
          (collectionRecord.title.en || collectionRecord.title.fr)),
      region,
    });
    // The reviewer reads exactly this before confirming, even within the 24 hours
    if (preview) {
      const { subject, html, replyTo } = mail;
      return { to, replyTo, subject, html };
    }

    // One email a day per finding, whoever sends it
    const logPath = `${recordPath}/qa/notifications/${findingId}`;
    const last = asList(await read(logPath))
      .filter((n) => n && n.at)
      .sort((x, y) => x.at.localeCompare(y.at))
      .pop();
    if (last && Date.now() - Date.parse(last.at) < RESEND_AFTER_MS) {
      const next = new Date(Date.parse(last.at) + RESEND_AFTER_MS);
      fail(
        "resource-exhausted",
        `${last.by} already emailed the custodian at ${last.at}. ` +
          `Try again after ${next.toISOString()}.`,
      );
    }

    try {
      await transporter.sendMail(mail);
    } catch (e) {
      functions.logger.error("Failed to email Collection custodian", e);
      fail("unavailable", "The email could not be sent. Try again later.");
    }

    // Logged only once the email went out; each send is kept, so resending adds one
    await admin
      .database()
      .ref(logPath)
      .push({ by: reviewerEmail, at: new Date().toISOString(), to });

    return { to };
  },
);
