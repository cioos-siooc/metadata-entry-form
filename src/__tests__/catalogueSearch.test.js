import {
  buildSearchParams,
  buildSearchQuery,
  CATALOGUE_URL,
  catalogueSearchPageUrl,
  fetchOrganizationLabels,
  getOrganizationNames,
  getResponsibleOrganizations,
  organizationLabel,
  resetOrganizationLabels,
  getTitle,
  isCataloguePick,
  isInitiative,
  isLockedField,
  resultToRelatedWork,
  unlockRelatedWork,
  sanitizeQuery,
  searchCatalogue,
  SEARCH_FIELDS,
  TITLE_FIELDS,
  VERIFIED_TITLE_TRANSLATIONS,
} from "../utils/catalogueSearch";
import {
  COHERE_METHOD,
  groupsFacetResponse,
  recordInitiative,
  recordMachineTranslated,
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
      "name,title_translated,organization,extras_resource-type,extras_unique-resource-identifier-full,extras_title_translation_method,org_groups:groups"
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
  const original = process.env.REACT_APP_CATALOGUE_URL;
  afterEach(() => {
    if (original === undefined) delete process.env.REACT_APP_CATALOGUE_URL;
    else process.env.REACT_APP_CATALOGUE_URL = original;
  });

  // The URL is read once when the module loads, so load a fresh copy per case
  const loadUrl = () => {
    let url;
    jest.isolateModules(() => {
      // eslint-disable-next-line global-require
      url = require("../utils/catalogueSearch").CATALOGUE_URL;
    });
    return url;
  };

  it("defaults to the national catalogue when REACT_APP_CATALOGUE_URL is not set", () => {
    delete process.env.REACT_APP_CATALOGUE_URL;
    expect(loadUrl()).toBe("https://catalogue.cioos.ca");
  });

  it("uses REACT_APP_CATALOGUE_URL when set, without a trailing slash", () => {
    process.env.REACT_APP_CATALOGUE_URL = "https://catalogue.example.org/";
    expect(loadUrl()).toBe("https://catalogue.example.org");
  });
});

