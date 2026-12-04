// Search the national CIOOS catalogue (CKAN) for records to use as related works.
// CKAN's package_search API allows cross-origin requests, so this runs in the browser.

import associationTypeToIso from "../associationTypeMapping";

// National CIOOS catalogue (CKAN). Set REACT_APP_CATALOGUE_URL to use another catalogue
// (e.g. a test one). Deployments don't set it, so the national catalogue is the default.
// Like every REACT_APP_ variable, it is read when the app is built or the dev server starts.
const DEFAULT_CATALOGUE_URL = "https://catalogue.cioos.ca";
export const CATALOGUE_URL = (
  process.env.REACT_APP_CATALOGUE_URL || DEFAULT_CATALOGUE_URL
).replace(/\/+$/, "");
export const SEARCH_ENDPOINT = `${CATALOGUE_URL}/api/3/action/package_search`;

// A prefix wildcard on a shorter word matches far too much ("O*" matches every record).
const MIN_PREFIX_LENGTH = 3;

export const SEARCH_ROWS = 10;

// The "extras_" prefix is required: without it CKAN silently drops these fields.
// "org_groups:groups" returns the responsible organizations under another name. Asking for
// plain "groups" makes the national catalogue answer HTTP 500: the CIOOS theme's
// after_dataset_search (ckanext-cioos_theme plugin.py) reads group["id"] on each group,
// but with fl the groups are plain names. Renaming the field skips that code. The proper
// fix belongs in the theme; this keeps working after it.
export const SEARCH_FIELDS =
  "name,title_translated,organization,extras_resource-type,extras_unique-resource-identifier-full,extras_title_translation_method,org_groups:groups";

const DOI_PATTERN = /10\.\d{4,9}\/\S+/;

