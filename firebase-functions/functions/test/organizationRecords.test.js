const {
  labels,
  buildIndexEntry,
  slugify,
  applyReview,
  addAlias,
  recordFromRequest,
  emailKey,
  reviewerEmails,
  isRegionReviewer,
} = require("../organizationRecords");

const baseRecord = () => ({
  slug: "universite-laval",
  ror: "https://ror.org/04sjchr03",
  names: [
    { value: "Laval University", types: ["ror_display", "label"], lang: "en" },
    { value: "Université Laval", types: ["label"], lang: "fr" },
    { value: "ULaval", types: ["acronym"], lang: null },
  ],
  types: ["education"],
  status: "active",
  established: 1663,
  links: [{ type: "website", value: "https://www.ulaval.ca" }],
  domains: [],
  locations: [
    {
      geonames_id: 6325494,
      geonames_details: {
        name: "Québec",
        country_subdivision_name: "Quebec",
        country_name: "Canada",
      },
    },
  ],
  external_ids: [],
  relationships: [],
  cioos: {
    descriptions: [],
    email: null,
    address: null,
    logos: [{ value: "logos/universite-laval.png", lang: null }],
    curation: {
      state: "verified",
      mergedInto: null,
      approvedBy: null,
      approvedAt: null,
    },
  },
});

const who = {
  by: "Jo Reviewer",
  at: "2026-12-14T00:00:00Z",
  region: "stlaurent",
};

describe("slugify", () => {
  test.each([
    ["Université Laval", "universite-laval"],
    ["Bureau d'écologie appliquée", "bureau-decologie-appliquee"],
    ["Aquatic Life Ltd.", "aquatic-life"],
    ["Arctic UAV Inc.", "arctic-uav"],
    ["The Nature Conservancy", "nature-conservancy"],
    [
      "Alberta Lake Management Society (ALMS)",
      "alberta-lake-management-society",
    ],
    [
      "Friends of Blue Mountain & Birch Cove Lakes",
      "friends-of-blue-mountain-and-birch-cove-lakes",
    ],
    [
      "Mi’gmaq Wolastoqey Indigenous Fisheries Management Association",
      "migmaq-wolastoqey-indigenous-fisheries-management-association",
    ],
    ["University of Hawaiʻi at Mānoa", "university-of-hawaii-at-manoa"],
  ])("%s -> %s", (name, slug) => {
    expect(slugify(name)).toBe(slug);
  });

  test("never exceeds 100 characters or ends with a hyphen", () => {
    const slug = slugify("word ".repeat(40));
    expect(slug.length).toBeLessThanOrEqual(100);
    expect(slug.endsWith("-")).toBe(false);
  });
});

describe("labels and index entries", () => {
  test("English and French labels, with the display name as fallback", () => {
    expect(labels(baseRecord())).toEqual({
      display: "Laval University",
      en: "Laval University",
      fr: "Université Laval",
    });
  });

  test("index entry carries search names, approval and resolved logos", () => {
    const entry = buildIndexEntry(baseRecord(), {
      rawBaseUrl: "https://raw.githubusercontent.com/o/r/main",
    });
    expect(entry).toMatchObject({
      slug: "universite-laval",
      labelEn: "Laval University",
      labelFr: "Université Laval",
      acronyms: ["ULaval"],
      website: "https://www.ulaval.ca",
      city: "Québec",
      province: "Quebec",
      country: "Canada",
      approved: false,
      state: "verified",
      mergedInto: "",
      logoEn:
        "https://raw.githubusercontent.com/o/r/main/organizations/logos/universite-laval.png",
    });
    expect(entry.names).toEqual([
      "Laval University",
      "Université Laval",
      "ULaval",
    ]);
  });
});

