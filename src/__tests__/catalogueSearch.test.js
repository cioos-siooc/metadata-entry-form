import {
  buildSearchQuery,
  CATALOGUE_URL,
  fetchOrganizationLabels,
  getOrganizationNames,
  resetOrganizationLabels,
  resultToRelatedWork,
  unlockRelatedWork,
} from "../utils/catalogueSearch";
import {
  COHERE_METHOD,
  groupsFacetResponse,
  recordInitiative,
  recordMachineTranslated,
  recordWithDoi,
  recordWithoutIdentifier,
} from "../__testData__/catalogueSearchResponse";

describe("buildSearchQuery", () => {
  it("requires every word in a title and matches the last word as typed or as a prefix", () => {
    expect(buildSearchQuery("Endeavour Québe")).toBe(
      "title_en:(+Endeavour +(Québe OR quebe*)) OR title_fr:(+Endeavour +(Québe OR quebe*))",
    );
    // No prefix for 1-letter words ("O*" would match everything); 2 letters get one
    expect(buildSearchQuery("Station O")).toBe(
      "title_en:(+Station +O) OR title_fr:(+Station +O)",
    );
    expect(buildSearchQuery("Station Oc")).toBe(
      "title_en:(+Station +(Oc OR oc*)) OR title_fr:(+Station +(Oc OR oc*))",
    );
  });

  it("never sends Solr syntax from the user's text", () => {
    // Special characters become spaces; AND/OR/NOT are searched as words
    expect(buildSearchQuery('title:"x" AND (y)')).toBe(
      "title_en:(+title +x +and +y) OR title_fr:(+title +x +and +y)",
    );
    expect(buildSearchQuery(" :() ")).toBe("");
  });
});

describe("resultToRelatedWork", () => {
  it("uses the record's DOI as a locked DOI identifier, with both title languages", () => {
    expect(resultToRelatedWork(recordWithDoi)).toEqual({
      title: {
        en: "Endeavour South Current Meter Deployed 2019-05-12",
        fr: "Endeavour South Courantometre déployé 2019-05-12",
        translations: { en: { verified: true }, fr: { verified: true } },
      },
      code: "https://doi.org/10.34943/a6b1963d-034d-4ea3-9615-8063920b743c",
      authority: "DOI",
      catalogue_locked: ["title", "code", "authority"],
    });
  });

  it("sets the DOI type even when the catalogue doesn't declare it, and keeps the translation method", () => {
    const work = resultToRelatedWork(recordMachineTranslated);

    expect(work.authority).toBe("DOI");
    expect(work.title.translations.fr).toEqual({
      verified: false,
      message: COHERE_METHOD,
    });
  });

  it("falls back to the catalogue page, type left for the user, without a DOI", () => {
    const work = resultToRelatedWork(recordWithoutIdentifier);

    expect(work.code).toBe(
      `${CATALOGUE_URL}/dataset/${recordWithoutIdentifier.name}`,
    );
    expect(work.authority).toBe("");
    expect(work.catalogue_locked).toEqual(["title", "code"]);
  });

  it("defaults a collection to an editable 'is part of' relation, with its title in both languages", () => {
    const work = resultToRelatedWork(recordInitiative);

    expect(work.title.en).toBe("Bedford Basin Monitoring Program");
    expect(work.title.fr).toBe("Bedford Basin Monitoring Program");
    expect(work.initiative_type).toBe("collection");
    expect(work.association_type).toBe("IsPartOf");
    expect(work.catalogue_locked).not.toContain("association_type");
  });
});

it("unlockRelatedWork removes the locks, the source and collection membership, keeping the values", () => {
  const picked = {
    ...resultToRelatedWork(recordInitiative),
    picked_from: "datacite",
  };
  const unlocked = unlockRelatedWork(picked);

  expect(unlocked).not.toHaveProperty("catalogue_locked");
  expect(unlocked).not.toHaveProperty("initiative_type");
  expect(unlocked).not.toHaveProperty("picked_from");
  expect(unlocked.title.en).toBe(picked.title.en);
});

it("getOrganizationNames uses the catalogue's names, else tidied group names, at most two", () => {
  const labels = { "resorg_hakai-institute": "Hakai Institute" };
  const result = {
    org_groups: [
      "resorg_hakai-institute",
      "resorg_ocean-tracking-network",
      "resorg_a",
      "resorg_b",
    ],
  };

  expect(getOrganizationNames(result, labels)).toBe(
    "Hakai Institute · Ocean Tracking Network +2",
  );
});

it("fetchOrganizationLabels fetches once per session, and retries after a failure", async () => {
  resetOrganizationLabels();
  const fetchFn = vi
    .fn()
    .mockResolvedValueOnce({ ok: false, status: 500 })
    .mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(groupsFacetResponse),
    });

  await expect(fetchOrganizationLabels({ fetchFn })).rejects.toThrow("500");
  const labels = await fetchOrganizationLabels({ fetchFn });
  await fetchOrganizationLabels({ fetchFn });

  expect(labels["resorg_hakai-institute"]).toBe("Hakai Institute");
  expect(fetchFn).toHaveBeenCalledTimes(2);
});
