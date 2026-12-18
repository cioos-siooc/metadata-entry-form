import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Chip,
  CircularProgress,
  Grid,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useDebounce } from "use-debounce";

import { I18n } from "../I18n";
import { QuestionText } from "./QuestionStyles";
import RequestOrganizationDialog from "../Dialogs/RequestOrganizationDialog";
import {
  contactOrganizationStatus,
  contactPatchFromEntry,
  contactPatchFromRor,
  draftFromRor,
  entryForRor,
  organizationLabel,
  searchOrganizations,
} from "../../utils/organizationUtils";
import {
  useOrganizationRequest,
  useOrganizationsIndex,
} from "../../utils/firebaseOrganizationFunctions";
import { validateEmail, validateURL } from "../../utils/validate";

const CLEARED = {
  orgSlug: "",
  orgRequestId: "",
  orgName: "",
  orgURL: "",
  orgRor: "",
  orgCity: "",
  orgProvince: "",
  orgCountry: "",
  orgEmail: "",
};

function OrganizationOption({ entry, language, ...props }) {
  const place = [entry.city, entry.province, entry.country]
    .filter(Boolean)
    .join(", ");
  return (
    <li {...props} key={entry.slug}>
      <Box sx={{ width: "100%" }}>
        <Stack direction="row" spacing={1} alignItems="center">
          <Typography variant="body2">
            {organizationLabel(entry, language)}
          </Typography>
          {entry.acronyms?.length > 0 && (
            <Typography variant="body2" color="textSecondary">
              ({entry.acronyms.join(", ")})
            </Typography>
          )}
          {!entry.approved && (
            <Chip
              size="small"
              variant="outlined"
              label={<I18n en="Not yet approved" fr="Pas encore approuvée" />}
            />
          )}
        </Stack>
        {place && (
          <Typography variant="caption" color="textSecondary">
            {place}
          </Typography>
        )}
      </Box>
    </li>
  );
}

/** Explains a contact's link to the organization list, with the fix when there is one. */
function StatusMessage({
  status,
  entry,
  request,
  language,
  onApply,
  disabled,
}) {
  const target = organizationLabel(entry, language);
  if (status === "outdated")
    return (
      <Alert
        severity="info"
        action={
          !disabled && (
            <Button onClick={onApply}>
              <I18n en="Update" fr="Mettre à jour" />
            </Button>
          )
        }
      >
        <I18n
          en="This organization's details changed in the CIOOS list."
          fr="Les informations de cette organisation ont changé dans la liste du SIOOC."
        />
      </Alert>
    );
  if (status === "merged")
    return (
      <Alert
        severity="warning"
        action={
          !disabled && (
            <Button onClick={onApply}>
              <I18n en="Switch" fr="Changer" />
            </Button>
          )
        }
      >
        <I18n
          en={`This organization was merged into "${target}".`}
          fr={`Cette organisation a été fusionnée avec « ${target} ».`}
        />
      </Alert>
    );
  if (status === "rejected" || status === "missing")
    return (
      <Alert severity="warning">
        <I18n
          en="This organization is no longer in the CIOOS list. Pick another one below, or request it."
          fr="Cette organisation n'est plus dans la liste du SIOOC. Choisissez-en une autre ci-dessous ou demandez-la."
        />
      </Alert>
    );
  if (status === "requested") {
    if (request?.status === "rejected")
      return (
        <Alert severity="warning">
          <I18n
            en="Reviewers declined the request for this organization. Pick one from the list."
            fr="Les réviseurs ont refusé la demande pour cette organisation. Choisissez-en une dans la liste."
          />
          {request.note && <div>{request.note}</div>}
        </Alert>
      );
    return (
      <Alert severity="info">
        <I18n
          en="Waiting for reviewers to add this organization to the CIOOS list. The record can be submitted, but not published until then."
          fr="En attente de l'ajout de cette organisation à la liste du SIOOC par les réviseurs. La fiche peut être soumise, mais pas publiée d'ici là."
        />
      </Alert>
    );
  }
  if (status === "text")
    return (
      <Alert severity="info">
        <I18n
          en="Pick this organization from the CIOOS list below, or request it if it is missing. A record can only be published once its organizations are in the list."
          fr="Choisissez cette organisation dans la liste du SIOOC ci-dessous, ou demandez-la si elle manque. Une fiche ne peut être publiée qu'une fois ses organisations dans la liste."
        />
      </Alert>
    );
  return null;
}

