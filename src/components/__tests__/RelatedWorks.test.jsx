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
  resultToRelatedWork,
  searchCatalogue,
  unlockRelatedWork,
} from "../../utils/catalogueSearch";
import { lookupDoi, SOURCES } from "../../utils/doiLookup";
import {
  recordInitiative,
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

// Keep the real DOI parser; only the lookup (network) is faked
jest.mock("../../utils/doiLookup", () => ({
  ...jest.requireActual("../../utils/doiLookup"),
  lookupDoi: jest.fn(),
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

describe("<RelatedWorks /> locks on catalogue picks", () => {
  const form = (wrapper) => wrapper.find(RelatedWorkForm);
  const titleInputs = (wrapper) => form(wrapper).find(BilingualTextInput).find(TextField);
  const identifierInput = (wrapper) =>
    form(wrapper).find(TextField).filterWhere((f) => f.props().name === undefined).last();
  // The form's two selects, in order: identifier type, relation type
  const typeSelect = (wrapper) => form(wrapper).find(SelectInput).at(0);
  const relationSelect = (wrapper) => form(wrapper).find(SelectInput).at(1);
  const card = (wrapper) => wrapper.find('[data-testid="selected-record"]').hostNodes();
  const cardX = (wrapper) =>
    wrapper.find(IconButton).filterWhere((b) => b.props()["aria-label"] === "clear selection");

  const pickNew = (record) => {
    const wrapper = mount(<StatefulRelatedWorks />);
    clickAddResource(wrapper);
    pick(wrapper, record);
    return wrapper;
  };

  it("locks the title, identifier and declared identifier type, not the relation", () => {
    const wrapper = pickNew(recordWithDoi);

    titleInputs(wrapper).forEach((input) => expect(input.props().disabled).toBe(true));
    expect(identifierInput(wrapper).props().disabled).toBe(true);
    expect(typeSelect(wrapper).props().disabled).toBe(true);
    expect(relationSelect(wrapper).props().disabled).toBe(false);
  });

  it("shows locked fields on a grey background (keeping dark text), not editable ones", () => {
    const wrapper = pickNew(recordWithoutIdentifier);
    // makeStyles class names look like "makeStyles-locked-12"
    const greyed = (field) =>
      field.parents("div").someWhere((d) => /locked/.test(d.props().className || ""));

    expect(greyed(identifierInput(wrapper))).toBe(true);
    expect(greyed(typeSelect(wrapper))).toBe(false);
    expect(greyed(relationSelect(wrapper))).toBe(false);
  });

  it("leaves the identifier type editable when the catalogue doesn't declare it", () => {
    const wrapper = pickNew(recordWithoutIdentifier);

    expect(identifierInput(wrapper).props().disabled).toBe(true);
    expect(typeSelect(wrapper).props().disabled).toBe(false);
  });

  it("keeps the locks and the card after a reload (from the saved related work)", () => {
    const saved = { ...resultToRelatedWork(recordWithDoi), association_type: "Cites" };
    const wrapper = mount(<StatefulRelatedWorks initial={[saved]} />);

    expect(card(wrapper).text()).toContain("Endeavour South Current Meter Deployed 2019-05-12");
    expect(wrapper.find(RelatedWorkSearch).find(Autocomplete).exists()).toBe(false);
    expect(identifierInput(wrapper).props().disabled).toBe(true);
  });

  it("the card's X unlocks every field and keeps the values", () => {
    const wrapper = pickNew(recordWithDoi);

    act(() => {
      cardX(wrapper).props().onClick();
    });
    wrapper.update();

    const { resource: unlocked } = form(wrapper).props();
    expect(unlocked).not.toHaveProperty("catalogue_locked");
    expect(unlocked.code).toBe("https://doi.org/10.34943/a6b1963d-034d-4ea3-9615-8063920b743c");
    expect(unlocked.authority).toBe("DOI");
    titleInputs(wrapper).forEach((input) => expect(input.props().disabled).toBe(false));
    expect(identifierInput(wrapper).props().disabled).toBe(false);
    expect(typeSelect(wrapper).props().disabled).toBe(false);
    expect(wrapper.find(RelatedWorkSearch).find(Autocomplete).exists()).toBe(true);
  });

  it("a collection also locks the 'is part of' relation and shows a Collection badge", () => {
    const wrapper = pickNew(recordInitiative);

    const { resource: work } = form(wrapper).props();
    expect(work.initiative_type).toBe("collection");
    expect(work.association_type).toBe("IsPartOf");
    expect(relationSelect(wrapper).props().disabled).toBe(true);
    expect(card(wrapper).find('[data-testid="collection-badge"]').exists()).toBe(true);
  });

  it("a new pick on a former collection drops its initiative type", () => {
    const wrapper = pickNew(recordInitiative);
    act(() => {
      cardX(wrapper).props().onClick();
    });
    wrapper.update();

    pick(wrapper, recordWithDoi);

    expect(form(wrapper).props().resource).not.toHaveProperty("initiative_type");
  });

  it("'Enter manually' items have no locks", () => {
    const wrapper = mount(<StatefulRelatedWorks />);
    clickAddResource(wrapper);
    act(() => {
      enterManuallyButton(wrapper).props().onClick();
    });
    wrapper.update();

    expect(identifierInput(wrapper).props().disabled).toBe(false);
    expect(form(wrapper).props().resource).not.toHaveProperty("initiative_type");
  });

  it("a duplicate of a locked item is unlocked", () => {
    const saved = resultToRelatedWork(recordInitiative);
    const updateResources = jest.fn();
    const wrapper = mount(
      <RelatedWorks resources={[saved]} updateResources={updateResources} />
    );

    act(() => {
      wrapper.find(IconButton).filterWhere((b) => b.find("svg").length > 0).at(0).props().onClick();
    });

    const copy = lastUpdate(updateResources)[1];
    expect(copy.title.en).toBe("Bedford Basin Monitoring Program (Copy)");
    expect(copy).not.toHaveProperty("catalogue_locked");
    expect(copy).not.toHaveProperty("initiative_type");
  });

  it("the trash icon still removes a locked item", () => {
    const saved = resultToRelatedWork(recordWithDoi);
    const updateResources = jest.fn();
    const wrapper = mount(
      <RelatedWorks resources={[saved]} updateResources={updateResources} />
    );

    act(() => {
      wrapper.find(IconButton).filterWhere((b) => b.find("svg").length > 0).at(1).props().onClick();
    });

    expect(lastUpdate(updateResources)).toEqual([]);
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

  // The card comes from the saved related work, so the search needs one that updates
  const StatefulSearch = ({ onSelect = () => {}, disabled }) => {
    const [work, setWork] = useState({ title: { en: "", fr: "" }, code: "" });
    return (
      <RelatedWorkSearch
        resource={work}
        disabled={disabled}
        onSelect={(fields) => {
          onSelect(fields);
          setWork((current) => ({ ...unlockRelatedWork(current), ...fields }));
        }}
        onUnlock={() => setWork((current) => unlockRelatedWork(current))}
      />
    );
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
    const wrapper = mount(<StatefulSearch onSelect={onSelect} />);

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
    // The catalogue link stays, opening the plain dataset list
    expect(catalogueLink(wrapper).props().href).toBe(`${CATALOGUE_URL}/en/dataset`);
  });

  it("does not search again after a pick", async () => {
    const wrapper = mount(<StatefulSearch />);

    typeText(wrapper, "Endeavour");
    await advance(500);
    pickInSearch(wrapper, recordWithDoi);
    await advance(500);

    expect(searchCatalogue).toHaveBeenCalledTimes(1);
  });

  it("the card's X brings back an empty search box and unlocks the fields", async () => {
    const onSelect = jest.fn();
    const wrapper = mount(<StatefulSearch onSelect={onSelect} />);

    typeText(wrapper, "Endeavour");
    await advance(500);
    pickInSearch(wrapper, recordWithDoi);
    clearSelection(wrapper);

    expect(selectedCard(wrapper).exists()).toBe(false);
    expect(wrapper.find(Autocomplete).props().inputValue).toBe("");
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("searches again after the pick is cleared and new text is typed", async () => {
    const wrapper = mount(<StatefulSearch />);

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
    const wrapper = mount(<StatefulSearch />);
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


    it("mark collections with a Collection badge", async () => {
      const wrapper = mount(<RelatedWorkSearch onSelect={jest.fn()} />);
      await advance(0);
      wrapper.update();

      expect(
        renderRow(wrapper, recordInitiative).find('[data-testid="collection-badge"]').exists()
      ).toBe(true);
      expect(
        renderRow(wrapper, recordWithDoi).find('[data-testid="collection-badge"]').exists()
      ).toBe(false);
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

describe("DOI lookup in the search box", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    searchCatalogue.mockReset();
    lookupDoi.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const advance = async (ms) => {
    await act(async () => {
      jest.advanceTimersByTime(ms);
    });
  };

  const typeInSearch = async (wrapper, text) => {
    act(() => {
      wrapper.find(RelatedWorkSearch).find(Autocomplete).props().onInputChange({}, text, "input");
    });
    await advance(500);
    wrapper.update();
  };

  const options = (wrapper) => wrapper.find(RelatedWorkSearch).find(Autocomplete).props().options;
  const renderRow = (wrapper, option) =>
    mount(<div>{wrapper.find(Autocomplete).props().renderOption(option)}</div>);
  const card = (wrapper) => wrapper.find('[data-testid="selected-record"]').hostNodes();

  // What lookupDoi returns for a DOI found in DataCite (English title only)
  const dataciteHit = {
    source: SOURCES.datacite,
    relatedWork: {
      title: { en: "Annonaceae Juss., Gen. Pl. 1789: 283 (Jussieu 1789", fr: "" },
      code: "https://doi.org/10.5281/zenodo.23768743",
      authority: "DOI",
      picked_from: SOURCES.datacite,
      catalogue_locked: ["code", "authority"],
    },
  };

  const newItem = () => {
    const wrapper = mount(<StatefulRelatedWorks />);
    clickAddResource(wrapper);
    return wrapper;
  };

  it("looks up a pasted DOI instead of searching titles", async () => {
    lookupDoi.mockResolvedValue(dataciteHit);
    const wrapper = newItem();

    await typeInSearch(wrapper, "https://doi.org/10.5281/ZENODO.23768743");

    expect(searchCatalogue).not.toHaveBeenCalled();
    expect(lookupDoi).toHaveBeenCalledTimes(1);
    expect(lookupDoi.mock.calls[0][0]).toBe("10.5281/zenodo.23768743");
    expect(options(wrapper)).toHaveLength(1);
  });

  it("still searches titles for ordinary text", async () => {
    searchCatalogue.mockResolvedValue({ count: 0, results: [] });
    const wrapper = newItem();

    await typeInSearch(wrapper, "Bedford Basin");

    expect(lookupDoi).not.toHaveBeenCalled();
    expect(searchCatalogue).toHaveBeenCalledTimes(1);
  });

  it("shows the source on a DataCite result row", async () => {
    lookupDoi.mockResolvedValue(dataciteHit);
    const wrapper = newItem();

    await typeInSearch(wrapper, "10.5281/zenodo.23768743");

    const row = renderRow(wrapper, options(wrapper)[0]);
    expect(row.text()).toContain("Annonaceae Juss.");
    expect(row.text()).toContain("DataCite");
  });

  it("shows 'CIOOS catalogue' and the organization on a catalogue result row", async () => {
    lookupDoi.mockResolvedValue({ source: SOURCES.catalogue, record: recordWithDoi });
    const wrapper = newItem();

    await typeInSearch(wrapper, "10.34943/a6b1963d-034d-4ea3-9615-8063920b743c");

    const row = renderRow(wrapper, options(wrapper)[0]);
    expect(row.text()).toContain("CIOOS catalogue · Ocean Networks Canada Society");
  });

  it("a DataCite pick fills the DOI, locks identifier and type, and leaves the title editable", async () => {
    lookupDoi.mockResolvedValue(dataciteHit);
    const wrapper = newItem();
    await typeInSearch(wrapper, "10.5281/zenodo.23768743");

    pick(wrapper, options(wrapper)[0]);

    const { resource: work } = wrapper.find(RelatedWorkForm).props();
    expect(work.code).toBe("https://doi.org/10.5281/zenodo.23768743");
    expect(work.authority).toBe("DOI");
    expect(work.title.en).toBe("Annonaceae Juss., Gen. Pl. 1789: 283 (Jussieu 1789");
    expect(work.picked_from).toBe(SOURCES.datacite);
    wrapper
      .find(RelatedWorkForm)
      .find(BilingualTextInput)
      .find(TextField)
      .forEach((input) => expect(input.props().disabled).toBe(false));
    expect(card(wrapper).text()).toContain("DataCite · doi.org/10.5281/zenodo.23768743");
  });

  it("a catalogue pick after clearing a DataCite pick names the catalogue again", async () => {
    lookupDoi.mockResolvedValue(dataciteHit);
    const wrapper = newItem();
    await typeInSearch(wrapper, "10.5281/zenodo.23768743");
    pick(wrapper, options(wrapper)[0]);
    act(() => {
      wrapper
        .find(IconButton)
        .filterWhere((b) => b.props()["aria-label"] === "clear selection")
        .props()
        .onClick();
    });
    wrapper.update();

    pick(wrapper, recordWithDoi);

    expect(wrapper.find(RelatedWorkForm).props().resource).not.toHaveProperty("picked_from");
    expect(card(wrapper).text()).toContain("CIOOS catalogue");
  });

  it("shows only a 'DOI not found' row when no source knows the DOI", async () => {
    lookupDoi.mockResolvedValue(null);
    const wrapper = newItem();

    await typeInSearch(wrapper, "10.9999/does-not-exist");

    expect(options(wrapper)).toEqual([{ notFound: "doiNotFound" }]);
  });
});

describe("search messages", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    searchCatalogue.mockReset();
    lookupDoi.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const advance = async (ms) => {
    await act(async () => {
      jest.advanceTimersByTime(ms);
    });
  };

  const mountSearch = () =>
    mount(<RelatedWorkSearch onSelect={jest.fn()} onManual={jest.fn()} />);

  const typeText = async (wrapper, text) => {
    act(() => {
      wrapper.find(Autocomplete).props().onInputChange({}, text, "input");
    });
    await advance(500);
    wrapper.update();
  };

  const message = (wrapper) => wrapper.find('[data-testid="search-message"]').hostNodes();
  const dropdownOptions = (wrapper) => wrapper.find(Autocomplete).props().options;
  // Renders a dropdown row the way the Autocomplete would
  const renderRow = (wrapper, option) =>
    mount(<div>{wrapper.find(Autocomplete).props().renderOption(option)}</div>);
  // The text of the single "not found" row, or null when the dropdown has real results
  const notFoundRow = (wrapper) => {
    const rows = dropdownOptions(wrapper);
    const autocomplete = wrapper.find(Autocomplete).props();
    if (rows.length !== 1 || !autocomplete.getOptionDisabled(rows[0])) return null;
    return renderRow(wrapper, rows[0]).text();
  };

  // A request that never answers, but rejects like fetch when its signal is aborted
  const hanging = (text, { signal }) =>
    new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => {
        const error = new Error("aborted");
        error.name = "AbortError";
        reject(error);
      });
    });

  it("shows nothing before the user types", () => {
    const wrapper = mountSearch();

    expect(message(wrapper)).toHaveLength(0);
    expect(dropdownOptions(wrapper)).toEqual([]);
  });

  it("shows a 'No results found' row in the dropdown that can't be picked", async () => {
    searchCatalogue.mockResolvedValue({ count: 0, results: [] });
    const onSelect = jest.fn();
    const wrapper = mount(<RelatedWorkSearch onSelect={onSelect} onManual={jest.fn()} />);

    await typeText(wrapper, "zzqqxx");

    expect(notFoundRow(wrapper)).toBe("No results found");
    // The grey row fills the dropdown, with no white list padding around it
    expect(wrapper.find(Autocomplete).props().ListboxProps.style.padding).toBe(0);
    // Not shown under the box, and the input keeps the typed text (the row has no label)
    expect(message(wrapper)).toHaveLength(0);
    expect(wrapper.find(Autocomplete).props().getOptionLabel(dropdownOptions(wrapper)[0])).toBe("");
    // No "Showing N of total" footer for it
    expect(wrapper.find(Autocomplete).text()).not.toContain("Showing");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("says the DOI was not found when neither the catalogue nor DataCite has it", async () => {
    lookupDoi.mockResolvedValue(null);
    const wrapper = mountSearch();

    await typeText(wrapper, "10.9999/does-not-exist");

    expect(notFoundRow(wrapper)).toBe("DOI not found in the CIOOS catalogue or DataCite");
    expect(message(wrapper)).toHaveLength(0);
  });

  it("shows no message when there are results", async () => {
    searchCatalogue.mockResolvedValue({ count: 1, results: [recordWithDoi] });
    const wrapper = mountSearch();

    await typeText(wrapper, "Endeavour");

    expect(message(wrapper)).toHaveLength(0);
    expect(notFoundRow(wrapper)).toBeNull();
    // Real results keep the list's usual padding
    expect(wrapper.find(Autocomplete).props().ListboxProps).toBeUndefined();
  });

  it("says the search is unavailable when the request fails, keeping Enter manually", async () => {
    searchCatalogue.mockRejectedValue(new Error("Catalogue search failed: HTTP 500"));
    const wrapper = mountSearch();

    await typeText(wrapper, "Endeavour");

    expect(message(wrapper).text()).toContain("Search unavailable");
    // The error stays under the box, not in the dropdown
    expect(dropdownOptions(wrapper)).toEqual([]);
    expect(enterManuallyButton(wrapper)).toHaveLength(1);
  });

  it("says the search is unavailable when the DOI lookup fails", async () => {
    lookupDoi.mockRejectedValue(new Error("DataCite DOI lookup failed: HTTP 503"));
    const wrapper = mountSearch();

    await typeText(wrapper, "10.5281/zenodo.1");

    expect(message(wrapper).text()).toContain("Search unavailable");
  });

  it("gives up after 10 seconds without an answer", async () => {
    searchCatalogue.mockImplementation(hanging);
    const wrapper = mountSearch();

    await typeText(wrapper, "Endeavour");
    await advance(9900);
    wrapper.update();
    expect(message(wrapper)).toHaveLength(0);
    expect(wrapper.find(Autocomplete).props().loading).toBe(true);

    await advance(100);
    wrapper.update();
    expect(message(wrapper).text()).toContain("Search unavailable");
    expect(wrapper.find(Autocomplete).props().loading).toBe(false);
    expect(searchCatalogue.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it("shows no error when a request is cancelled because the text changed", async () => {
    searchCatalogue.mockImplementationOnce(hanging);
    searchCatalogue.mockResolvedValueOnce({ count: 1, results: [recordWithDoi] });
    const wrapper = mountSearch();

    await typeText(wrapper, "Endea");
    await typeText(wrapper, "Endeavour");

    expect(searchCatalogue.mock.calls[0][1].signal.aborted).toBe(true);
    expect(message(wrapper)).toHaveLength(0);
    expect(wrapper.find(Autocomplete).props().options).toEqual([recordWithDoi]);
  });

  it("removes the 'No results found' row as soon as the user types again", async () => {
    searchCatalogue.mockResolvedValue({ count: 0, results: [] });
    const wrapper = mountSearch();
    await typeText(wrapper, "zzqqxx");
    expect(notFoundRow(wrapper)).toBe("No results found");

    act(() => {
      wrapper.find(Autocomplete).props().onInputChange({}, "zzqqxxy", "input");
    });
    wrapper.update();

    expect(dropdownOptions(wrapper)).toEqual([]);
  });

  it("hides the 'Search unavailable' message as soon as the user types again", async () => {
    searchCatalogue.mockRejectedValue(new Error("Catalogue search failed: HTTP 500"));
    const wrapper = mountSearch();
    await typeText(wrapper, "Endeavour");

    act(() => {
      wrapper.find(Autocomplete).props().onInputChange({}, "Endeavours", "input");
    });
    wrapper.update();

    expect(message(wrapper)).toHaveLength(0);
  });
});
