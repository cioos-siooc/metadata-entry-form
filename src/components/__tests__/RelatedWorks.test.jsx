import React, { useState } from "react";
import { act } from "react-dom/test-utils";
import { configure, mount } from "enzyme";
import Adapter from "enzyme-adapter-react-16";
import { Button, IconButton, TextField } from "@material-ui/core";
import Autocomplete from "@material-ui/lab/Autocomplete";
import { Search as SearchIcon } from "@material-ui/icons";

import RelatedWorks from "../FormComponents/RelatedWorks";
import RelatedWorkForm from "../FormComponents/RelatedWorkForm";
import RelatedWorkSearch from "../FormComponents/RelatedWorkSearch";
import BilingualTextInput from "../FormComponents/BilingualTextInput";
import SelectInput from "../FormComponents/SelectInput";
import {
  CATALOGUE_URL,
  fetchOrganizationLabels,
  searchCatalogue,
} from "../../utils/catalogueSearch";
import {
  recordMachineTranslated,
  recordWithDoi,
  recordWithoutIdentifier,
} from "../../__testData__/catalogueSearchResponse";

configure({ adapter: new Adapter() });

jest.mock("react-router-dom", () => ({
  ...jest.requireActual("react-router-dom"), // use actual for all non-hook parts
  useParams: () => ({ language: "en" }),
}));

// Keep the real mapping helpers; only the network call is faked
jest.mock("../../utils/catalogueSearch", () => ({
  ...jest.requireActual("../../utils/catalogueSearch"),
  searchCatalogue: jest.fn(),
  fetchOrganizationLabels: jest.fn(() => Promise.resolve({})),
}));

// CRA resets mocks before every test, so give the label list a default answer here
beforeEach(() => {
  fetchOrganizationLabels.mockResolvedValue({});
});

// RelatedWorks needs real state for "Add resource" to show the new item
const StatefulRelatedWorks = ({ initial = [] }) => {
  const [resources, setResources] = useState(initial);
  return <RelatedWorks resources={resources} updateResources={setResources} />;
};

const enterManuallyButton = (wrapper) =>
  wrapper
    .find(RelatedWorkSearch)
    .find(Button)
    .filterWhere((b) => b.text().includes("Enter manually"));

const pick = (wrapper, record) => {
  act(() => {
    wrapper.find(RelatedWorkSearch).find(Autocomplete).props().onChange({}, record);
  });
  wrapper.update();
};

