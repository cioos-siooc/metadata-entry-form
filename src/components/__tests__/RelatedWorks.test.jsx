import React from "react";
import { act } from "react-dom/test-utils";
import { configure, mount } from "enzyme";
import Adapter from "enzyme-adapter-react-16";
import { TextField } from "@material-ui/core";

import RelatedWorks from "../FormComponents/RelatedWorks";
import BilingualTextInput from "../FormComponents/BilingualTextInput";
import SelectInput from "../FormComponents/SelectInput";

configure({ adapter: new Adapter() });

jest.mock("react-router-dom", () => ({
  ...jest.requireActual("react-router-dom"), // use actual for all non-hook parts
  useParams: () => ({ language: "en" }),
}));

const resource = () => ({
  title: { en: "Related dataset", fr: "Jeu de données connexe" },
  authority: "URL",
  code: "https://example.com/a",
  association_type: "Cites",
  association_type_iso: "crossReference",
});

// The identifier text field is the only TextField that isn't inside BilingualTextInput
const identifierField = (wrapper) =>
  wrapper
    .find(TextField)
    .filterWhere((field) => field.props().value === "https://example.com/a")
    .first();

// BilingualTextInput calls onChange on mount (adds a translations marker),
// so read the most recent update rather than the first one.
const lastUpdate = (updateResources) =>
  updateResources.mock.calls[updateResources.mock.calls.length - 1][0];

describe("<RelatedWorks />", () => {
  it("renders the active resource in the editor", () => {
    const wrapper = mount(
      <RelatedWorks resources={[resource()]} updateResources={jest.fn()} />
    );

    expect(wrapper.find(BilingualTextInput).props().value.en).toBe(
      "Related dataset"
    );
    expect(identifierField(wrapper).exists()).toBe(true);
  });

  it("detects a DOI identifier type when the identifier is typed", () => {
    const updateResources = jest.fn();
    const wrapper = mount(
      <RelatedWorks resources={[resource()]} updateResources={updateResources} />
    );

    act(() => {
      identifierField(wrapper)
        .props()
        .onChange({ target: { value: "https://doi.org/10.1234/abc" } });
    });

    const [updated] = lastUpdate(updateResources);
    expect(updated.code).toBe("https://doi.org/10.1234/abc");
    expect(updated.authority).toBe("DOI");
  });

  it("sets the ISO association type when the relation type changes", () => {
    const updateResources = jest.fn();
    const wrapper = mount(
      <RelatedWorks resources={[resource()]} updateResources={updateResources} />
    );

    const relationSelect = wrapper
      .find(SelectInput)
      .filterWhere((select) => select.props().value === "Cites");
    act(() => {
      relationSelect.props().onChange({ target: { value: "IsPartOf" } });
    });

    const [updated] = lastUpdate(updateResources);
    expect(updated.association_type).toBe("IsPartOf");
    expect(updated.association_type_iso).toBe("largerWorkCitation");
  });
});
