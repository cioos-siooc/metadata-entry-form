import React, { useState, useRef, useCallback } from "react";
import {
  TextField,
  Grid,
  Typography,
  Autocomplete,
  CircularProgress,
  Divider,
  Box,
  Checkbox,
  FormControl,
  FormControlLabel,
  FormGroup,
  FormHelperText,
  FormLabel,
} from "@mui/material";
import { I18n } from "../I18n";
import {
  draftFromRor,
  ORGANIZATION_LANGUAGES,
  primaryName,
} from "../../utils/organizationUtils";
import { validateEmail, validateURL } from "../../utils/validate";

// Same pattern as cioos-commons' organization.schema.json `ror`.
const ROR_PATTERN = /^https:\/\/ror\.org\/0[a-z0-9]{6}[0-9]{2}$/;
const validateRor = (ror) => !ror || ROR_PATTERN.test(ror.trim());
const hasName = (draft) =>
  Boolean((draft.nameEn || "").trim() || (draft.nameFr || "").trim());

function SectionHeader({ children, optional = false }) {
  return (
    <Grid size={{ xs: 12 }}>
      <Typography variant="subtitle1" sx={{ fontWeight: "bold", mt: 1 }}>
        {children}
        {optional && (
          <Typography
            component="span"
            variant="body2"
            color="textSecondary"
            sx={{ ml: 1 }}
          >
            <I18n en="(optional)" fr="(facultatif)" />
          </Typography>
        )}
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
  // The missing-name error waits for a name to be typed then cleared, so an empty
  // form does not open in red.
  const [namesTouched, setNamesTouched] = useState(false);
  const debounceRef = useRef(null);

  const field = (key) => values[key] || "";
  const textField = (key, label, props = {}) => (
    <TextField
      fullWidth
      label={label}
      value={field(key)}
      onChange={(e) => {
        if (key === "nameEn" || key === "nameFr") setNamesTouched(true);
        onChange({ [key]: e.target.value });
      }}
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
  const rorValid = validateRor(field("ror"));
  const nameMissing = !hasName(values);
  const languages = values.languages || [];
  const bilingualNames =
    field("nameEn").trim() &&
    field("nameFr").trim() &&
    field("nameEn").trim() !== field("nameFr").trim();
  const nameError = namesTouched && nameMissing;

  return (
    <Grid container spacing={2}>
      <Grid size={{ xs: 12 }}>
        <Typography variant="body2" color="textSecondary">
          <I18n
            en="Fields marked * are required; an official name is enough in either English or French. Everything else is optional, but the website, email and ROR must be valid when filled in."
            fr="Les champs marqués d'un * sont obligatoires; un nom officiel suffit, en anglais ou en français. Tout le reste est facultatif, mais le site web, le courriel et l'identifiant ROR doivent être valides s'ils sont remplis."
          />
        </Typography>
      </Grid>
      <SectionHeader optional>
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
            // Keep what was already typed where ROR has nothing; the display
            // language always follows the chosen ROR record.
            onChange({
              ...Object.fromEntries(
                Object.entries(prefill).filter(([, v]) =>
                  Array.isArray(v) ? v.length : v,
                ),
              ),
              displayLanguage: prefill.displayLanguage,
            });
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
                    {[loc.name, loc.country_subdivision_name, loc.country_name]
                      .filter(Boolean)
                      .join(", ")}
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
      <Grid size={{ xs: 12 }}>
        <FormControl component="fieldset">
          <FormLabel component="legend">
            <I18n
              en="Languages of the organization"
              fr="Langues de l'organisation"
            />
          </FormLabel>
          <FormGroup row>
            {[
              ...ORGANIZATION_LANGUAGES,
              // Codes from ROR or the record that the form does not offer yet.
              ...languages
                .filter(
                  (c) => !ORGANIZATION_LANGUAGES.some((l) => l.code === c),
                )
                .map((code) => ({ code, en: code, fr: code })),
            ].map(({ code, en, fr }) => (
              <FormControlLabel
                key={code}
                label={<I18n en={en} fr={fr} />}
                control={
                  <Checkbox
                    checked={languages.includes(code)}
                    onChange={(e) =>
                      onChange({
                        languages: e.target.checked
                          ? [...languages, code]
                          : languages.filter((c) => c !== code),
                      })
                    }
                  />
                }
              />
            ))}
          </FormGroup>
          <FormHelperText>
            <I18n
              en="Every language it works in; check both for a bilingual organization."
              fr="Chaque langue de travail; cochez les deux pour une organisation bilingue."
            />
          </FormHelperText>
        </FormControl>
      </Grid>
      <Grid size={{ xs: 12, md: 6 }}>
        {textField(
          "nameEn",
          <I18n en="Official name in English" fr="Nom officiel en anglais" />,
          {
            required: !field("nameFr").trim(),
            error: nameError,
            helperText: nameError ? (
              <I18n
                en="Enter an English or a French name"
                fr="Entrez un nom en anglais ou en français"
              />
            ) : (
              <I18n
                en="Or the organization's only official name. Required unless a French name is given."
                fr="Ou le seul nom officiel de l'organisation. Obligatoire sauf si un nom français est donné."
              />
            ),
          },
        )}
      </Grid>
      <Grid size={{ xs: 12, md: 6 }}>
        {textField(
          "nameFr",
          <I18n en="Official name in French" fr="Nom officiel en français" />,
          {
            required: !field("nameEn").trim(),
            error: nameError,
            helperText: (
              <I18n
                en="Required unless an English name is given"
                fr="Obligatoire sauf si un nom anglais est donné"
              />
            ),
          },
        )}
      </Grid>
      {bilingualNames && (
        <Grid size={{ xs: 12 }}>
          <Typography variant="body2" color="textSecondary">
            <I18n
              en={`Main name: "${primaryName(values)}". It is shown first and builds the identifier; it follows the ROR display name, otherwise English.`}
              fr={`Nom principal : « ${primaryName(values)} ». Il est affiché en premier et sert à construire l'identifiant; il suit le nom d'affichage ROR, sinon l'anglais.`}
            />
          </Typography>
        </Grid>
      )}
      <Grid size={{ xs: 12, md: 6 }}>
        {textField("acronym", <I18n en="Acronyms" fr="Acronymes" />, {
          helperText: (
            <I18n en="Separated by commas" fr="Séparés par des virgules" />
          ),
        })}
      </Grid>
      {showDetails && (
        <Grid size={{ xs: 12 }}>
          {textField("aliases", <I18n en="Aliases" fr="Alias" />, {
            multiline: true,
            minRows: 2,
            helperText: (
              <I18n
                en="Former names, other spellings or common names people may type when searching, one per line. They are only used to find this organization, never shown as its name."
                fr="Anciens noms, autres graphies ou noms usuels que l'on peut taper en cherchant, un par ligne. Ils servent seulement à trouver cette organisation, jamais à l'afficher."
              />
            ),
          })}
        </Grid>
      )}

      <SectionHeader optional>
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
      <Grid size={{ xs: 12, md: 4 }}>
        {textField("city", <I18n en="City" fr="Ville" />)}
      </Grid>
      <Grid size={{ xs: 12, md: 4 }}>
        {textField(
          "province",
          <I18n en="Province or state" fr="Province ou État" />,
        )}
      </Grid>
      <Grid size={{ xs: 12, md: 4 }}>
        {textField("country", <I18n en="Country" fr="Pays" />)}
      </Grid>

      <SectionHeader optional>
        <I18n en="Identifier and logos" fr="Identifiant et logos" />
      </SectionHeader>
      <Grid size={{ xs: 12 }}>
        {textField("ror", <I18n en="ROR URL" fr="URL ROR" />, {
          error: !rorValid,
          helperText: rorValid ? (
            <I18n
              en="Only a ROR id of this exact organization, never of a parent"
              fr="Seulement l'identifiant ROR de cette organisation précise, jamais d'une organisation mère"
            />
          ) : (
            <I18n
              en="Use the full form, e.g. https://ror.org/02pry0c91"
              fr="Utilisez la forme complète, p. ex. https://ror.org/02pry0c91"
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
          <SectionHeader optional>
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

/** A draft has a name, and its website, email and ROR are valid when set. */
export function draftIsValid(draft) {
  return (
    hasName(draft) &&
    validateURL(draft.website) &&
    validateEmail(draft.email) &&
    validateRor(draft.ror)
  );
}
