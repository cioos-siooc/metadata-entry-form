// send emails to reviewers when a metadata form record is submitted for review
// this is the text that is sent in the emails

// Base URL of the form site emails link to. VITE_DEV_DEPLOYMENT is written to
// the functions' .env at deploy time (see firebase-deploy.yaml).
const FORM_URL =
  process.env.VITE_DEV_DEPLOYMENT === "true"
    ? "https://form.dev.cioos.ca"
    : "https://form.cioos.ca";

const regionNames = {
  pacific: { en: "CIOOS Pacific", fr: "SIOOC Pacifique" },
  stlaurent: {
    en: "St. Lawrence Global Observatory (SLGO)",
    fr: "Observatoire global du Saint-Laurent (OGSL)",
  },
  atlantic: { en: "CIOOS Atlantic", fr: "SIOOC Atlantique" },
  amundsen: { en: "Amundsen Science", fr: "Amundsen Science" },
  canwin: {
    en: "Canadian Watershed Information Network",
    fr: "Réseau canadien d'information sur les bassins versants",
  },
  hakai: { en: "Hakai Institute", fr: "Hakai Institute" },
  test: { en: "Test", fr: "Test" },
};

function row(label, value) {
  if (!value) return "";
  return `<tr><td><b>${label}</b></td><td>${value}</td></tr>`;
}

function mailOptionsReviewer(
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
) {
  const regionEn = (regionNames[region] || {}).en || region;
  const regionFr = (regionNames[region] || {}).fr || region;
  const lang = language || "en";
  const recordUrl = `${FORM_URL}/#/${lang}/${region}/${userID}/${recordID}`;
  const reviewerUrlEn = `${FORM_URL}/#/en/${region}/reviewer`;
  const reviewerUrlFr = `${FORM_URL}/#/fr/${region}/reviewer`;

  const submittedBy = authorName
    ? `${authorName} &lt;${authorEmail}&gt;`
    : authorEmail;

  return {
    from: "CIOOS Metadata Notifications <cioos.metadata.notifications@gmail.com>",
    to: reviewers,
    subject: "New CIOOS Metadata record to be reviewed",
    html: `
<p><b>New record submitted for review</b></p>
<table cellpadding="4">
  ${row("Title (EN)", titleEn)}
  ${row("Title (FR)", titleFr)}
  ${row("Submitted by", submittedBy)}
  ${row("Organization", orgName)}
  ${row("Region", regionEn)}
</table>
<p>
  <a href="${recordUrl}">View record</a> &nbsp;|&nbsp;
  <a href="${reviewerUrlEn}">Reviewer dashboard</a>
</p>

<hr>

<p><b>Nouveau dossier soumis pour examen</b></p>
<table cellpadding="4">
  ${row("Titre (EN)", titleEn)}
  ${row("Titre (FR)", titleFr)}
  ${row("Soumis par", submittedBy)}
  ${row("Organisation", orgName)}
  ${row("Région", regionFr)}
</table>
<p>
  <a href="${recordUrl}">Voir l'enregistrement</a> &nbsp;|&nbsp;
  <a href="${reviewerUrlFr}">Tableau de bord réviseur</a>
</p>`,
  };
}

function mailOptionsAuthorSubmissionConfirmation(
  authorEmail,
  titleEn,
  titleFr,
  region,
) {
  const regionEn = (regionNames[region] || {}).en || region;
  const regionFr = (regionNames[region] || {}).fr || region;

  return {
    from: "CIOOS Metadata Notifications <cioos.metadata.notifications@gmail.com>",
    to: authorEmail,
    subject: "Your CIOOS metadata record has been submitted",
    html: `
<p><b>Submission received</b></p>
<p>Thank you for submitting your metadata record. ${regionEn} has been notified and will contact you if additional information is needed before your record is published.</p>
${titleEn ? `<p>Title (EN): ${titleEn}</p>` : ""}
${titleFr ? `<p>Title (FR): ${titleFr}</p>` : ""}
<p><a href="${FORM_URL}/#/en/${region}">Go to form</a></p>

<hr>

<p><b>Soumission reçue</b></p>
<p>Merci d'avoir soumis votre enregistrement de métadonnées. ${regionFr} a été avisé et vous contactera si des informations supplémentaires sont nécessaires avant la publication de votre enregistrement.</p>
${titleEn ? `<p>Titre (EN) : ${titleEn}</p>` : ""}
${titleFr ? `<p>Titre (FR) : ${titleFr}</p>` : ""}
<p><a href="${FORM_URL}/#/fr/${region}">Accéder au formulaire</a></p>`,
  };
}

