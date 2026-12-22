"use client";
import { ReplayClientRuntime } from "@/components/replay/ReplayClientRuntime";
import { useHotkeys } from "@/hooks/useHotkeys";
import { useTradeRuntime } from "@/hooks/useTradeRuntime";
import { useMarketDataBootstrap } from "@/hooks/useMarketDataBootstrap";
import { useChartHistoryPrefetch } from "@/hooks/useChartHistoryPrefetch";
import { useMarketSymbolCatalog } from "@/hooks/useMarketSymbolCatalog";
import { useAlertEngine } from "@/hooks/useAlertEngine";
import { usePushAlertSync } from "@/hooks/usePushAlertSync";
import { usePushTriggerReconcile } from "@/hooks/usePushTriggerReconcile";
import { useAuthSession } from "@/hooks/useAuthSession";
import { useSymbolNotesSync } from "@/hooks/useSymbolNotesSync";
import { useWorkspaceBootstrap } from "@/hooks/useWorkspaceBootstrap";
import { useWatchlistRemoteRefresh } from "@/hooks/useWatchlistRemoteRefresh";
import { useChartLayoutPersistence } from "@/hooks/useChartLayoutPersistence";
import { useNotificationDeepLink } from "@/hooks/useNotificationDeepLink";
import { useExecutionRegistry } from "@/hooks/useExecutionRegistry";
import { useSetAtom } from "jotai";
import { hydrateAtom as hydrateAlertsAtom } from "@/store/alertStore";
import { hydratePushAtom } from "@/store/notificationStore";
import { useForegroundAlertPush } from "@/hooks/useForegroundAlertPush";
import { installAlertSoundUnlock } from "@/services/notifications/sound";
import { useEffect } from "react";
import { QuickTimeframeSwitcher } from "@/components/toolbar/QuickTimeframeSwitcher";
import { DocumentTitle } from "./DocumentTitle";

/**
 * Headless component that mounts global runtime integrations. Replay timing is
 * owned by the Go session actor; this component mounts transport only.
 */
export function GlobalRuntime() {
  useHotkeys();
  useTradeRuntime();
  useMarketSymbolCatalog(); // loads MT5 + Binance symbols from the Go API; no third-party call from the browser
  useMarketDataBootstrap(); // brings the realtime feed online + subscribes watchlist tickers
  useChartHistoryPrefetch(); // reads the last chart's history before the workspace bootstrap
  useAlertEngine(); // evaluates price alerts off the same realtime feed (no polling/sockets)
  usePushAlertSync(); // keeps server-side push worker state in sync for closed-browser alerts
  usePushTriggerReconcile(); // pulls back server-confirmed closed-browser triggers the client's own scan missed
  useForegroundAlertPush(); // shows pushes Firebase routes to a visible tab instead of the service worker
  useAuthSession(); // bridges Firebase Google auth -> authStore (+ best-effort backend session)
  useWorkspaceBootstrap(); // applies backend settings/watchlists after backend auth
  useSymbolNotesSync(); // picks up notes written on another device
  useWatchlistRemoteRefresh(); // picks up watchlist edits made on other devices
  useChartLayoutPersistence(); // autosaves/restores the active multi-chart projection
  useNotificationDeepLink(); // routes notification clicks to the alert symbol
  useExecutionRegistry(); // hydrates multi-account execution state through authenticated BFF

  // Journal is intentionally lazy-loaded by its panel (Phase 11 can include
  // screenshot metadata); the small alert stores still hydrate globally.
  const hydrateAlerts = useSetAtom(hydrateAlertsAtom);
  const hydratePush = useSetAtom(hydratePushAtom);
  useEffect(() => {
    hydrateAlerts();
    hydratePush();
    installAlertSoundUnlock();
  }, [hydrateAlerts, hydratePush]);

  return (
    <>
      <ReplayClientRuntime />
      <QuickTimeframeSwitcher />
      <DocumentTitle />
    </>
  );
}
