// Search the national CIOOS catalogue (CKAN) for records to use as related works.
// CKAN's package_search API allows cross-origin requests, so this runs in the browser.

import associationTypeToIso from "../associationTypeMapping";
import { parseDoi, toDoiUrl } from "./doi";

// National CIOOS catalogue (CKAN). Set VITE_CATALOGUE_URL to use another catalogue
// (e.g. a test one). Deployments don't set it, so the national catalogue is the default.
// Like every VITE_ variable, it is read when the app is built or the dev server starts.
const DEFAULT_CATALOGUE_URL = "https://catalogue.cioos.ca";
export const CATALOGUE_URL = (
  import.meta.env.VITE_CATALOGUE_URL || DEFAULT_CATALOGUE_URL
).replace(/\/+$/, "");
export const SEARCH_ENDPOINT = `${CATALOGUE_URL}/api/3/action/package_search`;

// A prefix wildcard on a 1-letter word matches far too much ("O*" matches every record).
const MIN_PREFIX_LENGTH = 2;

const SEARCH_ROWS = 10;

// The "extras_" prefix is required: without it CKAN silently drops these fields.
// "org_groups:groups" returns the responsible organizations under another name. Asking for
// plain "groups" makes the national catalogue answer HTTP 500: the CIOOS theme's
// after_dataset_search (ckanext-cioos_theme plugin.py) reads group["id"] on each group,
// but with fl the groups are plain names. Renaming the field skips that code. The proper
// fix belongs in the theme; this keeps working after it.
export const SEARCH_FIELDS =
  "name,title_translated,organization,extras_resource-type,extras_unique-resource-identifier-full,extras_title_translation_method,org_groups:groups";

// The user's text never contains Solr syntax: special characters (including ":", which
// would turn a word into a field name) are replaced with spaces.
function sanitizeQuery(text) {
  return (text || "")
    .replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Only record titles are searched, in English and French. The fields are named in the
// query itself because the CIOOS theme (ckanext-cioos_theme before_dataset_search)
// overwrites any qf parameter with its own field list (title, tags, description...).
// title_fr uses French analysis (accents, elisions).
const TITLE_FIELDS = ["title_en", "title_fr"];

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

function buildSearchParams(text) {
  return new URLSearchParams({
    q: buildSearchQuery(text),
    rows: String(SEARCH_ROWS),
    fl: SEARCH_FIELDS,
  });
}

// The catalogue's own search page, in the page language, searching the user's text
// (if any). For people who want to browse beyond the results shown here.
export function catalogueSearchPageUrl(text, language) {
  const lang = language === "fr" ? "fr" : "en";
  const query = (text || "").trim();
  return `${CATALOGUE_URL}/${lang}/dataset${
    query ? `?${new URLSearchParams({ q: query })}` : ""
  }`;
}

// The matching records (at most SEARCH_ROWS)
export async function searchCatalogue(text, { signal, fetchFn = fetch } = {}) {
  const response = await fetchFn(
    `${SEARCH_ENDPOINT}?${buildSearchParams(text)}`,
    { signal },
  );
  if (!response.ok) {
    throw new Error(`Catalogue search failed: HTTP ${response.status}`);
  }
  const { result } = await response.json();
  return result.results;
}

// Title in the page language, falling back to the other language.
// titles is { en, fr }, from a catalogue record or a related work.
export function titleIn(titles, language) {
  const other = language === "fr" ? "en" : "fr";
  return titles?.[language] || titles?.[other] || "";
}

function getTitles(result) {
  const titles = result.title_translated || {};
  return { en: titles.en || "", fr: titles.fr || "" };
}

export function getTitle(result, language) {
  return titleIn(getTitles(result), language) || result.name || "";
}

export function getCitationIdentifiers(result) {
  const identifiers = result["unique-resource-identifier-full"];
  return Array.isArray(identifiers) ? identifiers : [];
}

// The record's DOI (bare), from the first citation identifier that is one, or null
function findDoi(result) {
  return (
    getCitationIdentifiers(result)
      .map(({ code }) => parseDoi(code))
      .find(Boolean) || null
  );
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
function getTitleTranslations(result) {
  // The only field the catalogue returns as JSON text
  let methods = {};
  try {
    methods = JSON.parse(result.title_translation_method) || {};
  } catch (e) {
    // missing or unreadable: treated as verified
  }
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
  const type = result["resource-type"];
  return typeof type === "string" && type.trim().toLowerCase() === "initiative";
}

// Fields of a related work filled from a catalogue search result.
// The identifier is the record's DOI (type DOI), else its catalogue page (type left for
// the user). The user picks the relation type; for collections it starts as "is part of".
//
// catalogue_locked lists the fields that came from the catalogue; the form shows them
// read-only until the user clears the pick. It is saved with the related work so the
// locks survive a reload, and the exports (ISO XML, DataCite, EML) ignore it.
export function resultToRelatedWork(result) {
  const titles = getTitles(result);
  const doi = findDoi(result);
  const fields = {
    // New objects per pick, so related works never share the same object
    title: { ...titles, translations: getTitleTranslations(result) },
    code: doi ? toDoiUrl(doi) : `${CATALOGUE_URL}/dataset/${result.name}`,
    authority: doi ? "DOI" : "",
    catalogue_locked: doi ? ["title", "code", "authority"] : ["title", "code"],
  };

  if (isInitiative(result)) {
    // DO NOT REMOVE: the national CKAN "Collections" facet (ckanext-cioos_theme
    // util/collections.py) lists this record as a member of the collection only when
    // the related work has initiative_type "collection" (written to the ISO XML as
    // DS_InitiativeTypeCode) and its title matches the collection's title exactly.
    // That is why the title is locked. The relation is only a default: "is part of"
    // fits a dataset in a collection, but the user can change it.
    fields.title = {
      ...fields.title,
      // A collection with one title language gets it in both fields
      en: titles.en || titles.fr,
      fr: titles.fr || titles.en,
    };
    fields.initiative_type = "collection";
    fields.association_type = "IsPartOf";
    fields.association_type_iso = associationTypeToIso.IsPartOf;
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

// Group names of the record's responsible organizations, e.g. "resorg_hakai-institute"
function getResponsibleOrganizations(result) {
  return Array.isArray(result.org_groups)
    ? result.org_groups.filter(Boolean)
    : [];
}

// Display name from the catalogue's list; otherwise the name tidied up
// ("resorg_belfast-area-watershed-group" -> "Belfast Area Watershed Group").
function organizationLabel(groupName, labels) {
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
    organizationLabel(name, labels),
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
          ]),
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
