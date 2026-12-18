import { createRequire } from "node:module";
import { describe, expect, it, test } from "vitest";
import {
  blankOrganizationDraft,
  contactOrganizationStatus,
  contactPatchFromEntry,
  contactPatchFromRor,
  draftFromRecord,
  editsFromDraft,
  entryForRor,
  organizationsBlockingPublication,
  draftFromRor,
  primaryName,
  searchOrganizations,
  slugify,
  SLUG_PATTERN,
} from "../organizationUtils";

const entry = (slug, overrides = {}) => ({
  slug,
  display: slug,
  labelEn: slug,
  labelFr: slug,
  names: [slug],
  acronyms: [],
  ror: "",
  website: "",
  email: "",
  city: "",
  country: "",
  state: "verified",
  mergedInto: "",
  approved: true,
  regions: [],
  ...overrides,
});

const index = {
  "fisheries-and-oceans-canada": entry("fisheries-and-oceans-canada", {
    display: "Fisheries and Oceans Canada",
    labelEn: "Fisheries and Oceans Canada",
    labelFr: "Pêches et Océans Canada",
    names: [
      "Fisheries and Oceans Canada",
      "Pêches et Océans Canada",
      "DFO",
      "MPO",
    ],
    acronyms: ["DFO", "MPO"],
    ror: "https://ror.org/02qa1x782",
    website: "https://www.dfo-mpo.gc.ca",
    city: "Ottawa",
    country: "Canada",
  }),
  "dfo-mpo": entry("dfo-mpo", {
    names: ["DFO-MPO"],
    state: "merged",
    mergedInto: "fisheries-and-oceans-canada",
  }),
  "ocean-frontier-institute": entry("ocean-frontier-institute", {
    display: "Ocean Frontier Institute",
    labelEn: "Ocean Frontier Institute",
    labelFr: "Ocean Frontier Institute",
    names: ["Ocean Frontier Institute"],
    approved: false,
  }),
  "ocean-research-institute": entry("ocean-research-institute", {
    display: "Ocean Research Institute",
    labelEn: "Ocean Research Institute",
    names: ["Ocean Research Institute"],
  }),
  "sy-vagabond": entry("sy-vagabond", {
    names: ["SY Vagabond"],
    state: "rejected",
  }),
};

describe("searchOrganizations", () => {
  test("acronyms and French names find the organization", () => {
    expect(searchOrganizations(index, "MPO")[0].slug).toBe(
      "fisheries-and-oceans-canada",
    );
    expect(searchOrganizations(index, "peches et oceans")[0].slug).toBe(
      "fisheries-and-oceans-canada",
    );
  });

  test("a merged record's name leads to the record it was merged into, once", () => {
    const results = searchOrganizations(index, "dfo");
    expect(results.map((e) => e.slug)).toEqual(["fisheries-and-oceans-canada"]);
  });

  test("approved organizations come first among equal matches", () => {
    // Both names start with "Ocean"; "Fisheries and Oceans" only contains it.
    expect(searchOrganizations(index, "ocean").map((e) => e.slug)).toEqual([
      "ocean-research-institute",
      "ocean-frontier-institute",
      "fisheries-and-oceans-canada",
    ]);
  });

  test("rejected records are never offered", () => {
    expect(searchOrganizations(index, "vagabond")).toEqual([]);
  });
});

test("contactPatchFromEntry copies the record in the form's language", () => {
  expect(
    contactPatchFromEntry(index["fisheries-and-oceans-canada"], "fr"),
  ).toEqual({
    orgSlug: "fisheries-and-oceans-canada",
    orgRequestId: "",
    orgName: "Pêches et Océans Canada",
    orgURL: "https://www.dfo-mpo.gc.ca",
    orgRor: "https://ror.org/02qa1x782",
    orgCity: "Ottawa",
    orgProvince: "",
    orgCountry: "Canada",
    orgEmail: "",
  });
});

