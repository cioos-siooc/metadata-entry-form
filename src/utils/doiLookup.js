// Look up a DOI pasted into the Related Works search: first in the national CIOOS
// catalogue, then in DataCite. Both allow cross-origin requests, so this runs in the
// browser. (Crossref, which holds most journal-article DOIs, is deliberately not asked.)

import {
  getCitationIdentifiers,
  SEARCH_ENDPOINT,
  SEARCH_FIELDS,
  VERIFIED_TITLE_TRANSLATIONS,
} from "./catalogueSearch";

// DataCite REST API (public reads, no account needed). Set REACT_APP_DATACITE_API_URL to
// use another instance, e.g. the test server https://api.test.datacite.org.
const DEFAULT_DATACITE_API_URL = "https://api.datacite.org";
export const DATACITE_API_URL = (
  process.env.REACT_APP_DATACITE_API_URL || DEFAULT_DATACITE_API_URL
).replace(/\/+$/, "");
const DATACITE_DOIS_ENDPOINT = `${DATACITE_API_URL}/dois`;

// "10." + registrant code (4-9 digits) + "/" + suffix, optionally written as a link
// (https://doi.org/…, http://dx.doi.org/…, doi.org/…) or with a "doi:" prefix.
const DOI_FORMS =
  /^(?:(?:https?:\/\/)?(?:dx\.)?doi\.org\/|doi:\s*)?(10\.\d{4,9}\/\S+)$/i;

// The bare DOI, lower-cased (DOIs are case-insensitive), or null if the text isn't one.
// Trailing punctuation from copying out of a sentence is dropped.
export function parseDoi(text) {
  const match = (text || "").trim().match(DOI_FORMS);
  if (!match) return null;
  const doi = match[1].replace(/[.,;:)\]]+$/, "").toLowerCase();
  // Something must remain after the "/"
  return /^10\.\d{4,9}\/.+/.test(doi) ? doi : null;
}

export function toDoiUrl(doi) {
  return `https://doi.org/${doi}`;
}

// Where a related work was picked from. Saved with it (as picked_from) so the selected
// card can name the source after a reload; the exports ignore it.
export const SOURCES = {
  catalogue: "catalogue",
  datacite: "datacite",
};

// --- National catalogue --------------------------------------------------------------

// The catalogue record whose citation identifier is this DOI, or null.
// The query only narrows the candidates (it matches words), so each hit is checked.
async function findInCatalogue(doi, { signal, fetchFn }) {
  const params = new URLSearchParams({
    q: `extras_unique-resource-identifier-full:"${doi}"`,
    rows: "5",
    fl: SEARCH_FIELDS,
  });
  const response = await fetchFn(`${SEARCH_ENDPOINT}?${params}`, { signal });
  if (!response.ok) {
    throw new Error(`Catalogue DOI lookup failed: HTTP ${response.status}`);
  }
  const { result } = await response.json();
  return (
    result.results.find((record) =>
      getCitationIdentifiers(record).some(
        ({ code }) => parseDoi(code) === doi
      )
    ) || null
  );
}

// --- DataCite --------------------------------------------------------------------------

// "en", "eng", "en-CA" -> "en"; "fr", "fra", "fre", "fr-CA" -> "fr"; others -> ""
export function toFormLanguage(tag) {
  const code = (tag || "").trim().toLowerCase().split(/[-_]/)[0];
  if (["en", "eng"].includes(code)) return "en";
  if (["fr", "fra", "fre"].includes(code)) return "fr";
  return "";
}

// Fills the English and French title fields from a list of { title, lang, type }.
// Each title goes into the field of its own language tag; an untagged main title goes
// into the record's language, else English. The first title per field wins:
// tagged main or translated titles, then tagged alternative titles, then untagged ones.
export function assignTitles(titles, recordLanguage) {
  const fields = { en: "", fr: "" };
  const fill = (lang, text) => {
    if (lang && !fields[lang] && text) fields[lang] = text.trim();
  };
  const main = titles.filter(
    ({ type }) => !type || type === "TranslatedTitle"
  );
  main.forEach(({ title, lang }) => fill(toFormLanguage(lang), title));
  titles
    .filter(({ type }) => type === "AlternativeTitle")
    .forEach(({ title, lang }) => fill(toFormLanguage(lang), title));
  const fallback = toFormLanguage(recordLanguage) || "en";
  main
    .filter(({ lang }) => !lang)
    .forEach(({ title }) => fill(fallback, title));
  return fields;
}

// Related-work fields for a DOI found in DataCite. The identifier and its
// type are known, so they are locked; the title only when both languages came with it,
// otherwise the user has to fill the missing one.
export function externalRelatedWork(doi, source, titles) {
  const bilingual = Boolean(titles.en && titles.fr);
  return {
    title: bilingual
      ? { ...titles, translations: { ...VERIFIED_TITLE_TRANSLATIONS } }
      : { ...titles },
    code: toDoiUrl(doi),
    authority: "DOI",
    picked_from: source,
    catalogue_locked: bilingual
      ? ["title", "code", "authority"]
      : ["code", "authority"],
  };
}

async function fetchJsonOrNull(url, { signal, fetchFn }) {
  const response = await fetchFn(url, { signal });
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`DataCite DOI lookup failed: HTTP ${response.status}`);
  }
  return response.json();
}

async function findInDataCite(doi, options) {
  const json = await fetchJsonOrNull(`${DATACITE_DOIS_ENDPOINT}/${encodeURI(doi)}`, options);
  if (!json) return null;
  const { titles = [], language } = json.data.attributes;
  const tagged = titles.map(({ title, lang, titleType }) => ({
    title,
    lang,
    type: titleType,
  }));
  return externalRelatedWork(
    doi,
    SOURCES.datacite,
    assignTitles(tagged, language)
  );
}

// One exact match for a DOI, or null if neither source knows it:
// { source: "catalogue", record } or { source: "datacite", relatedWork }.
// DataCite is asked only if the catalogue doesn't have it.
export async function lookupDoi(doi, { signal, fetchFn = fetch } = {}) {
  const options = { signal, fetchFn };
  const record = await findInCatalogue(doi, options);
  if (record) return { source: SOURCES.catalogue, record };

  const fromDataCite = await findInDataCite(doi, options);
  return fromDataCite ? { source: SOURCES.datacite, relatedWork: fromDataCite } : null;
}
