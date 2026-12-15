import React, { useContext, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  InputLabel,
  LinearProgress,
  List,
  ListItemButton,
  ListItemText,
  MenuItem,
  Select,
  Stack,
  Switch,
  Tab,
  Tabs,
  TextField,
  Typography,
  useMediaQuery,
} from "@mui/material";
import { ChevronRight } from "@mui/icons-material";
import { useParams } from "react-router-dom";
import { getDatabase, ref, get } from "firebase/database";

import firebase from "../../firebase";
import { UserContext } from "../../providers/UserProvider";
import { I18n } from "../I18n";
import regions from "../../regions";
import OrganizationFormFields, {
  draftIsValid,
} from "../FormComponents/OrganizationFormFields";
import {
  useOrganizationsIndex,
  useOrganizationsMeta,
  useOrganizationRecord,
  useOrganizationRequests,
} from "../../utils/firebaseOrganizationFunctions";
import {
  blankOrganizationDraft,
  draftFromRecord,
  editsFromDraft,
  liveEntry,
  organizationLabel,
  primaryName,
  searchOrganizations,
  slugify,
  SLUG_PATTERN,
} from "../../utils/organizationUtils";
import { loadRegionRecords } from "../../utils/firebaseRecordFunctions";

const PAGE = 50;
const EMPTY_RECORD = { names: [], links: [], locations: [], cioos: {} };

const STATE_LABELS = {
  verified: { en: "Identity verified", fr: "Identité vérifiée" },
  unverified: { en: "Identity not verified", fr: "Identité non vérifiée" },
  merged: { en: "Merged", fr: "Fusionnée" },
  rejected: { en: "Not an organization", fr: "Pas une organisation" },
};

// One bordered frame per list, a divider between rows, so each item reads as one.
const LIST_FRAME_SX = {
  border: 1,
  borderColor: "divider",
  borderRadius: 1,
  overflow: "hidden",
};
const ROW_SX = {
  py: 1.25,
  gap: 2,
  alignItems: "center",
  "&:last-of-type": { borderBottom: 0 },
};

/** A list entry's state, right-aligned: quiet when routine, a chip when it needs a look. */
function EntryStatus({ entry, blockingCount }) {
  return (
    <Stack
      direction="row"
      spacing={1}
      alignItems="center"
      flexWrap="wrap"
      useFlexGap
      sx={{
        flexShrink: 0,
        justifyContent: { xs: "flex-start", sm: "flex-end" },
        maxWidth: { sm: "45%" },
      }}
    >
      {blockingCount > 0 && (
        <Chip
          size="small"
          color="warning"
          label={
            <I18n
              en={`Blocks ${blockingCount} record(s)`}
              fr={`Bloque ${blockingCount} fiche(s)`}
            />
          }
        />
      )}
      {entry.state === "unverified" && (
        <Typography variant="caption" color="textSecondary">
          <I18n {...STATE_LABELS.unverified} />
        </Typography>
      )}
      {entry.state === "merged" && (
        <Chip
          size="small"
          variant="outlined"
          color="info"
          // info.dark keeps small chip text above 4.5:1 on white.
          sx={{ color: "info.dark" }}
          label={<I18n {...STATE_LABELS.merged} />}
        />
      )}
      {entry.state === "rejected" && (
        <Chip
          size="small"
          variant="outlined"
          color="error"
          label={<I18n {...STATE_LABELS.rejected} />}
        />
      )}
    </Stack>
  );
}

// Review dialogs take the whole screen on phones, where margins would squeeze the form.
const usePhoneDialog = () =>
  useMediaQuery((theme) => theme.breakpoints.down("sm"));

const errorMessage = (error) =>
  error?.details?.message || error?.message || String(error);

/**
 * How many of this region's submitted records each unapproved organization blocks
 * from publication. The records are read once per region; the counts follow the list.
 */
