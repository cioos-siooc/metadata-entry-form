import {
  eovList,
  progressCodes,
  roleCodes,
  associationTypeCode,
  defaultIsoAssociationType,
  initiativeTypeCode,
  isoAssociationTypeCode,
  metadataScopeCodes,
} from "../isoCodeLists";

it("Defines constants", () => {
  expect(eovList).toBeDefined();
  expect(progressCodes).toBeDefined();
  expect(roleCodes).toBeDefined();
  expect(associationTypeCode).toBeDefined();
  expect(initiativeTypeCode).toBeDefined();
});

it("Uses lowerCamelCase ISO MD_ScopeCode values", () => {
  // ISO 19115 MD_ScopeCode values must start lowercase (lowerCamelCase for
  // multi-word codes) so CKAN harvests them, e.g. "dataset", "collectionSession".
  Object.values(metadataScopeCodes).forEach(({ isoValue }) => {
    expect(isoValue).toMatch(/^[a-z][a-zA-Z]*$/);
  });
});

it("Maps every DataCite relation type to an offered ISO association type", () => {
  Object.entries(associationTypeCode).forEach(([key, { isoValue }]) => {
    expect(Object.keys(isoAssociationTypeCode), key).toContain(isoValue);
  });
});

it("Defines bilingual titles for ISO association types", () => {
  Object.values(isoAssociationTypeCode).forEach(({ title, text }) => {
    expect(title.en).toBeTruthy();
    expect(title.fr).toBeTruthy();
    expect(text.en).toBeTruthy();
    expect(text.fr).toBeTruthy();
  });
});

it("Maps only 'A is a revision of B' types to revisionOf", () => {
  ["HasVersion", "PreviousVersionOf", "IsObsoletedBy"].forEach((t) =>
    expect(defaultIsoAssociationType(t), t).toBe("crossReference"),
  );
  ["IsVersionOf", "IsNewVersionOf", "Obsoletes"].forEach((t) =>
    expect(defaultIsoAssociationType(t), t).toBe("revisionOf"),
  );
  expect(defaultIsoAssociationType("HasPart")).toBe("isComposedOf");
  expect(defaultIsoAssociationType("IsIdenticalTo")).toBe("crossReference");
  expect(defaultIsoAssociationType("Unknown")).toBe("");
  expect(defaultIsoAssociationType(undefined)).toBe("");
});