function mailOptionsAuthor(authorEmail, titleEn, titleFr, region) {
  return {
    from: "CIOOS Metadata Notifications <cioos.metadata.notifications@gmail.com>",
    to: authorEmail,
    subject: "Your CIOOS metadata has been approved!",
    html: `
<p><b>Approved</b></p>
<p>Your metadata record has been approved by a reviewer.</p>
${titleEn ? `<p>Title (EN): ${titleEn}</p>` : ""}
${titleFr ? `<p>Title (FR): ${titleFr}</p>` : ""}
<p><a href="${FORM_URL}/#/en/${region}">Go to form</a></p>

<hr>

<p><b>Approuvé</b></p>
<p>Votre enregistrement de métadonnées a été approuvé par un réviseur.</p>
${titleEn ? `<p>Titre (EN) : ${titleEn}</p>` : ""}
${titleFr ? `<p>Titre (FR) : ${titleFr}</p>` : ""}
<p><a href="${FORM_URL}/#/fr/${region}">Accéder au formulaire</a></p>`,
  };
}

// Shared by both share emails: who sent it, what record, and where to open it.
function shareBody(
  titleEn,
  titleFr,
  region,
  ownerName,
  ownerEmail,
  userID,
  recordID,
  language,
) {
  const regionEn = (regionNames[region] || {}).en || region;
  const regionFr = (regionNames[region] || {}).fr || region;
  const lang = language || "en";
  const recordUrl = `${FORM_URL}/#/${lang}/${region}/${userID}/${recordID}`;
  const sharedBy = ownerName
    ? `${ownerName} &lt;${ownerEmail}&gt;`
    : ownerEmail;

  return {
    recordUrl,
    tableEn: `<table cellpadding="4">
  ${row("Title (EN)", titleEn)}
  ${row("Title (FR)", titleFr)}
  ${row("Shared by", sharedBy)}
  ${row("Region", regionEn)}
</table>`,
    tableFr: `<table cellpadding="4">
  ${row("Titre (EN)", titleEn)}
  ${row("Titre (FR)", titleFr)}
  ${row("Partagé par", sharedBy)}
  ${row("Région", regionFr)}
</table>`,
  };
}

// Sent when a record is shared with someone who already has an account.
function mailOptionsRecordShared(
  recipientEmail,
  titleEn,
  titleFr,
  region,
  ownerName,
  ownerEmail,
  userID,
  recordID,
  language,
) {
  const { recordUrl, tableEn, tableFr } = shareBody(
    titleEn,
    titleFr,
    region,
    ownerName,
    ownerEmail,
    userID,
    recordID,
    language,
  );

  return {
    from: "CIOOS Metadata Notifications <cioos.metadata.notifications@gmail.com>",
    to: recipientEmail,
    subject: "A CIOOS metadata record has been shared with you",
    html: `
<p><b>A metadata record has been shared with you</b></p>
<p>You now have editing access to this record.</p>
${tableEn}
<p><a href="${recordUrl}">Open record</a></p>

<hr>

<p><b>Un enregistrement de métadonnées a été partagé avec vous</b></p>
<p>Vous avez maintenant accès en modification à cet enregistrement.</p>
${tableFr}
<p><a href="${recordUrl}">Ouvrir l'enregistrement</a></p>`,
  };
}

