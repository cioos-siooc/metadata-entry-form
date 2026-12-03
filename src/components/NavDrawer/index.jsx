import React, { useContext } from "react";
import {
  Link as RouterLink,
  useParams,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { useTheme, useColorScheme } from "@mui/material/styles";
import useMediaQuery from "@mui/material/useMediaQuery";
import {
  ContactsOutlined,
  DirectionsBoatOutlined,
  KeyboardDoubleArrowLeft,
  KeyboardDoubleArrowRight,
  SensorsOutlined,
  SettingsOutlined,
  ViewListOutlined,
} from "@mui/icons-material";
import {
  Box,
  Drawer,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  ListSubheader,
  Tooltip,
} from "@mui/material";

import regions from "../../regions";
import { firebaseConfig } from "../../firebase";
import { auth } from "../../auth";
import { I18n } from "../I18n";
import WhatsNewDialog from "../Pages/WhatsNew";
import ConnectedAccountsDialog from "../ConnectedAccountsDialog";
import { UserContext } from "../../providers/UserProvider";
import AppHeader from "./AppHeader";
import styles, { HEADER_HEIGHT } from "./styles";
import useSentryFeedback from "./useSentryFeedback";
import recordScopes from "../Pages/recordScopes";

// Sections with a sidebar entry of their own. Everything else under a region
// (the record list, /new and the /:userID/:recordID editor) belongs to
// "Records", which therefore highlights by exclusion.
const OWN_SECTIONS = ["contacts", "instruments", "platforms", "admin"];

const PINNED_KEY = "cioos-nav-pinned";
const HOVER_DELAY = 150;

export default function NavDrawer({ children }) {
  const navigate = useNavigate();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("lg"));
  const { user, loggedIn, isAdmin, isReviewer, hasSharedRecords } =
    useContext(UserContext);

  let { language = "en", region = "" } = useParams();
  if (!["en", "fr"].includes(language)) language = "en";
  // Also rendered on the region picker, before a region is chosen.
  if (!regions[region]) region = "";

  const { pathname, search } = useLocation();
  const baseURL = `/${language}/${region}`;
  const segments = pathname.startsWith(baseURL)
    ? pathname.slice(baseURL.length).split("/").filter(Boolean)
    : [];
  const section = segments[0];
  const inRecord =
    section === "new" ||
    (segments.length === 2 && !OWN_SECTIONS.includes(section));
  // The record list (index or /submissions) shows one scope, which it keeps
  // in ?scope=.
  const onRecordList = !section || section === "submissions";
  const listParams = new URLSearchParams(search);
  const listScope = onRecordList && listParams.get("scope");
  const listStatus = listParams.get("status");
  const canReview = Boolean(isReviewer || isAdmin);
  // Reviewers get the review queue as its own entry; the plain region view
  // then shows every status, so the two never point at the same list.
  const inReviewQueue = listScope === "region" && listStatus === "submitted";

  // Mobile: a temporary drawer the header's menu button opens.
  const [mobileOpen, setMobileOpen] = React.useState(false);
  React.useEffect(() => {
    if (!isMobile) setMobileOpen(false);
  }, [isMobile]);

  // Desktop: each user's choice to keep the sidebar open or compact, kept in
  // this browser under their own key, so people sharing a computer each get
  // theirs back. Until they choose, it starts compact inside a record (the
  // form's section rail is the navigation there) and open everywhere else.
  const pinnedKey = `${PINNED_KEY}:${user?.uid || "anonymous"}`;
  const readPinned = (key) => {
    try {
      const saved = window.localStorage.getItem(key);
      return saved === null ? null : saved === "1";
    } catch {
      return null;
    }
  };
  const [pinnedState, setPinnedState] = React.useState(() => ({
    key: pinnedKey,
    choice: readPinned(pinnedKey),
  }));
  // Another user signed in: load their choice instead.
  if (pinnedState.key !== pinnedKey) {
    setPinnedState({ key: pinnedKey, choice: readPinned(pinnedKey) });
  }
  const pinned = pinnedState.choice ?? !inRecord;
  const togglePinned = () => {
    const next = !pinned;
    setPinnedState({ key: pinnedKey, choice: next });
    // Collapsing under the pointer should show at once, not wait for it to
    // leave.
    setHovered(false);
    try {
      window.localStorage.setItem(pinnedKey, next ? "1" : "0");
    } catch {
      // Storage blocked (private window): the choice holds for this visit.
    }
  };

  // A compact sidebar opens while the pointer rests on it, floating over the
  // page instead of pushing it aside. A short delay keeps a pointer that
  // only crosses the rail from flashing it open.
  const [hovered, setHovered] = React.useState(false);
  const hoverTimer = React.useRef(null);
  React.useEffect(() => () => clearTimeout(hoverTimer.current), []);
  const onRailEnter = () => {
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setHovered(true), HOVER_DELAY);
  };
  const onRailLeave = () => {
    clearTimeout(hoverTimer.current);
    setHovered(false);
  };

  const [whatsNewOpen, setWhatsNewOpen] = React.useState(false);
  const [connectedAccountsOpen, setConnectedAccountsOpen] =
    React.useState(false);

  const usingDevDatabase =
    import.meta.env.VITE_DEV_DEPLOYMENT || import.meta.env.DEV;
  const devDatabaseUrl = usingDevDatabase
    ? firebaseConfig?.databaseURL || "#"
    : "";

  // Sentry's widget takes literal colours, so it needs the resolved scheme
  // rather than the theme's CSS variables.
  const { mode, systemMode } = useColorScheme();
  const scheme = (mode === "system" ? systemMode : mode) || "light";
  // The active scheme's adapted primary, not the raw region hex: dark mode
  // lifts near-black regions and its contrastText can differ.
  const schemePrimary = theme.colorSchemes[scheme].palette.primary;
  const feedbackButtonRef = useSentryFeedback({
    language,
    accentBackground: schemePrimary.main,
    accentForeground: schemePrimary.contrastText,
    colorScheme: scheme,
  });

  // In the order people reach for them: the records they work on, the
  // things they reuse across records, then (admins) the region's settings.
  const groups = [
    {
      key: "work",
      items: [
        {
          key: "records",
          path: `${baseURL}/submissions`,
          Icon: ViewListOutlined,
          label: <I18n en="Records" fr="Enregistrements" />,
          selected: !OWN_SECTIONS.includes(section),
          children: [
            ...recordScopes({ hasSharedRecords, canReview }).map((scope) =>
              canReview && scope.value === "region"
                ? {
                    key: scope.value,
                    path: `${baseURL}/submissions?scope=region&status=all`,
                    label: <I18n en={scope.en} fr={scope.fr} />,
                    selected: listScope === "region" && !inReviewQueue,
                  }
                : {
                    key: scope.value,
                    path: `${baseURL}/submissions?scope=${scope.value}`,
                    label: <I18n en={scope.en} fr={scope.fr} />,
                    selected: listScope === scope.value,
                  },
            ),
            canReview && {
              key: "review-queue",
              path: `${baseURL}/submissions?scope=region&status=submitted`,
              label: <I18n en="Submitted" fr="Soumis" />,
              selected: inReviewQueue,
            },
          ].filter(Boolean),
        },
      ],
    },
    {
      key: "library",
      label: <I18n en="Reuse in records" fr="À réutiliser" />,
      items: [
        {
          key: "contacts",
          path: `${baseURL}/contacts`,
          Icon: ContactsOutlined,
          label: <I18n en="Contacts" fr="Contacts" />,
          selected: section === "contacts",
        },
        {
          key: "platforms",
          path: `${baseURL}/platforms`,
          Icon: DirectionsBoatOutlined,
          label: <I18n en="Platforms" fr="Plateformes" />,
          selected: section === "platforms",
        },
        {
          key: "instruments",
          path: `${baseURL}/instruments`,
          Icon: SensorsOutlined,
          label: <I18n en="Instruments" fr="Instruments" />,
          selected: section === "instruments",
        },
      ],
    },
    isAdmin && {
      key: "admin",
      label: <I18n en="Administration" fr="Administration" />,
      items: [
        {
          key: "admin",
          path: `${baseURL}/admin`,
          Icon: SettingsOutlined,
          label: <I18n en="Region settings" fr="Paramètres de la région" />,
          selected: section === "admin",
        },
      ],
    },
  ].filter(Boolean);

  const showDrawer = Boolean(region && loggedIn);
  const floating = !isMobile && !pinned && hovered;
  const collapsed = !isMobile && !pinned && !hovered;

  return (
    <Box sx={styles.root}>
      {/* HashRouter owns the URL fragment, so the link moves focus itself
          instead of navigating to "#main-content". */}
      <Box
        component="a"
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main-content")?.focus();
        }}
        sx={styles.skipLink}
      >
        {language === "fr" ? "Passer au contenu" : "Skip to main content"}
      </Box>
      <AppHeader
        language={language}
        region={region}
        user={user}
        showMenuButton={showDrawer && isMobile}
        menuOpen={mobileOpen}
        onToggleMenu={() => setMobileOpen((o) => !o)}
        onSwitchLanguage={() =>
          navigate(
            `/${language === "fr" ? "en" : "fr"}${pathname.slice(3)}${search}`,
          )
        }
        onSignOut={() => auth.signOut().then(() => navigate(baseURL))}
        onOpenConnectedAccounts={() => setConnectedAccountsOpen(true)}
        onOpenWhatsNew={() => setWhatsNewOpen(true)}
        feedbackButtonRef={feedbackButtonRef}
        regionEmail={(regions[region]?.email || "").toLowerCase()}
        devDatabaseUrl={devDatabaseUrl}
      />

      {showDrawer && (
        <Drawer
          variant={isMobile ? "temporary" : "permanent"}
          open={mobileOpen}
          onClose={() => setMobileOpen(false)}
          sx={[styles.drawer, !isMobile && !pinned && styles.drawerRail]}
          slotProps={{
            paper: {
              onMouseEnter: isMobile || pinned ? undefined : onRailEnter,
              onMouseLeave: isMobile || pinned ? undefined : onRailLeave,
              sx: [
                styles.drawerPaper,
                collapsed && styles.drawerCollapsed,
                floating && styles.drawerFloating,
              ],
            },
          }}
        >
          <Box sx={{ height: HEADER_HEIGHT, flexShrink: 0 }} />
          <List
            component="nav"
            aria-label={
              language === "fr" ? "Navigation principale" : "Main navigation"
            }
            sx={styles.sidebarList}
          >
            {groups.map((group) => (
              <Box key={group.key} sx={{ mb: 1 }}>
                {group.label &&
                  (collapsed ? (
                    <Box sx={styles.groupRule} />
                  ) : (
                    <ListSubheader
                      disableSticky
                      component="div"
                      sx={styles.sectionLabel}
                    >
                      {group.label}
                    </ListSubheader>
                  ))}
                {group.items.map((item) => {
                  // The icon rail has no room for sub-items; the parent
                  // stays the way in.
                  const children = collapsed ? [] : item.children || [];
                  const childSelected = children.some((c) => c.selected);
                  return (
                    <React.Fragment key={item.key}>
                      <Tooltip
                        placement="right"
                        title={collapsed ? item.label : ""}
                      >
                        <ListItemButton
                          component={RouterLink}
                          to={item.path}
                          sx={[
                            styles.navItem,
                            childSelected && styles.navItemOpen,
                          ]}
                          selected={item.selected && !childSelected}
                          aria-current={
                            item.selected && !childSelected ? "page" : undefined
                          }
                          onClick={() => {
                            if (isMobile) setMobileOpen(false);
                          }}
                        >
                          <ListItemIcon>
                            <item.Icon fontSize="small" />
                          </ListItemIcon>
                          <ListItemText primary={item.label} />
                        </ListItemButton>
                      </Tooltip>
                      {children.length > 0 && (
                        <List disablePadding sx={styles.subList}>
                          {children.map((child) => (
                            <ListItemButton
                              key={child.key}
                              component={RouterLink}
                              to={child.path}
                              sx={styles.subNavItem}
                              selected={child.selected}
                              aria-current={child.selected ? "page" : undefined}
                              onClick={() => {
                                if (isMobile) setMobileOpen(false);
                              }}
                            >
                              <ListItemText primary={child.label} />
                            </ListItemButton>
                          ))}
                        </List>
                      )}
                    </React.Fragment>
                  );
                })}
              </Box>
            ))}
          </List>

          {!isMobile && (
            <Box sx={styles.bottomList}>
              <Tooltip
                placement="right"
                title={
                  collapsed ? (
                    <I18n en="Keep menu open" fr="Garder le menu ouvert" />
                  ) : (
                    ""
                  )
                }
              >
                <ListItemButton
                  sx={styles.navItem}
                  onClick={togglePinned}
                  aria-label={
                    pinned
                      ? language === "fr"
                        ? "Réduire le menu"
                        : "Collapse menu"
                      : language === "fr"
                        ? "Garder le menu ouvert"
                        : "Keep menu open"
                  }
                >
                  <ListItemIcon>
                    {pinned ? (
                      <KeyboardDoubleArrowLeft fontSize="small" />
                    ) : (
                      <KeyboardDoubleArrowRight fontSize="small" />
                    )}
                  </ListItemIcon>
                  <ListItemText
                    primary={
                      pinned ? (
                        <I18n en="Collapse" fr="Réduire" />
                      ) : (
                        <I18n en="Keep open" fr="Garder ouvert" />
                      )
                    }
                    slotProps={{ primary: { sx: { color: "text.secondary" } } }}
                  />
                </ListItemButton>
              </Tooltip>
            </Box>
          )}
        </Drawer>
      )}

      <Box component="main" id="main-content" tabIndex={-1} sx={styles.content}>
        {children}
      </Box>

      <WhatsNewDialog
        open={whatsNewOpen}
        onClose={() => setWhatsNewOpen(false)}
      />
      <ConnectedAccountsDialog
        open={connectedAccountsOpen}
        onClose={() => setConnectedAccountsOpen(false)}
      />
    </Box>
  );
}