function useBlockingSlugs(region, index) {
  const [recordSlugs, setRecordSlugs] = useState([]);
  useEffect(() => {
    if (!region) return;
    get(ref(getDatabase(firebase), `${region}/users`)).then((snapshot) => {
      setRecordSlugs(
        snapshot.exists()
          ? loadRegionRecords(snapshot, ["submitted"]).map((record) =>
              (record.contacts || []).map((c) => c.orgSlug).filter(Boolean),
            )
          : [],
      );
    });
  }, [region]);
  return useMemo(() => {
    const counts = {};
    recordSlugs.forEach((slugs) => {
      new Set(
        slugs
          .map((slug) => liveEntry(index, slug))
          .filter((entry) => entry && !entry.approved)
          .map((entry) => entry.slug),
      ).forEach((slug) => {
        counts[slug] = (counts[slug] || 0) + 1;
      });
    });
    return counts;
  }, [recordSlugs, index]);
}

function OrganizationPicker({
  index,
  language,
  value,
  onChange,
  exclude,
  label,
}) {
  const [query, setQuery] = useState("");
  const options = useMemo(
    () => searchOrganizations(index, query).filter((e) => e.slug !== exclude),
    [index, query, exclude],
  );
  return (
    <Autocomplete
      options={options}
      value={value ? index[value] || null : null}
      inputValue={query}
      onInputChange={(e, text) => setQuery(text)}
      onChange={(e, entry) => onChange(entry?.slug || "")}
      filterOptions={(x) => x}
      getOptionLabel={(entry) => organizationLabel(entry, language)}
      isOptionEqualToValue={(a, b) => a.slug === b.slug}
      renderInput={(params) => <TextField {...params} label={label} />}
    />
  );
}