describe("applyReview", () => {
  test("approve stamps the curation and applies only editable fields", () => {
    const next = applyReview(baseRecord(), "approve", {
      ...who,
      edits: {
        links: [{ type: "website", value: "https://ulaval.ca" }],
        slug: "something-else",
        cioos: { email: "info@ulaval.ca", curation: { approvedBy: "x" } },
      },
    });
    expect(next.slug).toBe("universite-laval");
    expect(next.links[0].value).toBe("https://ulaval.ca");
    expect(next.cioos.email).toBe("info@ulaval.ca");
    expect(next.cioos.curation).toEqual({
      state: "verified",
      mergedInto: null,
      approvedBy: "Jo Reviewer",
      approvedAt: who.at,
      approvedRegion: "stlaurent",
    });
  });

  test("merge withdraws the record and confirms the merge", () => {
    const next = applyReview(baseRecord(), "merge", {
      ...who,
      mergeInto: "laval",
    });
    expect(next.status).toBe("withdrawn");
    expect(next.cioos.curation).toMatchObject({
      state: "merged",
      mergedInto: "laval",
      approvedBy: "Jo Reviewer",
    });
  });

  test("merge into itself is refused", () => {
    expect(() =>
      applyReview(baseRecord(), "merge", {
        ...who,
        mergeInto: "universite-laval",
      }),
    ).toThrow();
  });

  test("reject keeps the record, marked rejected", () => {
    const next = applyReview(baseRecord(), "reject", {
      ...who,
      note: "A vessel",
    });
    expect(next.status).toBe("active");
    expect(next.cioos.curation).toMatchObject({
      state: "rejected",
      rejectedReason: "A vessel",
      approvedRegion: "stlaurent",
    });
  });

  test("approving a rejected record restores its identity state", () => {
    const rejected = applyReview(baseRecord(), "reject", who);
    const next = applyReview(rejected, "approve", who);
    expect(next.cioos.curation.state).toBe("verified");
    expect(next.cioos.curation.rejectedReason).toBeUndefined();
  });
});

test("addAlias skips names the record already has", () => {
  const record = baseRecord();
  expect(addAlias(record, "université laval")).toBe(record);
  expect(addAlias(record, "U Laval").names.at(-1)).toEqual({
    value: "U Laval",
    types: ["alias"],
    lang: null,
  });
});

describe("recordFromRequest", () => {
  test("a French display language puts the French name first", () => {
    const record = recordFromRequest(
      {
        nameEn: "Laval University",
        nameFr: "Université Laval",
        displayLanguage: "fr",
      },
      "universite-laval",
      who,
    );
    expect(record.names).toEqual([
      {
        value: "Université Laval",
        types: ["ror_display", "label"],
        lang: "fr",
      },
      { value: "Laval University", types: ["label"], lang: "en" },
    ]);
    expect(record.cioos.languages).toBeUndefined();
  });

  test("bilingual request", () => {
    const record = recordFromRequest(
      {
        nameEn: "Fundy Watershed Group",
        nameFr: "Groupe du bassin de Fundy",
        acronym: "FWG",
        website: "https://fwg.ca",
        city: "Saint John",
        province: "New Brunswick",
        country: "Canada",
        email: "info@fwg.ca",
        languages: { 0: "en", 1: "fr" },
        logoUrlEn: "https://fwg.ca/logo.png",
      },
      "fundy-watershed-group",
      who,
    );
    expect(record.names).toEqual([
      {
        value: "Fundy Watershed Group",
        types: ["ror_display", "label"],
        lang: "en",
      },
      { value: "Groupe du bassin de Fundy", types: ["label"], lang: "fr" },
      { value: "FWG", types: ["acronym"], lang: null },
    ]);
    expect(record.locations[0].geonames_details).toEqual({
      name: "Saint John",
      country_subdivision_name: "New Brunswick",
      country_name: "Canada",
    });
    expect(record.cioos.logos).toEqual([
      { value: "https://fwg.ca/logo.png", lang: "en" },
    ]);
    expect(record.cioos.languages).toEqual(["en", "fr"]);
    expect(record.cioos.curation).toMatchObject({
      state: "unverified",
      approvedRegion: "stlaurent",
    });
    expect(record.cioos.regions).toEqual(["stlaurent"]);
  });

  test("single-name request has a language-neutral label", () => {
    const record = recordFromRequest(
      { nameFr: "OBV Yamaska" },
      "obv-yamaska",
      who,
    );
    expect(record.names).toEqual([
      { value: "OBV Yamaska", types: ["ror_display", "label"], lang: null },
    ]);
    expect(record.locations).toEqual([]);
  });
});

describe("reviewers", () => {
  const adminNode = {
    stlaurent: {
      permissions: { reviewers: "A@x.ca, b@x.ca", admins: "c@x.ca" },
    },
    pacific: { permissions: { reviewers: "b@x.ca" } },
    test: {},
  };

  test("every region's reviewers and admins, lowercased and unique", () => {
    expect(reviewerEmails(adminNode).sort()).toEqual([
      "a@x.ca",
      "b@x.ca",
      "c@x.ca",
    ]);
  });

  test("region membership is an exact match", () => {
    expect(isRegionReviewer(adminNode.stlaurent, "a@X.ca")).toBe(true);
    expect(isRegionReviewer(adminNode.stlaurent, "x.ca")).toBe(false);
    expect(isRegionReviewer(adminNode.test, "a@x.ca")).toBe(false);
  });

  test("email keys have no dots", () => {
    expect(emailKey(" Jo.Doe@cioos.ca ")).toBe("jo,doe@cioos,ca");
  });
});