// Sent when a record is shared with an email address that has no account yet.
// Access is granted automatically once they sign up with this same address.
function mailOptionsShareInvitation(
  recipientEmail,
  titleEn,
  titleFr,
  region,
  ownerName,
  ownerEmail,
  userID,
  recordID,
  language,
) {
  const { recordUrl, tableEn, tableFr } = shareBody(
    titleEn,
    titleFr,
    region,
    ownerName,
    ownerEmail,
    userID,
    recordID,
    language,
  );
  const lang = language || "en";
  const signUpUrl = `${FORM_URL}/#/${lang}/${region}`;

  return {
    from: "CIOOS Metadata Notifications <cioos.metadata.notifications@gmail.com>",
    to: recipientEmail,
    subject: "You have been invited to edit a CIOOS metadata record",
    html: `
<p><b>You have been invited to edit a metadata record</b></p>
${tableEn}
<p>You do not have a CIOOS Metadata Entry Form account yet. Sign in with
<b>${recipientEmail}</b> to create one — the record will be waiting for you under
"Shared with me".</p>
<p><a href="${signUpUrl}">Create an account</a> &nbsp;|&nbsp;
  <a href="${recordUrl}">Open record</a></p>

<hr>

<p><b>Vous avez été invité à modifier un enregistrement de métadonnées</b></p>
${tableFr}
<p>Vous n'avez pas encore de compte pour le formulaire de saisie de métadonnées du SIOOC.
Connectez-vous avec <b>${recipientEmail}</b> pour en créer un — l'enregistrement vous
attendra sous « Partagé avec moi ».</p>
<p><a href="${signUpUrl}">Créer un compte</a> &nbsp;|&nbsp;
  <a href="${recordUrl}">Ouvrir l'enregistrement</a></p>`,
  };
}

