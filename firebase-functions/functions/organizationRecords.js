/**
 * Organization records as stored in cioos-commons (`organizations/records/<slug>.json`,
 * see `organizations/organization.schema.json` there): pure functions, no Firebase or
 * GitHub, so the review rules can be tested on their own.
 *
 * The form never edits these records anywhere but through the functions in
 * `organizations.js`, which commit the result to cioos-commons first and only then
 * mirror it into the database.
 */

// The fields a reviewer may change when approving. Everything else (slug, ROR-sourced
// identifiers, curation) is either fixed or set by the review action itself.
const EDITABLE_FIELDS = ["names", "types", "links", "locations"];
const EDITABLE_CIOOS_FIELDS = [
  "descriptions",
  "email",
  "address",
  "logos",
  "languages",
];

function nameOfType(record, type, lang) {
  return (record.names || []).find(
    (n) =>
      (n.types || []).includes(type) && (lang === undefined || n.lang === lang),
  );
}

/** English, French and display labels of a record, falling back to the display name. */
function labels(record) {
  const display = nameOfType(record, "ror_display")?.value || record.slug;
  const en = nameOfType(record, "label", "en")?.value;
  const fr = nameOfType(record, "label", "fr")?.value;
  const neutral = nameOfType(record, "label", null)?.value;
  return {
    display,
    en: en || neutral || display,
    fr: fr || neutral || display,
  };
}

function curationOf(record) {
  return record.cioos?.curation || {};
}

function isApproved(record) {
  return Boolean(curationOf(record).approvedBy);
}

/**
 * The compact entry the form searches and checks contacts against, so it never has
 * to load every full record. Logos resolve against the raw cioos-commons URL when
 * they are stored in the repo.
 */
function buildIndexEntry(record, { rawBaseUrl } = {}) {
  const curation = curationOf(record);
  const { display, en, fr } = labels(record);
  const location = record.locations?.[0]?.geonames_details || {};
  const searchNames = [
    ...new Set((record.names || []).map((n) => n.value).filter(Boolean)),
  ];
  const resolveLogo = (value) =>
    value && rawBaseUrl && !/^https?:\/\//.test(value)
      ? `${rawBaseUrl}/organizations/${value}`
      : value || "";
  const logo = (lang) =>
    resolveLogo(
      (record.cioos?.logos || []).find((l) => l.lang === lang)?.value ||
        (record.cioos?.logos || []).find((l) => l.lang === null)?.value,
    );

  return {
    slug: record.slug,
    display,
    labelEn: en,
    labelFr: fr,
    names: searchNames,
    acronyms: (record.names || [])
      .filter((n) => (n.types || []).includes("acronym"))
      .map((n) => n.value),
    ror: record.ror || "",
    website:
      (record.links || []).find((l) => l.type === "website")?.value || "",
    email: record.cioos?.email || "",
    city: location.name || "",
    province: location.country_subdivision_name || "",
    country: location.country_name || "",
    logoEn: logo("en"),
    logoFr: logo("fr"),
    state: curation.state || "unverified",
    mergedInto: curation.mergedInto || "",
    approved: isApproved(record),
    regions: record.cioos?.regions || [],
  };
}

/**
 * Slug rule from cioos-commons#31: accents and apostrophes dropped, `&` read as `and`,
 * acronyms in parentheses, legal forms and a leading "The" left out, any other run of
 * characters becomes one hyphen.
 */
function slugify(name) {
  let s = String(name || "");
  s = s.replace(/\s*\([^)]*\)/g, " ");
  s = s.replace(
    /(,?\s+(inc|incorporated|ltd|limited|ltee|ltée|llc|corp)\.?)+\s*$/i,
    "",
  );
  s = s.replace(/^\s*the\s+/i, "");
  s = s.normalize("NFKD").replace(/[̀-ͯ]/g, "");
  s = s.toLowerCase().replace(/&/g, " and ");
  s = s.replace(/[’'ʻ`]/g, "");
  return s
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 100)
    .replace(/-$/, "");
}

function stamp(record, { by, at, region }) {
  return {
    ...record.cioos.curation,
    approvedBy: by,
    approvedAt: at,
    approvedRegion: region,
  };
}

function withEdits(record, edits = {}) {
  const next = { ...record, cioos: { ...record.cioos } };
  EDITABLE_FIELDS.forEach((key) => {
    if (edits[key] !== undefined) next[key] = edits[key];
  });
  EDITABLE_CIOOS_FIELDS.forEach((key) => {
    if (edits.cioos?.[key] !== undefined) next.cioos[key] = edits.cioos[key];
  });
  return next;
}

/**
 * Apply a reviewer's decision to an existing record.
 *
 * - `approve`: optional edits to the editable fields, then the approval stamp.
 * - `merge`: the record becomes a withdrawn duplicate of `mergeInto`; approving a
 *   merged record confirms the merge, so it is stamped too.
 * - `reject`: "not an organization". The record stays in cioos-commons until the
 *   whole list has been reviewed; contacts using it are told to pick another one.
 */
