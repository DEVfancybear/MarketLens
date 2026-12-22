"use client";
import { useEffect, useRef } from "react";
import { getDefaultStore, useAtomValue, useSetAtom } from "jotai";
import {
  authStatusAtom,
  authUserAtom,
  backendSessionAtom,
  backendSessionResolvedAtom,
  setWorkspaceReadyAtom,
  workspaceVisibleAtom,
} from "@/store/authStore";
import { accountChartSelection } from "@/store/accountChartSelection";
import { whenChartWindowReady } from "@/services/market-data/chartHistoryPrefetch";
import {
  applyRemoteUISettingsAtom,
  logAtom,
  resetUIToDefaultsAtom,
} from "@/store/uiStore";
import { applyRemoteSymbolNotesAtom, resetSymbolNotesAtom } from "@/store/symbolNotesStore";
import {
  applyRemoteAlertsAtom,
  applyRemoteNotificationSettingsAtom,
  resetAlertsToDefaultsAtom,
} from "@/store/alertStore";
import {
  applyRemoteWatchlistsAtom,
  discardWatchlistBootCacheAtom,
  markWatchlistsServerOwnedAtom,
  seedStarterWatchlistAtom,
  subscribeWatchlistBootCache,
  watchlistBootCacheOwnerAtom,
} from "@/store/watchlistStore";
import {
  applyRemoteIndicatorsAtom,
  applyRemoteChartSettingsAtom,
  applyRemoteDrawingTemplatesAtom,
  applyRemotePineScriptsAtom,
  backendIndicatorToLocal,
  hydrateAtom as hydrateChartAtom,
  loadActiveSymbolDrawingsAtom,
  resetChartWorkspaceToDefaultsAtom,
  setTimeframeAtom,
  symbolAtom,
  timeframeAtom,
} from "@/store/chartStore";
import { clearRemoteSimTradingAtom } from "@/store/tradeStore";
import { resetNotificationsToDefaultsAtom } from "@/store/notificationStore";
import {
  applyRemoteLayoutsAtom,
  loadDefaultLayoutAtom,
  loadPersistedWorkspaceLayoutAtom,
} from "@/store/layoutStore";
import { resetChartLayoutStateAtom } from "@/store/replayLayoutStore";
import {
  hydrateChartTaskTabsAtom,
  resetChartTaskTabsAtom,
} from "@/store/chartTaskTabsRuntimeStore";
import { primeChartTaskTabsSync } from "@/services/api/chartTaskTabsSyncRuntime";
import { getWorkspaceBootstrap } from "@/services/api/resources/syncApi";
import { createWatchlist as createRemoteWatchlist } from "@/services/api/resources/watchlistsApi";
import {
  reportFrontendError,
  userFacingErrorMessage,
} from "@/services/feedback/errorReporter";

/** How long a sign-in keeps the anonymous chart while the account's one loads. */
const SIGN_IN_SWAP_HOLD_MS = 1_500;

/**
 * Hydrates frontend stores from the backend Phase 5 bootstrap endpoint.
 *
 * Auth/session establishment stays in useAuthSession(). This hook runs after
 * `backendSessionAtom` flips true and applies server-owned sections into atoms.
 * Watchlists are backend-owned; only a read-only boot copy of the last server
 * answer is painted before this runs (`watchlistBootCache.ts`), replaced here
 * and dropped for another account or none. Anonymous/offline chart edits
 * hydrate from the local cache; an explicit sign-out clears that cache before
 * the next account can use the browser.
 */
