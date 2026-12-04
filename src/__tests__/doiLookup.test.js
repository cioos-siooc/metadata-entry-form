import {
  assignTitles,
  DATACITE_API_URL,
  lookupDoi,
  parseDoi,
  SOURCES,
  toFormLanguage,
} from "../utils/doiLookup";
import { SEARCH_ENDPOINT } from "../utils/catalogueSearch";
import { recordWithDoi } from "../__testData__/catalogueSearchResponse";
import {
  dataciteAlternativeTitles,
  dataciteBilingual,
  dataciteUntagged,
} from "../__testData__/doiLookupResponses";

describe("parseDoi", () => {
  it("recognizes every common way of writing a DOI and returns it bare, lower-cased", () => {
    [
      "10.1029/2019JC015549",
      "https://doi.org/10.1029/2019JC015549",
      "http://doi.org/10.1029/2019JC015549",
      "http://dx.doi.org/10.1029/2019JC015549",
      "https://dx.doi.org/10.1029/2019JC015549",
      "doi.org/10.1029/2019JC015549",
      "doi:10.1029/2019JC015549",
      "DOI: 10.1029/2019JC015549",
      "  10.1029/2019jc015549  ",
    ].forEach((text) => {
      expect(parseDoi(text)).toBe("10.1029/2019jc015549");
    });
  });

  it("drops punctuation copied from the end of a sentence", () => {
    expect(parseDoi("10.5281/zenodo.23768743.")).toBe("10.5281/zenodo.23768743");
    expect(parseDoi("doi:10.5281/zenodo.23768743);")).toBe("10.5281/zenodo.23768743");
  });

  it("rejects text that isn't a DOI", () => {
    [
      "Bedford Basin",
      "10.12/abc", // registrant code too short
      "10.1234/", // nothing after the slash
      "https://example.com/10.1234/abc", // a DOI inside another site's link
      "see 10.1234/abc", // words around it: a title search, not a DOI
      "",
      undefined,
    ].forEach((text) => {
      expect(parseDoi(text)).toBeNull();
    });
  });
});

describe("DATACITE_API_URL", () => {
  const original = process.env.REACT_APP_DATACITE_API_URL;
  afterEach(() => {
    if (original === undefined) delete process.env.REACT_APP_DATACITE_API_URL;
    else process.env.REACT_APP_DATACITE_API_URL = original;
  });

  // The URL is read once when the module loads, so load a fresh copy per case
  const loadUrl = () => {
    let url;
    jest.isolateModules(() => {
      // eslint-disable-next-line global-require
      url = require("../utils/doiLookup").DATACITE_API_URL;
    });
    return url;
  };

  it("defaults to the DataCite API when REACT_APP_DATACITE_API_URL is not set", () => {
    delete process.env.REACT_APP_DATACITE_API_URL;
    expect(loadUrl()).toBe("https://api.datacite.org");
  });

  it("uses REACT_APP_DATACITE_API_URL when set, without a trailing slash", () => {
    process.env.REACT_APP_DATACITE_API_URL = "https://api.test.datacite.org/";
    expect(loadUrl()).toBe("https://api.test.datacite.org");
  });
});

describe("toFormLanguage", () => {
  it("maps 2- and 3-letter and regional tags to the form's languages", () => {
    expect(toFormLanguage("en")).toBe("en");
    expect(toFormLanguage("eng")).toBe("en");
    expect(toFormLanguage("en-CA")).toBe("en");
    expect(toFormLanguage("fr")).toBe("fr");
    expect(toFormLanguage("fra")).toBe("fr");
    expect(toFormLanguage("fre")).toBe("fr");
    expect(toFormLanguage("fr_CA")).toBe("fr");
    expect(toFormLanguage("de")).toBe("");
    expect(toFormLanguage(null)).toBe("");
  });
});

describe("assignTitles", () => {
  it("puts each title in the field of its own language tag", () => {
    expect(
      assignTitles(
        [
          { title: "English", lang: "en" },
          { title: "Français", lang: "fr", type: "TranslatedTitle" },
        ],
        null
      )
    ).toEqual({ en: "English", fr: "Français" });
  });

  it("puts an untagged title in the record's language, else English", () => {
    const untagged = [{ title: "Titre" }];
    expect(assignTitles(untagged, "fr")).toEqual({ en: "", fr: "Titre" });
    expect(assignTitles(untagged, "fra")).toEqual({ en: "", fr: "Titre" });
    expect(assignTitles(untagged, null)).toEqual({ en: "Titre", fr: "" });
    // A record language the form doesn't have falls back to English
    expect(assignTitles(untagged, "de")).toEqual({ en: "Titre", fr: "" });
  });

  it("prefers tagged alternative titles over an untagged main title in another script", () => {
    const { titles } = dataciteAlternativeTitles.data.attributes;
    const tagged = titles.map(({ title, lang, titleType }) => ({
      title,
      lang,
      type: titleType,
    }));
    expect(assignTitles(tagged, null)).toEqual({
      en: "Polar Esperiosis",
      fr: "Espériose polaire",
    });
  });

  it("ignores subtitles and other title types", () => {
    expect(
      assignTitles(
        [
          { title: "Main", lang: "en" },
          { title: "Sub", lang: "fr", type: "Subtitle" },
        ],
        null
      )
    ).toEqual({ en: "Main", fr: "" });
  });
});

