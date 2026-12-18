// Recognizing DOIs, shared by the catalogue search, the DOI lookup and the manual form.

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
