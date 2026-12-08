// Recorded 2026-12-03 from the DataCite REST API, trimmed to the fields
// the DOI lookup reads.

// https://api.datacite.org/dois/10.5281/zenodo.23768743 - untagged title, no language
export const dataciteUntagged = {
  data: {
    id: "10.5281/zenodo.23768743",
    type: "dois",
    attributes: {
      doi: "10.5281/zenodo.23768743",
      titles: [{ title: "Annonaceae Juss., Gen. Pl. 1789: 283 (Jussieu 1789" }],
      language: null,
      publisher: "Zenodo",
    },
  },
};

// https://api.datacite.org/dois/10.21966/m93t-4181 - English title + French TranslatedTitle
export const dataciteBilingual = {
  data: {
    id: "10.21966/m93t-4181",
    type: "dois",
    attributes: {
      doi: "10.21966/m93t-4181",
      titles: [
        {
          lang: "en",
          title:
            "Spatial extent of surface canopy kelp derived from fixed-wing surveys (2024), North Coast, British Columbia, Canada",
        },
        {
          titleType: "TranslatedTitle",
          lang: "fr",
          title:
            "Etendue spatiale du varech de surface du couvert végétal dérivée de relevés à voilure fixe (2024), côte nord, Colombie-Britannique, Canada (copie)",
        },
      ],
      language: null,
      publisher: "Hakai Institute",
    },
  },
};

// https://api.datacite.org/dois/10.5281/zenodo.24633201 - untagged Greek main title,
// English and French only as AlternativeTitle with 3-letter language codes
export const dataciteAlternativeTitles = {
  data: {
    id: "10.5281/zenodo.24633201",
    type: "dois",
    attributes: {
      doi: "10.5281/zenodo.24633201",
      titles: [
        { title: "Πολική Εσπερήωση" },
        {
          titleType: "AlternativeTitle",
          lang: "eng",
          title: "Polar Esperiosis",
        },
        {
          titleType: "AlternativeTitle",
          lang: "fra",
          title: "Espériose polaire",
        },
      ],
      language: null,
      publisher: "Zenodo",
    },
  },
};
