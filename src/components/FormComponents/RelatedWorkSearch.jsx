import React, { useEffect, useState } from "react";
import {
  Button,
  Grid,
  IconButton,
  Paper,
  TextField,
  Tooltip,
  Typography,
} from "@material-ui/core";
import { useTheme } from "@material-ui/core/styles";
import { Clear } from "@material-ui/icons";
import Autocomplete from "@material-ui/lab/Autocomplete";
import { useParams } from "react-router-dom";
import { useDebounce } from "use-debounce";
import { En, Fr, I18n } from "../I18n";
import { QuestionText } from "./QuestionStyles";
import {
  getTitle,
  resultToRelatedWork,
  searchCatalogue,
} from "../../utils/catalogueSearch";

// The record picked from the search, shown like a selected search result.
// onClear (optional) shows an X that brings the search box back.
const SelectedRecordCard = ({ title, identifier, onClear }) => {
  // Border in the region's primary colour
  const theme = useTheme();
  return (
    <Paper
      variant="outlined"
      data-testid="selected-record"
      style={{
        display: "flex",
        alignItems: "flex-start",
        padding: "8px 8px 8px 12px",
        borderColor: theme.palette.primary.main,
      }}
    >
      <div style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
        <Typography variant="body1">{title}</Typography>
        <Typography
          variant="body2"
          color="textSecondary"
          noWrap
          title={identifier}
        >
          <I18n en="CIOOS catalogue" fr="Catalogue du SIOOC" />
          {" · "}
          {identifier.replace(/^https?:\/\//, "")}
        </Typography>
      </div>
      {onClear && (
        <Tooltip
          title={<I18n en="Clear selection" fr="Effacer la sélection" />}
        >
          <IconButton
            size="small"
            aria-label="clear selection"
            onClick={onClear}
          >
            <Clear fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
    </Paper>
  );
};

// Type-ahead search of the national CIOOS catalogue for a related work.
// onSelect receives the related-work fields filled from the picked record.
// onManual (optional) shows an "Enter manually" button that reveals the form.
const RelatedWorkSearch = ({ onSelect, onManual, disabled }) => {
  const { language } = useParams();
  const [inputValue, setInputValue] = useState("");
  const [debouncedInput] = useDebounce(inputValue, 500);
  const [options, setOptions] = useState([]);
  const [loading, setLoading] = useState(false);
  // The picked record is shown as a selected card (not editable text). The search box
  // only comes back when the user clears the card with its X.
  const [selected, setSelected] = useState(null);
  // Focus the search box when it comes back after clearing a pick
  const [focusSearch, setFocusSearch] = useState(false);

  useEffect(() => {
    const text = debouncedInput.trim();
    if (!text) {
      setOptions([]);
      setLoading(false);
      return undefined;
    }

    // Cancel this request if the text changes before it answers
    const controller = new AbortController();
    setLoading(true);
    searchCatalogue(text, { signal: controller.signal })
      .then(({ results }) => {
        setOptions(results);
        setLoading(false);
      })
      .catch((error) => {
        if (error.name === "AbortError") return;
        setOptions([]);
        setLoading(false);
      });
    return () => controller.abort();
  }, [debouncedInput]);

  function pick(record) {
    // A pick fills the form; picking again (after clearing) replaces the form's values
    setSelected(record);
    setInputValue("");
    setOptions([]);
    onSelect(resultToRelatedWork(record));
  }

  function clearSelection() {
    // Only the search is cleared; the form keeps its values
    setSelected(null);
    setFocusSearch(true);
  }

  return (
    <Paper variant="outlined" style={{ padding: 10 }}>
      <Grid container direction="column" spacing={2}>
        <Grid item xs>
          <QuestionText>
            <I18n>
              <En>Search the CIOOS catalogue for the related resource</En>
              <Fr>
                Recherchez la ressource connexe dans le catalogue du SIOOC
              </Fr>
            </I18n>
          </QuestionText>
        </Grid>
        <Grid item xs>
          {selected ? (
            <SelectedRecordCard
              title={getTitle(selected, language)}
              identifier={resultToRelatedWork(selected).code}
              onClear={disabled ? undefined : () => clearSelection()}
            />
          ) : (
            <Autocomplete
              freeSolo
              disabled={disabled}
              options={options}
              loading={loading}
              // The catalogue already filtered the results
              filterOptions={(x) => x}
              getOptionLabel={(option) =>
                typeof option === "string" ? option : getTitle(option, language)
              }
              inputValue={inputValue}
              // The box only searches; a pick is shown as the chip above
              value={null}
              onInputChange={(e, value, reason) => {
                // "reset" fires as the box empties itself after a pick
                if (reason !== "reset") setInputValue(value);
              }}
              onChange={(e, value) => {
                // Free text (pressing Enter) is not a pick
                if (value && typeof value === "object") pick(value);
              }}
              renderInput={(params) => (
                <TextField
                  // eslint-disable-next-line react/jsx-props-no-spreading
                  {...params}
                  // eslint-disable-next-line jsx-a11y/no-autofocus
                  autoFocus={focusSearch}
                  label={
                    <I18n
                      en="Type to search the CIOOS catalogue"
                      fr="Tapez pour rechercher dans le catalogue du SIOOC"
                    />
                  }
                  variant="outlined"
                />
              )}
            />
          )}
        </Grid>
        {onManual && (
          <Grid item xs>
            <Button
              color="primary"
              size="small"
              disabled={disabled}
              onClick={onManual}
            >
              <I18n en="Enter manually" fr="Saisir manuellement" />
            </Button>
          </Grid>
        )}
      </Grid>
    </Paper>
  );
};

export default RelatedWorkSearch;