const clickAddResource = (wrapper) => {
  act(() => {
    wrapper.find(Button).filterWhere((b) => b.text().includes("Add resource")).props().onClick();
  });
  wrapper.update();
};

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

  it("shows only the search and an 'Enter manually' button when a resource is added", () => {
    const wrapper = mount(<StatefulRelatedWorks />);

    clickAddResource(wrapper);

    expect(wrapper.find(RelatedWorkSearch).exists()).toBe(true);
    expect(enterManuallyButton(wrapper).exists()).toBe(true);
    expect(wrapper.find(RelatedWorkForm).exists()).toBe(false);
  });

  it("'Enter manually' shows the form, keeps the search and hides the button", () => {
    const wrapper = mount(<StatefulRelatedWorks />);
    clickAddResource(wrapper);

    act(() => {
      enterManuallyButton(wrapper).props().onClick();
    });
    wrapper.update();

    expect(wrapper.find(RelatedWorkSearch).exists()).toBe(true);
    expect(enterManuallyButton(wrapper).exists()).toBe(false);
    expect(wrapper.find(RelatedWorkForm).props().resource.code).toBe("");
  });

  it("a pick fills the title and identifier and shows the form under the search", () => {
    const wrapper = mount(<StatefulRelatedWorks />);
    clickAddResource(wrapper);

    pick(wrapper, recordWithDoi);

    const { resource: filled } = wrapper.find(RelatedWorkForm).props();
    expect(filled.title.en).toBe("Endeavour South Current Meter Deployed 2019-05-12");
    expect(filled.title.fr).toBe("Endeavour South Courantometre déployé 2019-05-12");
    expect(filled.code).toBe(
      "https://doi.org/10.34943/a6b1963d-034d-4ea3-9615-8063920b743c"
    );
    expect(wrapper.find(RelatedWorkSearch).exists()).toBe(true);
    expect(enterManuallyButton(wrapper).exists()).toBe(false);
  });

  it("a pick sets the identifier type declared by the catalogue", () => {
    const wrapper = mount(<StatefulRelatedWorks />);
    clickAddResource(wrapper);

    pick(wrapper, recordWithDoi);

    expect(wrapper.find(RelatedWorkForm).props().resource.authority).toBe("DOI");
  });

  it("a picked catalogue title is not flagged as machine-translated", () => {
    const wrapper = mount(<StatefulRelatedWorks />);
    clickAddResource(wrapper);

    pick(wrapper, recordWithDoi);

    const { title } = wrapper.find(RelatedWorkForm).props().resource;
    expect(title.translations.fr).toEqual({ verified: true });
    expect(JSON.stringify(title.translations)).not.toContain("Amazon");
  });

  it("a machine-translated catalogue title arrives unverified, with its method", () => {
    const wrapper = mount(<StatefulRelatedWorks />);
    clickAddResource(wrapper);

    pick(wrapper, recordMachineTranslated);

    const { title } = wrapper.find(RelatedWorkForm).props().resource;
    expect(title.translations.fr.verified).toBe(false);
    expect(title.translations.fr.message).toContain("Cohere");
  });

  it("a new pick clears an identifier type the old identifier had", () => {
    // Existing item typed URL; the new record's identifier declares nothing
    const wrapper = mount(<StatefulRelatedWorks initial={[resource()]} />);
    const undeclared = {
      ...recordWithDoi,
      "unique-resource-identifier-full": [{ code: "https://doi.org/10.25976/abc" }],
    };

    pick(wrapper, undeclared);

    expect(wrapper.find(RelatedWorkForm).props().resource.authority).toBe("");
  });

  it("shows the search above the form for existing resources, without 'Enter manually'", () => {
    const wrapper = mount(<StatefulRelatedWorks initial={[resource()]} />);
    expect(wrapper.find(RelatedWorkSearch).exists()).toBe(true);
    expect(wrapper.find(RelatedWorkForm).exists()).toBe(true);
    expect(enterManuallyButton(wrapper).exists()).toBe(false);
  });

  it("a new pick replaces title, identifier and identifier type but keeps the relation type", () => {
    const wrapper = mount(<StatefulRelatedWorks initial={[resource()]} />);

    pick(wrapper, recordWithoutIdentifier);

    const { resource: replaced } = wrapper.find(RelatedWorkForm).props();
    expect(replaced.title.en).toBe(
      "Ocean Tracking Network - Acoustic Receiver Temperature Logs"
    );
    expect(replaced.code).toBe(
      "https://catalogue.cioos.ca/dataset/ca-cioos_e3f2aa8d-f79e-469b-a1d9-de8dd969d4e7"
    );
    // No DOI: the catalogue page is used and the user chooses the type
    expect(replaced.authority).toBe("");
    expect(replaced.association_type).toBe("Cites");
  });
});