describe("catalogueSearchPageUrl", () => {
  it("opens the catalogue's search in the page language with the typed text", () => {
    expect(catalogueSearchPageUrl("Bedford Basin", "en")).toBe(
      `${CATALOGUE_URL}/en/dataset?q=Bedford+Basin`
    );
    expect(catalogueSearchPageUrl("bassin de Bedford", "fr")).toBe(
      `${CATALOGUE_URL}/fr/dataset?q=bassin+de+Bedford`
    );
  });

  it("opens the plain dataset list when nothing is typed", () => {
    expect(catalogueSearchPageUrl("  ", "en")).toBe(`${CATALOGUE_URL}/en/dataset`);
    expect(catalogueSearchPageUrl(undefined, "fr")).toBe(`${CATALOGUE_URL}/fr/dataset`);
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
  it("uses the DOI, sets the DOI type and copies both title languages", () => {
    expect(resultToRelatedWork(recordWithDoi)).toEqual({
      title: {
        en: "Endeavour South Current Meter Deployed 2019-05-12",
        fr: "Endeavour South Courantometre déployé 2019-05-12",
        translations: VERIFIED_TITLE_TRANSLATIONS,
      },
      code: "https://doi.org/10.34943/a6b1963d-034d-4ea3-9615-8063920b743c",
      authority: "DOI",
      catalogue_locked: ["title", "code", "authority"],
    });
  });

  it("marks titles verified when the catalogue records no translation method", () => {
    // Without a translations entry, BilingualTextInput adds "translated using the Amazon
    // translate service", which would also be written into the ISO XML
    const { title } = resultToRelatedWork(recordWithDoi);
    expect(title.translations).toEqual({
      en: { verified: true },
      fr: { verified: true },
    });
    expect(JSON.stringify(title.translations)).not.toContain("Amazon");
  });

  it("carries over the catalogue's machine-translation method as unverified", () => {
    const { title } = resultToRelatedWork(recordMachineTranslated);
    expect(title.translations).toEqual({
      en: { verified: false, message: COHERE_METHOD },
      fr: { verified: false, message: COHERE_METHOD },
    });
  });

  it("handles a method for one language only", () => {
    const record = {
      ...recordWithDoi,
      title_translation_method: { en: "", fr: "Machine-translated" },
    };
    expect(resultToRelatedWork(record).title.translations).toEqual({
      en: { verified: true },
      fr: { verified: false, message: "Machine-translated" },
    });
  });

  it("treats a missing or unreadable translation method as verified", () => {
    const missing = { ...recordWithDoi };
    delete missing.title_translation_method;
    const unreadable = { ...recordWithDoi, title_translation_method: "{not json" };
    [missing, unreadable].forEach((record) => {
      expect(resultToRelatedWork(record).title.translations).toEqual(
        VERIFIED_TITLE_TRANSLATIONS
      );
    });
  });

  it("gives each pick its own translations object", () => {
    const first = resultToRelatedWork(recordWithDoi).title.translations;
    const second = resultToRelatedWork(recordWithDoi).title.translations;
    expect(first).not.toBe(second);
    expect(first.en).not.toBe(VERIFIED_TITLE_TRANSLATIONS.en);
  });

  it("falls back to the national catalogue page, type left for the user, when there is no citation identifier", () => {
    const { code, authority } = resultToRelatedWork(recordWithoutIdentifier);
    expect(code).toBe(
      "https://catalogue.cioos.ca/dataset/ca-cioos_e3f2aa8d-f79e-469b-a1d9-de8dd969d4e7"
    );
    expect(authority).toBe("");
  });

  it("treats a completely empty citation identifier like none (catalogue page, blank type)", () => {
    // 2 SLGO records have an entry whose authority, code, code-space and version are all ""
    const record = {
      ...recordWithoutIdentifier,
      "unique-resource-identifier-full": [
        { authority: "", code: "", "code-space": "", version: "" },
      ],
    };
    const { code, authority } = resultToRelatedWork(record);
    expect(code).toBe(
      "https://catalogue.cioos.ca/dataset/ca-cioos_e3f2aa8d-f79e-469b-a1d9-de8dd969d4e7"
    );
    expect(authority).toBe("");
  });

  describe("identifier type is set only when the catalogue declares it", () => {
    const withIdentifier = (entry) => ({
      ...recordWithDoi,
      "unique-resource-identifier-full": [entry],
    });

    it("authority DataCite -> DOI", () => {
      const record = withIdentifier({
        authority: "DataCite",
        code: "https://doi.org/10.34943/x",
      });
      expect(resultToRelatedWork(record).authority).toBe("DOI");
    });

    it("code-space doi.org (no authority) -> DOI", () => {
      const record = withIdentifier({
        "code-space": "https://doi.org",
        code: "https://doi.org/10.34943/x",
      });
      expect(resultToRelatedWork(record).authority).toBe("DOI");
    });

    it("authority and code-space empty -> left blank for the user, even if the code looks like a DOI", () => {
      // e.g. DataStream records: only the code is harvested
      const record = withIdentifier({
        authority: "",
        "code-space": "",
        code: "https://doi.org/10.25976/abc",
      });
      const { code, authority } = resultToRelatedWork(record);
      expect(code).toBe("https://doi.org/10.25976/abc");
      expect(authority).toBe("");
    });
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
    const { title, code } = resultToRelatedWork(record);
    expect([title.en, title.fr]).toEqual(["English", "Français"]);
    expect(code).toBe("https://doi.org/10.1234/z");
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

describe("responsible organizations", () => {
  it("are requested as org_groups:groups (plain 'groups' makes the catalogue fail)", () => {
    expect(buildSearchParams("x").get("fl")).toContain("org_groups:groups");
    expect(buildSearchParams("x").get("fl").split(",")).not.toContain("groups");
  });

  it("reads the group names from a list or from text", () => {
    expect(getResponsibleOrganizations(recordWithDoi)).toEqual([
      "resorg_ocean-networks-canada-society",
    ]);
    expect(
      getResponsibleOrganizations({ org_groups: "['resorg_a', 'resorg_b']" })
    ).toEqual(["resorg_a", "resorg_b"]);
    expect(getResponsibleOrganizations({})).toEqual([]);
  });

  it("labels a group from the catalogue list, else from a tidied name", () => {
    const labels = { "resorg_hakai-institute": "Hakai Institute" };
    expect(organizationLabel("resorg_hakai-institute", labels)).toBe("Hakai Institute");
    expect(organizationLabel("resorg_belfast-area-watershed-group", labels)).toBe(
      "Belfast Area Watershed Group"
    );
    expect(organizationLabel("resorg_belfast-area-watershed-group", undefined)).toBe(
      "Belfast Area Watershed Group"
    );
  });

  it("shows at most two organizations, then +N", () => {
    const labels = {};
    const record = { org_groups: ["resorg_a", "resorg_b", "resorg_c", "resorg_d"] };
    expect(getOrganizationNames(record, labels)).toBe("A · B +2");
    expect(getOrganizationNames(recordWithDoi, {})).toBe(
      "Ocean Networks Canada Society"
    );
    expect(getOrganizationNames({}, labels)).toBe("");
  });
});


describe("fetchOrganizationLabels", () => {
  beforeEach(() => resetOrganizationLabels());

  const okFetch = () =>
    jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(groupsFacetResponse),
    });

  it("asks the catalogue for every group's display name, without records", async () => {
    const fetchFn = okFetch();
    const labels = await fetchOrganizationLabels({ fetchFn });

    const url = new URL(fetchFn.mock.calls[0][0]);
    expect(url.searchParams.get("rows")).toBe("0");
    expect(url.searchParams.get("facet.field")).toBe('["groups"]');
    expect(url.searchParams.get("facet.limit")).toBe("-1");
    expect(labels["resorg_ocean-networks-canada-society"]).toBe(
      "Ocean Networks Canada Society"
    );
  });

  it("is fetched once per session and shared by later calls", async () => {
    const fetchFn = okFetch();
    const [first, second] = await Promise.all([
      fetchOrganizationLabels({ fetchFn }),
      fetchOrganizationLabels({ fetchFn }),
    ]);
    await fetchOrganizationLabels({ fetchFn });

    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(first).toBe(second);
  });

  it("forgets a failed request so the next call retries", async () => {
    const failing = jest.fn().mockResolvedValue({ ok: false, status: 500 });
    await expect(fetchOrganizationLabels({ fetchFn: failing })).rejects.toThrow("500");

    const fetchFn = okFetch();
    await fetchOrganizationLabels({ fetchFn });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});

describe("locks on catalogue picks", () => {
  it("locks title, identifier and the declared identifier type", () => {
    const work = resultToRelatedWork(recordWithDoi);
    expect(work.catalogue_locked).toEqual(["title", "code", "authority"]);
    expect(isLockedField(work, "authority")).toBe(true);
    expect(isLockedField(work, "association_type")).toBe(false);
  });

  it("leaves an undeclared identifier type editable", () => {
    const work = resultToRelatedWork(recordWithoutIdentifier);
    expect(work.catalogue_locked).toEqual(["title", "code"]);
    expect(isLockedField(work, "title")).toBe(true);
    expect(isLockedField(work, "authority")).toBe(false);
  });

  it("treats related works without catalogue_locked (manual or saved before) as unlocked", () => {
    const manual = { title: { en: "a", fr: "b" }, code: "x", authority: "URL" };
    expect(isCataloguePick(manual)).toBe(false);
    expect(isLockedField(manual, "title")).toBe(false);
    expect(isCataloguePick(undefined)).toBe(false);
  });

  it("unlocking removes the locks and collection membership but keeps the values", () => {
    const work = resultToRelatedWork(recordInitiative);
    const unlocked = unlockRelatedWork(work);
    expect(unlocked).not.toHaveProperty("catalogue_locked");
    // Removed, not emptied: the ISO template checks whether the key exists
    expect(unlocked).not.toHaveProperty("initiative_type");
    expect(unlocked.title).toEqual(work.title);
    expect(unlocked.code).toBe(work.code);
    expect(unlocked.association_type).toBe("IsPartOf");
    expect(work).toHaveProperty("catalogue_locked"); // the original is untouched
  });
});

describe("collections (resource type initiative)", () => {
  it("recognizes an initiative, in any form the catalogue sends", () => {
    expect(isInitiative(recordInitiative)).toBe(true);
    expect(isInitiative({ "resource-type": "Initiative " })).toBe(true);
    expect(isInitiative({ "resource-type": ["initiative"] })).toBe(true);
    expect(isInitiative({ "resource-type": '["initiative"]' })).toBe(true);
    expect(isInitiative(recordWithDoi)).toBe(false);
    expect(isInitiative({ "resource-type": "collection" })).toBe(false);
    expect(isInitiative({})).toBe(false);
  });

  it("sets initiative type 'collection' and an 'is part of' relation, and locks the relation", () => {
    const work = resultToRelatedWork(recordInitiative);
    expect(work.initiative_type).toBe("collection");
    expect(work.association_type).toBe("IsPartOf");
    expect(work.association_type_iso).toBe("largerWorkCitation");
    expect(work.catalogue_locked).toEqual(["title", "code", "association_type"]);
  });

  it("fills both title languages from the one the collection has", () => {
    const { title } = resultToRelatedWork(recordInitiative);
    expect(title.en).toBe("Bedford Basin Monitoring Program");
    expect(title.fr).toBe("Bedford Basin Monitoring Program");
  });

  it("does not set an initiative type or relation for other resource types", () => {
    [recordWithDoi, { ...recordWithDoi, "resource-type": "collection" }].forEach(
      (record) => {
        const work = resultToRelatedWork(record);
        expect(work).not.toHaveProperty("initiative_type");
        expect(work).not.toHaveProperty("association_type");
      }
    );
  });
});
