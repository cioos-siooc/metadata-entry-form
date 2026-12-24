import React, { useContext, useId, useState, useEffect } from "react";
import {
  Button,
  IconButton,
  InputAdornment,
  Stack,
  TextField,
  CircularProgress,
  Tooltip,
  Typography,
} from "@mui/material";
import * as Sentry from "@sentry/react";
import FormControlLabel from "@mui/material/FormControlLabel";
import Checkbox from "@mui/material/Checkbox";
import TranslateIcon from "@mui/icons-material/Translate";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import HelpOutlineIcon from "@mui/icons-material/HelpOutlineOutlined";
import { useParams } from "react-router-dom";
import { En, Fr, I18n } from "../I18n";
import { UserContext } from "../../providers/UserProvider";
import TranslationInfoDialog from "./TranslationInfoDialog";
import { useFieldContext } from "../FormShell/FormField";

// Cohere translate size limit is 5KB
const MAX_TRANSLATE_SIZE = 5000;

const BilingualTextInput = ({
  onChange,
  value,
  name,
  multiline,
  disabled,
  error,
  translationButonDisabled = false,
  // Accessible name outside a FormField (which supplies its own): the
  // inputs are read as "<label> EN" / "<label> FR" instead of a bare "EN".
  label,
}) => {
  const { translate } = useContext(UserContext);
  const [awaitingTranslation, setAwaitingTranslation] = useState(false);
  const [infoDialogOpen, setInfoDialogOpen] = useState(false);
  const field = useFieldContext();
  const baseId = useId();
  const [translationFailed, setTranslationFailed] = useState(false);

  const { language } = useParams();
  let languages;

  const textSizeByes = new Blob([value?.[language]]).size;
  const textTooBig = textSizeByes >= MAX_TRANSLATE_SIZE;

  if (language === "en") languages = ["en", "fr"];
  else languages = ["fr", "en"];
  const alternateLanguage = languages[1];
  const translateChecked =
    value?.translations?.[alternateLanguage]?.verified || false;

  function setTranslationData(translations, checked, translationMessage) {
    return {
      ...translations,
      [alternateLanguage]: {
        verified: checked,
        ...(!checked && {
          message:
            translationMessage ||
            "text translated using Cohere / texte traduit à l'aide de Cohere",
        }),
      },
    };
  }

  function handleEvent(e) {
    const { translations, ...rest } = { ...value };
    const newData = {
      ...rest,
      [e.target.name]: e.target.value,
      ...(e.target.name === alternateLanguage &&
        e.target.value && {
          translations: translations || setTranslationData({}, false),
        }),
    };
    const newDataEvent = { target: { name, value: newData } };
    onChange(newDataEvent);
  }

  function handleTranslateCheckEvent(e) {
    const { checked } = e.target;
    const newData = {
      ...value,
      translations: setTranslationData(value.translations, checked),
    };
    const newDataEvent = { target: { name, value: newData } };
    onChange(newDataEvent);
  }

  // Ensure translations field exists on component mount/load
  useEffect(() => {
    if (value && !value.translations) {
      const hasTranslations = value.en && value.fr;
      if (hasTranslations) {
        const updatedValue = {
          ...value,
          translations: {
            [alternateLanguage]: {
              verified: false,
              message:
                "text translated using Cohere / texte traduit à l'aide de Cohere",
            },
          },
        };
        onChange({ target: { name, value: updatedValue } });
      }
    }
  }, [name, onChange, value, alternateLanguage]);

  return (
    <Stack spacing={1}>
      {!field && label && (
        // aria-labelledby can point at hidden text; the visible question
        // above the inputs already says the same thing.
        <span id={`${baseId}-label`} hidden>
          {label}
        </span>
      )}
      <TranslationInfoDialog
        open={infoDialogOpen}
        onClose={() => setInfoDialogOpen(false)}
      />
      {languages.map((lang, i) => (
        <div key={lang}>
          <TextField
            name={lang}
            fullWidth
            value={value?.[lang] || ""}
            onChange={(e) => handleEvent(e)}
            // Named by the field label plus the language tag, e.g.
            // "Abstract EN", and described by the field hint.
            inputProps={
              field
                ? {
                    "aria-labelledby": `${field.labelId} ${baseId}-${lang}`,
                    "aria-describedby": field.hintId,
                  }
                : label
                  ? { "aria-labelledby": `${baseId}-label ${baseId}-${lang}` }
                  : { "aria-label": lang.toUpperCase() }
            }
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <span id={`${baseId}-${lang}`}>{lang.toUpperCase()}</span>
                </InputAdornment>
              ),
            }}
            multiline={multiline}
            disabled={disabled}
            error={Boolean(error)}
          />
          {i === 0 && !translationButonDisabled && (
            <Stack
              direction="row"
              alignItems="center"
              flexWrap="wrap"
              columnGap={1}
              rowGap={0.5}
              sx={{ mt: 1 }}
            >
              <Tooltip
                title={
                  <I18n
                    en="Translate english to french"
                    fr="Traduire du français en anglais"
                  />
                }
              >
                <span>
                  <Button
                    variant="outlined"
                    size="small"
                    startIcon={
                      awaitingTranslation ? (
                        <CircularProgress size={20} />
                      ) : (
                        <TranslateIcon />
                      )
                    }
                    endIcon={awaitingTranslation ? null : <ArrowDownwardIcon />}
                    disabled={
                      disabled ||
                      awaitingTranslation ||
                      !value?.[lang] ||
                      textTooBig
                    }
                    onClick={() => {
                      setAwaitingTranslation(true);
                      setTranslationFailed(false);

                      translate({ text: value[lang], fromLang: lang })
                        .then((result) => {
                          setAwaitingTranslation(false);
                          const data = result.data;
                          const translation =
                            typeof data === "object"
                              ? data.translatedText
                              : data;
                          const translationMsg =
                            typeof data === "object"
                              ? data.translationMessage
                              : undefined;
                          handleEvent({
                            target: {
                              name: alternateLanguage,
                              value: translation,
                            },
                          });
                          // Update translation metadata with provenance info
                          const newData = {
                            ...value,
                            [alternateLanguage]: translation,
                            translations: setTranslationData(
                              value.translations,
                              false,
                              translationMsg,
                            ),
                          };
                          onChange({ target: { name, value: newData } });
                        })
                        .catch((err) => {
                          setAwaitingTranslation(false);
                          setTranslationFailed(true);
                          Sentry.captureException(err, {
                            tags: { feature: "translation", code: err.code },
                            extra: {
                              field: name,
                              fromLang: lang,
                              textLength: value[lang]?.length,
                              details: err.details,
                            },
                          });
                        });
                    }}
                  >
                    <I18n>
                      <En>Translate</En>
                      <Fr>Traduire</Fr>
                    </I18n>
                  </Button>
                </span>
              </Tooltip>
              {value?.[alternateLanguage] && (
                <FormControlLabel
                  sx={{ m: 0 }}
                  control={
                    <Checkbox
                      checked={translateChecked}
                      onChange={(e) => handleTranslateCheckEvent(e)}
                      color="primary"
                    />
                  }
                  label={
                    <I18n>
                      <En>I have verified this translation</En>
                      <Fr>J'ai vérifié cette traduction</Fr>
                    </I18n>
                  }
                />
              )}
              <Tooltip
                title={
                  <I18n
                    en="About the translation service — service, model, glossary, and how to report errors"
                    fr="À propos du service de traduction — service, modèle, glossaire et comment signaler des erreurs"
                  />
                }
              >
                <IconButton
                  onClick={() => setInfoDialogOpen(true)}
                  aria-label={
                    language === "fr"
                      ? "À propos du service de traduction"
                      : "About the translation service"
                  }
                  sx={{ color: "text.secondary" }}
                >
                  <HelpOutlineIcon fontSize="small" />
                </IconButton>
              </Tooltip>

              {translationFailed && (
                <Typography
                  variant="body2"
                  role="alert"
                  sx={{ color: "error.main", flexBasis: "100%" }}
                >
                  <I18n>
                    <En>
                      Translation failed. The error has been reported, please
                      try again later.
                    </En>
                    <Fr>
                      La traduction a échoué. L'erreur a été signalée, veuillez
                      réessayer plus tard.
                    </Fr>
                  </I18n>
                </Typography>
              )}

              {textTooBig && (
                <Typography
                  variant="body2"
                  sx={{ color: "text.secondary", flexBasis: "100%" }}
                >
                  <I18n>
                    <En>
                      Translation is disabled because text is larger than{" "}
                      {MAX_TRANSLATE_SIZE} characters.
                    </En>
                    <Fr>
                      La traduction est désactivée car le texte est plus grand
                      que {MAX_TRANSLATE_SIZE} caractères.
                    </Fr>
                  </I18n>
                </Typography>
              )}
            </Stack>
          )}
        </div>
      ))}
    </Stack>
  );
};

export default BilingualTextInput;