describe("lookupDoi", () => {
  const response = (status, body) => ({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });
  const catalogueAnswer = (results) =>
    response(200, { success: true, result: { count: results.length, results } });

  // Answers by URL: the catalogue and DataCite each get their own response
  const fakeFetch = ({ catalogue = [], datacite }) =>
    jest.fn((url) => {
      if (url.startsWith(SEARCH_ENDPOINT)) return Promise.resolve(catalogueAnswer(catalogue));
      if (url.startsWith(`${DATACITE_API_URL}/`)) {
        return Promise.resolve(datacite ? response(200, datacite) : response(404, {}));
      }
      throw new Error(`unexpected URL ${url}`);
    });

  const catalogueDoi = "10.34943/a6b1963d-034d-4ea3-9615-8063920b743c";

  it("returns the catalogue record and asks no one else when the catalogue has the DOI", async () => {
    const fetchFn = fakeFetch({ catalogue: [recordWithDoi] });

    const hit = await lookupDoi(catalogueDoi, { fetchFn });

    expect(hit).toEqual({ source: SOURCES.catalogue, record: recordWithDoi });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const url = new URL(fetchFn.mock.calls[0][0]);
    expect(url.searchParams.get("q")).toBe(
      `extras_unique-resource-identifier-full:"${catalogueDoi}"`
    );
  });

  it("ignores a catalogue hit whose DOI is a different one", async () => {
    const fetchFn = fakeFetch({ catalogue: [recordWithDoi], datacite: dataciteUntagged });

    const hit = await lookupDoi("10.34943/a6b1963d", { fetchFn });

    expect(hit.source).toBe(SOURCES.datacite);
  });

  it("asks DataCite when the catalogue doesn't have the DOI", async () => {
    const fetchFn = fakeFetch({ datacite: dataciteUntagged });

    const hit = await lookupDoi("10.5281/zenodo.23768743", { fetchFn });

    expect(fetchFn.mock.calls[1][0]).toBe(
      `${DATACITE_API_URL}/dois/10.5281/zenodo.23768743`
    );
    expect(hit).toEqual({
      source: SOURCES.datacite,
      relatedWork: {
        title: { en: "Annonaceae Juss., Gen. Pl. 1789: 283 (Jussieu 1789", fr: "" },
        code: "https://doi.org/10.5281/zenodo.23768743",
        authority: "DOI",
        picked_from: SOURCES.datacite,
        // One title language: the title stays editable so the other can be filled
        catalogue_locked: ["code", "authority"],
      },
    });
  });

  it("puts an untagged DataCite title in the record's language when DataCite states one", async () => {
    const french = {
      data: {
        ...dataciteUntagged.data,
        attributes: { ...dataciteUntagged.data.attributes, language: "fr" },
      },
    };
    const fetchFn = fakeFetch({ datacite: french });

    const { relatedWork } = await lookupDoi("10.5281/zenodo.23768743", { fetchFn });

    expect(relatedWork.title).toEqual({
      en: "",
      fr: "Annonaceae Juss., Gen. Pl. 1789: 283 (Jussieu 1789",
    });
    expect(relatedWork.catalogue_locked).toEqual(["code", "authority"]);
  });

  it("locks a DataCite title that comes in both languages, marked as provided by the source", async () => {
    const fetchFn = fakeFetch({ datacite: dataciteBilingual });

    const { relatedWork } = await lookupDoi("10.21966/m93t-4181", { fetchFn });

    expect(relatedWork.title.en).toMatch(/^Spatial extent of surface canopy kelp/);
    expect(relatedWork.title.fr).toMatch(/^Etendue spatiale du varech/);
    expect(relatedWork.title.translations).toEqual({
      en: { verified: true },
      fr: { verified: true },
    });
    expect(relatedWork.catalogue_locked).toEqual(["title", "code", "authority"]);
  });

  it("returns null when neither the catalogue nor DataCite knows the DOI", async () => {
    const fetchFn = fakeFetch({});

    expect(await lookupDoi("10.9999/does-not-exist", { fetchFn })).toBeNull();
    // Only the catalogue and DataCite are asked (no Crossref)
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("fails when DataCite has an error other than 404", async () => {
    const fetchFn = jest.fn((url) =>
      Promise.resolve(
        url.startsWith(SEARCH_ENDPOINT) ? catalogueAnswer([]) : response(503, {})
      )
    );

    await expect(lookupDoi("10.5281/zenodo.1", { fetchFn })).rejects.toThrow("503");
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("passes the abort signal to every request", async () => {
    const fetchFn = fakeFetch({});
    const { signal } = new AbortController();

    await lookupDoi("10.1029/2019jc015549", { fetchFn, signal });

    expect(fetchFn).toHaveBeenCalledTimes(2);

    fetchFn.mock.calls.forEach(([, options]) => expect(options.signal).toBe(signal));
  });
});
