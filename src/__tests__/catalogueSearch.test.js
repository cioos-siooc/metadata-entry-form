import {
  buildSearchParams,
  buildSearchQuery,
  CATALOGUE_URL,
  getTitle,
  resultToRelatedWork,
  sanitizeQuery,
  searchCatalogue,
  SEARCH_FIELDS,
  TITLE_FIELDS,
} from "../utils/catalogueSearch";
import {
  recordWithDoi,
  recordWithoutIdentifier,
  searchResponse,
} from "../__testData__/catalogueSearchResponse";

// Both title fields, each requiring the given words
const inTitles = (required) =>
  `title_en:(${required}) OR title_fr:(${required})`;

describe("buildSearchParams", () => {
  it("searches titles only, 10 rows and only the fields we use", () => {
    const params = buildSearchParams("Endeavour South CTD");
    expect(params.get("q")).toBe(inTitles("+Endeavour +South +(CTD OR ctd*)"));
    // Fields are named in q; the catalogue overwrites qf, and defType isn't needed
    expect(params.has("qf")).toBe(false);
    expect(params.has("defType")).toBe(false);
    expect(params.get("rows")).toBe("10");
    expect(params.get("fl")).toBe(SEARCH_FIELDS);
    expect(SEARCH_FIELDS).toBe(
      "name,title_translated,organization,extras_resource-type,extras_unique-resource-identifier-full"
    );
  });
});

describe("buildSearchQuery", () => {
  it("searches the English and French titles only", () => {
    expect(TITLE_FIELDS).toEqual(["title_en", "title_fr"]);
    expect(buildSearchQuery("Halifax")).toBe(inTitles("+(Halifax OR halifax*)"));
  });

  it("requires every word and sends the last one as 'exact word OR prefix'", () => {
    // "Endeavour Sout" alone returns 0 results; "sout*" matches "South" while the
    // exact word keeps the results ranked (a prefix match alone isn't scored)
    expect(buildSearchQuery("Endeavour Sout")).toBe(
      inTitles("+Endeavour +(Sout OR sout*)")
    );
    expect(buildSearchQuery("Endeavour: Sout")).toBe(
      inTitles("+Endeavour +(Sout OR sout*)")
    );
  });

  it("lower-cases the prefix and removes its accents, as the catalogue stores words", () => {
    // "Québe*" misses most records, "quebe*" finds them
    expect(buildSearchQuery("Québe")).toBe(inTitles("+(Québe OR quebe*)"));
    expect(buildSearchQuery("TEMPÉR")).toBe(inTitles("+(TEMPÉR OR temper*)"));
  });

  it("only adds the prefix wildcard to words of 3+ letters", () => {
    // "O*" would match almost every record
    expect(buildSearchQuery("O")).toBe(inTitles("+O"));
    expect(buildSearchQuery("CTD ab")).toBe(inTitles("+CTD +ab"));
    expect(buildSearchQuery("CTD abc")).toBe(inTitles("+CTD +(abc OR abc*)"));
  });

  it("lower-cases AND/OR/NOT so they are searched as words, not operators", () => {
    expect(buildSearchQuery("Fisheries AND Oceans")).toBe(
      inTitles("+Fisheries +and +(Oceans OR oceans*)")
    );
    expect(buildSearchQuery("NOT temperature")).toBe(
      inTitles("+not +(temperature OR temperature*)")
    );
  });

  it("returns an empty query for blank or symbol-only input", () => {
    expect(buildSearchQuery("   ")).toBe("");
    expect(buildSearchQuery(":()")).toBe("");
  });
});

describe("CATALOGUE_URL", () => {
  it("defaults to the national catalogue", () => {
    expect(CATALOGUE_URL).toBe("https://catalogue.cioos.ca");
  });
});

