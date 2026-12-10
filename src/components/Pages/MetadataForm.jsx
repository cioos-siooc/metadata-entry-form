/* eslint-disable react/jsx-props-no-spreading */
import React from "react";
import {
  Box,
  CircularProgress,
  Snackbar,
  Alert,
  Drawer,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import {
  getDatabase,
  ref,
  child,
  onValue,
  update,
  push,
} from "firebase/database";

import FormClassTemplate from "./FormClassTemplate";
import { I18n } from "../I18n";
import NotFound from "./NotFound";

import SimpleModal from "../FormComponents/SimpleModal";
import StartTab from "../Tabs/StartTab";
import ContactTab from "../Tabs/ContactTab";
import ResourcesTab from "../Tabs/ResourcesTab";
import IdentificationTab from "../Tabs/IdentificationTab";
import PlatformTab from "../Tabs/PlatformTab";
import SpatialTab from "../Tabs/SpatialTab";
import SubmitTab from "../Tabs/SubmitTab";
import {
  ReviewButton,
  ReviewPanel,
  mergeSuggested,
  scrollToField,
  setFindingStatus,
  useRunReview,
} from "../FormComponents/ReviewFindings";
import TaxaTab from "../Tabs/TaxaTab";

import FormShell from "../FormShell/FormShell";
import FormShellSections from "../FormShell/useFormSections";

import { auth, getAuth, onAuthStateChanged } from "../../auth";
import firebase from "../../firebase";
import { firebaseToJSObject, trimStringsInObject } from "../../utils/misc";
import {
  submitRecord,
  getRegionProjects,
  standardizeRecord,
} from "../../utils/firebaseRecordFunctions";
import { UserContext } from "../../providers/UserProvider";
import { percentValid } from "../../utils/validate";

import { getBlankRecord } from "../../utils/blankRecord";
import { normalizePrefilledRecord } from "../../utils/createRecordFromSource";
import performUpdateDraftDoi, { canPushFormToDoi } from "../../utils/doiUpdate";

function SectionSwitcher({ sections, activeSection, render }) {
  return (
    <Box>
      {sections.map((section) =>
        section.id === activeSection ? (
          <Box
            key={section.id}
            role="tabpanel"
            id={`section-panel-${section.id}`}
          >
            {render(section.id)}
          </Box>
        ) : null,
      )}
    </Box>
  );
}

export class MetadataForm extends FormClassTemplate {
  constructor(props) {
    super(props);

    this.state = {
      projects: [],
      record: getBlankRecord(),

      // contacts saved by user (not the ones saved in the record)
      // kept in firebase object format instead of array
      userContacts: {},

      // UI state:
      loading: false,
      tabIndex: "start",

      // whether the 'save' icon button is greyed out or not
      saveDisabled: true,

      highlightMissingRequireFields: false,

      editorInfo: { email: "", displayName: "" },
      loggedInUserCanEditRecord: false,
      saveIncompleteRecordModalOpen: false,
      doiUpdated: false,
      doiError: false,

      // automated review: drawer open (?review=1 deep-links it), and findings whose fix was
      // applied in the form but not saved yet (their status is written on save)
      reviewOpen: new URLSearchParams(props.search).get("review") === "1",
      pendingApplied: [],
    };
  }

  componentDidMount() {
    const { match, locationState } = this.props;
    this.setState({ loading: true });
    const database = getDatabase(firebase);

    this.unsubscribe = onAuthStateChanged(getAuth(firebase), async (user) => {
      if (user) {
        const { region, recordID } = match.params;
        const isNewRecord = match.url.endsWith("new");
        // could be viewer or reviewer
        const loggedInUserID = user.uid;
        const recordUserID = isNewRecord ? loggedInUserID : match.params.userID;
        const loggedInUserOwnsRecord = loggedInUserID === recordUserID;
        const { isReviewer } = this.context;

        this.setState({
          projects: await getRegionProjects(region),
          loggedInUserID: user.uid,
        });
        let editorInfo;
        // get info of the person openeing the record
        const editorDataRef = child(
          ref(database, `${region}/users`),
          loggedInUserID,
        );
        const userinfoRef = child(editorDataRef, "userinfo");
        onValue(userinfoRef, (userinfo) => {
          editorInfo = userinfo.toJSON();

          this.setState({ editorInfo });
        });
        this.listenerRefs.push(userinfoRef);

        // get info of the original author of record
        const userDataRef = ref(database, `${region}/users/${recordUserID}`);

        // get contacts
        const editorContactsRef = child(editorDataRef, "contacts");

        onValue(editorContactsRef, (contactsFB) => {
          const userContacts = contactsFB.toJSON();
          Object.entries(userContacts || {}).forEach(([k, v]) => {
            // eslint-disable-next-line no-param-reassign
            v.contactID = k;
          });
          this.setState({ userContacts });
        });
        this.listenerRefs.push(editorContactsRef);

        // get instruments
        const editorInstrumentsRef = child(editorDataRef, "instruments");

        onValue(editorInstrumentsRef, (instrumentsFB) => {
          const userInstruments = instrumentsFB.toJSON();
          Object.entries(userInstruments || {}).forEach(([k, v]) => {
            // eslint-disable-next-line no-param-reassign
            v.instrumentID = k;
          });
          this.setState({ userInstruments });
        });
        this.listenerRefs.push(editorInstrumentsRef);

        // get platforms
        const editorPlatformsRef = child(editorDataRef, "platforms");

        onValue(editorPlatformsRef, (platformsFB) => {
          const userPlatforms = platformsFB.toJSON();
          Object.entries(userPlatforms || {}).forEach(([k, v]) => {
            // eslint-disable-next-line no-param-reassign
            v.instrumentID = k;
          });
          this.setState({ userPlatforms });
        });
        this.listenerRefs.push(editorPlatformsRef);

        // if recordID is set then the user is editing an existing record
        if (isNewRecord) {
          // Started from an existing DOI/OBIS/PDC record. It stays in memory
          // like any other new record, so the user reviews it before saving.
          const prefill = locationState?.prefillRecord;

          this.setState({
            loading: false,
            loggedInUserCanEditRecord: true,
            ...(prefill && {
              record: standardizeRecord(
                normalizePrefilledRecord(prefill),
                null,
                null,
                "",
              ),
            }),
          });
        } else {
          const recRef = child(userDataRef, `records/${recordID}`);
          onValue(recRef, (recordFireBase) => {
            // Record not found, eg a bad link
            const recordFireBaseObj = recordFireBase.toJSON();
            if (!recordFireBaseObj) {
              this.setState({ loading: false, record: null });

              return;
            }
            const record = firebaseToJSObject(recordFireBaseObj);

            // Older records store `true`, newer ones store the recipient's email.
            const loggedInUserIsSharedWith = Boolean(
              record.sharedWith && record.sharedWith[loggedInUserID],
            );

            const loggedInUserCanEditRecord =
              isReviewer || loggedInUserOwnsRecord || loggedInUserIsSharedWith;

            // When only qa changed (review results, or an Apply/Ignore/Reject status), keep
            // unsaved edits and take just qa; otherwise Apply's edit is wiped by its own write.
            const { qa, ...withoutQa } = record;
            const onlyQaChanged =
              this.lastLoadedRecord === JSON.stringify(withoutQa);
            this.lastLoadedRecord = JSON.stringify(withoutQa);
            this.setState(({ record: current, pendingApplied }) => {
              const keepEdits = onlyQaChanged && current?.recordID === recordID;
              return {
                record: keepEdits
                  ? { ...current, qa }
                  : standardizeRecord(record, null, null, recordID),
                // a reset discards unsaved Applies, so they mustn't be marked applied on save
                pendingApplied: keepEdits ? pendingApplied : [],
                loggedInUserCanEditRecord,
              };
            });

            this.setState({ loading: false });
          });
          this.listenerRefs.push(recRef);
        }
      }
    });
  }

  toggleModal = (modalName, state, key = "", userID) => {
    this.setState({ modalKey: key, [modalName]: state, modalUserID: userID });
  };

  // genereric handler for updating state, used by most form components
  // generic event handler
  handleUpdateRecord = (key) => (event) =>
    this.updateRecord(key)(event.target.value);

  // a second genereric handler components that dont use onChange
  // generic state updater creator
  // Setting a field to its current value is a no-op: some tabs re-sync fields from effects on
  // every render (e.g. DOIInput's status check), which would otherwise mark a just-saved
  // record unsaved again (and re-render in a loop).
  updateRecord = (key) => (value) => {
    this.setState(({ record }) =>
      record[key] === value
        ? null
        : { record: { ...record, [key]: value }, saveDisabled: false },
    );
  };

  saveUpdateContact(contact) {
    const { contactID } = contact;
    const { match } = this.props;
    const { region } = match.params;
    const database = getDatabase(firebase);

    const contactsRef = ref(
      database,
      `${region}/users/${auth.currentUser.uid}/contacts`,
    );

    // existing contact
    if (contactID) {
      update(child(contactsRef, contactID), contact);
      return contactID;
    }
    // new contact

    return push(contactsRef, contact).key;
  }

  async handleUpdateDraftDOI() {
    const { match } = this.props;
    const { region, language } = match.params;
    const { record } = this.state;
    const { datacitePrefix, isReviewer, isAdmin } = this.context;

    // Keep a reviewer's draft DOI in sync on submit. updateDraftDoi is
    // reviewer/admin-only server-side, registered/findable DOIs are only
    // updated on publish, and a DataCite failure must not block the submit.
    try {
      if ((isReviewer || isAdmin) && canPushFormToDoi(record, datacitePrefix)) {
        const statusCode = await performUpdateDraftDoi(
          record,
          region,
          language,
          datacitePrefix,
        );

        if (statusCode === 200) {
          this.state.doiUpdated = true;
        } else {
          this.state.doiError = true;
        }
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("Error updating draft DOI: ", err);
      this.state.doiError = true;
    }
  }

  handleSaveUpdateInstrument(instrument) {
    const { id } = instrument;
    const { match } = this.props;

    const { region } = match.params;

    const database = getDatabase(firebase);
    const instrumentsRef = ref(
      database,
      `${region}/users/${auth.currentUser.uid}/instruments`,
    );

    // existing instrument
    if (id) {
      update(child(instrumentsRef, id), instrument);
      return id;
    }
    // new instrument
    // eslint-disable-next-line no-debugger
    debugger;

    return push(instrumentsRef, instrument).key;
  }

  handleSaveUpdatePlatform(platform) {
    const { id } = platform;
    const { match } = this.props;

    const { region } = match.params;

    const database = getDatabase(firebase);
    const platformRef = ref(
      database,
      `${region}/users/${auth.currentUser.uid}/platforms`,
    );

    // existing instrument
    if (id) {
      update(child(platformRef, id), platform);
      return id;
    }
    // new instrument

    return push(platformRef, platform).key;
  }

  async handleSubmitRecord() {
    const { match } = this.props;
    const { region, userID } = match.params;
    const isNewRecord = match.url.endsWith("new");
    const { record } = this.state;

    // Bit of logic here to decide if this is a user submitting their own form
    // or a reviewer submitting it
    const loggedInUserID = auth.currentUser.uid;
    const recordUserID = isNewRecord ? loggedInUserID : userID;

    const recordID = await this.handleSaveClick();
    await this.handleUpdateDraftDOI();

    return submitRecord(region, recordUserID, recordID, "submitted", record);
  }

  // userOKedRecordDemotion - user has clicked that they understand that their record will be
  // changed from published to draft since the record is incomplete
  async handleSaveClick(userOKedRecordDemotion = false) {
    const { match, history } = this.props;
    const { language, region } = match.params;
    const userID = match.params.userID || auth.currentUser.uid;
    const database = getDatabase(firebase);

    const recordsRef = ref(database, `${region}/users/${userID}/records`);

    // remove userContacts since they get saved elsewhere
    const { editorInfo } = this.state;

    // trim whitespace from all srtings in record
    const record = trimStringsInObject(this.state.record);

    // record doesn't have required fieds filled
    const recordIsComplete = percentValid(record) === 1;

    if (record.status === "published" && !recordIsComplete) {
      // if userOKedRecordDemotion is set, user has acknowledge that record will be demoted to draft
      if (userOKedRecordDemotion) {
        record.status = "";
      } else {
        // display warning modal
        this.toggleModal("saveIncompleteRecordModalOpen", true);

        return;
      }
    }
    // created is really "last updated"
    record.created = new Date().toISOString();

    // having userID down here makes it easier to transfer records
    record.userID = userID;

    record.region = region;

    record.lastEditedBy = editorInfo;
    // Taken before writing: the record listener drops pendingApplied when the save echoes back.
    const { pendingApplied } = this.state;
    let recordID;
    if (record.recordID) {
      recordID = record.recordID;
      // qa is written by the review functions only; the rules reject it from clients.
      const { qa, ...recordWithoutQa } = record;
      await update(
        child(recordsRef, record.recordID),
        // using blankRecord here in case there are new fields that the old record didn't have
        { ...getBlankRecord(), ...recordWithoutQa },
      );
    } else {
      // new record
      const newNode = await push(recordsRef, record);

      // cheesy workaround to the issue of push() not saving dates
      await update(newNode, record);
      recordID = newNode.key;
      this.setState({
        record: { ...record, recordID },
      });
      history.push(`/${language}/${region}/${userID}/${recordID}`);
    }

    if (pendingApplied.length) {
      await Promise.all(
        pendingApplied.map((id) =>
          setFindingStatus(region, userID, recordID, id, { status: "applied" }),
        ),
      );
      this.setState(({ pendingApplied: current }) => ({
        pendingApplied: current.filter((id) => !pendingApplied.includes(id)),
      }));
    }

    // regnerate XML on save
    if (["submitted", "published"].includes(record.status)) {
      const { regenerateXMLforRecord } = this.context;

      const path = `${region}/${userID}/${recordID}`;
      const { status, filename } = record;

      regenerateXMLforRecord({ path, status, filename, region });
    }

    this.setState({ saveDisabled: true, savedSnackbarOpen: true });
    // if (match.url.endsWith("new")) {
    // set the URL so its shareable
    // }
    // eslint-disable-next-line consistent-return
    return recordID;
  }

  render() {
    const { match } = this.props;
    const { language } = match.params;
    const { isReviewer, isAdmin } = this.context;

    const {
      userContacts,
      userInstruments,
      userPlatforms,
      tabIndex,
      record,
      saveDisabled,
      loading,
      highlightMissingRequireFields,
      loggedInUserCanEditRecord,
      saveIncompleteRecordModalOpen,
      projects,
      loggedInUserID,
      reviewOpen,
      pendingApplied,
    } = this.state;

    if (!record) {
      return <NotFound />;
    }

    const disabled = !loggedInUserCanEditRecord;

    const tabProps = {
      highlightMissingRequireFields,
      disabled,
      record,
      handleUpdateRecord: this.handleUpdateRecord,
      updateRecord: this.updateRecord,
      userID: loggedInUserID,
    };

    if (loading) {
      return (
        <Box sx={{ display: "flex", justifyContent: "center", p: 6 }}>
          <CircularProgress />
        </Box>
      );
    }

    const activeSection = tabIndex || "start";
    const saveButtonDisabled =
      saveDisabled || !(record.title?.en || record.title?.fr) || disabled;

    const renderSection = (sectionId) => {
      switch (sectionId) {
        case "start":
          return <StartTab {...tabProps} />;
        case "identification":
          return <IdentificationTab {...tabProps} projects={projects} />;
        case "taxa":
          return <TaxaTab {...tabProps} />;
        case "spatial":
          return <SpatialTab {...tabProps} />;
        case "contact":
          return (
            <ContactTab
              userContacts={userContacts}
              saveToContacts={(c) => this.saveUpdateContact(c)}
              {...tabProps}
            />
          );
        case "distribution":
          return <ResourcesTab {...tabProps} />;
        case "platform":
          return (
            <PlatformTab
              userInstruments={userInstruments}
              saveUpdateInstrument={(c) => this.handleSaveUpdateInstrument(c)}
              userPlatforms={userPlatforms}
              saveUpdatePlatform={(c) => this.handleSaveUpdatePlatform(c)}
              {...tabProps}
            />
          );
        case "submit":
          return (
            <SubmitTab
              {...tabProps}
              doiUpdated={this.state.doiUpdated}
              doiError={this.state.doiError}
              submitRecord={() => this.handleSubmitRecord()}
              onGoToField={(section, key) =>
                this.setState({ tabIndex: section }, () => scrollToField(key))
              }
            />
          );
        default:
          return null;
      }
    };

    return (
      <FormShellWrapper
        record={record}
        language={language}
        loggedInUserCanEditRecord={loggedInUserCanEditRecord}
        activeSection={activeSection}
        onSectionChange={(id) => this.setState({ tabIndex: id })}
        dirty={!saveDisabled}
        saving={false}
        saveDisabled={saveButtonDisabled}
        onSave={() => this.handleSaveClick()}
        isReviewer={isReviewer}
        overflowActions={[]}
        renderSection={renderSection}
        review={
          (isReviewer || isAdmin) && {
            unsaved: !saveDisabled,
            open: reviewOpen,
            onOpenChange: (open) => this.setState({ reviewOpen: open }),
            pendingApplied,
            onApplySuggested: (finding) =>
              this.setState(({ record: current, pendingApplied: pending }) => ({
                record: mergeSuggested(current, finding.suggested),
                pendingApplied: [...pending, finding.id],
                saveDisabled: false,
              })),
            onGoToTab: (tab, key) =>
              this.setState({ tabIndex: tab }, () => scrollToField(key)),
          }
        }
        modal={
          <SimpleModal
            open={saveIncompleteRecordModalOpen}
            modalQuestion={
              <I18n en="Save as a draft?" fr="Enregistrer comme brouillon ?" />
            }
            detail={
              <I18n
                en="This record is missing required fields. Saving it now returns it to draft, and it will need to be submitted again."
                fr="Il manque des champs obligatoires dans cet enregistrement. L'enregistrer maintenant le remet en brouillon, et il devra être soumis à nouveau."
              />
            }
            confirmLabel={
              <I18n en="Save as draft" fr="Enregistrer en brouillon" />
            }
            onClose={() => {
              this.toggleModal("saveIncompleteRecordModalOpen", false);
            }}
            onAccept={() => {
              this.handleSaveClick(true);
              this.toggleModal("saveIncompleteRecordModalOpen", false);
            }}
          />
        }
        savedSnackbarOpen={this.state.savedSnackbarOpen}
        onCloseSavedSnackbar={() => this.setState({ savedSnackbarOpen: false })}
      />
    );
  }
}
MetadataForm.contextType = UserContext;

// Bridge between the class component and the FormShell hook-based UI.
function FormShellWrapper({
  record,
  language,
  loggedInUserCanEditRecord,
  activeSection,
  onSectionChange,
  dirty,
  saving,
  saveDisabled,
  onSave,
  isReviewer,
  overflowActions,
  renderSection,
  modal,
  savedSnackbarOpen,
  onCloseSavedSnackbar,
  review,
}) {
  const sections = FormShellSections({
    record,
    language,
    loggedInUserCanEditRecord,
  });
  // Inline beside the form only from lg: below that the app nav is already a
  // drawer, and a 400px column left the form a ~240px sliver at md.
  const wide = useMediaQuery(useTheme().breakpoints.up("lg"));
  const runReview = useRunReview();
  const reviewPanel = review && (
    <ReviewPanel
      record={record}
      unsaved={review.unsaved}
      loading={runReview.loading}
      error={runReview.error}
      onRun={runReview.run}
      canRun={runReview.canRun}
      pendingApplied={review.pendingApplied}
      onApplySuggested={review.onApplySuggested}
      onGoToTab={(tab, key) => {
        if (!wide) review.onOpenChange(false); // the drawer covers the form on small screens
        review.onGoToTab(tab, key);
      }}
      onClose={() => review.onOpenChange(false)}
    />
  );

  const title = (language && record.title?.[language]) || "";

  return (
    <>
      {modal}
      <FormShell
        sections={sections}
        activeSection={activeSection}
        onSectionChange={onSectionChange}
        headerProps={{
          title,
          status: record.status,
          lastEditedDate: record.created,
          lastEditedBy: record.lastEditedBy,
          isReviewer,
          dirty,
          saving,
          saveDisabled,
          onSave,
          overflowActions,
          language,
          extraActions: review && (
            <ReviewButton
              record={record}
              open={review.open}
              loading={runReview.loading}
              onToggle={() => review.onOpenChange(!review.open)}
            />
          ),
        }}
        aside={wide && review?.open ? reviewPanel : null}
        dirty={dirty}
        neverSaved={!record.recordID}
      >
        <SectionSwitcher
          sections={sections}
          activeSection={activeSection}
          render={renderSection}
        />
      </FormShell>
      {review && !wide && (
        <Drawer
          anchor="right"
          open={review.open}
          onClose={() => review.onOpenChange(false)}
          PaperProps={{ sx: { width: { xs: "100%", sm: 400 } } }}
        >
          {reviewPanel}
        </Drawer>
      )}
      <Snackbar
        open={Boolean(savedSnackbarOpen)}
        autoHideDuration={2500}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        onClose={onCloseSavedSnackbar}
      >
        <Alert
          severity="success"
          variant="filled"
          onClose={onCloseSavedSnackbar}
        >
          <I18n en="Saved" fr="Enregistré" />
        </Alert>
      </Snackbar>
    </>
  );
}

// Wrapper component to provide router params and navigate to the class component
const MetadataFormWrapper = (props) => {
  const params = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  // Create a match-like object for compatibility
  const match = {
    params,
    url: location.pathname,
  };

  return (
    <MetadataForm
      {...props}
      match={match}
      history={{ push: navigate }}
      locationState={location.state}
      search={location.search}
    />
  );
};

export default MetadataFormWrapper;