// Record text is user-written; this email goes outside the form, so escape it
const escapeHtml = (value) =>
  String(value || "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

const ABSTRACT_MAX = 1000;
const RESOURCES_MAX = 5;

// Inline styles: email apps drop <style> blocks. One font, size and colour throughout,
// repeated on table cells because some email apps don't pass them into tables.
const FONT =
  "font-family: Arial, Helvetica, sans-serif; font-size: 14px; line-height: 1.5; color: #222";
const BODY_STYLE = `${FONT}; margin: 24px 0`;
const CELL = `${FONT}; padding: 8px 0; border-top: 1px solid #e5e5e5; vertical-align: top`;
const LABEL_STYLE = `${CELL}; width: 130px; padding-right: 16px; text-align: left; font-weight: bold; white-space: nowrap`;
// Long URLs and WKT wrap instead of widening the email
const WRAP_STYLE = "word-break: break-all";

// RTDB returns arrays as objects keyed by index
const asList = (value) =>
  Array.isArray(value) ? value : Object.values(value || {});

// A bilingual field in `lang`, else the other language
const inLanguage = (field, lang) => {
  if (!field || typeof field !== "object") return field || "";
  return field[lang] || field[lang === "en" ? "fr" : "en"] || "";
};

const shortened = (text) =>
  text.length > ABSTRACT_MAX ? `${text.slice(0, ABSTRACT_MAX)}…` : text;

// Each resource with a URL: its name as a link (web addresses only; anything else stays
// text, so a `javascript:` URL can't be clicked) and the URL under it, at most
// RESOURCES_MAX, then "and N more"
function resourceList(distribution, lang) {
  const resources = asList(distribution).filter(
    (r) => r && String(r.url || "").trim(),
  );
  if (!resources.length) return lang === "fr" ? "Aucune" : "None listed";
  const items = resources.slice(0, RESOURCES_MAX).map((r) => {
    const url = escapeHtml(String(r.url).trim());
    const name = escapeHtml(inLanguage(r.name, lang)) || url;
    const label = /^https?:\/\//i.test(url)
      ? `<a href="${url}">${name}</a>`
      : name;
    return `<li style="margin-bottom: 6px">${label}<br><span style="${WRAP_STYLE}">${url}</span></li>`;
  });
  const more = resources.length - RESOURCES_MAX;
  if (more > 0) {
    const text = lang === "fr" ? `et ${more} autres` : `and ${more} more`;
    items.push(`<li>${text}</li>`);
  }
  return `<ul style="margin: 0; padding-left: 18px">${items.join("")}</ul>`;
}

const LOCALES = { en: "en-CA", fr: "fr-CA" };

// "May 1, 2024" / "1 mai 2024"; empty for a missing or unreadable date
const formatDate = (value, lang) => {
  const date = new Date(value || "");
  if (!value || Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(LOCALES[lang], {
    dateStyle: "medium",
    timeZone: "UTC",
  });
};

function timePeriod(record, lang) {
  const fr = lang === "fr";
  const start = formatDate(record.dateStart, lang);
  const end = formatDate(record.dateEnd, lang);
  if (start && end) return `${start} – ${end}`;
  if (start) return fr ? `Depuis le ${start} (en cours)` : `Since ${start} (ongoing)`;
  if (end) return fr ? `Jusqu'au ${end}` : `Until ${end}`;
  return fr ? "Non indiquée" : "Not given";
}

// A number, or null: only numbers reach the email and the map link
const toNumber = (value) => {
  if (value === null || value === undefined || String(value).trim() === "") {
    return null;
  }
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

// The drawn polygon's corners as [lat, lon], each once ("lat,lon lat,lon ...", where
// the form repeats the first corner to close the shape); empty unless it makes a shape
function polygonPoints(map) {
  const points = String(map.polygon || "")
    .trim()
    .split(/\s+/)
    .map((p) => p.split(",").map(toNumber))
    .filter((p) => p.length === 2 && p.every((n) => n !== null));
  const [first] = points;
  const last = points[points.length - 1];
  if (points.length > 1 && first[0] === last[0] && first[1] === last[1]) {
    points.pop();
  }
  return points.length >= 3 ? points : [];
}

// The bounding box, or null unless all four sides are numbers
function boundingBox(map) {
  const box = ["north", "south", "east", "west"].map((k) => toNumber(map[k]));
  if (box.some((n) => n === null)) return null;
  const [north, south, east, west] = box;
  return { north, south, east, west };
}

// geojson.io draws the shape itself: the polygon as drawn, else the box. GeoJSON
// puts longitude first, and a shape must end where it starts.
function mapLink(points, box) {
  const ring = points.length
    ? points.map(([lat, lon]) => [lon, lat])
    : [
        [box.west, box.south],
        [box.east, box.south],
        [box.east, box.north],
        [box.west, box.north],
      ];
  ring.push(ring[0]);
  const shape = { type: "Polygon", coordinates: [ring] };
  return `https://geojson.io/#data=data:application/json,${encodeURIComponent(
    JSON.stringify(shape),
  )}`;
}

// Well-Known Text, which map tools accept pasted in: longitude first, closed
const wkt = (points) =>
  `POLYGON((${[...points, points[0]]
    .map(([lat, lon]) => `${lon} ${lat}`)
    .join(", ")}))`;

// "Depth 0 to 20 m" / "Profondeur de 0 à 20 m", or not given
function verticalExtent(record, lang) {
  const fr = lang === "fr";
  const min = toNumber(record.verticalExtentMin);
  const max = toNumber(record.verticalExtentMax);
  if (min === null || max === null) return fr ? "Non indiquée" : "Not given";
  const height = record.verticalExtentDirection === "heightPositive";
  if (fr) return `${height ? "Hauteur" : "Profondeur"} de ${min} à ${max} m`;
  return `${height ? "Height" : "Depth"} ${min} to ${max} m`;
}

// A polygon is given as WKT to copy; only a plain box is given as its four sides
function location(record, lang) {
  const fr = lang === "fr";
  const map = record.map || {};
  const points = polygonPoints(map);
  const box = boundingBox(map);
  if (!points.length && !box) return fr ? "Non indiqué" : "Not given";
  const lines = [];
  if (points.length) {
    lines.push(
      fr ? "Polygone :" : "Polygon:",
      `<span style="${WRAP_STYLE}">${wkt(points)}</span>`,
    );
  } else {
    const { north, south, east, west } = box;
    lines.push(
      fr ? "Rectangle englobant :" : "Bounding box:",
      fr
        ? `Nord ${north}, Sud ${south}, Est ${east}, Ouest ${west}`
        : `North ${north}, South ${south}, East ${east}, West ${west}`,
    );
  }
  const mapUrl = escapeHtml(mapLink(points, box));
  lines.push(
    `<a href="${mapUrl}">${fr ? "Voir la zone sur une carte" : "View the area on a map"}</a>`,
  );
  return lines.join("<br>");
}

// Sent by a reviewer to a Needs-approval Collection's custodians, asking whether a dataset
// may join the Collection. Replies go to the reviewer (replyTo), not to the notifications inbox.
// Self-contained: custodians usually can't open the form, and the dataset may not be in the
// catalogue yet, so it carries the abstract and the resources' own links instead.
function mailOptionsCollectionCustodian({
  to,
  reviewerEmail,
  record,
  collectionTitle,
  region,
}) {
  const collection = escapeHtml(collectionTitle);
  const id = escapeHtml(record.datasetIdentifier || record.identifier);
  // One table, labels in a fixed column, rows top-aligned: lines up in any email app
  const field = (label, value) => `
    <tr>
      <th style="${LABEL_STYLE}">${label}</th>
      <td style="${CELL}">${value}</td>
    </tr>`;
  const section = (lang) => {
    const fr = lang === "fr";
    const regionName = escapeHtml((regionNames[region] || {})[lang] || region);
    const title = escapeHtml(inLanguage(record.title, lang));
    const abstract = escapeHtml(shortened(inLanguage(record.abstract, lang)));
    const heading = fr
      ? "Un jeu de données demande à rejoindre votre collection"
      : "A dataset asks to join your Collection";
    const intro = fr
      ? `Un jeu de données du catalogue de données du SIOOC souhaite rejoindre <b>${collection}</b>, une collection dont vous êtes l'un des dépositaires. Cette collection n'accepte de nouveaux jeux de données qu'avec votre approbation. Veuillez examiner le jeu de données ci-dessous.`
      : `A dataset in the CIOOS data catalogue wants to join <b>${collection}</b>, a Collection that lists you as one of its custodians. This Collection only accepts new datasets with your approval. Please review the dataset below.`;
    // Replies reach the reviewer through Reply-To, so the thread stays in one place
    const closing = fr
      ? `Veuillez répondre à ce courriel pour nous indiquer si ce jeu de données peut être ajouté à la collection, ou pour toute question à ce sujet.`
      : `Please reply to this email to let us know whether this dataset may be added to the Collection, or with any questions about it.`;
    const rows = [
      field(fr ? "Région du SIOOC" : "CIOOS region", regionName),
      field(fr ? "Titre (FR)" : "Title (EN)", title),
      field(fr ? "Identifiant" : "Identifier", id),
      field(
        fr ? "Résumé" : "Abstract",
        `<span style="white-space: pre-line">${abstract || (fr ? "Aucun" : "None")}</span>`,
      ),
      field(fr ? "Période" : "Time period", timePeriod(record, lang)),
      field(fr ? "Emplacement" : "Location", location(record, lang)),
      field(
        fr ? "Étendue verticale" : "Vertical extent",
        verticalExtent(record, lang),
      ),
      field(
        fr ? "Ressources" : "Resources",
        resourceList(record.distribution, lang),
      ),
    ];
    return `
<div style="${BODY_STYLE}">
  <p style="margin: 0 0 8px; font-weight: bold">${heading}</p>
  <p style="margin: 0 0 16px">${intro}</p>
  <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse: collapse; width: 100%">${rows.join("")}
  </table>
  <p style="margin: 16px 0 0">${closing}</p>
</div>`;
  };

  return {
    from: "CIOOS Metadata Notifications <cioos.metadata.notifications@gmail.com>",
    to,
    replyTo: reviewerEmail,
    subject: `May this dataset join your Collection "${collectionTitle}"? / Ce jeu de données peut-il rejoindre votre collection?`,
    html: `${section("en")}
<hr>
${section("fr")}`,
  };
}

module.exports = {
  FORM_URL,
  regionNames,
  mailOptionsReviewer,
  mailOptionsAuthor,
  mailOptionsAuthorSubmissionConfirmation,
  mailOptionsRecordShared,
  mailOptionsShareInvitation,
  mailOptionsCollectionCustodian,
};
