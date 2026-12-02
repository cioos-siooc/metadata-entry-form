// Recorded from https://catalogue.cioos.ca/api/3/action/package_search on 2026-11-30
// with fl=name,title_translated,organization,extras_resource-type,extras_unique-resource-identifier-full
// (trimmed to two results); title_translation_method added 2026-12-02 with the real values.

// A record with a DOI in its citation identifier
export const recordWithDoi = {
  name: "44d5e47a-e803-40be-a082-8ed7c572386e",
  organization: "cioos-pacific",
  title_translated: {
    en: "Endeavour South Current Meter Deployed 2019-05-12",
    fr: "Endeavour South Courantometre déployé 2019-05-12",
  },
  "resource-type": "dataset",
  "unique-resource-identifier-full": [
    {
      authority: "DataCite",
      code: "https://doi.org/10.34943/a6b1963d-034d-4ea3-9615-8063920b743c",
      "code-space": "doi.org",
      version: "",
    },
  ],
  title: "Endeavour South Courantometre déployé 2019-05-12",
  // Neither title language was machine-translated
  title_translation_method: '{"en": "", "fr": ""}',
};

// A record without any citation identifier
export const recordWithoutIdentifier = {
  name: "ca-cioos_e3f2aa8d-f79e-469b-a1d9-de8dd969d4e7",
  organization: "cioos-atlantic",
  title_translated: {
    en: "Ocean Tracking Network - Acoustic Receiver Temperature Logs",
    fr: "Ocean Tracking Network - Enregistrements de température des récepteurs acoustiques",
  },
  "resource-type": "dataset",
  title:
    "Ocean Tracking Network - Enregistrements de température des récepteurs acoustiques",
  title_translation_method: '{"en": "", "fr": ""}',
};

// A DataStream record whose titles were machine-translated (real value for "BAWG")
export const COHERE_METHOD =
  "Traduit de l'anglais par le modèle [Cohere](https://cohere.com) command-a-03-2025, avec les instructions et le glossaire de traduction de [cioos-commons](https://github.com/cioos-siooc/cioos-commons)";
export const recordMachineTranslated = {
  name: "10-25976-58k1-hy96",
  organization: "datastream",
  title_translated: { en: "BAWG", fr: "BAWG" },
  "resource-type": "dataset",
  "unique-resource-identifier-full": [{ code: "https://doi.org/10.25976/58k1-hy96" }],
  title_translation_method: JSON.stringify({ en: COHERE_METHOD, fr: COHERE_METHOD }),
};

export const searchResponse = {
  help: "https://catalogue.cioos.ca/api/3/action/help_show?name=package_search",
  success: true,
  result: {
    count: 104,
    results: [recordWithDoi, recordWithoutIdentifier],
  },
};
