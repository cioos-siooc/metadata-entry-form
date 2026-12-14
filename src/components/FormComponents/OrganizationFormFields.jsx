import React, { useState, useRef, useCallback } from "react";
import {
  TextField,
  Grid,
  Typography,
  Autocomplete,
  CircularProgress,
  Divider,
  Box,
} from "@mui/material";
import { I18n } from "../I18n";
import { draftFromRor } from "../../utils/organizationUtils";
import { validateEmail, validateURL } from "../../utils/validate";

function SectionHeader({ children }) {
  return (
    <Grid size={{ xs: 12 }}>
      <Typography variant="subtitle1" sx={{ fontWeight: "bold", mt: 1 }}>
        {children}
      </Typography>
      <Divider />
    </Grid>
  );
}

const rorLabel = (option) =>
  option.names?.find((n) => n.types?.includes("ror_display"))?.value ||
  option.id ||
  "";

/**
 * The fields of an organization, in the flat draft shape of
 * `blankOrganizationDraft()`. Used to request a new organization and by reviewers
 * to complete one before approving it.
 *
 * @param {object}   values      - the draft
 * @param {function} onChange    - called with the fields that changed
 * @param {boolean}  showDetails - also show aliases and descriptions (review page)
 */
export default function OrganizationFormFields({
  values,
  onChange,
  showDetails = false,
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const debounceRef = useRef(null);

  const field = (key) => values[key] || "";
  const textField = (key, label, props = {}) => (
    <TextField
      fullWidth
      label={label}
      value={field(key)}
      onChange={(e) => onChange({ [key]: e.target.value })}
      {...props}
    />
  );

  const searchRor = useCallback((text) => {
    if (!text || text.length < 2) {
      setResults([]);
      return;
    }
    setLoading(true);
    fetch(
      `https://api.ror.org/v2/organizations?query=${encodeURIComponent(text)}`,
    )
      .then((res) => res.json())
      .then((data) => setResults(data.items || []))
      .catch(() => setResults([]))
      .finally(() => setLoading(false));
  }, []);

  const websiteValid = validateURL(field("website"));
  const emailValid = validateEmail(field("email"));

  return (
    <Grid container spacing={2}>
      <SectionHeader>
        <I18n en="Search ROR" fr="Rechercher dans ROR" />
      </SectionHeader>
      <Grid size={{ xs: 12 }}>
        <Autocomplete
          options={results}
          loading={loading}
          getOptionLabel={rorLabel}
          isOptionEqualToValue={(option, value) => option.id === value.id}
          filterOptions={(x) => x}
          inputValue={query}
          onInputChange={(event, text, reason) => {
            if (reason !== "input") return;
            setQuery(text);
            clearTimeout(debounceRef.current);
            debounceRef.current = setTimeout(() => searchRor(text), 300);
          }}
          onChange={(event, ror) => {
            if (!ror) return;
            const prefill = draftFromRor(ror);
            // Keep what was already typed where ROR has nothing.
            onChange(
              Object.fromEntries(Object.entries(prefill).filter(([, v]) => v)),
            );
            setQuery("");
            setResults([]);
          }}
          renderOption={(props, option) => {
            const loc = option.locations?.[0]?.geonames_details || {};
            return (
              <li {...props} key={option.id}>
                <Box>
                  <Typography variant="body2">{rorLabel(option)}</Typography>
                  <Typography variant="caption" color="textSecondary">
                    {[loc.name, loc.country_name].filter(Boolean).join(", ")}
                  </Typography>
                </Box>
              </li>
            );
          }}
          noOptionsText={
            <I18n
              en="No organizations found"
              fr="Aucune organisation trouvée"
            />
          }
          renderInput={(params) => (
            <TextField
              {...params}
              label={
                <I18n
                  en="Search the Research Organization Registry (ROR) to fill the fields"
                  fr="Rechercher dans le registre ROR pour remplir les champs"
                />
              }
              slotProps={{
                input: {
                  ...params.InputProps,
                  endAdornment: (
                    <>
                      {loading ? <CircularProgress size={20} /> : null}
                      {params.InputProps.endAdornment}
                    </>
                  ),
                },
              }}
            />
          )}
        />
      </Grid>

      <SectionHeader>
        <I18n en="Names" fr="Noms" />
      </SectionHeader>
      <Grid size={{ xs: 12, md: 6 }}>
        {textField(
          "nameEn",
          <I18n en="Official name in English" fr="Nom officiel en anglais" />,
          {
            helperText: (
              <I18n
                en="Or the organization's only official name"
                fr="Ou le seul nom officiel de l'organisation"
              />
            ),
          },
        )}
      </Grid>
      <Grid size={{ xs: 12, md: 6 }}>
        {textField(
          "nameFr",
          <I18n en="Official name in French" fr="Nom officiel en français" />,
        )}
      </Grid>
      <Grid size={{ xs: 12, md: 6 }}>
        {textField("acronym", <I18n en="Acronyms" fr="Acronymes" />, {
          helperText: (
            <I18n en="Separated by commas" fr="Séparés par des virgules" />
          ),
        })}
      </Grid>
      {showDetails && (
        <Grid size={{ xs: 12, md: 6 }}>
          {textField(
            "aliases",
            <I18n
              en="Other names, one per line"
              fr="Autres noms, un par ligne"
            />,
            { multiline: true, minRows: 2 },
          )}
        </Grid>
      )}

      <SectionHeader>
        <I18n en="Contact" fr="Coordonnées" />
      </SectionHeader>
      <Grid size={{ xs: 12, md: 6 }}>
        {textField("website", <I18n en="Website" fr="Site web" />, {
          error: !websiteValid,
          helperText: !websiteValid && (
            <I18n en="Invalid URL" fr="URL non valide" />
          ),
        })}
      </Grid>
      <Grid size={{ xs: 12, md: 6 }}>
        {textField("email", <I18n en="General email" fr="Courriel général" />, {
          error: !emailValid,
          helperText: emailValid ? (
            <I18n
              en="The organization's general inbox, never a person's address"
              fr="La boîte générale de l'organisation, jamais l'adresse d'une personne"
            />
          ) : (
            <I18n en="Invalid email" fr="Courriel non valide" />
          ),
        })}
      </Grid>
      <Grid size={{ xs: 12 }}>
        {textField("address", <I18n en="Street address" fr="Adresse" />)}
      </Grid>
      <Grid size={{ xs: 12, md: 6 }}>
        {textField("city", <I18n en="City" fr="Ville" />)}
      </Grid>
      <Grid size={{ xs: 12, md: 6 }}>
        {textField("country", <I18n en="Country" fr="Pays" />)}
      </Grid>

      <SectionHeader>
        <I18n en="Identifier and logos" fr="Identifiant et logos" />
      </SectionHeader>
      <Grid size={{ xs: 12 }}>
        {textField("ror", <I18n en="ROR URL" fr="URL ROR" />, {
          helperText: (
            <I18n
              en="Only a ROR id of this exact organization, never of a parent"
              fr="Seulement l'identifiant ROR de cette organisation précise, jamais d'une organisation mère"
            />
          ),
        })}
      </Grid>
      <Grid size={{ xs: 12, md: 6 }}>
        {textField("logoUrlEn", <I18n en="Logo URL" fr="URL du logo" />, {
          helperText: (
            <I18n
              en="PNG, JPEG or SVG; a copy is stored when the organization is approved"
              fr="PNG, JPEG ou SVG; une copie est conservée à l'approbation"
            />
          ),
        })}
      </Grid>
      <Grid size={{ xs: 12, md: 6 }}>
        {textField(
          "logoUrlFr",
          <I18n
            en="French logo URL, if different"
            fr="URL du logo français, s'il diffère"
          />,
        )}
      </Grid>

      {showDetails && (
        <>
          <SectionHeader>
            <I18n en="Description" fr="Description" />
          </SectionHeader>
          <Grid size={{ xs: 12, md: 6 }}>
            {textField(
              "descriptionEn",
              <I18n en="Description (English)" fr="Description (anglais)" />,
              { multiline: true, minRows: 3 },
            )}
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            {textField(
              "descriptionFr",
              <I18n en="Description (French)" fr="Description (français)" />,
              { multiline: true, minRows: 3 },
            )}
          </Grid>
        </>
      )}
    </Grid>
  );
}

/** A draft has a name, and its website and email are valid when set. */
export function draftIsValid(draft) {
  return Boolean(
    (draft.nameEn || draft.nameFr).trim() &&
    validateURL(draft.website) &&
    validateEmail(draft.email),
  );
}
