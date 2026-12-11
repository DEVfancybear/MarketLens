"use client";
import { atom, useAtomValue } from "jotai";
import { getFeedSymbols, type FeedSymbolSnapshot } from "@/services/api/resources/marketFeedApi";
import { ApiError } from "@/services/api/errors";
import { reportFrontendError } from "@/services/feedback/errorReporter";
import {
  BACKEND_FEEDS,
  backendFeedLabel,
  backendFeedOfSymbol,
  type BackendFeed,
} from "@/services/market-data/backendFeeds";
import {
  getAllMarketSymbols,
  getMarketSymbol,
  marketSymbolFromFeed,
  replaceMarketSymbols,
} from "@/services/market-data/symbols";
import { resolveCatalogMarketSymbolId } from "@/services/market-data/symbolAliases";
import type { MarketSymbol } from "@/types";
import { setSymbolAtom, symbolAtom } from "./chartStore";
import { resolveChartPaneSymbolsAtom } from "./replayLayoutStore";
import { logAtom } from "./uiStore";
import { sanitizeWatchlistsForCatalogAtom } from "./watchlistStore";

export type MarketSymbolCatalogStatus = "idle" | "loading" | "ready" | "error";

export const marketSymbolsAtom = atom<MarketSymbol[]>(getAllMarketSymbols());
export const marketSymbolCatalogStatusAtom =
  atom<MarketSymbolCatalogStatus>("idle");
/**
 * True while a feed catalog failed but another loaded: the catalog hook keeps
 * retrying it without flipping the overall status (which would re-run every
 * chart effect that depends on it).
 */
export const marketSymbolCatalogIncompleteAtom = atom(false);

type FeedCatalogResult =
  | { feed: BackendFeed; state: "ready"; snapshot: FeedSymbolSnapshot; symbols: MarketSymbol[] }
  | { feed: BackendFeed; state: "absent" }
  | { feed: BackendFeed; state: "error"; error: unknown };

/** Last good catalog per feed: a failed refresh keeps what was loaded. */
const feedCatalogs = new Map<BackendFeed, MarketSymbol[]>();

async function loadFeedCatalog(feed: BackendFeed): Promise<FeedCatalogResult> {
  try {
    const snapshot = await getFeedSymbols(feed);
    const streamSymbols = new Set(
      snapshot.streamSymbols.map((symbol) => symbol.trim().toUpperCase()),
    );
    const symbols = snapshot.symbols
      .filter((symbol) => symbol.name.trim())
      .map((symbol) =>
        marketSymbolFromFeed(feed, symbol, streamSymbols.has(symbol.name.trim().toUpperCase())),
      );
    return { feed, state: "ready", snapshot, symbols };
  } catch (error) {
    // A backend without this feed (BINANCE_FEED_ENABLED=false, or an older
    // deploy) answers 404: not an outage, the feed is simply not offered.
    if (feed !== "mt5" && error instanceof ApiError && error.status === 404) {
      return { feed, state: "absent" };
    }
    return { feed, state: "error", error };
  }
}

