import React, { useContext, useEffect, useState } from "react";
import {
  Alert,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Typography,
  Box,
} from "@mui/material";
import { useParams } from "react-router-dom";

import { submitOrganizationRequest } from "../../utils/firebaseOrganizationFunctions";
import { blankOrganizationDraft } from "../../utils/organizationUtils";
import { UserContext } from "../../providers/UserProvider";
import { I18n } from "../I18n";
import OrganizationFormFields, {
  draftIsValid,
} from "../FormComponents/OrganizationFormFields";

/**
 * Ask reviewers to add an organization the list does not have. `initialDraft`
 * prefills the fields (typed name, or a ROR record); `onSubmitted` receives the
 * request id and the draft, so the contact can wait on the request.
 */
export default function RequestOrganizationDialog({
  open,
  onClose,
  onSubmitted,
  initialDraft,
}) {
  const { user } = useContext(UserContext);
  const { region } = useParams();
  const [draft, setDraft] = useState(blankOrganizationDraft());
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft({ ...blankOrganizationDraft(), ...initialDraft });
      setError("");
    }
  }, [open, initialDraft]);

  const submit = async () => {
    setSaving(true);
    try {
      const requestId = await submitOrganizationRequest(draft, user, region);
      onSubmitted(requestId, draft);
      onClose();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle>
        <I18n
          en="Request a new organization"
          fr="Demander une nouvelle organisation"
        />
      </DialogTitle>
      <DialogContent>
        <Typography variant="body2" gutterBottom>
          <I18n
            en="Reviewers add the organization to the CIOOS list after checking it. Until then the contact keeps the details below, and the record can be saved and submitted, but not published."
            fr="Les réviseurs ajoutent l'organisation à la liste du SIOOC après l'avoir vérifiée. D'ici là, le contact garde les informations ci-dessous et la fiche peut être enregistrée et soumise, mais pas publiée."
          />
        </Typography>
        <Box sx={{ mt: 2 }}>
          <OrganizationFormFields
            values={draft}
            onChange={(changes) =>
              setDraft((previous) => ({ ...previous, ...changes }))
            }
          />
        </Box>
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>
          <I18n en="Cancel" fr="Annuler" />
        </Button>
        <Button
          variant="contained"
          onClick={submit}
          disabled={saving || !draftIsValid(draft)}
        >
          <I18n en="Send request" fr="Envoyer la demande" />
        </Button>
      </DialogActions>
    </Dialog>
  );
}