describe("<RelatedWorkSearch />", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    searchCatalogue.mockReset();
    searchCatalogue.mockResolvedValue({ count: 1, results: [recordWithDoi] });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // Async act lets the (mocked) search promise resolve inside act
  const advance = async (ms) => {
    await act(async () => {
      jest.advanceTimersByTime(ms);
    });
  };

  const typeText = (wrapper, text) => {
    act(() => {
      wrapper.find(Autocomplete).props().onInputChange({}, text, "input");
    });
  };

  it("shows the heading, a search icon and an example as the field's hint", () => {
    const wrapper = mount(<RelatedWorkSearch onSelect={jest.fn()} />);

    const panel = wrapper.find('[data-testid="catalogue-search"]').hostNodes();
    expect(panel.text()).toContain("Search the CIOOS catalogue");
    expect(panel.text()).not.toContain("for the related resource");
    expect(panel.text()).not.toContain("Type to search");
    expect(wrapper.find(SearchIcon)).toHaveLength(1);
    const input = wrapper.find("input").first();
    expect(input.props().placeholder).toBe("e.g. Bedford Basin");
    // The field has no visible label, so it is named for screen readers
    expect(input.props()["aria-label"]).toBe("Search the CIOOS catalogue");
  });

  const catalogueLink = (wrapper) =>
    wrapper.find('a[data-testid="catalogue-link"]');

  it("links to the national catalogue under the search, opening in a new tab", () => {
    const wrapper = mount(<RelatedWorkSearch onSelect={jest.fn()} />);

    const panel = wrapper.find('[data-testid="catalogue-search"]').hostNodes();
    expect(panel.text()).toContain(
      "Can't find it? Explore more datasets in the CIOOS national catalogue"
    );
    expect(catalogueLink(wrapper).props().href).toBe(`${CATALOGUE_URL}/en/dataset`);
    expect(catalogueLink(wrapper).props().target).toBe("_blank");
    expect(catalogueLink(wrapper).props().rel).toBe("noopener noreferrer");
  });

  it("the catalogue link searches the text typed so far", () => {
    const wrapper = mount(<RelatedWorkSearch onSelect={jest.fn()} />);

    typeText(wrapper, "Bedford Basin");
    wrapper.update();

    expect(catalogueLink(wrapper).props().href).toBe(
      `${CATALOGUE_URL}/en/dataset?q=Bedford+Basin`
    );
  });

  it("searches the catalogue only after typing pauses for 500 ms", async () => {
    const wrapper = mount(<RelatedWorkSearch onSelect={jest.fn()} onManual={jest.fn()} />);

    typeText(wrapper, "Endeavour");
    await advance(400);
    expect(searchCatalogue).not.toHaveBeenCalled();

    await advance(100);
    expect(searchCatalogue).toHaveBeenCalledTimes(1);
    expect(searchCatalogue.mock.calls[0][0]).toBe("Endeavour");
    expect(searchCatalogue.mock.calls[0][1].signal).toBeDefined();
  });

  it("cancels the previous request when the text changes", async () => {
    const wrapper = mount(<RelatedWorkSearch onSelect={jest.fn()} onManual={jest.fn()} />);

    typeText(wrapper, "Endeavour");
    await advance(500);
    const firstSignal = searchCatalogue.mock.calls[0][1].signal;

    typeText(wrapper, "Endeavour South");
    await advance(500);

    expect(firstSignal.aborted).toBe(true);
    expect(searchCatalogue).toHaveBeenCalledTimes(2);
  });

  it("does not search for blank input", async () => {
    const wrapper = mount(<RelatedWorkSearch onSelect={jest.fn()} onManual={jest.fn()} />);

    typeText(wrapper, "   ");
    await advance(500);

    expect(searchCatalogue).not.toHaveBeenCalled();
  });

  const pickInSearch = (wrapper, record) => {
    act(() => {
      wrapper.find(Autocomplete).props().onChange({}, record, "select-option");
    });
    wrapper.update();
  };

  const selectedCard = (wrapper) =>
    wrapper.find('[data-testid="selected-record"]').hostNodes();

  const clearButton = (wrapper) =>
    wrapper.find(IconButton).filterWhere((b) => b.props()["aria-label"] === "clear selection");

  const clearSelection = (wrapper) => {
    act(() => {
      clearButton(wrapper).props().onClick();
    });
    wrapper.update();
  };

  it("shows the pick as a selected card instead of an editable text box", async () => {
    const onSelect = jest.fn();
    const wrapper = mount(<RelatedWorkSearch onSelect={onSelect} />);

    typeText(wrapper, "Endeavour");
    await advance(500);
    pickInSearch(wrapper, recordWithDoi);

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(selectedCard(wrapper).text()).toContain(
      "Endeavour South Current Meter Deployed 2019-05-12"
    );
    expect(selectedCard(wrapper).text()).toContain(
      "doi.org/10.34943/a6b1963d-034d-4ea3-9615-8063920b743c"
    );
    // No text box while a pick is shown, so it can't be typed over
    expect(wrapper.find(Autocomplete).exists()).toBe(false);
    expect(wrapper.find("input").exists()).toBe(false);
    // Nothing left to search for, so the catalogue link is hidden too
    expect(catalogueLink(wrapper).exists()).toBe(false);
  });

  it("does not search again after a pick", async () => {
    const wrapper = mount(<RelatedWorkSearch onSelect={jest.fn()} />);

    typeText(wrapper, "Endeavour");
    await advance(500);
    pickInSearch(wrapper, recordWithDoi);
    await advance(500);

    expect(searchCatalogue).toHaveBeenCalledTimes(1);
  });

  it("the card's X brings back an empty search box without touching the form", async () => {
    const onSelect = jest.fn();
    const wrapper = mount(<RelatedWorkSearch onSelect={onSelect} />);

    typeText(wrapper, "Endeavour");
    await advance(500);
    pickInSearch(wrapper, recordWithDoi);
    clearSelection(wrapper);

    expect(selectedCard(wrapper).exists()).toBe(false);
    expect(wrapper.find(Autocomplete).props().inputValue).toBe("");
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("searches again after the pick is cleared and new text is typed", async () => {
    const wrapper = mount(<RelatedWorkSearch onSelect={jest.fn()} />);

    typeText(wrapper, "Endeavour");
    await advance(500);
    pickInSearch(wrapper, recordWithDoi);
    clearSelection(wrapper);
    typeText(wrapper, "Ocean Tracking");
    await advance(500);

    expect(searchCatalogue).toHaveBeenCalledTimes(2);
    expect(searchCatalogue.mock.calls[1][0]).toBe("Ocean Tracking");
  });

  it("cannot clear the pick when the form is disabled", async () => {
    const wrapper = mount(<RelatedWorkSearch onSelect={jest.fn()} />);
    typeText(wrapper, "Endeavour");
    await advance(500);
    pickInSearch(wrapper, recordWithDoi);

    wrapper.setProps({ disabled: true });
    wrapper.update();

    expect(selectedCard(wrapper).exists()).toBe(true);
    expect(clearButton(wrapper).exists()).toBe(false);
  });

  describe("result rows", () => {
    const labels = {
      "resorg_ocean-networks-canada-society": "Ocean Networks Canada Society",
    };

    // Render what the dropdown shows for one result
    const renderRow = (wrapper, record) =>
      mount(<div>{wrapper.find(Autocomplete).props().renderOption(record)}</div>);

    it("show the title and the responsible organization, without a DOI badge", async () => {
      fetchOrganizationLabels.mockResolvedValueOnce(labels);
      const wrapper = mount(<RelatedWorkSearch onSelect={jest.fn()} />);
      await advance(0);
      wrapper.update();

      const row = renderRow(wrapper, recordWithDoi);
      expect(row.text()).toContain("Endeavour South Current Meter Deployed 2019-05-12");
      expect(row.text()).toContain("Ocean Networks Canada Society");
      expect(row.text()).not.toContain("DOI");
      // No regional association on the row
      expect(row.text()).not.toContain("cioos-pacific");
    });


    it("fall back to a tidied group name when the label list fails", async () => {
      fetchOrganizationLabels.mockRejectedValueOnce(new Error("HTTP 500"));
      const wrapper = mount(<RelatedWorkSearch onSelect={jest.fn()} />);
      await advance(0);
      wrapper.update();

      expect(renderRow(wrapper, recordWithDoi).text()).toContain(
        "Ocean Networks Canada Society"
      );
    });

    it("load the organization list when the search appears", async () => {
      fetchOrganizationLabels.mockClear();
      mount(<RelatedWorkSearch onSelect={jest.fn()} />);
      await advance(0);
      expect(fetchOrganizationLabels).toHaveBeenCalledTimes(1);
    });

    it("end with 'Showing N of total' below the results", async () => {
      searchCatalogue.mockResolvedValue({
        count: 104,
        results: [recordWithDoi, recordWithoutIdentifier],
      });
      const wrapper = mount(<RelatedWorkSearch onSelect={jest.fn()} />);
      typeText(wrapper, "Endeavour");
      await advance(500);
      wrapper.update();

      const Footer = wrapper.find(Autocomplete).props().PaperComponent;
      const paper = mount(<Footer>results</Footer>);
      expect(paper.text()).toContain("Showing 2 of 104");
    });
  });

  it("never selects a result on its own, even when there is only one", async () => {
    const onSelect = jest.fn();
    const wrapper = mount(<RelatedWorkSearch onSelect={onSelect} onManual={jest.fn()} />);

    typeText(wrapper, "Endeavour");
    await advance(500);

    expect(onSelect).not.toHaveBeenCalled();
  });
});