function applyReview(
  record,
  action,
  { by, at, region, edits, mergeInto, note },
) {
  const who = { by, at, region };
  if (action === "approve") {
    const next = withEdits(record, edits);
    next.cioos.curation = stamp(next, who);
    if (next.cioos.curation.state === "rejected") {
      next.cioos.curation.state = record.ror ? "verified" : "unverified";
      delete next.cioos.curation.rejectedReason;
    }
    return next;
  }
  if (action === "merge") {
    if (!mergeInto || mergeInto === record.slug)
      throw new Error("A merge needs another record to merge into.");
    return {
      ...record,
      status: "withdrawn",
      cioos: {
        ...record.cioos,
        curation: {
          ...stamp(record, who),
          state: "merged",
          mergedInto: mergeInto,
        },
      },
    };
  }
  if (action === "reject") {
    return {
      ...record,
      cioos: {
        ...record.cioos,
        curation: {
          ...stamp(record, who),
          state: "rejected",
          mergedInto: null,
          rejectedReason: note || null,
        },
      },
    };
  }
  throw new Error(`Unknown review action: ${action}`);
}

/** Add a name variant (from a request answered "alias of an existing record"). */
function addAlias(record, alias) {
  const value = String(alias || "").trim();
  const exists = (record.names || []).some(
    (n) => n.value.toLowerCase() === value.toLowerCase(),
  );
  if (!value || exists) return record;
  return {
    ...record,
    names: [...record.names, { value, types: ["alias"], lang: null }],
  };
}

const nonEmpty = (value) => (typeof value === "string" ? value.trim() : "");

/**
 * A new record from an approved organization request. Fields the request does not
 * carry stay empty; a reviewer can complete them in the same approval.
 */
function recordFromRequest(request, slug, { by, at, region }) {
  const nameEn = nonEmpty(request.nameEn);
  const nameFr = nonEmpty(request.nameFr);
  const names = [];
  if (nameEn && nameFr && nameEn !== nameFr) {
    // The display name follows the request's display language (ROR's), else English.
    const frFirst = request.displayLanguage === "fr";
    const en = { value: nameEn, types: ["label"], lang: "en" };
    const fr = { value: nameFr, types: ["label"], lang: "fr" };
    const [first, second] = frFirst ? [fr, en] : [en, fr];
    names.push({ ...first, types: ["ror_display", "label"] }, second);
  } else {
    names.push({
      value: nameEn || nameFr,
      types: ["ror_display", "label"],
      lang: null,
    });
  }
  String(request.acronym || "")
    .split(",")
    .map((a) => a.trim())
    .filter(Boolean)
    .forEach((value) => names.push({ value, types: ["acronym"], lang: null }));

  const website = nonEmpty(request.website);
  const city = nonEmpty(request.city);
  const province = nonEmpty(request.province);
  // The Realtime Database may hand an array back as an object keyed by index.
  const languages = [
    ...new Set(Object.values(request.languages || {}).filter(Boolean)),
  ];
  const country = nonEmpty(request.country);
  const logos = [];
  if (nonEmpty(request.logoUrlEn))
    logos.push({ value: nonEmpty(request.logoUrlEn), lang: "en" });
  if (nonEmpty(request.logoUrlFr))
    logos.push({ value: nonEmpty(request.logoUrlFr), lang: "fr" });

  return {
    slug,
    ror: nonEmpty(request.ror) || null,
    names,
    types: [],
    status: "active",
    established: null,
    links: website ? [{ type: "website", value: website }] : [],
    domains: [],
    locations:
      city || province || country
        ? [
            {
              geonames_id: null,
              geonames_details: {
                name: city || null,
                ...(province ? { country_subdivision_name: province } : {}),
                ...(country ? { country_name: country } : {}),
              },
            },
          ]
        : [],
    external_ids: [],
    relationships: [],
    cioos: {
      descriptions: [],
      email: nonEmpty(request.email) || null,
      address: nonEmpty(request.address) || null,
      logos,
      regions: region ? [region] : [],
      ...(languages.length ? { languages } : {}),
      curation: {
        state: nonEmpty(request.ror) ? "verified" : "unverified",
        mergedInto: null,
        approvedBy: by,
        approvedAt: at,
        approvedRegion: region,
      },
    },
  };
}

/** A database key for an email address (keys cannot contain `.`). */
function emailKey(email) {
  return String(email || "")
    .trim()
    .toLowerCase()
    .replace(/\./g, ",");
}

/** Every reviewer or admin email across the regions' `admin/<region>/permissions`. */
function reviewerEmails(adminNode) {
  const emails = new Set();
  Object.values(adminNode || {}).forEach((region) => {
    const permissions = region?.permissions || {};
    [permissions.admins, permissions.reviewers].forEach((list) => {
      if (typeof list !== "string") return;
      list
        .split(",")
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
        .forEach((e) => emails.add(e));
    });
  });
  return [...emails];
}

function isRegionReviewer(adminRegionNode, email) {
  const permissions = adminRegionNode?.permissions || {};
  const target = String(email || "")
    .trim()
    .toLowerCase();
  return [permissions.admins, permissions.reviewers].some(
    (list) =>
      typeof list === "string" &&
      list
        .split(",")
        .map((e) => e.trim().toLowerCase())
        .includes(target),
  );
}

module.exports = {
  applyEdits: withEdits,
  labels,
  isApproved,
  buildIndexEntry,
  slugify,
  applyReview,
  addAlias,
  recordFromRequest,
  emailKey,
  reviewerEmails,
  isRegionReviewer,
};