// The user's text never contains Solr syntax: special characters (including ":", which
// would turn a word into a field name) are replaced with spaces.
export function sanitizeQuery(text) {
  return (text || "")
    .replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Only record titles are searched, in English and French. The fields are named in the
// query itself because the CIOOS theme (ckanext-cioos_theme before_dataset_search)
// overwrites any qf parameter with its own field list (title, tags, description...).
// title_fr uses French analysis (accents, elisions).
export const TITLE_FIELDS = ["title_en", "title_fr"];

// The catalogue stores words lower-cased and without accents, but Solr doesn't apply
// that to a word ending in *, so the prefix has to be prepared here ("Québe" -> "quebe").
function toIndexPrefix(word) {
  return word
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

// Every word must appear in the title (+). The last word may still be half-typed, so it
// is sent as "exact word OR prefix": the exact word keeps results ranked (a prefix match
// alone isn't scored, so results would tie) and the prefix matches while typing.
// Uppercase AND/OR/NOT would be read as operators, so they are lower-cased.
// Example: "Endeavour Sout" ->
//   title_en:(+Endeavour +(Sout OR sout*)) OR title_fr:(+Endeavour +(Sout OR sout*))
export function buildSearchQuery(text) {
  const words = sanitizeQuery(text)
    .split(" ")
    .filter(Boolean)
    .map((word) => (/^(AND|OR|NOT)$/.test(word) ? word.toLowerCase() : word));
  if (words.length === 0) return "";
  const last = words[words.length - 1];
  if (last.length >= MIN_PREFIX_LENGTH) {
    words[words.length - 1] = `(${last} OR ${toIndexPrefix(last)}*)`;
  }
  const required = words.map((word) => `+${word}`).join(" ");
  return TITLE_FIELDS.map((field) => `${field}:(${required})`).join(" OR ");
}

export function buildSearchParams(text) {
  return new URLSearchParams({
    q: buildSearchQuery(text),
    rows: String(SEARCH_ROWS),
    fl: SEARCH_FIELDS,
  });
}

// The catalogue's own search page, in the page language, searching the user's text
// (if any). For people who want to browse beyond the 10 results shown here.
export function catalogueSearchPageUrl(text, language) {
  const lang = language === "fr" ? "fr" : "en";
  const query = (text || "").trim();
  return `${CATALOGUE_URL}/${lang}/dataset${
    query ? `?${new URLSearchParams({ q: query })}` : ""
  }`;
}

export async function searchCatalogue(text, { signal, fetchFn = fetch } = {}) {
  const response = await fetchFn(
    `${SEARCH_ENDPOINT}?${buildSearchParams(text)}`,
    {
      signal,
    }
  );
  if (!response.ok) {
    throw new Error(`Catalogue search failed: HTTP ${response.status}`);
  }
  const { result } = await response.json();
  return { count: result.count, results: result.results };
}

// Some fields come back as JSON strings depending on how they were indexed.
function parseMaybeJson(value, fallback) {
  if (typeof value !== "string") return value ?? fallback;
  try {
    return JSON.parse(value);
  } catch (e) {
    return fallback;
  }
}

export function getTitles(result) {
  const titles = parseMaybeJson(result.title_translated, {}) || {};
  return { en: titles.en || "", fr: titles.fr || "" };
}

// Title in the page language, falling back to the other language.
export function getTitle(result, language) {
  const titles = getTitles(result);
  const other = language === "fr" ? "en" : "fr";
  return titles[language] || titles[other] || result.name || "";
}

export function getCitationIdentifiers(result) {
  const identifiers = parseMaybeJson(
    result["unique-resource-identifier-full"],
    []
  );
  return Array.isArray(identifiers) ? identifiers : [];
}

function toDoiUrl(code) {
  if (/^https?:\/\//i.test(code)) return code;
  return `https://doi.org/${code.match(DOI_PATTERN)[0]}`;
}

function findDoiEntry(result) {
  return getCitationIdentifiers(result).find(
    ({ code }) => code && DOI_PATTERN.test(code)
  );
}

// DOI first; otherwise the record's page in the national catalogue.
export function getIdentifier(result) {
  const doiEntry = findDoiEntry(result);
  if (doiEntry) return toDoiUrl(doiEntry.code.trim());
  return `${CATALOGUE_URL}/dataset/${result.name}`;
}

// Identifier type, set only when the citation identifier declares a DOI (authority
// "DataCite" or a doi.org code-space). Otherwise left blank for the user to choose:
// - the code looks like a DOI but nothing is declared (e.g. DataStream harvests only the code)
// - no usable citation identifier, so the identifier is the catalogue page
export function getIdentifierType(result) {
  const doiEntry = findDoiEntry(result);
  if (!doiEntry) return "";
  const authority = (doiEntry.authority || "").trim().toLowerCase();
  const codeSpace = (doiEntry["code-space"] || "").toLowerCase();
  if (authority === "datacite" || codeSpace.includes("doi.org")) return "DOI";
  return "";
}

// Translation status of a title language when the catalogue records no machine
// translation for it: written or reviewed by a person.
export const VERIFIED_TITLE_TRANSLATIONS = {
  en: { verified: true },
  fr: { verified: true },
};

// Carries over the picked record's "I have verified this translation" status for its title.
// A ticked box has no message, so the method is empty. Other sources (e.g.
// DataStream/Cohere, Hakai/Amazon) fill the same field from their own translation step.
// title_translation_method is {"en": method, "fr": method}: a non-empty method ->
// { verified: false, message: method }; empty, missing or unreadable -> { verified: true }
export function getTitleTranslations(result) {
  const methods = parseMaybeJson(result.title_translation_method, {}) || {};
  const status = (lang) => {
    const method =
      typeof methods[lang] === "string" ? methods[lang].trim() : "";
    return method
      ? { verified: false, message: method }
      : { ...VERIFIED_TITLE_TRANSLATIONS[lang] };
  };
  return { en: status("en"), fr: status("fr") };
}

// A collection in the catalogue: its resource type is "initiative"
export function isInitiative(result) {
  // Usually a plain string ("initiative"); a list or a JSON list text is accepted too
  const raw = result["resource-type"];
  const types = parseMaybeJson(raw, raw);
  return (Array.isArray(types) ? types : [types]).some(
    (type) => typeof type === "string" && type.trim().toLowerCase() === "initiative"
  );
}

// Fields of a related work filled from a catalogue search result.
// The user picks the relation type, except for collections.
//
// catalogue_locked lists the fields that came from the catalogue; the form shows them
// read-only until the user clears the pick. It is saved with the related work so the
// locks survive a reload, and the exports (ISO XML, DataCite, EML) ignore it.
export function resultToRelatedWork(result) {
  const titles = getTitles(result);
  const authority = getIdentifierType(result);
  const fields = {
    // New objects per pick, so related works never share the same object
    title: { ...titles, translations: getTitleTranslations(result) },
    code: getIdentifier(result),
    authority,
    // The identifier type is locked only when the catalogue declares it
    catalogue_locked: authority ? ["title", "code", "authority"] : ["title", "code"],
  };

  if (isInitiative(result)) {
    // DO NOT REMOVE: the national CKAN "Collections" facet (ckanext-cioos_theme
    // util/collections.py) lists this record as a member of the collection only when
    // the related work has initiative_type "collection" (written to the ISO XML as
    // DS_InitiativeTypeCode) and its title matches the collection's title exactly.
    // That is why the title and the "is part of" relation are locked.
    fields.title = {
      ...fields.title,
      // A collection with one title language gets it in both fields
      en: titles.en || titles.fr,
      fr: titles.fr || titles.en,
    };
    fields.initiative_type = "collection";
    fields.association_type = "IsPartOf";
    fields.association_type_iso = associationTypeToIso.IsPartOf;
    fields.catalogue_locked = [...fields.catalogue_locked, "association_type"];
  }
  return fields;
}

// Whether a field of a saved related work was filled from the catalogue (read-only)
export function isLockedField(relatedWork, field) {
  return Boolean(relatedWork?.catalogue_locked?.includes(field));
}

// Whether a related work came from a catalogue pick that hasn't been cleared
export function isCataloguePick(relatedWork) {
  return Boolean(relatedWork?.catalogue_locked?.length);
}

// A copy that is no longer tied to the pick: every field editable, no source, and no
// longer a collection member (the keys are removed, not emptied, because the ISO
// template writes DS_InitiativeTypeCode whenever initiative_type is present).
export function unlockRelatedWork(relatedWork) {
  const {
    catalogue_locked: locked,
    initiative_type: initiativeType,
    picked_from: pickedFrom,
    ...unlocked
  } = relatedWork;
  return unlocked;
}

// --- Responsible organizations -------------------------------------------------------

// Group names of the record's responsible organizations, e.g. "resorg_hakai-institute".
// Usually a list; accepts a text form like "['resorg_a', 'resorg_b']" too.
export function getResponsibleOrganizations(result) {
  const groups = result.org_groups;
  if (Array.isArray(groups)) return groups.filter(Boolean);
  if (typeof groups === "string") {
    return (groups.match(/[A-Za-z0-9_.-]+/g) || []).filter((g) =>
      g.includes("_")
    );
  }
  return [];
}

// Display name from the catalogue's list; otherwise the name tidied up
// ("resorg_belfast-area-watershed-group" -> "Belfast Area Watershed Group").
export function organizationLabel(groupName, labels) {
  if (labels && labels[groupName]) return labels[groupName];
  return groupName
    .replace(/^resorg_/, "")
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

const MAX_ORGANIZATIONS_SHOWN = 2;

// "A · B +2" for a result row
export function getOrganizationNames(result, labels) {
  const names = getResponsibleOrganizations(result).map((name) =>
    organizationLabel(name, labels)
  );
  const shown = names.slice(0, MAX_ORGANIZATIONS_SHOWN).join(" · ");
  const more = names.length - MAX_ORGANIZATIONS_SHOWN;
  return more > 0 ? `${shown} +${more}` : shown;
}

// Once-per-session list of every responsible-organization group's display name,
// { "resorg_hakai-institute": "Hakai Institute", ... }. Kept in this module (in memory
// for as long as the page is open) as a promise, so simultaneous callers share one
// request. rows=0 returns only facet counts, which the theme bug above doesn't touch.
let organizationLabels = null;

export function fetchOrganizationLabels({ fetchFn = fetch } = {}) {
  if (!organizationLabels) {
    const params = new URLSearchParams({
      rows: "0",
      "facet.field": '["groups"]',
      "facet.limit": "-1",
    });
    organizationLabels = fetchFn(`${SEARCH_ENDPOINT}?${params}`)
      .then((response) => {
        if (!response.ok) {
          throw new Error(`Organization list failed: HTTP ${response.status}`);
        }
        return response.json();
      })
      .then(({ result }) => {
        const items = result.search_facets?.groups?.items || [];
        return Object.fromEntries(
          items.map(({ name, display_name: displayName }) => [
            name,
            displayName,
          ])
        );
      })
      .catch((error) => {
        // Forget the failure so the next call retries
        organizationLabels = null;
        throw error;
      });
  }
  return organizationLabels;
}

// For tests: forget the cached list
export function resetOrganizationLabels() {
  organizationLabels = null;
}
