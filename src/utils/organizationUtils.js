/**
 * Organizations on contacts. The list comes from cioos-commons, mirrored in the
 * database as `organizationsIndex/<slug>` (entry shape: buildIndexEntry in
 * firebase-functions/functions/organizationRecords.js) and `organizations/<slug>`
 * (the full record). A contact links to it with `orgSlug`; its other `org*` fields
 * are a copy of the record, so the XML conversion and published records do not
 * depend on the list.
 */

const normalize = (value) =>
  String(value || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const STOPWORDS = new Set(
  "of and the for in a an du de le la les des et un une en or at".split(" "),
);

const words = (value) =>
  normalize(value)
    .split(" ")
    .filter((w) => w.length > 1 && !STOPWORDS.has(w));

/** The entry a slug leads to: merged records resolve to their target, rejected ones to nothing. */
export function liveEntry(index, slug, depth = 0) {
  const entry = index?.[slug];
  if (!entry || depth > 5) return null;
  if (entry.state === "merged" && entry.mergedInto)
    return liveEntry(index, entry.mergedInto, depth + 1);
  if (entry.state === "rejected") return null;
  return entry;
}

function scoreEntry(entry, query, queryWords) {
  let best = 0;
  (entry.names || []).forEach((name) => {
    const n = normalize(name);
    if (!n) return;
    if (n === query) best = Math.max(best, 100);
    else if (n.startsWith(query)) best = Math.max(best, 70);
    else if (n.includes(query)) best = Math.max(best, 50);
    else {
      const nameWords = new Set(words(name));
      const shared = queryWords.filter((w) => nameWords.has(w)).length;
      if (shared && shared === queryWords.length) best = Math.max(best, 40);
      else if (shared >= 2) best = Math.max(best, 10 * shared);
    }
  });
  if ((entry.acronyms || []).some((a) => normalize(a) === query))
    best = Math.max(best, 90);
  return best;
}

/**
 * Organizations matching `query`, best first. Among equal matches approved
 * organizations come first; a merged record's names lead to the record it was
 * merged into.
 */
export function searchOrganizations(index, query, limit = 20) {
  const q = normalize(query);
  if (!index || !q) return [];
  const queryWords = words(query);
  const best = new Map();
  Object.keys(index).forEach((slug) => {
    const target = liveEntry(index, slug);
    if (!target) return;
    const score = scoreEntry(index[slug], q, queryWords);
    if (score > (best.get(target.slug)?.score || 0))
      best.set(target.slug, { entry: target, score });
  });
  return [...best.values()]
    .sort(
      (a, b) =>
        b.score - a.score ||
        Number(b.entry.approved) - Number(a.entry.approved) ||
        a.entry.display.localeCompare(b.entry.display),
    )
    .slice(0, limit)
    .map(({ entry }) => entry);
}

export function organizationLabel(entry, language) {
  if (!entry) return "";
  return (language === "fr" ? entry.labelFr : entry.labelEn) || entry.display;
}

/** The contact fields an organization fills in, in the form's current language. */
export function contactPatchFromEntry(entry, language) {
  return {
    orgSlug: entry.slug,
    orgRequestId: "",
    orgName: organizationLabel(entry, language),
    orgURL: entry.website || "",
    orgRor: entry.ror || "",
    orgCity: entry.city || "",
    orgProvince: entry.province || "",
    orgCountry: entry.country || "",
    orgEmail: entry.email || "",
  };
}

/** The contact fields a ROR record fills in (ROR API v2 response). */
export function contactPatchFromRor(ror, language) {
  const names = ror.names || [];
  const location = (ror.locations || []).find(
    (l) => l.geonames_details,
  )?.geonames_details;
  return {
    orgRor: ror.id,
    orgName:
      names.find((n) => n.lang === language && n.types?.includes("label"))
        ?.value ||
      names.find((n) => n.types?.includes("ror_display"))?.value ||
      names[0]?.value ||
      "",
    orgURL: (ror.links || []).find((l) => l.type === "website")?.value || "",
    orgCity: location?.name || "",
    orgProvince: location?.country_subdivision_name || "",
    orgCountry: location?.country_name || "",
  };
}

/** A new-organization request prefilled from a ROR record (ROR API v2 response). */
export function draftFromRor(ror) {
  const names = ror.names || [];
  const label = (lang) =>
    names.find((n) => n.lang === lang && n.types?.includes("label"))?.value;
  const displayName = names.find((n) => n.types?.includes("ror_display"));
  const displayLanguage = displayName?.lang || "";
  const display = displayName?.value || "";
  const location = (ror.locations || [])[0]?.geonames_details || {};
  return {
    ...blankOrganizationDraft(),
    ror: ror.id || "",
    nameEn: label("en") || (displayLanguage === "fr" ? "" : display),
    nameFr: label("fr") || (displayLanguage === "fr" ? display : ""),
    displayLanguage,
    languages: labelLanguages(names),
    acronym: names.find((n) => n.types?.includes("acronym"))?.value || "",
    website: (ror.links || []).find((l) => l.type === "website")?.value || "",
    city: location.name || "",
    province: location.country_subdivision_name || "",
    country: location.country_name || "",
  };
}

/** The list entry for a ROR id, if the list has that organization. */
export function entryForRor(index, rorId) {
  if (!index || !rorId) return null;
  const slug = Object.keys(index).find((s) => index[s].ror === rorId);
  return slug ? liveEntry(index, slug) : null;
}

const COMPARED_FIELDS = [
  "orgURL",
  "orgRor",
  "orgCity",
  "orgProvince",
  "orgCountry",
];

/**
 * Where a contact stands against the list:
 * - `none`: no organization at all (an individual only);
 * - `text`: typed by hand, not linked;
 * - `requested`: waiting on a request for a new organization;
 * - `missing`: linked to a slug the list does not have;
 * - `merged`: linked to a record merged into `entry`;
 * - `rejected`: linked to a record a reviewer found is not an organization;
 * - `outdated`: linked, but its copied fields differ from the record;
 * - `linked`: linked and up to date.
 */
export function contactOrganizationStatus(contact, index, language) {
  if (!contact) return { status: "none" };
  if (contact.orgSlug) {
    if (!index) return { status: "linked" };
    const own = index[contact.orgSlug];
    if (!own) return { status: "missing" };
    if (own.state === "rejected") return { status: "rejected", entry: own };
    const entry = liveEntry(index, contact.orgSlug);
    if (!entry) return { status: "missing" };
    if (entry.slug !== contact.orgSlug) return { status: "merged", entry };
    const patch = contactPatchFromEntry(entry, language);
    const nameKnown = [entry.labelEn, entry.labelFr, entry.display].includes(
      contact.orgName,
    );
    const outdated =
      !nameKnown ||
      COMPARED_FIELDS.some((key) => (contact[key] || "") !== patch[key]);
    return { status: outdated ? "outdated" : "linked", entry };
  }
  if (contact.orgRequestId) return { status: "requested" };
  if (contact.orgName) return { status: "text" };
  return { status: "none" };
}

/**
 * Why `record` cannot be published yet: every contact with an organization must be
 * linked to an approved organization of the list. Each problem names the contact
 * (`position`, from 0) and its `reason`: `unlinked`, `requested`, `unknown`,
 * `merged` (with the `mergedInto` entry) or `unapproved` (with its `slug`).
 */
export function organizationsBlockingPublication(record, index) {
  const problems = [];
  (record?.contacts || []).forEach((contact, position) => {
    if (!contact.orgName && !contact.orgSlug && !contact.orgRequestId) return;
    const name = contact.orgName || contact.orgSlug;
    if (!contact.orgSlug) {
      problems.push({
        position,
        name,
        reason: contact.orgRequestId ? "requested" : "unlinked",
      });
      return;
    }
    const entry = liveEntry(index, contact.orgSlug);
    if (!entry) problems.push({ position, name, reason: "unknown" });
    else if (entry.slug !== contact.orgSlug)
      problems.push({ position, name, reason: "merged", mergedInto: entry });
    else if (!entry.approved)
      problems.push({ position, name, slug: entry.slug, reason: "unapproved" });
  });
  return problems;
}

/**
 * The flat fields the request dialog and the review page edit. A request is stored
 * in this shape; `editsFromDraft` turns it back into record fields.
 */
/** Languages offered for `cioos.languages`; add more here to offer them. */
export const ORGANIZATION_LANGUAGES = [
  { code: "en", en: "English", fr: "Anglais" },
  { code: "fr", en: "French", fr: "Français" },
];

/** The languages of an organization's official names (its `label` names). */
function labelLanguages(names) {
  return [
    ...new Set(
      names
        .filter((n) => (n.types || []).includes("label") && n.lang)
        .map((n) => n.lang),
    ),
  ];
}

/**
 * The official name used as the display name and to build the default slug: the
 * one in the display language (ROR's, or the record's) when known, otherwise
 * English, or whichever single name there is.
 */
export function primaryName(draft) {
  const nameEn = (draft.nameEn || "").trim();
  const nameFr = (draft.nameFr || "").trim();
  if (draft.displayLanguage === "fr" && nameFr) return nameFr;
  return nameEn || nameFr;
}

export function blankOrganizationDraft() {
  return {
    nameEn: "",
    nameFr: "",
    // Language of the display name (ROR's `ror_display`); "" when not known.
    displayLanguage: "",
    // Languages the organization works in (cioos-commons `cioos.languages`).
    languages: [],
    acronym: "",
    aliases: "",
    website: "",
    email: "",
    address: "",
    city: "",
    province: "",
    country: "",
    ror: "",
    logoUrlEn: "",
    logoUrlFr: "",
    descriptionEn: "",
    descriptionFr: "",
  };
}

const byType = (record, type) =>
  (record.names || []).filter((n) => (n.types || []).includes(type));

export function draftFromRecord(record) {
  const labels = byType(record, "label");
  const displayName = byType(record, "ror_display")[0];
  const displayLanguage = displayName?.lang || "";
  const display = displayName?.value || "";
  const localized = (list, lang) =>
    (list || []).find((l) => l.lang === lang)?.value || "";
  const neutral = labels.find((n) => n.lang === null)?.value;
  const location = record.locations?.[0]?.geonames_details || {};
  const logos = record.cioos?.logos || [];
  return {
    ...blankOrganizationDraft(),
    nameEn:
      labels.find((n) => n.lang === "en")?.value ||
      (displayLanguage === "fr" ? "" : neutral || display),
    nameFr:
      labels.find((n) => n.lang === "fr")?.value ||
      (displayLanguage === "fr" ? display : ""),
    displayLanguage,
    languages: record.cioos?.languages || labelLanguages(record.names || []),
    acronym: byType(record, "acronym")
      .map((n) => n.value)
      .join(", "),
    aliases: byType(record, "alias")
      .map((n) => n.value)
      .join("\n"),
    website:
      (record.links || []).find((l) => l.type === "website")?.value || "",
    email: record.cioos?.email || "",
    address: record.cioos?.address || "",
    city: location.name || "",
    province: location.country_subdivision_name || "",
    country: location.country_name || "",
    ror: record.ror || "",
    logoUrlEn: localized(logos, "en") || localized(logos, null),
    logoUrlFr: localized(logos, "fr"),
    descriptionEn:
      localized(record.cioos?.descriptions, "en") ||
      localized(record.cioos?.descriptions, null),
    descriptionFr: localized(record.cioos?.descriptions, "fr"),
  };
}

const list = (text, separator) => [
  ...new Set(
    String(text || "")
      .split(separator)
      .map((v) => v.trim())
      .filter(Boolean),
  ),
];

const localizedPair = (en, fr) => {
  const enValue = String(en || "").trim();
  const frValue = String(fr || "").trim();
  if (enValue && !frValue) return [{ value: enValue, lang: null }];
  return [
    ...(enValue ? [{ value: enValue, lang: "en" }] : []),
    ...(frValue ? [{ value: frValue, lang: "fr" }] : []),
  ];
};

/**
 * The record fields a reviewer's edited draft changes (the `edits` of the
 * reviewOrganization function). Identifiers and fields the form does not edit
 * (GeoNames ids, wikipedia link, ROR types) are kept from `record`.
 */
export function editsFromDraft(draft, record) {
  const nameEn = draft.nameEn.trim();
  const nameFr = draft.nameFr.trim();
  const names = [];
  if (nameEn && nameFr && nameEn !== nameFr) {
    const frFirst = primaryName(draft) === nameFr;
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
  list(draft.acronym, ",").forEach((value) =>
    names.push({ value, types: ["acronym"], lang: null }),
  );
  list(draft.aliases, "\n").forEach((value) =>
    names.push({ value, types: ["alias"], lang: null }),
  );

  const before = draftFromRecord(record);
  const city = draft.city.trim();
  const province = (draft.province || "").trim();
  const country = draft.country.trim();
  const sameLocation =
    before.city === city &&
    before.province === province &&
    before.country === country;
  const locations = sameLocation
    ? record.locations || []
    : city || province || country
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
      : [];

  const website = draft.website.trim();
  return {
    names,
    locations,
    links: [
      ...(website ? [{ type: "website", value: website }] : []),
      ...(record.links || []).filter((l) => l.type !== "website"),
    ],
    cioos: {
      email: draft.email.trim() || null,
      address: draft.address.trim() || null,
      logos: localizedPair(draft.logoUrlEn, draft.logoUrlFr),
      descriptions: localizedPair(draft.descriptionEn, draft.descriptionFr),
      languages: draft.languages || [],
    },
  };
}

/** cioos-commons' slug pattern (`organization.schema.json`). */
export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * The default slug for an organization name. Same rule as `slugify` in
 * firebase-functions/functions/organizationRecords.js (cioos-commons#31); a test
 * keeps the two in step.
 */
export function slugify(name) {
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