export function useWorkspaceBootstrap(): void {
  const authStatus = useAtomValue(authStatusAtom);
  const backendSession = useAtomValue(backendSessionAtom);
  const backendSessionResolved = useAtomValue(backendSessionResolvedAtom);
  const user = useAtomValue(authUserAtom);
  const applyUI = useSetAtom(applyRemoteUISettingsAtom);
  const resetUI = useSetAtom(resetUIToDefaultsAtom);
  const applySymbolNotes = useSetAtom(applyRemoteSymbolNotesAtom);
  const resetSymbolNotes = useSetAtom(resetSymbolNotesAtom);
  const applyNotifications = useSetAtom(applyRemoteNotificationSettingsAtom);
  const applyAlerts = useSetAtom(applyRemoteAlertsAtom);
  const resetAlerts = useSetAtom(resetAlertsToDefaultsAtom);
  const applyWatchlists = useSetAtom(applyRemoteWatchlistsAtom);
  const discardWatchlistBootCache = useSetAtom(discardWatchlistBootCacheAtom);
  const markWatchlistsServerOwned = useSetAtom(markWatchlistsServerOwnedAtom);
  const seedStarterWatchlist = useSetAtom(seedStarterWatchlistAtom);
  const watchlistBootCacheOwner = useAtomValue(watchlistBootCacheOwnerAtom);
  const applyDrawingTemplates = useSetAtom(applyRemoteDrawingTemplatesAtom);
  const applyPineScripts = useSetAtom(applyRemotePineScriptsAtom);
  const applyIndicators = useSetAtom(applyRemoteIndicatorsAtom);
  const applyChartSettings = useSetAtom(applyRemoteChartSettingsAtom);
  const hydrateChart = useSetAtom(hydrateChartAtom);
  const loadActiveDrawings = useSetAtom(loadActiveSymbolDrawingsAtom);
  const resetChartWorkspace = useSetAtom(resetChartWorkspaceToDefaultsAtom);
  const clearRemoteSimTrading = useSetAtom(clearRemoteSimTradingAtom);
  const resetPushNotifications = useSetAtom(resetNotificationsToDefaultsAtom);
  const applyLayouts = useSetAtom(applyRemoteLayoutsAtom);
  const loadDefaultLayout = useSetAtom(loadDefaultLayoutAtom);
  const loadPersistedWorkspaceLayout = useSetAtom(
    loadPersistedWorkspaceLayoutAtom,
  );
  const setTimeframe = useSetAtom(setTimeframeAtom);
  const resetChartLayout = useSetAtom(resetChartLayoutStateAtom);
  const hydrateChartTaskTabs = useSetAtom(hydrateChartTaskTabsAtom);
  const resetChartTaskTabs = useSetAtom(resetChartTaskTabsAtom);
  const setWorkspaceReady = useSetAtom(setWorkspaceReadyAtom);
  const log = useSetAtom(logAtom);
  const bootstrappedUserRef = useRef<string | null>(null);
  const anonymousResetRef = useRef(false);
  const authenticatedBeforeAnonymousRef = useRef(false);

  useEffect(() => subscribeWatchlistBootCache(), []);

  // The boot copy belongs to the last signed-in account: drop it as soon as
  // Firebase reports no account or another one, before any bootstrap.
  useEffect(() => {
    if (!watchlistBootCacheOwner) return;
    if (authStatus === "anonymous" || (user && user.uid !== watchlistBootCacheOwner)) {
      discardWatchlistBootCache();
    }
  }, [authStatus, discardWatchlistBootCache, user, watchlistBootCacheOwner]);

  useEffect(() => {
    if (authStatus === "anonymous") {
      bootstrappedUserRef.current = null;
      if (!anonymousResetRef.current) {
        anonymousResetRef.current = true;
        const signedOut = authenticatedBeforeAnonymousRef.current;
        if (signedOut) {
          resetUI();
          resetSymbolNotes();
          resetAlerts();
          applyWatchlists([]);
          discardWatchlistBootCache();
          applyLayouts([]);
          resetChartLayout();
          resetChartWorkspace({ clearLocal: true });
          resetChartTaskTabs();
          clearRemoteSimTrading();
          resetPushNotifications();
        } else {
          // Initial/offline anonymous sessions may use the local cache. The
          // hydration hook ran before this effect, so rehydrate after resetting
          // the SSR-safe atoms without deleting the cache.
          resetChartWorkspace({ clearLocal: false });
          resetChartLayout();
          hydrateChart();
          hydrateChartTaskTabs(null);
        }
        // Anonymous lists live in memory only: start them with the starter
        // symbols instead of an empty "Your watchlist is empty" panel.
        seedStarterWatchlist();
        log("info", "Workspace reset to defaults");
      }
      setWorkspaceReady(true);
      return;
    }

    if (authStatus === "authenticating") {
      // The Google popup is open: keep the current (anonymous) workspace on
      // screen. Marking it not ready blanked every chart until the popup
      // closed; the bootstrap below swaps the workspace once the user is known.
      return;
    }
    if (authStatus === "loading") {
      setWorkspaceReady(false);
      return;
    }

    anonymousResetRef.current = false;
    authenticatedBeforeAnonymousRef.current = true;

    if (!backendSession || !user) {
      bootstrappedUserRef.current = null;
      if (user && backendSessionResolved) hydrateChartTaskTabs(null);
      setWorkspaceReady(backendSessionResolved);
      return;
    }
    if (bootstrappedUserRef.current === user.uid) return;

    let cancelled = false;
    bootstrappedUserRef.current = user.uid;
    setWorkspaceReady(false);

    void getWorkspaceBootstrap()
      .then(async (bootstrap) => {
        if (cancelled) return;
        let watchlists = bootstrap.watchlists;
        let createdFirstWatchlist = false;
        if (!watchlists.length) {
          try {
            watchlists = [await createRemoteWatchlist("Watchlist")];
            createdFirstWatchlist = true;
          } catch (error) {
            const message = userFacingErrorMessage(
              error,
              "default watchlist create failed",
            );
            log("warn", `Default watchlist was not created on backend: ${message}`);
          }
        }
        if (cancelled) return;
        const store = getDefaultStore();
        if (store.get(workspaceVisibleAtom)) {
          // Signing in from a running anonymous chart: read the account's chart
          // first, so the swap below paints it whole instead of going blank.
          const next = accountChartSelection(bootstrap.settings.chart, {
            symbol: store.get(symbolAtom),
            timeframe: store.get(timeframeAtom),
          });
          await whenChartWindowReady(
            next.symbol,
            next.timeframe,
            SIGN_IN_SWAP_HOLD_MS,
            bootstrap.indicators.map(backendIndicatorToLocal),
            undefined,
            "display",
          );
          if (cancelled) return;
        }
        applyUI(bootstrap.settings.ui);
        applySymbolNotes(bootstrap.settings.ui.symbolNotes);
        applyNotifications(bootstrap.settings.notifications);
        applyAlerts({
          alerts: bootstrap.alerts,
          triggeredAlerts: bootstrap.triggeredAlerts,
          expiredAlerts: bootstrap.expiredAlerts ?? [],
          history: bootstrap.history,
        });
        applyWatchlists(watchlists);
        markWatchlistsServerOwned(user.uid);
        if (createdFirstWatchlist) seedStarterWatchlist();
        applyDrawingTemplates(bootstrap.drawingTemplates);
        applyPineScripts(bootstrap.pineScripts);
        applyLayouts(bootstrap.layouts);
        const chartSettings = bootstrap.settings.chart;
        const persistedPane = loadPersistedWorkspaceLayout({
          workspaceLayout: chartSettings.workspaceLayout,
          symbol: chartSettings.symbol,
        });
        if (persistedPane) {
          // The current workspace is newer than a saved/default layout and owns
          // both the active market and stable pane identity.
          applyChartSettings({
            ...chartSettings,
            symbol: persistedPane.symbol,
          });
          setTimeframe(persistedPane.timeframe);
          applyIndicators(bootstrap.indicators);
          loadActiveDrawings();
        } else {
          applyIndicators(bootstrap.indicators);
          const loadedDefaultLayout = loadDefaultLayout();
          // A default layout restores its arrangement and pane payload first,
          // but the latest active symbol remains an account preference.
          applyChartSettings(chartSettings);
          if (!loadedDefaultLayout) loadActiveDrawings();
        }
        hydrateChartTaskTabs(chartSettings.taskTabs);
        // Only a document hydrated from the server may be saved back to it.
        primeChartTaskTabsSync(user.uid);
        setWorkspaceReady(true);
        log("info", "Workspace synced from backend");
      })
      .catch((error) => {
        if (cancelled) return;
        bootstrappedUserRef.current = null;
        setWorkspaceReady(true);
        reportFrontendError(error, {
          title: "Workspace sync failed",
          logPrefix: "Workspace bootstrap failed",
        });
      });

    return () => {
      cancelled = true;
    };
  }, [
    authStatus,
    applyAlerts,
    applyNotifications,
    applyDrawingTemplates,
    applyPineScripts,
    applyIndicators,
    applyChartSettings,
    hydrateChart,
    applyLayouts,
    loadActiveDrawings,
    loadDefaultLayout,
    loadPersistedWorkspaceLayout,
    applyUI,
    applySymbolNotes,
    applyWatchlists,
    discardWatchlistBootCache,
    markWatchlistsServerOwned,
    seedStarterWatchlist,
    backendSession,
    backendSessionResolved,
    log,
    resetAlerts,
    resetChartLayout,
    hydrateChartTaskTabs,
    resetChartTaskTabs,
    resetChartWorkspace,
    resetPushNotifications,
    clearRemoteSimTrading,
    resetUI,
    resetSymbolNotes,
    setWorkspaceReady,
    setTimeframe,
    user,
  ]);
}
