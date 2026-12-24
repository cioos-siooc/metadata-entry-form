import React from "react";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { vi, describe, it, expect, beforeEach } from "vitest";

import RelatedWorks from "../RelatedWorks";

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");
  return {
    ...actual,
    useParams: () => ({ language: "en" }),
  };
});

const baseWork = {
  title: { en: "Equivalent record", fr: "Enregistrement équivalent" },
  authority: "URL",
  code: "https://example.com/record",
  association_type: "",
  association_type_iso: "",
};

// Selects in order: identifier type, relation type, ISO association type
const selectOption = (comboboxIndex, optionName) => {
  fireEvent.mouseDown(screen.getAllByRole("combobox")[comboboxIndex]);
  const listbox = screen.getByRole("listbox");
  // Option accessible names come from their tooltips, so match visible text
  fireEvent.click(within(listbox).getByText(optionName));
};

const renderWith = (work, updateResources = vi.fn()) => {
  const resources = [{ ...work }];
  render(
    <RelatedWorks
      resources={resources}
      updateResources={updateResources}
      disabled={false}
    />,
  );
  return updateResources;
};

describe("RelatedWorks relation types", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("hides the ISO select until a relation type is chosen", () => {
    renderWith(baseWork);
    expect(screen.queryByText("ISO 19115 association type")).toBeNull();
    expect(screen.getAllByRole("combobox")).toHaveLength(2);
  });

  it("saves the DataCite type and its default ISO code", () => {
    const update = renderWith(baseWork);
    selectOption(1, "Has Part");
    const [saved] = update.mock.calls.at(-1)[0];
    expect(saved.association_type).toBe("HasPart");
    expect(saved.association_type_iso).toBe("isComposedOf");
  });

  it("shows the ISO select with the stored value", () => {
    renderWith({
      ...baseWork,
      association_type: "IsIdenticalTo",
      association_type_iso: "crossReference",
    });
    expect(screen.getByText("ISO 19115 association type")).toBeTruthy();
    expect(screen.getAllByRole("combobox")[2].textContent).toBe(
      "Cross reference",
    );
    expect(screen.queryByTestId("iso-default-hint")).toBeNull();
  });

  it("overrides only the ISO code", () => {
    const update = renderWith({
      ...baseWork,
      association_type: "IsIdenticalTo",
      association_type_iso: "crossReference",
    });
    selectOption(2, "Dependency");
    const [saved] = update.mock.calls.at(-1)[0];
    expect(saved.association_type).toBe("IsIdenticalTo");
    expect(saved.association_type_iso).toBe("dependency");
  });

  it("shows the default when the ISO code is overridden", () => {
    renderWith({
      ...baseWork,
      association_type: "IsIdenticalTo",
      association_type_iso: "dependency",
    });
    expect(screen.getByTestId("iso-default-hint").textContent).toBe(
      "Default: Cross reference",
    );
  });

  it("resets an ISO override when the relation type changes", () => {
    const update = renderWith({
      ...baseWork,
      association_type: "IsIdenticalTo",
      association_type_iso: "dependency",
    });
    selectOption(1, "Is Part Of");
    const [saved] = update.mock.calls.at(-1)[0];
    expect(saved.association_type).toBe("IsPartOf");
    expect(saved.association_type_iso).toBe("largerWorkCitation");
  });
});