/**
 * The organization part of a contact: picked from the cioos-commons list (the
 * contact keeps `orgSlug` and a copy of the record's details), looked up in ROR,
 * or requested when missing.
 */
export default function ContactOrganization({
  value,
  disabled,
  language,
  updateContactFields,
  updateContactEvent,
}) {
  const index = useOrganizationsIndex();
  const request = useOrganizationRequest(value.orgRequestId);
  const [query, setQuery] = useState("");
  const [requestDraft, setRequestDraft] = useState(null);
  const [rorQuery, setRorQuery] = useState("");
  const [debouncedRorQuery] = useDebounce(rorQuery, 400);
  const [rorOptions, setRorOptions] = useState([]);
  const [rorLoading, setRorLoading] = useState(false);
  const [showRor, setShowRor] = useState(false);

  const { status, entry } = contactOrganizationStatus(value, index, language);
  const linked = Boolean(value.orgSlug);
  const options = useMemo(
    () => searchOrganizations(index, query),
    [index, query],
  );

  // A decided request links the contact to the organization it became.
  useEffect(() => {
    if (disabled || !index || !request?.slug) return;
    if (!["approved", "aliased"].includes(request.status)) return;
    const decided = index[request.slug];
    if (decided) updateContactFields(contactPatchFromEntry(decided, language));
    // Runs when the request or the list changes, not on every new callback the parent
    // passes; applying the patch clears orgRequestId, which ends it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request, index, disabled]);

  useEffect(() => {
    let active = true;
    if (!debouncedRorQuery || debouncedRorQuery.length < 2) {
      setRorOptions([]);
      return undefined;
    }
    setRorLoading(true);
    fetch(
      `https://api.ror.org/v2/organizations?query=${encodeURIComponent(debouncedRorQuery)}`,
    )
      .then((response) => response.json())
      .then((data) => active && setRorOptions(data.items || []))
      .catch(() => active && setRorOptions([]))
      .finally(() => active && setRorLoading(false));
    return () => {
      active = false;
    };
  }, [debouncedRorQuery]);

  const pickRor = (ror) => {
    if (!ror) return;
    const known = entryForRor(index, ror.id);
    if (known) updateContactFields(contactPatchFromEntry(known, language));
    else {
      updateContactFields({
        ...contactPatchFromRor(ror, language),
        orgSlug: "",
      });
      setRequestDraft(draftFromRor(ror));
    }
    setRorQuery("");
    setShowRor(false);
  };

  const orgURLValid = validateURL(value.orgURL);
  const orgEmailValid = validateEmail(value.orgEmail);
  const copiedField = (key, label, extra = {}) => (
    <Grid>
      <TextField
        label={label}
        value={value[key] || ""}
        onChange={updateContactEvent(key)}
        disabled={linked || disabled}
        fullWidth
        {...extra}
      />
    </Grid>
  );

  return (
    <Grid
      container
      direction="column"
      spacing={1}
      style={{ marginTop: "10px" }}
    >
      <Grid>
        <QuestionText>
          <I18n en="Organization" fr="Organisation" />
        </QuestionText>
      </Grid>
      <Grid>
        <StatusMessage
          status={status}
          entry={entry}
          request={request}
          language={language}
          disabled={disabled}
          onApply={() =>
            updateContactFields(contactPatchFromEntry(entry, language))
          }
        />
      </Grid>
      <Grid>
        <Autocomplete
          options={options}
          value={linked && index ? index[value.orgSlug] || null : null}
          inputValue={query}
          onInputChange={(e, text, reason) => {
            if (reason === "input" || reason === "clear") setQuery(text);
          }}
          onChange={(e, picked) => {
            updateContactFields(
              picked ? contactPatchFromEntry(picked, language) : CLEARED,
            );
            setQuery("");
          }}
          filterOptions={(x) => x}
          getOptionLabel={(option) => organizationLabel(option, language)}
          isOptionEqualToValue={(option, selected) =>
            option.slug === selected.slug
          }
          renderOption={(props, option) => (
            <OrganizationOption {...props} entry={option} language={language} />
          )}
          loading={index === undefined}
          disabled={disabled}
          noOptionsText={
            query ? (
              <I18n
                en="Not in the CIOOS list: look it up in ROR or request it below"
                fr="Absente de la liste du SIOOC : cherchez-la dans ROR ou demandez-la ci-dessous"
              />
            ) : (
              <I18n en="Type to search" fr="Tapez pour rechercher" />
            )
          }
          renderInput={(params) => (
            <TextField
              {...params}
              label={
                <I18n
                  en="Search the CIOOS organization list"
                  fr="Rechercher dans la liste des organisations du SIOOC"
                />
              }
            />
          )}
        />
      </Grid>
      {!disabled && (
        <Grid>
          <Stack direction="row" spacing={1}>
            <Button size="small" onClick={() => setShowRor((shown) => !shown)}>
              <I18n en="Look it up in ROR" fr="Chercher dans ROR" />
            </Button>
            <Button
              size="small"
              onClick={() =>
                setRequestDraft({ nameEn: query || value.orgName || "" })
              }
            >
              <I18n
                en="Request a new organization"
                fr="Demander une nouvelle organisation"
              />
            </Button>
          </Stack>
        </Grid>
      )}
      {showRor && !disabled && (
        <Grid>
          <Autocomplete
            options={rorOptions}
            loading={rorLoading}
            inputValue={rorQuery}
            onInputChange={(e, text) => setRorQuery(text)}
            onChange={(e, ror) => pickRor(ror)}
            filterOptions={(x) => x}
            getOptionLabel={(ror) =>
              ror.names?.find((n) => n.types?.includes("ror_display"))?.value ||
              ""
            }
            renderInput={(params) => (
              <TextField
                {...params}
                label={
                  <I18n
                    en="Search the Research Organization Registry (ROR)"
                    fr="Rechercher dans le registre des organismes de recherche (ROR)"
                  />
                }
                slotProps={{
                  input: {
                    ...params.InputProps,
                    endAdornment: (
                      <>
                        {rorLoading ? <CircularProgress size={20} /> : null}
                        {params.InputProps.endAdornment}
                      </>
                    ),
                  },
                }}
              />
            )}
          />
        </Grid>
      )}
      {copiedField(
        "orgName",
        <I18n en="Organization name" fr="Nom de l'organisation" />,
      )}
      {copiedField("orgURL", <I18n en="URL" fr="URL" />, {
        error: !orgURLValid,
        helperText: !orgURLValid && (
          <I18n en="Invalid URL" fr="URL non valide" />
        ),
      })}
      {copiedField("orgRor", <I18n en="ROR URL" fr="URL ROR" />)}
      <Grid>
        <TextField
          label={<I18n en="Address" fr="Adresse" />}
          value={value.orgAdress || ""}
          onChange={updateContactEvent("orgAdress")}
          disabled={disabled}
          fullWidth
        />
      </Grid>
      {copiedField("orgCity", <I18n en="City" fr="Ville" />)}
      {copiedField(
        "orgProvince",
        <I18n en="Province or state" fr="Province ou État" />,
      )}
      {copiedField("orgCountry", <I18n en="Country" fr="Pays" />)}
      {copiedField(
        "orgEmail",
        <I18n en="Organization email" fr="Courriel de l'organisation" />,
        {
          error: !orgEmailValid,
          helperText: orgEmailValid ? (
            <I18n
              en="The organization's general inbox; a person's address goes in the individual's email"
              fr="La boîte générale de l'organisation; l'adresse d'une personne va dans le courriel de l'individu"
            />
          ) : (
            <I18n en="Invalid email" fr="Courriel non valide" />
          ),
        },
      )}
      <Grid container spacing={1}>
        <Grid size={{ xs: 12, md: 6 }}>
          <TextField
            label={
              <I18n
                en="Lab, department or program (English)"
                fr="Laboratoire, service ou programme (anglais)"
              />
            }
            value={value.orgSubunitEn || ""}
            onChange={updateContactEvent("orgSubunitEn")}
            disabled={disabled}
            fullWidth
          />
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <TextField
            label={
              <I18n
                en="Lab, department or program (French)"
                fr="Laboratoire, service ou programme (français)"
              />
            }
            value={value.orgSubunitFr || ""}
            onChange={updateContactEvent("orgSubunitFr")}
            disabled={disabled}
            fullWidth
          />
        </Grid>
      </Grid>
      <RequestOrganizationDialog
        open={Boolean(requestDraft)}
        initialDraft={requestDraft}
        onClose={() => setRequestDraft(null)}
        onSubmitted={(requestId, draft) =>
          updateContactFields({
            ...CLEARED,
            orgRequestId: requestId,
            orgName: draft.nameEn || draft.nameFr,
            orgURL: draft.website,
            orgRor: draft.ror,
            orgCity: draft.city,
            orgProvince: draft.province,
            orgCountry: draft.country,
            orgEmail: draft.email,
          })
        }
      />
    </Grid>
  );
}