export const refreshMarketSymbolCatalogAtom = atom(null, async (get, set) => {
  const previousStatus = get(marketSymbolCatalogStatusAtom);
  // A loaded catalog that only retries a missing feed stays "ready".
  if (previousStatus !== "ready") set(marketSymbolCatalogStatusAtom, "loading");
  const results = await Promise.all(BACKEND_FEEDS.map((feed) => loadFeedCatalog(feed)));

  for (const result of results) {
    if (result.state === "absent") feedCatalogs.delete(result.feed);
    // An empty catalog (bridge still connecting) keeps the last good one.
    if (result.state === "ready" && result.symbols.length > 0) {
      feedCatalogs.set(result.feed, result.symbols);
    }
    if (result.state === "ready" && result.snapshot.lastError) {
      set(logAtom, "warn", `${backendFeedLabel(result.feed)} symbols status: ${result.snapshot.lastError}`);
    }
  }
  const failed = results.filter(
    (result): result is Extract<FeedCatalogResult, { state: "error" }> => result.state === "error",
  );
  const answered = results.filter((result) => result.state !== "error");
  if (answered.length === 0) {
    set(marketSymbolCatalogStatusAtom, "error");
    set(marketSymbolCatalogIncompleteAtom, false);
    reportFrontendError(failed[0]?.error, {
      title: "Symbol catalog failed",
      logPrefix: "Symbol catalog failed",
      // useMarketSymbolCatalog retries every few seconds while the backend is
      // down: toast the first failure only, the chart notice says the rest.
      toast: previousStatus !== "error",
    });
    return;
  }
  for (const result of failed) {
    set(
      logAtom,
      "warn",
      `${backendFeedLabel(result.feed)} symbol catalog failed: ${result.error instanceof Error ? result.error.message : String(result.error)}`,
    );
  }
  set(marketSymbolCatalogIncompleteAtom, failed.length > 0);

  const symbols = BACKEND_FEEDS.flatMap((feed) => feedCatalogs.get(feed) ?? []).sort(
    (a, b) => a.id.localeCompare(b.id),
  );
  if (symbols.length > 0) {
    replaceMarketSymbols(symbols);
    set(marketSymbolsAtom, getAllMarketSymbols());
    // Only feeds that answered may drop saved symbols: a feed that failed
    // keeps its watchlist entries until it is back.
    if (failed.length === 0) {
      set(
        sanitizeWatchlistsForCatalogAtom,
        symbols.map((symbol) => symbol.id),
      );
    }
    set(resolveChartPaneSymbolsAtom);
    const streamSymbols = results.flatMap((result) =>
      result.state === "ready" && result.feed === "mt5" ? result.snapshot.streamSymbols : [],
    );
    const liveSymbolIds = streamSymbols
      .map((symbol) => symbol.trim().toUpperCase())
      .filter((symbol) => getMarketSymbol(symbol));

    const currentSymbol = get(symbolAtom);
    const currentMeta = currentSymbol
      ? getMarketSymbol(currentSymbol)
      : undefined;
    const firstStreamSymbol =
      liveSymbolIds[0] ??
      symbols.find((symbol) => symbol.streamable)?.id ??
      symbols[0].id;
    // A symbol of a feed that failed this time is not unknown: keep it.
    const currentFeedFailed =
      Boolean(currentSymbol) &&
      failed.some((result) => result.feed === backendFeedOfSymbol(currentSymbol));
    const currentCanStream =
      currentFeedFailed ||
      (currentMeta && (currentMeta.provider !== "mt5" || currentMeta.streamable));
    const resolvedCurrentSymbol = currentSymbol
      ? resolveCatalogMarketSymbolId(currentSymbol, symbols)
      : undefined;
    const preferredStreamSymbol = pickPreferredStreamSymbol(liveSymbolIds);
    const normalizedCurrentSymbol = currentSymbol.trim().toUpperCase();
    const nextSymbol =
      resolvedCurrentSymbol &&
      resolvedCurrentSymbol !== normalizedCurrentSymbol
        ? resolvedCurrentSymbol
        : !currentCanStream
        ? preferredStreamSymbol || firstStreamSymbol
        : undefined;
    if (nextSymbol) {
      set(setSymbolAtom, nextSymbol);
    }
  }

  set(marketSymbolCatalogStatusAtom, "ready");
});

function pickPreferredStreamSymbol(symbols: string[]): string | undefined {
  const available = new Set(symbols);
  for (const symbol of [
    "EURUSD",
    "GBPUSD",
    "XAUUSD",
    "BTCUSD",
    "BTCUSDT",
    "AUDUSD",
    "USDJPY",
  ]) {
    if (available.has(symbol)) return symbol;
  }
  return symbols[0];
}

export function useMarketSymbols(): MarketSymbol[] {
  return useAtomValue(marketSymbolsAtom);
}