/** Review one record of the list: approve (with edits), merge or reject. */
function RecordReviewDialog({
  slug,
  index,
  region,
  language,
  onClose,
  onDone,
}) {
  const fullScreen = usePhoneDialog();
  const { reviewOrganization } = useContext(UserContext);
  const record = useOrganizationRecord(slug);
  const [draft, setDraft] = useState(null);
  const [mode, setMode] = useState("approve");
  const [mergeInto, setMergeInto] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (record) setDraft(draftFromRecord(record));
  }, [record]);

  if (!record || !draft) return null;
  const curation = record.cioos?.curation || {};

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const { data } = await reviewOrganization({
        region,
        action: mode,
        slug,
        edits: mode === "approve" ? editsFromDraft(draft, record) : undefined,
        mergeInto: mode === "merge" ? mergeInto : undefined,
        note: mode === "reject" ? note : undefined,
      });
      onDone(data.warnings || []);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const ready =
    (mode === "approve" && draftIsValid(draft)) ||
    (mode === "merge" && mergeInto) ||
    mode === "reject";

  return (
    <Dialog
      open
      onClose={onClose}
      fullWidth
      maxWidth="md"
      fullScreen={fullScreen}
    >
      <DialogTitle>{index[slug]?.display || slug}</DialogTitle>
      <DialogContent dividers>
        <Stack direction="row" spacing={1} sx={{ mb: 2 }} flexWrap="wrap">
          <Chip label={<I18n {...STATE_LABELS[curation.state]} />} />
          {curation.mergedInto && (
            <Chip
              variant="outlined"
              label={
                <I18n
                  en={`Merged into ${curation.mergedInto}`}
                  fr={`Fusionnée avec ${curation.mergedInto}`}
                />
              }
            />
          )}
          {curation.approvedBy && (
            <Chip
              color="success"
              label={
                <I18n
                  en={`Approved by ${curation.approvedBy} (${curation.approvedRegion || ""})`}
                  fr={`Approuvée par ${curation.approvedBy} (${curation.approvedRegion || ""})`}
                />
              }
            />
          )}
          <Chip variant="outlined" label={slug} />
        </Stack>
        <Tabs
          value={mode}
          onChange={(e, next) => setMode(next)}
          variant="scrollable"
          allowScrollButtonsMobile
          sx={{ mb: 2 }}
        >
          <Tab value="approve" label={<I18n en="Approve" fr="Approuver" />} />
          <Tab value="merge" label={<I18n en="Merge" fr="Fusionner" />} />
          <Tab
            value="reject"
            label={<I18n en="Not an organization" fr="Pas une organisation" />}
          />
        </Tabs>
        {mode === "approve" && (
          <>
            <Typography variant="body2" sx={{ mb: 2 }}>
              <I18n
                en="Check and complete the details, then approve. Approving a merged record confirms the merge."
                fr="Vérifiez et complétez les informations, puis approuvez. Approuver une fiche fusionnée confirme la fusion."
              />
            </Typography>
            <OrganizationFormFields
              values={draft}
              onChange={(changes) => setDraft((d) => ({ ...d, ...changes }))}
              showDetails
            />
          </>
        )}
        {mode === "merge" && (
          <>
            <Typography variant="body2" sx={{ mb: 2 }}>
              <I18n
                en="This record duplicates another one. Its names keep leading to the other record, and contacts using it are asked to switch."
                fr="Cette fiche est un doublon d'une autre. Ses noms continuent de mener à l'autre fiche, et on demande aux contacts qui l'utilisent de changer."
              />
            </Typography>
            <OrganizationPicker
              index={index}
              language={language}
              value={mergeInto}
              onChange={setMergeInto}
              exclude={slug}
              label={<I18n en="Merge into" fr="Fusionner avec" />}
            />
          </>
        )}
        {mode === "reject" && (
          <>
            <Typography variant="body2" sx={{ mb: 2 }}>
              <I18n
                en="For a person, a vessel, a project or anything else that is not an organization. The record stays in cioos-commons until the whole list is reviewed; contacts using it are asked to pick another organization."
                fr="Pour une personne, un navire, un projet ou autre chose qu'une organisation. La fiche reste dans cioos-commons jusqu'à la fin de la révision de la liste; on demande aux contacts qui l'utilisent d'en choisir une autre."
              />
            </Typography>
            <TextField
              fullWidth
              multiline
              minRows={2}
              label={<I18n en="Reason" fr="Raison" />}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </>
        )}
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
      </DialogContent>
      {busy && <LinearProgress />}
      <DialogActions>
        <Button onClick={onClose}>
          <I18n en="Cancel" fr="Annuler" />
        </Button>
        <Button variant="contained" disabled={busy || !ready} onClick={submit}>
          {mode === "approve" && <I18n en="Approve" fr="Approuver" />}
          {mode === "merge" && <I18n en="Merge" fr="Fusionner" />}
          {mode === "reject" && <I18n en="Reject" fr="Rejeter" />}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** Decide a request for a new organization: add it, add its name to a record, or decline. */
function RequestReviewDialog({
  requestId,
  request,
  index,
  region,
  language,
  onClose,
  onDone,
}) {
  const { decideOrganizationRequest } = useContext(UserContext);
  const [draft, setDraft] = useState({
    ...blankOrganizationDraft(),
    ...request,
  });
  const duplicates = useMemo(
    () =>
      [request.nameEn, request.nameFr, request.acronym]
        .filter(Boolean)
        .flatMap((name) => searchOrganizations(index, name, 3))
        .filter((e, i, all) => all.findIndex((x) => x.slug === e.slug) === i)
        .slice(0, 5),
    [request, index],
  );

  // A request that matches the list most likely names an organization already in it:
  // open on linking, with the exact match (same identifier) preselected.
  const [mode, setMode] = useState(() =>
    duplicates.length > 0 ? "alias" : "create",
  );
  // null until the reviewer edits it: the slug follows the official name till then.
  const [slugInput, setSlugInput] = useState(null);
  const [aliasOf, setAliasOf] = useState(() => {
    const exact = slugify(primaryName(draft));
    return index?.[exact] ? exact : "";
  });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const slug = slugInput ?? slugify(primaryName(draft));
  const slugTaken = Boolean(index?.[slug]);
  const slugValid = SLUG_PATTERN.test(slug) && !slugTaken;

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const { data } = await decideOrganizationRequest({
        region,
        requestId,
        action: mode,
        slug: mode === "create" ? slug : aliasOf,
        edits:
          mode === "create" ? editsFromDraft(draft, EMPTY_RECORD) : undefined,
        note: mode === "reject" ? note : undefined,
      });
      onDone(data.warnings || []);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const fullScreen = usePhoneDialog();
  const ready =
    (mode === "create" && slugValid && draftIsValid(draft)) ||
    (mode === "alias" && aliasOf) ||
    mode === "reject";

  return (
    <Dialog
      open
      onClose={onClose}
      fullWidth
      maxWidth="md"
      fullScreen={fullScreen}
    >
      <DialogTitle>
        {request.nameEn || request.nameFr}
        <Typography variant="body2" color="textSecondary">
          <I18n
            en={`Requested from ${regions[request.region]?.title.en || request.region} on ${(request.requestedAt || "").slice(0, 10)}`}
            fr={`Demandée de ${regions[request.region]?.title.fr || request.region} le ${(request.requestedAt || "").slice(0, 10)}`}
          />
        </Typography>
      </DialogTitle>
      <DialogContent dividers>
        {duplicates.length > 0 && (
          <Alert severity="info" sx={{ mb: 2 }}>
            <I18n
              en="Already in the list under a similar name:"
              fr="Déjà dans la liste sous un nom semblable :"
            />{" "}
            {duplicates.map((e) => organizationLabel(e, language)).join("; ")}
          </Alert>
        )}
        <Tabs
          value={mode}
          onChange={(e, next) => setMode(next)}
          variant="scrollable"
          allowScrollButtonsMobile
          sx={{ mb: 2 }}
        >
          <Tab
            value="create"
            label={<I18n en="Add to the list" fr="Ajouter à la liste" />}
          />
          <Tab
            value="alias"
            label={<I18n en="Already in the list" fr="Déjà dans la liste" />}
          />
          <Tab value="reject" label={<I18n en="Decline" fr="Refuser" />} />
        </Tabs>
        {mode === "create" && (
          <>
            <TextField
              fullWidth
              required
              sx={{ mb: 2 }}
              label={<I18n en="Identifier (slug)" fr="Identifiant (slug)" />}
              value={slug}
              onChange={(e) => setSlugInput(e.target.value)}
              error={!slugValid}
              helperText={
                slugTaken ? (
                  <I18n
                    en="Another organization already uses this identifier."
                    fr="Une autre organisation utilise déjà cet identifiant."
                  />
                ) : !SLUG_PATTERN.test(slug) ? (
                  <I18n
                    en="Required: lowercase letters, digits and single hyphens only, e.g. hakai-institute."
                    fr="Obligatoire : lettres minuscules, chiffres et traits d'union simples seulement, p. ex. hakai-institute."
                  />
                ) : (
                  <I18n
                    en="Built from the main official name; edit it if needed. It cannot change once the organization is approved."
                    fr="Construit à partir du nom officiel principal; modifiez-le au besoin. Il ne peut plus changer une fois l'organisation approuvée."
                  />
                )
              }
            />
            <OrganizationFormFields
              values={draft}
              onChange={(changes) => setDraft((d) => ({ ...d, ...changes }))}
              showDetails
            />
          </>
        )}
        {mode === "alias" && (
          <>
            <Typography variant="body2" sx={{ mb: 2 }}>
              <I18n
                en="The requested names are added to that record, and the contact is linked to it."
                fr="Les noms demandés sont ajoutés à cette fiche, et le contact y est lié."
              />
            </Typography>
            <OrganizationPicker
              index={index}
              language={language}
              value={aliasOf}
              onChange={setAliasOf}
              label={<I18n en="Organization" fr="Organisation" />}
            />
          </>
        )}
        {mode === "reject" && (
          <TextField
            fullWidth
            multiline
            minRows={2}
            label={<I18n en="Note to the requester" fr="Note au demandeur" />}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        )}
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
      </DialogContent>
      {busy && <LinearProgress />}
      <DialogActions>
        <Button onClick={onClose}>
          <I18n en="Cancel" fr="Annuler" />
        </Button>
        <Button variant="contained" disabled={busy || !ready} onClick={submit}>
          {mode === "create" && (
            <I18n en="Add and approve" fr="Ajouter et approuver" />
          )}
          {mode === "alias" && (
            <I18n en="Add the names" fr="Ajouter les noms" />
          )}
          {mode === "reject" && <I18n en="Decline" fr="Refuser" />}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * The organization list's review page. Any reviewer or admin of any region can
 * approve any organization; the region filter only narrows the list to the
 * organizations this region's contacts use.
 */
export default function OrganizationAdmin() {
  const { language, region } = useParams();
  const { syncOrganizations } = useContext(UserContext);
  const index = useOrganizationsIndex();
  const meta = useOrganizationsMeta();
  const requests = useOrganizationRequests(true);
  const blocking = useBlockingSlugs(region, index);

  const [tab, setTab] = useState("review");
  const [query, setQuery] = useState("");
  const [regionFilter, setRegionFilter] = useState("all");
  const [blockingOnly, setBlockingOnly] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [openSlug, setOpenSlug] = useState("");
  const [openRequest, setOpenRequest] = useState("");
  const [message, setMessage] = useState(null);
  const [syncing, setSyncing] = useState(false);

  const entries = useMemo(() => Object.values(index || {}), [index]);
  const approvedCount = entries.filter((e) => e.approved).length;
  const pendingRequests = Object.entries(requests || {}).filter(
    ([, r]) => r.status === "pending",
  );

  const listed = useMemo(() => {
    const matches = query
      ? new Set(searchOrganizations(index, query, 1000).map((e) => e.slug))
      : null;
    return entries
      .filter((e) => (tab === "approved" ? e.approved : !e.approved))
      .filter(
        (e) => !matches || matches.has(e.slug) || matches.has(e.mergedInto),
      )
      .filter((e) => {
        if (regionFilter === "all") return true;
        if (regionFilter === "national") return !(e.regions || []).length;
        return (e.regions || []).includes(regionFilter);
      })
      .filter((e) => !blockingOnly || blocking[e.slug])
      .sort(
        (a, b) =>
          (blocking[b.slug] || 0) - (blocking[a.slug] || 0) ||
          a.display.localeCompare(b.display),
      );
  }, [entries, index, query, tab, regionFilter, blockingOnly, blocking]);

  const sync = async () => {
    setSyncing(true);
    try {
      const { data } = await syncOrganizations({ region });
      setMessage({
        severity: "success",
        text:
          language === "fr"
            ? `Synchronisé avec cioos-commons : ${data.updated} fiches mises à jour.`
            : `Synced with cioos-commons: ${data.updated} records updated.`,
      });
    } catch (e) {
      setMessage({ severity: "error", text: errorMessage(e) });
    } finally {
      setSyncing(false);
    }
  };

  const done = (warnings) => {
    setOpenSlug("");
    setOpenRequest("");
    setMessage({
      severity: warnings.length ? "warning" : "success",
      text: [
        language === "fr"
          ? "Décision enregistrée dans cioos-commons."
          : "Decision saved in cioos-commons.",
        ...warnings,
      ].join(" "),
    });
  };

  if (index === undefined) return <LinearProgress />;

  return (
    <Box sx={{ p: 2 }}>
      <Typography variant="h5" gutterBottom>
        <I18n en="Organizations" fr="Organisations" />
      </Typography>
      <Typography variant="body2" gutterBottom>
        <I18n
          en={`${approvedCount} of ${entries.length} organizations approved. The list lives in cioos-commons; every decision here is committed there.`}
          fr={`${approvedCount} organisations approuvées sur ${entries.length}. La liste est dans cioos-commons; chaque décision prise ici y est enregistrée.`}
        />
      </Typography>
      <LinearProgress
        variant="determinate"
        value={entries.length ? (100 * approvedCount) / entries.length : 0}
        sx={{ mb: 2 }}
      />
      <Stack direction="row" spacing={2} alignItems="center" sx={{ mb: 2 }}>
        <Typography variant="caption" color="textSecondary">
          <I18n
            en={`Last sync: ${(meta?.syncedAt || "never").slice(0, 16).replace("T", " ")}`}
            fr={`Dernière synchronisation : ${(meta?.syncedAt || "jamais").slice(0, 16).replace("T", " ")}`}
          />
        </Typography>
        <Button size="small" onClick={sync} disabled={syncing}>
          <I18n
            en="Sync from cioos-commons"
            fr="Synchroniser depuis cioos-commons"
          />
        </Button>
      </Stack>
      {message && (
        <Alert
          severity={message.severity}
          onClose={() => setMessage(null)}
          sx={{ mb: 2 }}
        >
          {message.text}
        </Alert>
      )}

      <Tabs
        value={tab}
        onChange={(e, next) => setTab(next)}
        variant="scrollable"
        allowScrollButtonsMobile
        sx={{ mb: 1 }}
      >
        <Tab
          value="review"
          label={
            <I18n
              en={`Awaiting approval (${entries.length - approvedCount})`}
              fr={`À approuver (${entries.length - approvedCount})`}
            />
          }
        />
        <Tab
          value="requests"
          label={
            <I18n
              en={`Requested in the form (${pendingRequests.length})`}
              fr={`Demandées dans le formulaire (${pendingRequests.length})`}
            />
          }
        />
        <Tab
          value="approved"
          label={
            <I18n
              en={`Approved (${approvedCount})`}
              fr={`Approuvées (${approvedCount})`}
            />
          }
        />
      </Tabs>
      <Typography
        variant="body2"
        color="textSecondary"
        gutterBottom
        sx={{ mb: 2 }}
      >
        {
          {
            review: (
              <I18n
                en="Organizations that came into the cioos-commons list from outside this form (the original list, ROR, harvests from other systems) and that no one has approved yet. Approve them, merge duplicates, or reject them."
                fr="Organisations ajoutées à la liste cioos-commons en dehors de ce formulaire (liste d'origine, ROR, moissonnages d'autres systèmes) et que personne n'a encore approuvées. Approuvez-les, fusionnez les doublons ou rejetez-les."
              />
            ),
            requests: (
              <I18n
                en="Organizations that users of this form asked to add while editing a contact, because they were missing from the list. Add each to the list, link it to an organization already in the list, or decline it."
                fr="Organisations que des utilisateurs de ce formulaire ont demandé d'ajouter en modifiant un contact, parce qu'elles manquaient à la liste. Ajoutez chacune à la liste, liez-la à une organisation qui y est déjà ou refusez-la."
              />
            ),
            approved: (
              <I18n
                en="Organizations approved for use in records."
                fr="Organisations approuvées pour utilisation dans les enregistrements."
              />
            ),
          }[tab]
        }
      </Typography>

      {tab === "requests" ? (
        pendingRequests.length === 0 ? (
          <Typography color="textSecondary" sx={{ py: 2 }}>
            <I18n
              en="No pending requests. New ones appear here when a user asks for an organization the list does not have."
              fr="Aucune demande en attente. Les nouvelles apparaissent ici quand un utilisateur demande une organisation absente de la liste."
            />
          </Typography>
        ) : (
          <List disablePadding sx={LIST_FRAME_SX}>
            {pendingRequests.map(([id, request]) => (
              <ListItemButton
                key={id}
                divider
                onClick={() => setOpenRequest(id)}
                sx={ROW_SX}
              >
                <ListItemText
                  sx={{ my: 0 }}
                  primary={request.nameEn || request.nameFr}
                  slotProps={{ primary: { sx: { fontWeight: 500 } } }}
                  secondary={[
                    regions[request.region]?.title[language] || request.region,
                    (request.requestedAt || "").slice(0, 10),
                    request.website,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                />
                <ChevronRight color="action" />
              </ListItemButton>
            ))}
          </List>
        )
      ) : (
        <>
          <Stack
            direction={{ xs: "column", md: "row" }}
            spacing={2}
            sx={{ mb: 2 }}
          >
            <TextField
              label={<I18n en="Search" fr="Rechercher" />}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setShown(PAGE);
              }}
              sx={{ flex: 1 }}
            />
            <FormControl sx={{ minWidth: 220 }}>
              <InputLabel>
                <I18n en="Used by" fr="Utilisée par" />
              </InputLabel>
              <Select
                value={regionFilter}
                label="Used by"
                onChange={(e) => {
                  setRegionFilter(e.target.value);
                  setShown(PAGE);
                }}
              >
                <MenuItem value="all">
                  <I18n en="Any region" fr="Toute région" />
                </MenuItem>
                {Object.keys(regions)
                  .filter((r) => regions[r].showInRegionSelector)
                  .map((r) => (
                    <MenuItem key={r} value={r}>
                      {regions[r].title[language]}
                    </MenuItem>
                  ))}
                <MenuItem value="national">
                  <I18n
                    en="No form region (national)"
                    fr="Aucune région du formulaire (national)"
                  />
                </MenuItem>
              </Select>
            </FormControl>
            <FormControlLabel
              control={
                <Switch
                  checked={blockingOnly}
                  onChange={(e) => setBlockingOnly(e.target.checked)}
                />
              }
              label={
                <I18n
                  en="Blocking publication here"
                  fr="Bloque une publication ici"
                />
              }
            />
          </Stack>
          {listed.length === 0 ? (
            <Typography color="textSecondary" sx={{ py: 2 }}>
              {query || regionFilter !== "all" || blockingOnly ? (
                <I18n
                  en="No organizations match the search and filters."
                  fr="Aucune organisation ne correspond à la recherche et aux filtres."
                />
              ) : tab === "approved" ? (
                <I18n
                  en="No organization is approved yet."
                  fr="Aucune organisation n'est encore approuvée."
                />
              ) : (
                <I18n
                  en="Every organization in the list is approved."
                  fr="Toutes les organisations de la liste sont approuvées."
                />
              )}
            </Typography>
          ) : (
            <List disablePadding sx={LIST_FRAME_SX}>
              {listed.slice(0, shown).map((entry) => {
                const target =
                  entry.mergedInto && index?.[entry.mergedInto]
                    ? organizationLabel(index[entry.mergedInto], language)
                    : entry.mergedInto;
                return (
                  <ListItemButton
                    key={entry.slug}
                    divider
                    onClick={() => setOpenSlug(entry.slug)}
                    sx={ROW_SX}
                  >
                    <Stack
                      direction={{ xs: "column", sm: "row" }}
                      spacing={{ xs: 0.5, sm: 2 }}
                      sx={{
                        flex: 1,
                        minWidth: 0,
                        alignItems: { xs: "flex-start", sm: "center" },
                      }}
                    >
                      <ListItemText
                        sx={{ my: 0, minWidth: 0 }}
                        primary={
                          <>
                            <Box component="span" sx={{ fontWeight: 500 }}>
                              {organizationLabel(entry, language)}
                            </Box>
                            {entry.acronyms?.length > 0 && (
                              <Box
                                component="span"
                                sx={{ color: "text.secondary", ml: 1 }}
                              >
                                {entry.acronyms.join(", ")}
                              </Box>
                            )}
                          </>
                        }
                        secondary={[
                          target &&
                            (language === "fr"
                              ? `Fusionnée avec ${target}`
                              : `Merged into ${target}`),
                          [entry.city, entry.province, entry.country]
                            .filter(Boolean)
                            .join(", "),
                          entry.website,
                          (entry.regions || [])
                            .map((r) => regions[r]?.title[language] || r)
                            .join(", "),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      />
                      <EntryStatus
                        entry={entry}
                        blockingCount={blocking[entry.slug] || 0}
                      />
                    </Stack>
                    <ChevronRight color="action" />
                  </ListItemButton>
                );
              })}
            </List>
          )}
          {listed.length > shown && (
            <Button sx={{ mt: 2 }} onClick={() => setShown((n) => n + PAGE)}>
              <I18n
                en={`Show more (${listed.length - shown} left)`}
                fr={`Afficher plus (${listed.length - shown} restantes)`}
              />
            </Button>
          )}
        </>
      )}

      {openSlug && (
        <RecordReviewDialog
          slug={openSlug}
          index={index}
          region={region}
          language={language}
          onClose={() => setOpenSlug("")}
          onDone={done}
        />
      )}
      {openRequest && requests?.[openRequest] && (
        <RequestReviewDialog
          requestId={openRequest}
          request={requests[openRequest]}
          index={index}
          region={region}
          language={language}
          onClose={() => setOpenRequest("")}
          onDone={done}
        />
      )}
    </Box>
  );
}