test("contactPatchFromRor falls back to the display name", () => {
  const patch = contactPatchFromRor(
    {
      id: "https://ror.org/01e6qks80",
      names: [
        {
          value: "Dalhousie University",
          types: ["ror_display", "label"],
          lang: null,
        },
      ],
      links: [{ type: "website", value: "https://www.dal.ca" }],
      locations: [
        {
          geonames_details: {
            name: "Halifax",
            country_subdivision_name: "Nova Scotia",
            country_name: "Canada",
          },
        },
      ],
    },
    "fr",
  );
  expect(patch).toEqual({
    orgRor: "https://ror.org/01e6qks80",
    orgName: "Dalhousie University",
    orgURL: "https://www.dal.ca",
    orgCity: "Halifax",
    orgProvince: "Nova Scotia",
    orgCountry: "Canada",
  });
});

test("entryForRor finds a listed organization by ROR id", () => {
  expect(entryForRor(index, "https://ror.org/02qa1x782").slug).toBe(
    "fisheries-and-oceans-canada",
  );
  expect(entryForRor(index, "https://ror.org/0000000")).toBeNull();
});

describe("contactOrganizationStatus", () => {
  const linked = {
    ...contactPatchFromEntry(index["fisheries-and-oceans-canada"], "en"),
  };

  test.each([
    [{}, "none"],
    [{ orgName: "Some lab" }, "text"],
    [{ orgName: "New org", orgRequestId: "-abc" }, "requested"],
    [{ orgSlug: "gone" }, "missing"],
    [{ orgSlug: "dfo-mpo" }, "merged"],
    [{ orgSlug: "sy-vagabond" }, "rejected"],
    [linked, "linked"],
    [{ ...linked, orgName: "Pêches et Océans Canada" }, "linked"],
    [{ ...linked, orgURL: "https://old.example.com" }, "outdated"],
  ])("%j -> %s", (contact, status) => {
    expect(contactOrganizationStatus(contact, index, "en").status).toBe(status);
  });
});

test("organizationsBlockingPublication lists every contact not on an approved organization", () => {
  const record = {
    contacts: [
      { givenNames: "Jo", lastName: "Doe" },
      {
        orgSlug: "fisheries-and-oceans-canada",
        orgName: "Fisheries and Oceans Canada",
      },
      {
        orgSlug: "ocean-frontier-institute",
        orgName: "Ocean Frontier Institute",
      },
      { orgName: "Typed by hand" },
      { orgName: "Requested", orgRequestId: "-abc" },
      { orgSlug: "dfo-mpo", orgName: "DFO" },
    ],
  };
  expect(organizationsBlockingPublication(record, index)).toEqual([
    {
      position: 2,
      name: "Ocean Frontier Institute",
      slug: "ocean-frontier-institute",
      reason: "unapproved",
    },
    { position: 3, name: "Typed by hand", reason: "unlinked" },
    { position: 4, name: "Requested", reason: "requested" },
    {
      position: 5,
      name: "DFO",
      reason: "merged",
      mergedInto: index["fisheries-and-oceans-canada"],
    },
  ]);
});

describe("drafts", () => {
  const record = {
    slug: "universite-laval",
    names: [
      {
        value: "Laval University",
        types: ["ror_display", "label"],
        lang: "en",
      },
      { value: "Université Laval", types: ["label"], lang: "fr" },
      { value: "ULaval", types: ["acronym"], lang: null },
      { value: "Laval", types: ["alias"], lang: null },
    ],
    links: [
      { type: "website", value: "https://www.ulaval.ca" },
      {
        type: "wikipedia",
        value: "https://en.wikipedia.org/wiki/Universit%C3%A9_Laval",
      },
    ],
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
    cioos: {
      email: null,
      address: null,
      logos: [{ value: "logos/universite-laval.png", lang: null }],
      descriptions: [],
    },
  };

  test("a record round-trips through a draft without losing what the form does not edit", () => {
    const edits = editsFromDraft(draftFromRecord(record), record);
    expect(edits.names).toEqual(record.names);
    expect(edits.locations).toBe(record.locations);
    expect(edits.links).toEqual(record.links);
    expect(edits.cioos.logos).toEqual(record.cioos.logos);
  });

  test("a changed city drops the GeoNames id", () => {
    const draft = { ...draftFromRecord(record), city: "Lévis" };
    expect(editsFromDraft(draft, record).locations).toEqual([
      {
        geonames_id: null,
        geonames_details: {
          name: "Lévis",
          country_subdivision_name: "Quebec",
          country_name: "Canada",
        },
      },
    ]);
  });

  test("the province round-trips and an edited one is kept", () => {
    expect(draftFromRecord(record).province).toBe("Quebec");
    const draft = { ...draftFromRecord(record), province: "Québec" };
    expect(
      editsFromDraft(draft, record).locations[0].geonames_details
        .country_subdivision_name,
    ).toBe("Québec");
  });

  test("a single-name draft has a language-neutral display label", () => {
    const draft = {
      ...blankOrganizationDraft(),
      nameEn: "OBV Yamaska",
      acronym: "OBVY, OBV",
    };
    expect(
      editsFromDraft(draft, { names: [], links: [], locations: [], cioos: {} })
        .names,
    ).toEqual([
      { value: "OBV Yamaska", types: ["ror_display", "label"], lang: null },
      { value: "OBVY", types: ["acronym"], lang: null },
      { value: "OBV", types: ["acronym"], lang: null },
    ]);
  });
});

