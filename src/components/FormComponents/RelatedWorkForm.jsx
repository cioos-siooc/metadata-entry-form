import React from "react";
import { Grid, Paper, TextField } from "@mui/material";
import validator from "validator";
import { useParams } from "react-router-dom";
import { makeStyles } from "../../tss-cache";
import { En, Fr, I18n } from "../I18n";
import { associationTypeCode, identifierType } from "../../isoCodeLists";

import BilingualTextInput from "./BilingualTextInput";
import RequiredMark from "./RequiredMark";
import SelectInput from "./SelectInput";
import { QuestionText, SupplementalText } from "./QuestionStyles";
import associationTypeToIso from "../../associationTypeMapping";
import { isLockedField } from "../../utils/catalogueSearch";
import { parseDoi } from "../../utils/doi";

const validateURL = (url) => !url || validator.isURL(url);

// Fields locked by a catalogue pick: read-only on a light grey background
const useStyles = makeStyles()((theme) => ({
  locked: {
    "& .MuiInputBase-root.Mui-disabled": {
      // The light grey the CIOOS catalogue uses for its input add-ons
      // (ckanext-cioos_theme public/home_v2.css, .home-filters-panel .input-group-text)
      backgroundColor: "#f8f8f8",
      borderRadius: "4px 4px 0 0",
      paddingLeft: 8,
    },
    "& .MuiInputBase-input.Mui-disabled": {
      color: theme.palette.text.primary,
      // Safari greys disabled text with its own fill colour
      WebkitTextFillColor: theme.palette.text.primary,
    },
    "& .MuiInputAdornment-root p": {
      color: theme.palette.text.secondary,
    },
    "& .MuiFormLabel-root.Mui-disabled": {
      color: theme.palette.text.secondary,
    },
    // Solid underline instead of the dotted "disabled" one
    "& .MuiInput-underline.Mui-disabled:before": {
      borderBottomStyle: "solid",
    },
  },
}));