describe("sanitizeQuery", () => {
  it("replaces Solr special characters with spaces (a colon would make a word a field name)", () => {
    expect(sanitizeQuery("a:b")).toBe("a b");
    expect(sanitizeQuery('CTD (2024) "Endeavour" -x +y')).toBe(
      "CTD 2024 Endeavour x y"
    );
    expect(sanitizeQuery("  many   spaces ")).toBe("many spaces");
  });

  it("keeps apostrophes and accents", () => {
    expect(sanitizeQuery("O'Brien déployé")).toBe("O'Brien déployé");
  });

  it("handles empty input", () => {
    expect(sanitizeQuery("")).toBe("");
    expect(sanitizeQuery(undefined)).toBe("");
  });
});

describe("searchCatalogue", () => {
  it("calls the national catalogue and returns the count and results", async () => {
    const fetchFn = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(searchResponse),
    });

    const { count, results } = await searchCatalogue("Endeavour: South", {
      fetchFn,
    });

    const url = new URL(fetchFn.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe(
      "https://catalogue.cioos.ca/api/3/action/package_search"
    );
    expect(url.searchParams.get("q")).toBe(inTitles("+Endeavour +(South OR south*)"));
    expect(count).toBe(104);
    expect(results).toHaveLength(2);
  });

  it("passes the abort signal to fetch", async () => {
    const fetchFn = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(searchResponse),
    });
    const controller = new AbortController();

    await searchCatalogue("x", { fetchFn, signal: controller.signal });

    expect(fetchFn.mock.calls[0][1].signal).toBe(controller.signal);
  });

  it("throws when the catalogue answers with an error status", async () => {
    const fetchFn = jest.fn().mockResolvedValue({ ok: false, status: 500 });
    await expect(searchCatalogue("x", { fetchFn })).rejects.toThrow("500");
  });
});

describe("resultToRelatedWork", () => {
  it("uses the DOI and copies both title languages", () => {
    expect(resultToRelatedWork(recordWithDoi)).toEqual({
      title: {
        en: "Endeavour South Current Meter Deployed 2019-05-12",
        fr: "Endeavour South Courantometre déployé 2019-05-12",
      },
      code: "https://doi.org/10.34943/a6b1963d-034d-4ea3-9615-8063920b743c",
    });
  });

  it("falls back to the national catalogue page when there is no citation identifier", () => {
    expect(resultToRelatedWork(recordWithoutIdentifier).code).toBe(
      "https://catalogue.cioos.ca/dataset/ca-cioos_e3f2aa8d-f79e-469b-a1d9-de8dd969d4e7"
    );
  });

  it("turns a bare DOI code into a doi.org URL", () => {
    const record = {
      ...recordWithDoi,
      "unique-resource-identifier-full": [{ code: "10.34943/abc-123" }],
    };
    expect(resultToRelatedWork(record).code).toBe(
      "https://doi.org/10.34943/abc-123"
    );
  });

  it("reads identifiers and titles given as JSON strings", () => {
    const record = {
      name: "x",
      title_translated: JSON.stringify({ en: "English", fr: "Français" }),
      "unique-resource-identifier-full": JSON.stringify([
        { code: "https://doi.org/10.1234/z" },
      ]),
    };
    expect(resultToRelatedWork(record)).toEqual({
      title: { en: "English", fr: "Français" },
      code: "https://doi.org/10.1234/z",
    });
  });

  it("ignores non-DOI citation identifiers", () => {
    const record = {
      ...recordWithoutIdentifier,
      "unique-resource-identifier-full": [{ code: "https://example.com/page" }],
    };
    expect(resultToRelatedWork(record).code).toBe(
      "https://catalogue.cioos.ca/dataset/ca-cioos_e3f2aa8d-f79e-469b-a1d9-de8dd969d4e7"
    );
  });
});

describe("getTitle", () => {
  it("returns the title in the page language, falling back to the other one", () => {
    expect(getTitle(recordWithDoi, "fr")).toBe(
      "Endeavour South Courantometre déployé 2019-05-12"
    );
    expect(
      getTitle({ ...recordWithDoi, title_translated: { fr: "Seulement" } }, "en")
    ).toBe("Seulement");
  });
});
