import React, { useEffect, useMemo, useState } from "react";
import {
  Button,
  Chip,
  Grid,
  IconButton,
  InputAdornment,
  Paper,
  TextField,
  Tooltip,
  Typography,
} from "@material-ui/core";
import { makeStyles, useTheme } from "@material-ui/core/styles";
import { Clear, OpenInNew, Search } from "@material-ui/icons";
import Autocomplete from "@material-ui/lab/Autocomplete";
import { useParams } from "react-router-dom";
import { useDebounce } from "use-debounce";
import { En, Fr, I18n } from "../I18n";
import { QuestionText } from "./QuestionStyles";
import {
  catalogueSearchPageUrl,
  fetchOrganizationLabels,
  getOrganizationNames,
  getTitle,
  isCataloguePick,
  isInitiative,
  resultToRelatedWork,
  searchCatalogue,
} from "../../utils/catalogueSearch";
import { lookupDoi, parseDoi, SOURCES } from "../../utils/doiLookup";

// Where a pick came from, for result rows and the selected card. Picks saved before
// picked_from existed came from the catalogue.
const SOURCE_LABELS = {
  [SOURCES.catalogue]: { en: "CIOOS catalogue", fr: "Catalogue du SIOOC" },
  [SOURCES.datacite]: { en: "DataCite", fr: "DataCite" },
};
const sourceLabel = (source, language) =>
  (SOURCE_LABELS[source] || SOURCE_LABELS[SOURCES.catalogue])[
    language === "fr" ? "fr" : "en"
  ];

// A DOI found in DataCite (not a catalogue record): it carries the
// related-work fields already filled.
const isExternal = (option) => Boolean(option && option.relatedWork);

// Title of a related work in the page language, falling back to the other language
const workTitle = (work, language) =>
  work.title?.[language] || work.title?.[language === "fr" ? "en" : "fr"] || "";

// Title shown for a result, whether a catalogue record or a DataCite DOI
const optionTitle = (option, language) =>
  isExternal(option)
    ? workTitle(option.relatedWork, language)
    : getTitle(option, language);

// How long a title search or DOI lookup may take before it counts as failed
export const SEARCH_TIMEOUT_MS = 10000;

// Shown when a search gives nothing to pick: "not found" messages as the only row of
// the dropdown, the "unavailable" error under the search box
const SEARCH_MESSAGES = {
  noResults: { en: "No results found", fr: "Aucun résultat trouvé" },
  doiNotFound: {
    en: "DOI not found in the CIOOS catalogue or DataCite",
    fr: "DOI introuvable dans le catalogue du SIOOC ni dans DataCite",
  },
  unavailable: {
    en: "Search unavailable. Please try again later.",
    fr: "Recherche indisponible. Veuillez réessayer plus tard.",
  },
};

// The dropdown row standing in for results when nothing was found. It can't be picked.
const isNotFoundRow = (option) => Boolean(option && option.notFound);

const useStyles = makeStyles({
  // MUI fades disabled rows; the "not found" row is disabled only so it can't be
  // picked, so keep it readable, on the light CIOOS grey used for locked fields
  option: {
    '&[aria-disabled="true"]': { opacity: 1, backgroundColor: "#f8f8f8" },
  },
});

// Marks a collection (resource type "initiative") in result rows and on the card
const CollectionBadge = () => (
  <Chip
    size="small"
    variant="outlined"
    label={<I18n en="Collection" fr="Collection" />}
    style={{ marginLeft: 8 }}
    data-testid="collection-badge"
  />
);

// One result in the dropdown: title and responsible organization(s). A DOI lookup
// result also names its source (CIOOS catalogue or DataCite).
const SearchResultRow = ({ title, organizations, collection, source }) => (
  <div style={{ display: "flex", alignItems: "center", width: "100%" }}>
    <div style={{ flex: 1, minWidth: 0 }}>
      <Typography variant="body1">{title}</Typography>
      {(source || organizations) && (
        <Typography variant="body2" color="textSecondary" noWrap>
          {[source, organizations].filter(Boolean).join(" · ")}
        </Typography>
      )}
    </div>
    {collection && <CollectionBadge />}
  </div>
);