describe("slugify", () => {
  // The form shows the slug the server will save, so both must follow one rule.
  const server = createRequire(import.meta.url)(
    "../../../firebase-functions/functions/organizationRecords.js",
  );

  it.each([
    "Université Laval",
    "Bureau d'écologie appliquée",
    "Aquatic Life Ltd.",
    "The Nature Conservancy",
    "Alberta Lake Management Society (ALMS)",
    "Friends of Blue Mountain & Birch Cove Lakes",
    "Mi’gmaq Wolastoqey Indigenous Fisheries Management Association",
    "University of Hawaiʻi at Mānoa",
    "word ".repeat(40),
    "",
  ])("matches the server for %j", (name) => {
    expect(slugify(name)).toBe(server.slugify(name));
  });

  it("produces slugs the cioos-commons pattern accepts", () => {
    expect(SLUG_PATTERN.test(slugify("Hakai Institute"))).toBe(true);
    expect(SLUG_PATTERN.test("Hakai Institute")).toBe(false);
  });
});

describe("display language and languages", () => {
  const lavalRor = {
    id: "https://ror.org/04sjchr03",
    names: [
      {
        value: "Université Laval",
        types: ["ror_display", "label"],
        lang: "fr",
      },
      { value: "Laval University", types: ["label"], lang: "en" },
    ],
    locations: [],
  };

  test("a French ROR display name is the main name and builds the slug", () => {
    const draft = draftFromRor(lavalRor);
    expect(draft).toMatchObject({
      nameEn: "Laval University",
      nameFr: "Université Laval",
      displayLanguage: "fr",
      languages: ["fr", "en"],
    });
    expect(primaryName(draft)).toBe("Université Laval");
    expect(slugify(primaryName(draft))).toBe("universite-laval");
  });

  test("without a display language, English is the main name", () => {
    expect(
      primaryName({
        ...blankOrganizationDraft(),
        nameEn: "Fisheries and Oceans Canada",
        nameFr: "Pêches et Océans Canada",
      }),
    ).toBe("Fisheries and Oceans Canada");
    expect(
      primaryName({ ...blankOrganizationDraft(), nameFr: "OBV Yamaska" }),
    ).toBe("OBV Yamaska");
  });

  test("a French-display ROR name never lands in the English field", () => {
    const draft = draftFromRor({
      names: [{ value: "OBV Yamaska", types: ["ror_display"], lang: "fr" }],
    });
    expect(draft.nameEn).toBe("");
    expect(draft.nameFr).toBe("OBV Yamaska");
  });

  test("a French display name round-trips and languages are saved", () => {
    const record = {
      names: lavalRor.names,
      links: [],
      locations: [],
      cioos: { languages: ["fr", "en"] },
    };
    const draft = draftFromRecord(record);
    expect(draft.displayLanguage).toBe("fr");
    const edits = editsFromDraft(draft, record);
    expect(edits.names).toEqual(lavalRor.names);
    expect(edits.cioos.languages).toEqual(["fr", "en"]);
  });
});
