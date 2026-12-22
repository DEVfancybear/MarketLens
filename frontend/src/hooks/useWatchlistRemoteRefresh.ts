"use client";

import { useEffect } from "react";
import { useAtomValue, useSetAtom, useStore } from "jotai";
import { workspaceReadyAtom } from "@/store/authStore";
import { activeLayoutIdAtom } from "@/store/layoutStore";
import { refreshRemoteWatchlistsAtom } from "@/store/watchlistStore";
import { WATCHLIST_REFRESH_INTERVAL_MS } from "@/store/watchlistRemoteRefresh";

/**
 * Keeps the watchlists in step with other devices: re-reads them from the
 * server when the page comes back (visible or focused) and every
 * `WATCHLIST_REFRESH_INTERVAL_MS` while it is visible. See
 * `store/watchlistRemoteRefresh.ts` for why.
 */
export function useWatchlistRemoteRefresh(): void {
  const workspaceReady = useAtomValue(workspaceReadyAtom);
  const store = useStore();
  const refresh = useSetAtom(refreshRemoteWatchlistsAtom);

  useEffect(() => {
    if (!workspaceReady) return;
    const run = () => {
      void refresh({
        hidden: document.visibilityState === "hidden",
        now: Date.now(),
        keepSelection: store.get(activeLayoutIdAtom) !== null,
      });
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") run();
    };
    const interval = window.setInterval(run, WATCHLIST_REFRESH_INTERVAL_MS);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", run);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", run);
    };
  }, [refresh, store, workspaceReady]);
}
