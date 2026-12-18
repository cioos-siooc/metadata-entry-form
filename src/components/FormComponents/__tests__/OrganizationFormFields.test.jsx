import { describe, it, expect } from "vitest";
import { draftIsValid } from "../OrganizationFormFields";
import { blankOrganizationDraft } from "../../../utils/organizationUtils";

const draft = (fields) => ({ ...blankOrganizationDraft(), ...fields });

describe("draftIsValid", () => {
  it("needs a name in English or in French", () => {
    expect(draftIsValid(draft({}))).toBe(false);
    expect(draftIsValid(draft({ nameEn: "   " }))).toBe(false);
    expect(draftIsValid(draft({ nameEn: "Hakai Institute" }))).toBe(true);
    expect(draftIsValid(draft({ nameFr: "Institut Hakai" }))).toBe(true);
    expect(
      draftIsValid(draft({ nameEn: "  ", nameFr: "Institut Hakai" })),
    ).toBe(true);
  });

  it("accepts a full ROR id and rejects anything else", () => {
    const named = { nameEn: "Hakai Institute" };
    expect(
      draftIsValid(draft({ ...named, ror: "https://ror.org/02pry0c91" })),
    ).toBe(true);
    expect(draftIsValid(draft({ ...named, ror: "02pry0c91" }))).toBe(false);
    expect(
      draftIsValid(draft({ ...named, ror: "https://ror.org/02pry0c9" })),
    ).toBe(false);
  });

  it("rejects an invalid website or email", () => {
    const named = { nameEn: "Hakai Institute" };
    expect(draftIsValid(draft({ ...named, website: "not a url" }))).toBe(false);
    expect(draftIsValid(draft({ ...named, email: "nope" }))).toBe(false);
  });
});
