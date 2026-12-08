import React, { useState } from "react";
import {
  Add,
  Delete,
  FileCopy,
  DragHandle as DragHandleIcon,
} from "@mui/icons-material";
import {
  SortableList,
  SortableItem,
  DragHandle,
  arrayMove,
  useStableItemIds,
} from "./SortableList";
import {
  Button,
  Grid,
  Paper,
  List,
  ListItem,
  ListItemText,
  ListItemSecondaryAction,
  IconButton,
  Typography,
  Tooltip,
} from "@mui/material";
import { useParams } from "react-router-dom";
import { En, Fr, I18n } from "../I18n";

import RelatedWorkForm from "./RelatedWorkForm";
import RelatedWorkSearch from "./RelatedWorkSearch";
import { deepCopy, deepEquals } from "../../utils/misc";
import { unlockRelatedWork } from "../../utils/catalogueSearch";

const RelatedWorks = ({ updateResources, resources, disabled }) => {
  const getItemId = useStableItemIds("relatedwork");
  const emptyResource = {
    title: { en: "", fr: "" },
    authority: "",
    code: "",
    association_type: "",
    association_type_iso: "",
  };
  const { language } = useParams();
  const [activeResource, setActiveResource] = useState(0);
  // Index of a just-added resource whose form is still hidden: only the search shows
  // until the user picks a result or clicks "Enter manually" (UI state only, never saved).
  // Any other list action clears it, so existing resources always show the form.
  const [hiddenFormIndex, setHiddenFormIndex] = useState(null);
  const [currentResources, setCurrentResources] = useState(resources);
  const resourceStep = resources.length > 0 && resources[activeResource];

  if (!deepEquals(currentResources, resources)) {
    setCurrentResources(resources);
  }

  //  removedIndex is dragStart
  //  addedIndex is dragEnd
  const onDrop = ({ removedIndex, addedIndex }) => {
    setHiddenFormIndex(null);
    if (removedIndex === activeResource) setActiveResource(addedIndex);
    else if (addedIndex <= activeResource && removedIndex > activeResource)
      setActiveResource(activeResource + 1);

    const reorderedContacts = arrayMove(
      currentResources,
      removedIndex,
      addedIndex,
    );
    updateResources(reorderedContacts);
  };

  function addResource() {
    updateResources(resources.concat(deepCopy(emptyResource)));
    setActiveResource(resources.length);
    setHiddenFormIndex(resources.length);
  }

  function selectResource(i) {
    setActiveResource(i);
    setHiddenFormIndex(null);
  }

  // removes the resource section from the list at index i
  function removeResource(i) {
    setHiddenFormIndex(null);
    updateResources(resources.filter((e, index) => index !== i));
    if (resources.length) setActiveResource(resources.length - 2);
  }

  function duplicateResource(i) {
    // The copy's title changes, so it is no longer the catalogue record: unlocked
    const duplicatedResource = unlockRelatedWork(deepCopy(resources[i]));
    if (duplicatedResource.title?.en) {
      duplicatedResource.title.en += " (Copy)";
    }
    if (duplicatedResource.title?.fr) {
      duplicatedResource.title.fr += " (Copie)";
    }
    updateResources(resources.concat(duplicatedResource));
  }

  function updateActiveResource(updatedResource) {
    const newValue = [...resources];
    newValue[activeResource] = updatedResource;
    updateResources(newValue);
  }

  // A pick replaces the catalogue-provided fields of the active resource. The old
  // identifier type no longer matches the new identifier, so it is cleared; the
  // relation type is the user's choice and is kept (a collection sets its own).
  // Locks and collection membership from an earlier pick are replaced too.
  function applySearchResult(fields) {
    updateActiveResource({
      ...unlockRelatedWork(resourceStep),
      authority: "",
      ...fields,
    });
    setHiddenFormIndex(null);
  }

  // Clearing the pick makes every field editable again; the values stay
  function unlockActiveResource() {
    updateActiveResource(unlockRelatedWork(resourceStep));
  }

  return (
    <Paper variant="outlined" style={{ padding: 10 }}>
      <Grid container direction="row" spacing={1}>
        <Grid size={3}>
          <Grid container direction="column" spacing={2}>
            {resources && resources.length > 0 && (
              <Grid>
                <List>
                  <SortableList
                    items={resources}
                    onDrop={onDrop}
                    getItemId={getItemId}
                  >
                    {resources.map((resourceItem, idx) => {
                      const resourceId = getItemId(resourceItem, idx);
                      return (
                        <SortableItem key={resourceId} id={resourceId}>
                          <ListItem
                            onClick={() => selectResource(idx)}
                            sx={{ cursor: "pointer" }}
                          >
                            <ListItemText
                              primary={
                                <Typography
                                  style={{
                                    fontWeight:
                                      activeResource === idx ? "bold" : "",
                                    marginRight: "72px",
                                  }}
                                >
                                  {idx + 1}.{" "}
                                  {(resourceItem.title[language] ?? "")
                                    .length <= 50
                                    ? (resourceItem.title[language] ?? "")
                                    : `${resourceItem.title[language].substring(0, 50)}...`}
                                </Typography>
                              }
                            />
                            <ListItemSecondaryAction>
                              <Tooltip
                                title={
                                  <I18n en="Duplicate contact" fr="Dupliquer" />
                                }
                              >
                                <span>
                                  <IconButton
                                    onClick={() => duplicateResource(idx)}
                                    edge="end"
                                    aria-label="clone"
                                    disabled={disabled}
                                  >
                                    <FileCopy />
                                  </IconButton>
                                </span>
                              </Tooltip>
                              <Tooltip
                                title={
                                  <I18n
                                    en="Remove from this record"
                                    fr="Supprimer de cet enregistrement"
                                  />
                                }
                              >
                                <span>
                                  <IconButton
                                    onClick={() => removeResource(idx)}
                                    edge="end"
                                    aria-label="clone"
                                    disabled={disabled}
                                  >
                                    <Delete />
                                  </IconButton>
                                </span>
                              </Tooltip>
                              <Tooltip
                                title={
                                  <I18n
                                    en="Drag to reorder"
                                    fr="Faites glisser pour réorganiser"
                                  />
                                }
                              >
                                <DragHandle disabled={disabled}>
                                  <IconButton edge="end" aria-label="reorder">
                                    <DragHandleIcon />
                                  </IconButton>
                                </DragHandle>
                              </Tooltip>
                            </ListItemSecondaryAction>
                          </ListItem>
                        </SortableItem>
                      );
                    })}
                  </SortableList>
                </List>
              </Grid>
            )}

            <Grid>
              <Button
                disabled={disabled}
                startIcon={<Add />}
                onClick={() => addResource()}
                style={{ height: "56px", marginLeft: "10px" }}
              >
                <I18n>
                  <En>Add resource</En>
                  <Fr>Ajouter une ressource</Fr>
                </I18n>
              </Button>
            </Grid>
          </Grid>
        </Grid>
        <Grid size="grow">
          {resourceStep && (
            <Grid container direction="column" spacing={2}>
              <Grid>
                <RelatedWorkSearch
                  // A fresh, empty search box for each resource
                  key={activeResource}
                  resource={resourceStep}
                  onSelect={(fields) => applySearchResult(fields)}
                  onUnlock={() => unlockActiveResource()}
                  onManual={
                    hiddenFormIndex === activeResource
                      ? () => setHiddenFormIndex(null)
                      : undefined
                  }
                  disabled={disabled}
                />
              </Grid>
              {hiddenFormIndex !== activeResource && (
                <Grid>
                  <RelatedWorkForm
                    resource={resourceStep}
                    onChange={(updated) => updateActiveResource(updated)}
                    disabled={disabled}
                  />
                </Grid>
              )}
            </Grid>
          )}
        </Grid>
      </Grid>
    </Paper>
  );
};

export default RelatedWorks;
