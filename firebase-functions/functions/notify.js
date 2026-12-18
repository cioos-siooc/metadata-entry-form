const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");
const {
  FORM_URL,
  mailOptionsReviewer,
  mailOptionsAuthor,
  mailOptionsAuthorSubmissionConfirmation,
} = require("./mailoutText");
const createIssue = require("./issue");
const transporter = require("./mailer");
// RTDB returns sparse arrays as objects keyed by index (e.g. {"0": ..., "2": ...}),
// so callers cannot assume record.contacts (or a contact's role) is an Array.
// Coerce both with Object.values, then find the custodian's org.
exports.findCustodianOrgName = (record) => {
  const contacts = Object.values((record && record.contacts) || {});
  const custodian = contacts.find((c) =>
    Object.values((c && c.role) || {}).includes("custodian"),
  );
  return custodian && custodian.orgName;
};

// reviewers are stored as a comma-separated string, possibly missing or empty
const parseReviewers = (value) =>
  (value || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

async function sendMail(mailOptions) {
  try {
    await transporter.sendMail(mailOptions);
  } catch (e) {
    functions.logger.error("Failed to send email", e);
  }
}

/*
Email the reviewers for the region when a form is submitted for review
*/
exports.notifyReviewer = functions.database
  .ref("/{region}/users/{userID}/records/{recordID}/status")
  .onUpdate(async ({ after, before }, context) => {
    const db = admin.database();
    const { region, userID, recordID } = context.params;
    // Don't notify if going from published to submitted
    if (after.val() === "submitted" && !before.val()) {
      const reviewersFirebase = await db
        .ref(`/admin/${region}/permissions/reviewers`)
        .once("value");

      const reviewers = parseReviewers(reviewersFirebase.val());

      const authorUserInfoFB = await db
        .ref(`/${region}/users/${userID}/userinfo`)
        .once("value");
      // userinfo or its email can be missing, e.g. an ORCID-only account that never
      // entered a contact email
      const authorUserInfo = authorUserInfoFB.toJSON() || {};

      const authorEmail = authorUserInfo.email;

      const recordFB = await db
        .ref(`/${region}/users/${userID}/records/${recordID}`)
        .once("value");

      const record = recordFB.toJSON();
      const { language } = record;
      const titleEn = record.title && record.title.en;
      const titleFr = record.title && record.title.fr;
      const title = titleEn || titleFr;

      if (!title) {
        console.log(`No title found for record ${recordID}`);
        return;
      }
      console.log("region", region);

      if (region === "hakai" && !title.includes("JUST TESTING")) {
        console.log("Creating github issue");
        await createIssue(
          title,
          `${FORM_URL}/#/${language}/${region}/${userID}/${recordID}`,
        );
      }

      if (authorEmail) {
        console.log("Emailing submission confirmation to author", authorEmail);
        await sendMail(
          mailOptionsAuthorSubmissionConfirmation(
            authorEmail,
            titleEn,
            titleFr,
            region,
          ),
        );
      } else {
        console.log(`No email for author ${userID}, skipping confirmation`);
      }

      // A reviewer/admin submitting on the owner's behalf doesn't need to be told about it
      if (context.auth && context.auth.uid !== userID) {
        console.log("Submitted on the owner's behalf, don't notify reviewers");
        return;
      }
      if (reviewers.includes(authorEmail)) {
        console.log("Author is a reviewer, don't notifiy other reviewers");
        return;
      }
      if (!reviewers.length) {
        console.log(`No reviewers found to notify for region ${region}`);
        return;
      }

      const authorName = authorUserInfo.displayName || "";
      const orgName = exports.findCustodianOrgName(record);

      console.log("Emailing ", reviewers);
      await sendMail(
        mailOptionsReviewer(
          reviewers,
          titleEn,
          titleFr,
          region,
          authorName,
          authorEmail,
          orgName,
          userID,
          recordID,
          language,
        ),
      );
    }
  });
/*
Email the user when a record is published
*/
exports.notifyUser = functions.database
  .ref("/{region}/users/{userID}/records/{recordID}/status")
  .onUpdate(async ({ after }, context) => {
    const db = admin.database();
    // The userID of the author
    // We don't know the user ID of the publisher
    const { region, userID, recordID } = context.params;
    if (after.val() === "published") {
      const reviewersFirebase = await db
        .ref(`/admin/${region}/permissions/reviewers`)
        .once("value");

      const reviewers = parseReviewers(reviewersFirebase.val());

      if (!reviewers.length) {
        console.log("No reviewers for region", region);
        return;
      }
      const recordFB = await db
        .ref(`/${region}/users/${userID}/records/${recordID}`)
        .once("value");

      const authorUserInfoFB = await db
        .ref(`/${region}/users/${userID}/userinfo`)
        .once("value");
      // userinfo or its email can be missing, e.g. an ORCID-only account that never
      // entered a contact email
      const authorUserInfo = authorUserInfoFB.toJSON() || {};

      const authorEmail = authorUserInfo.email;

      if (reviewers.includes(authorEmail)) {
        console.log("Author is a reviewer, don't notifiy author");
        return;
      }

      console.log("Emailing ", authorEmail);

      const record = recordFB.toJSON();
      const titleEn = record.title && record.title.en;
      const titleFr = record.title && record.title.fr;

      if (!titleEn && !titleFr) {
        console.log(`No title found for record ${recordID}`);
        return;
      }

      if (!authorEmail) {
        console.log(`No email for author ${userID}, skipping notification`);
        return;
      }
      await sendMail(mailOptionsAuthor(authorEmail, titleEn, titleFr, region));
    }
  });
