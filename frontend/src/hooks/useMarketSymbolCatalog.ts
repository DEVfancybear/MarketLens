"use client";
import { useEffect, useLayoutEffect, useRef } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import {
  marketSymbolCatalogIncompleteAtom,
  marketSymbolCatalogStatusAtom,
  marketSymbolsAtom,
  refreshMarketSymbolCatalogAtom,
} from "@/store/marketSymbolStore";

const RETRY_INTERVAL_MS = 4000;

/**
 * Loads the backend symbol catalogs (MT5 and Binance) from the Go API. The catalog is the single
 * source of tradable symbols, so if the first fetch comes back empty — e.g. the
 * MT5 bridge is still connecting, or the backend started after the page — we
 * keep polling until symbols arrive, then stop. Without this the watchlist and
 * chart stay permanently empty whenever the frontend loads before the bridge.
 * A failed fetch (backend down) is retried too, even when symbols cached from
 * an earlier session are listed: before 2026-12-10 those pages never asked
 * again and the chart stayed empty after the backend came back.
 */
export function useMarketSymbolCatalog(): void {
  const refresh = useSetAtom(refreshMarketSymbolCatalogAtom);
  const hasSymbols = useAtomValue(marketSymbolsAtom).length > 0;
  const status = useAtomValue(marketSymbolCatalogStatusAtom);
  // One feed (e.g. Binance) failed while another loaded: retry it too.
  const incomplete = useAtomValue(marketSymbolCatalogIncompleteAtom);
  // Read by the timer: depending on the status would restart the effect (and
  // refresh at once) on every idle -> loading -> error flip.
  const pollRef = useRef(false);
  const shouldPoll = !hasSymbols || status === "error" || incomplete;
  useLayoutEffect(() => {
    pollRef.current = shouldPoll;
  }, [shouldPoll]);

  useEffect(() => {
    // Always refresh once on mount. Existing local/runtime symbols can be stale
    // after a deploy or from a previous localStorage session; the backend
    // catalogs are the source of truth and must be queried even when the registry
    // is not empty.
    void refresh();
    const timer = window.setInterval(() => {
      if (pollRef.current) void refresh();
    }, RETRY_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);
}
