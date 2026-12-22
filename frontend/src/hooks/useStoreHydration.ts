"use client";
import { useEffect, useState } from "react";
import { getDefaultStore } from "jotai";
import { hydrateAtom } from "@/store/uiStore";
import { hydrateSymbolNotesAtom } from "@/store/symbolNotesStore";
import { hydrateAtom as hydrateChartAtom } from "@/store/chartStore";
import { hydrateWatchlistAtom } from "@/store/watchlistStore";

/**
 * Loads persisted local UI/chart store state AFTER mount, then flips
 * a `hydrated` flag. Stores initialise with deterministic SSR-safe defaults, so
 * the server HTML and the first client render always match; persisted values are
 * applied here, post-hydration, where a state update is safe. Watchlists are
 * server-owned; their hydration paints the last server answer's boot copy
 * (read-only) until the workspace bootstrap replaces it.
 */
export function useStoreHydration(): boolean {
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    getDefaultStore().set(hydrateAtom);
    getDefaultStore().set(hydrateSymbolNotesAtom);
    getDefaultStore().set(hydrateChartAtom);
    getDefaultStore().set(hydrateWatchlistAtom);
    setHydrated(true);
  }, []);

  return hydrated;
}