// Editor for a single related work (title, identifier, identifier type, relation type).
// onChange receives the whole updated resource.
// Fields filled from a catalogue pick (resource.catalogue_locked) are read-only until
// the pick is cleared with the X on the search card.
const RelatedWorkForm = ({ resource, onChange, disabled }) => {
  const { language } = useParams();
  const { classes } = useStyles();
  const locked = (field) => disabled || isLockedField(resource, field);
  // The grey "locked" look only for catalogue locks; a read-only form keeps the usual look
  const lockedStyle = (field) =>
    !disabled && isLockedField(resource, field) ? classes.locked : undefined;

  function handleResourceChange(key) {
    return (e) => {
      onChange({ ...resource, [key]: e.target.value });
    };
  }

  function handleAssociationTypeChange() {
    return (e) => {
      onChange({
        ...resource,
        association_type_iso: associationTypeToIso[e.target.value],
        association_type: e.target.value,
      });
    };
  }

  function urlIsValid(url) {
    return !url || validateURL(url);
  }

  function handleIdentifierChange() {
    return (e) => {
      const updated = { ...resource, code: e.target.value };

      switch (true) {
        // Any way of writing a DOI (bare, doi:, doi.org link...), as in the search box
        case Boolean(parseDoi(updated.code)):
          updated.authority = "DOI";
          break;
        case urlIsValid(updated.code):
          updated.authority = "URL";
          break;
        default:
          updated.authority = "";
          break;
      }
      onChange(updated);
    };
  }

  return (
    <Paper variant="outlined" style={{ padding: 10 }}>
      <Grid container direction="column" spacing={3}>
        <Grid>
          <QuestionText>
            <I18n>
              <En>Enter the title of the related resource</En>
              <Fr>Entrez le titre de la ressource connexe</Fr>
            </I18n>
            <RequiredMark passes={resource.title?.en || resource.title?.fr} />
          </QuestionText>{" "}
          <div className={lockedStyle("title")}>
            <BilingualTextInput
              name="title"
              label={<I18n en="Title" fr="Titre" />}
              value={resource.title}
              onChange={handleResourceChange("title")}
              disabled={locked("title")}
              fullWidth
            />
          </div>
        </Grid>
        <Grid>
          <QuestionText>
            <I18n>
              <En>Enter the identifier for the related resource</En>
              <Fr>Saisissez l'identifiant de la ressource connexe</Fr>
            </I18n>

            <RequiredMark passes={resource.code} />
            <SupplementalText>
              <I18n>
                <En>
                  <p>
                    The identifier may be to a resource, or metadata record on
                    another repository or another record within CIOOS. A DOI or
                    full URL are preferred.
                  </p>
                </En>
                <Fr>
                  <p>
                    L'identifiant peut renvoyer vers une ressource ou un
                    enregistrement de métadonnées sur un autre dépôt de données
                    ou vers un autre enregistrement dans le SIOOC. Un DOI ou une
                    URL complète sont préférés.
                  </p>
                </Fr>
              </I18n>
            </SupplementalText>
          </QuestionText>
          <div className={lockedStyle("code")}>
            <TextField
              label={<I18n en="Identifier" fr="identifiant" />}
              value={resource.code}
              onChange={handleIdentifierChange()}
              fullWidth
              disabled={locked("code")}
            />
          </div>
        </Grid>
        <Grid>
          <QuestionText>
            <I18n>
              <En>Enter the identifier type</En>
              <Fr>Entrez le type d'identifiant</Fr>
            </I18n>
            <RequiredMark passes={resource.authority} />
          </QuestionText>

          <div className={lockedStyle("authority")}>
            <SelectInput
              value={resource.authority}
              onChange={handleResourceChange("authority")}
              options={identifierType}
              optionLabels={identifierType}
              disabled={locked("authority")}
              label={<I18n en="Identifier Type" fr="Type d'identifiant" />}
              fullWidth={false}
            />
          </div>
        </Grid>
        <Grid>
          <QuestionText>
            <I18n>
              <En>What is the relation type?</En>
              <Fr>Quel est le type de relation?</Fr>
            </I18n>
            <RequiredMark passes={resource.association_type} />
            <SupplementalText>
              <I18n>
                <En>
                  <p>
                    Specify the relationship from (A) the primary resource; to
                    (B) the related resource. For example:
                  </p>
                  <ul>
                    <li>
                      Use 'Is New Version Of' to indicate the primary resource
                      described in this metadata record (A) is a new version of
                      (B) the related resource.
                    </li>
                    <li>
                      Use 'Is Part of' to indicate the primary resource (A) is a
                      subset of (B) the related larger resource.
                    </li>
                    <li>
                      Use 'Has Part' to indicate the primary resource (A) is the
                      larger work that includes (B) the related resource.
                    </li>
                    <li>Use 'Cites' to indicate that (A) cites (B).</li>
                    <li>Use 'Is Cited by to indicate that (B) cites (A)</li>
                  </ul>
                </En>
                <Fr>
                  <p>
                    Spécifiez la relation entre la ressource principale (A) et
                    la ressource connexe (B). Par exemple :
                  </p>
                  <ul>
                    «»
                    <li>
                      Utilisez « Est une nouvelle version de » pour indiquer que
                      la ressource principale (A) décrite dans cet
                      enregistrement de métadonnées est une nouvelle version de
                      la ressource connexe (B).
                    </li>
                    <li>
                      Utilisez « Fait partie de » pour indiquer que la ressource
                      principale (A) est un sous-ensemble de la ressource
                      connexe (B) plus large.
                    </li>
                    <li>
                      Utilisez « A une partie » pour indiquer que la ressource
                      principale (A) est plus large qui comprend la ressource
                      connexe (B).
                    </li>
                    <li>Utilisez « Cite » pour indiquer que (A) cite (B).</li>
                    <li>
                      Utilisez « Est cité par » pour indiquer que (B) cite (A)
                    </li>
                  </ul>
                </Fr>
              </I18n>
            </SupplementalText>
          </QuestionText>
          <div className={lockedStyle("association_type")}>
            <SelectInput
              value={resource.association_type}
              onChange={handleAssociationTypeChange()}
              options={Object.keys(associationTypeCode)}
              optionLabels={Object.values(associationTypeCode).map(
                ({ title }) => title[language],
              )}
              optionTooltips={Object.values(associationTypeCode).map(
                ({ text }) => text[language],
              )}
              disabled={locked("association_type")}
              label={<I18n en="Relation Type" fr="Type de relation" />}
              fullWidth={false}
            />
          </div>
        </Grid>
      </Grid>
    </Paper>
  );
};

export default RelatedWorkForm;
