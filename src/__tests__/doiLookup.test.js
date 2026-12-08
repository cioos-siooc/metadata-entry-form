import { parseDoi } from "../utils/doi";
import { assignTitles, lookupDoi, SOURCES } from "../utils/doiLookup";
import { SEARCH_ENDPOINT } from "../utils/catalogueSearch";
import { recordWithDoi } from "../__testData__/catalogueSearchResponse";
import {
  dataciteAlternativeTitles,
  dataciteBilingual,
  dataciteUntagged,
} from "../__testData__/doiLookupResponses";

describe("parseDoi", () => {
  it("returns the bare, lower-cased DOI from any common way of writing it", () => {
    [
      "10.1029/2019JC015549",
      "https://doi.org/10.1029/2019JC015549",
      "http://dx.doi.org/10.1029/2019JC015549",
      "doi.org/10.1029/2019JC015549",
      "DOI: 10.1029/2019JC015549",
      "10.1029/2019JC015549.", // punctuation copied from a sentence
    ].forEach((text) => expect(parseDoi(text)).toBe("10.1029/2019jc015549"));
  });

  it("rejects text that isn't only a DOI", () => {
    [
      "Bedford Basin",
      "10.12/abc",
      "10.1234/",
      "https://example.com/10.1234/abc",
      "see 10.1234/abc",
      "",
    ].forEach((text) => expect(parseDoi(text)).toBeNull());
  });
});

describe("assignTitles", () => {
  it("uses each title's language tag, else the record's language, else English", () => {
    expect(
      assignTitles(
        [
          { title: "A", lang: "eng" },
          { title: "B", lang: "fr", type: "TranslatedTitle" },
        ],
        null,
      ),
    ).toEqual({ en: "A", fr: "B" });
    expect(assignTitles([{ title: "Titre" }], "fra")).toEqual({
      en: "",
      fr: "Titre",
    });
    expect(assignTitles([{ title: "Title" }], null)).toEqual({
      en: "Title",
      fr: "",
    });
  });

  it("prefers tagged alternative titles over an untagged main title", () => {
    const titles = dataciteAlternativeTitles.data.attributes.titles.map(
      ({ title, lang, titleType }) => ({ title, lang, type: titleType }),
    );

    expect(assignTitles(titles, null)).toEqual({
      en: "Polar Esperiosis",
      fr: "Espériose polaire",
    });
  });
});

describe("lookupDoi", () => {
  const response = (status, body) => ({
    ok: status < 300,
    status,
    json: () => Promise.resolve(body),
  });
  // The catalogue answers with these records; DataCite with this body, or 404
  const fakeFetch = (catalogue, datacite) =>
    vi.fn((url) =>
      Promise.resolve(
        url.startsWith(SEARCH_ENDPOINT)
          ? response(200, { result: { results: catalogue } })
          : response(datacite ? 200 : 404, datacite),
      ),
    );

  it("returns the catalogue record without asking DataCite", async () => {
    const fetchFn = fakeFetch([recordWithDoi]);

    const hit = await lookupDoi(
      "10.34943/a6b1963d-034d-4ea3-9615-8063920b743c",
      { fetchFn },
    );

    expect(hit).toEqual({ source: SOURCES.catalogue, record: recordWithDoi });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("locks a DataCite title only when it comes in both languages; the DOI is always locked", async () => {
    const bilingual = await lookupDoi("10.21966/m93t-4181", {
      fetchFn: fakeFetch([], dataciteBilingual),
    });
    const untagged = await lookupDoi("10.5281/zenodo.23768743", {
      fetchFn: fakeFetch([], dataciteUntagged),
    });

    expect(bilingual.relatedWork.catalogue_locked).toEqual([
      "title",
      "code",
      "authority",
    ]);
    expect(untagged.relatedWork).toEqual({
      title: {
        en: "Annonaceae Juss., Gen. Pl. 1789: 283 (Jussieu 1789",
        fr: "",
      },
      code: "https://doi.org/10.5281/zenodo.23768743",
      authority: "DOI",
      picked_from: SOURCES.datacite,
      catalogue_locked: ["code", "authority"],
    });
  });

  it("returns null when neither source has the DOI, and fails on other DataCite errors", async () => {
    expect(
      await lookupDoi("10.9999/none", { fetchFn: fakeFetch([]) }),
    ).toBeNull();

    const failing = vi.fn((url) =>
      Promise.resolve(
        url.startsWith(SEARCH_ENDPOINT)
          ? response(200, { result: { results: [] } })
          : response(503, {}),
      ),
    );
    await expect(
      lookupDoi("10.9999/none", { fetchFn: failing }),
    ).rejects.toThrow("503");
  });
});
