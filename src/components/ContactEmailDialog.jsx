import { useContext, useState } from "react";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Typography,
  Alert,
  Stack,
  Divider,
  CircularProgress,
} from "@mui/material";
import { auth, linkProvider } from "../auth";
import { UserContext, providerEmail } from "../providers/UserProvider";
import { GoogleIcon, MicrosoftIcon } from "./Icons";
import { En, Fr, I18n } from "./I18n";

// Loose on purpose: it catches typos like a missing @, not every invalid address.
export const isPlausibleEmail = (value) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || "").trim());

const LINKABLE = [
  { id: "google.com", label: "Google", icon: <GoogleIcon /> },
  { id: "microsoft.com", label: "Microsoft", icon: <MicrosoftIcon /> },
];

/*
Shown after sign-in when neither the provider nor an earlier visit gave us an email,
which is always the case for an ORCID-only account: ORCID's OIDC sends no email claim.
Without one the author shows no email and gets no review notifications.

Linking Google or Microsoft gives a verified email, which sharing and the admin and
reviewer lists need. A typed-in email is unverified, so it is used only for display
and notifications.
*/
const ContactEmailDialog = ({ onLogout }) => {
  const { loggedIn, needsContactEmail, saveContactEmail } =
    useContext(UserContext);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);

  const open = Boolean(loggedIn && needsContactEmail);

  const handleSave = async () => {
    const trimmed = email.trim();
    if (!isPlausibleEmail(trimmed)) return;
    setError(null);
    setBusy("save");
    try {
      await saveContactEmail(trimmed);
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleLink = async (id) => {
    setError(null);
    setBusy(id);
    try {
      await linkProvider(id);
      await auth.currentUser?.reload();
      const linkedEmail = providerEmail(auth.currentUser);
      if (linkedEmail) await saveContactEmail(linkedEmail);
    } catch (err) {
      if (
        err?.code !== "auth/cancelled-popup-request" &&
        err?.code !== "auth/popup-closed-by-user"
      ) {
        setError(
          err?.code === "auth/credential-already-in-use" ? (
            <I18n>
              <En>
                That account already has its own login here. Sign out and sign
                in with it, or enter an email below.
              </En>
              <Fr>
                Ce compte a déjà sa propre connexion ici. Déconnectez-vous et
                connectez-vous avec celui-ci, ou entrez un courriel ci-dessous.
              </Fr>
            </I18n>
          ) : (
            err.message || String(err)
          ),
        );
      }
    } finally {
      setBusy(null);
    }
  };

  const showInvalid = email.trim() !== "" && !isPlausibleEmail(email);

  return (
    <Dialog open={open} fullWidth maxWidth="sm" disableEscapeKeyDown>
      <DialogTitle>
        <I18n>
          <En>Add a contact email</En>
          <Fr>Ajouter un courriel de contact</Fr>
        </I18n>
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <Typography variant="body2">
            <I18n>
              <En>
                Your sign-in provider (such as ORCID) did not share an email
                address. We need one to show as your records&apos; author and to
                send you review notifications.
              </En>
              <Fr>
                Votre fournisseur de connexion (comme ORCID) n&apos;a pas
                partagé d&apos;adresse courriel. Nous en avons besoin pour
                l&apos;afficher comme auteur de vos fiches et vous envoyer les
                avis de révision.
              </Fr>
            </I18n>
          </Typography>

          {error && <Alert severity="error">{error}</Alert>}

          <Typography variant="subtitle2">
            <I18n>
              <En>Connect another account (recommended)</En>
              <Fr>Connecter un autre compte (recommandé)</Fr>
            </I18n>
          </Typography>
          <Typography variant="body2" color="text.secondary">
            <I18n>
              <En>
                A connected account gives a verified email, which you need for
                records shared with you and for reviewer or admin access.
              </En>
              <Fr>
                Un compte connecté fournit un courriel vérifié, nécessaire pour
                les fiches partagées avec vous et pour l&apos;accès réviseur ou
                administrateur.
              </Fr>
            </I18n>
          </Typography>
          <Stack direction="row" spacing={1}>
            {LINKABLE.map(({ id, label, icon }) => (
              <Button
                key={id}
                variant="outlined"
                startIcon={
                  busy === id ? <CircularProgress size={16} /> : icon
                }
                disabled={Boolean(busy)}
                onClick={() => handleLink(id)}
              >
                {label}
              </Button>
            ))}
          </Stack>

          <Divider>
            <I18n>
              <En>or</En>
              <Fr>ou</Fr>
            </I18n>
          </Divider>

          <TextField
            label={
              <I18n>
                <En>Email</En>
                <Fr>Courriel</Fr>
              </I18n>
            }
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleSave();
            }}
            error={showInvalid}
            helperText={
              showInvalid ? (
                <I18n>
                  <En>Enter a valid email address</En>
                  <Fr>Entrez une adresse courriel valide</Fr>
                </I18n>
              ) : (
                ""
              )
            }
            fullWidth
            size="small"
          />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button onClick={onLogout} color="error" disabled={Boolean(busy)}>
          <I18n>
            <En>Sign out</En>
            <Fr>Se déconnecter</Fr>
          </I18n>
        </Button>
        <Button
          variant="contained"
          disableElevation
          onClick={handleSave}
          disabled={Boolean(busy) || !isPlausibleEmail(email)}
        >
          <I18n>
            <En>Save</En>
            <Fr>Enregistrer</Fr>
          </I18n>
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default ContactEmailDialog;