// The record picked from the search, shown like a selected search result.
// onClear (optional) shows an X that unlocks the fields and brings the search box back.
const SelectedRecordCard = ({
  title,
  identifier,
  source,
  collection,
  onClear,
}) => {
  // Border in the region's primary colour
  const theme = useTheme();
  return (
    <Paper
      variant="outlined"
      data-testid="selected-record"
      style={{
        display: "flex",
        alignItems: "center",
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
          {source}
          {" · "}
          {(identifier || "").replace(/^https?:\/\//, "")}
        </Typography>
      </div>
      {collection && <CollectionBadge />}
      {onClear && (
        <Tooltip
          title={
            <I18n
              en="Clear selection to edit the fields"
              fr="Effacer la sélection pour modifier les champs"
            />
          }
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
// resource is the related work being edited: when it came from a pick (it has
// catalogue_locked), it is shown as the selected card instead of the search box,
// also after a reload.
// onSelect receives the related-work fields filled from the picked record.
// onUnlock is called by the card's X: the fields become editable again.
// onManual (optional) shows an "Enter manually" button that reveals the form.
const RelatedWorkSearch = ({
  resource,
  onSelect,
  onUnlock,
  onManual,
  disabled,
}) => {
  const { language } = useParams();
  const classes = useStyles();
  const [inputValue, setInputValue] = useState("");
  const [debouncedInput] = useDebounce(inputValue, 500);
  const [options, setOptions] = useState([]);
  const [loading, setLoading] = useState(false);
  // A pick is shown as a selected card (not editable text), built from the saved
  // related work. The search box only comes back when the user clears it with its X.
  const selected = isCataloguePick(resource);
  // Focus the search box when it comes back after clearing a pick
  const [focusSearch, setFocusSearch] = useState(false);
  // Total number of matching records, for the "Showing N of total" footer
  const [total, setTotal] = useState(0);
  // Whether the options come from a DOI lookup (their rows then name the source)
  const [doiResults, setDoiResults] = useState(false);
  // Responsible-organization display names, fetched once per session (cached in
  // catalogueSearch.js); until then, or if it fails, rows show tidied group names
  const [organizationLabels, setOrganizationLabels] = useState({});
  // Outcome of the last search with nothing to pick ({ key, text }: a SEARCH_MESSAGES
  // key and the text searched). Shown only while the box still holds that text.
  const [message, setMessage] = useState(null);

  useEffect(() => {
    let active = true;
    fetchOrganizationLabels()
      .then((labels) => {
        // An empty list changes nothing on screen, so skip the update
        if (active && Object.keys(labels).length) setOrganizationLabels(labels);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const text = debouncedInput.trim();
    if (!text) {
      setOptions([]);
      setLoading(false);
      setMessage(null);
      return undefined;
    }

    // Cancel this request if the text changes before it answers, or after the timeout
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, SEARCH_TIMEOUT_MS);
    setLoading(true);
    setMessage(null);
    // A DOI is looked up exactly (catalogue, then DataCite) instead of
    // searching titles
    const doi = parseDoi(text);
    const request = doi
      ? lookupDoi(doi, { signal: controller.signal }).then((hit) => {
          if (!hit) return { count: 0, results: [] };
          const option = hit.record || {
            relatedWork: hit.relatedWork,
            source: hit.source,
          };
          return { count: 1, results: [option] };
        })
      : searchCatalogue(text, { signal: controller.signal });
    request
      .then(({ count, results }) => {
        clearTimeout(timer);
        setOptions(results);
        setTotal(count);
        setDoiResults(Boolean(doi));
        setLoading(false);
        if (!results.length) {
          setMessage({ key: doi ? "doiNotFound" : "noResults", text });
        }
      })
      .catch((error) => {
        clearTimeout(timer);
        // Cancelled because the text changed: a newer search takes over, no error
        if (error.name === "AbortError" && !timedOut) return;
        setOptions([]);
        setLoading(false);
        setMessage({ key: "unavailable", text });
      });
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [debouncedInput]);

  function pick(record) {
    // A pick fills and locks the form; picking again (after clearing) replaces the values
    setInputValue("");
    setOptions([]);
    onSelect(
      isExternal(record) ? record.relatedWork : resultToRelatedWork(record)
    );
  }

  const footer =
    options.length > 0
      ? {
          en: `Showing ${options.length} of ${total}`,
          fr: `${options.length} sur ${total} affichés`,
        }[language === "fr" ? "fr" : "en"]
      : "";

  // Dropdown paper with the "Showing N of total" footer under the results
  const ResultsPaper = useMemo(() => {
    const Component = ({ children, ...paperProps }) => (
      // eslint-disable-next-line react/jsx-props-no-spreading
      <Paper {...paperProps}>
        {children}
        {footer && (
          <Typography
            variant="caption"
            color="textSecondary"
            component="div"
            style={{ padding: "4px 16px 8px" }}
          >
            {footer}
          </Typography>
        )}
      </Paper>
    );
    return Component;
  }, [footer]);

  // Hidden as soon as the user types something else (or picks, which empties the box)
  const shownMessage =
    message && !loading && message.text === inputValue.trim()
      ? message.key
      : null;
  const notFound = shownMessage && shownMessage !== "unavailable";

  function clearSelection() {
    // The form keeps its values, now editable
    onUnlock();
    setFocusSearch(true);
  }

  return (
    <Paper
      variant="outlined"
      style={{ padding: 10 }}
      data-testid="catalogue-search"
    >
      <Grid container direction="column" spacing={2}>
        <Grid item xs>
          <QuestionText>
            <I18n>
              <En>Search the CIOOS catalogue</En>
              <Fr>Rechercher dans le catalogue du SIOOC</Fr>
            </I18n>
          </QuestionText>
        </Grid>
        <Grid item xs>
          {selected ? (
            <SelectedRecordCard
              title={workTitle(resource, language)}
              identifier={resource.code}
              source={sourceLabel(resource.picked_from, language)}
              collection={Boolean(resource.initiative_type)}
              onClear={disabled ? undefined : () => clearSelection()}
            />
          ) : (
            <>
              <Autocomplete
                freeSolo
                disabled={disabled}
                classes={{ option: classes.option }}
                options={notFound ? [{ notFound: shownMessage }] : options}
                getOptionDisabled={isNotFoundRow}
                // The list's own top and bottom padding would leave white bands
                // around the grey "not found" row
                ListboxProps={notFound ? { style: { padding: 0 } } : undefined}
                loading={loading}
                // The catalogue already filtered the results
                filterOptions={(x) => x}
                getOptionLabel={(option) => {
                  if (typeof option === "string") return option;
                  return isNotFoundRow(option)
                    ? ""
                    : optionTitle(option, language);
                }}
                renderOption={(option) =>
                  isNotFoundRow(option) ? (
                    <Typography
                      variant="body2"
                      color="textSecondary"
                      data-testid="search-not-found"
                    >
                      <I18n
                        en={SEARCH_MESSAGES[option.notFound].en}
                        fr={SEARCH_MESSAGES[option.notFound].fr}
                      />
                    </Typography>
                  ) : (
                    <SearchResultRow
                      title={optionTitle(option, language)}
                      organizations={
                        isExternal(option)
                          ? ""
                          : getOrganizationNames(option, organizationLabels)
                      }
                      collection={!isExternal(option) && isInitiative(option)}
                      source={
                        doiResults
                          ? sourceLabel(
                              isExternal(option)
                                ? option.source
                                : SOURCES.catalogue,
                              language
                            )
                          : ""
                      }
                    />
                  )
                }
                PaperComponent={ResultsPaper}
                inputValue={inputValue}
                // The box only searches; a pick is shown as the selected card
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
                    placeholder={
                      language === "fr"
                        ? "p. ex. bassin de Bedford"
                        : "e.g. Bedford Basin"
                    }
                    variant="outlined"
                    InputProps={{
                      ...params.InputProps,
                      // Forwarded to the <input>; it has no visible label, so it is
                      // named for screen readers (keeps Autocomplete's own input props)
                      inputProps: {
                        ...params.inputProps,
                        "aria-label":
                          language === "fr"
                            ? "Rechercher dans le catalogue du SIOOC"
                            : "Search the CIOOS catalogue",
                      },
                      // Search icon so the field reads as a search box
                      startAdornment: (
                        <>
                          <InputAdornment position="start">
                            <Search color="action" />
                          </InputAdornment>
                          {params.InputProps.startAdornment}
                        </>
                      ),
                    }}
                  />
                )}
              />
              {shownMessage === "unavailable" && (
                <Typography
                  variant="body2"
                  role="status"
                  data-testid="search-message"
                  color="error"
                  style={{ marginTop: 4 }}
                >
                  <I18n
                    en={SEARCH_MESSAGES.unavailable.en}
                    fr={SEARCH_MESSAGES.unavailable.fr}
                  />
                </Typography>
              )}
            </>
          )}
        </Grid>
        <Grid item xs>
          {/* For browsing beyond the results above: opens the catalogue's own search,
              with the text typed so far, in a new tab */}
          <Typography variant="body2" color="textSecondary">
            <I18n
              en="Can't find it? Explore more datasets in the "
              fr="Vous ne le trouvez pas? Explorez d'autres jeux de données dans le "
            />
            {/* A plain link, styled like the Start tab's links (browser default:
                blue, underlined) */}
            <a
              href={catalogueSearchPageUrl(inputValue, language)}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="catalogue-link"
            >
              <I18n
                en="CIOOS national catalogue"
                fr="catalogue national du SIOOC"
              />
              <OpenInNew
                style={{
                  fontSize: "1em",
                  marginLeft: 2,
                  verticalAlign: "-0.125em",
                }}
                aria-label={
                  language === "fr"
                    ? "s'ouvre dans un nouvel onglet"
                    : "opens in a new tab"
                }
              />
            </a>
          </Typography>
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
