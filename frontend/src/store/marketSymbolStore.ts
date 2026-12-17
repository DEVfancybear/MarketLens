"use client";
import { atom, useAtomValue } from "jotai";
import { getFeedSymbols, type FeedSymbolSnapshot } from "@/services/api/resources/marketFeedApi";
import { ApiError } from "@/services/api/errors";
import { reportFrontendError } from "@/services/feedback/errorReporter";
import {
  appSymbolId,
  BACKEND_FEEDS,
  backendFeedLabel,
  backendFeedOfSymbol,
  type BackendFeed,
} from "@/services/market-data/backendFeeds";
import {
  displaySymbolIn,
  findMarketSymbol,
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
/** Feeds whose catalog failed on the last refresh (all of them when the status is "error"). */
export const marketSymbolCatalogFailedFeedsAtom = atom<readonly BackendFeed[]>([]);
/**
 * True while a feed catalog failed but another loaded: the catalog hook keeps
 * retrying it without flipping the overall status (which would re-run every
 * chart effect that depends on it).
 */
export const marketSymbolCatalogIncompleteAtom = atom(
  (get) =>
    get(marketSymbolCatalogStatusAtom) !== "error" &&
    get(marketSymbolCatalogFailedFeedsAtom).length > 0,
);

/**
 * True when the catalog that would list `symbol` is down: every feed failed,
 * or only this symbol's feed (MT5 down while Binance answers). Such a symbol is
 * not invalid, its chart says the server is unreachable. No symbol yet (a new
 * profile) waits for the default feed, MT5.
 */
export function symbolCatalogDown(
  symbol: string,
  status: MarketSymbolCatalogStatus,
  failedFeeds: readonly BackendFeed[],
): boolean {
  if (status === "error") return true;
  return failedFeeds.includes(backendFeedOfSymbol(symbol));
}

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
  const previousFailed = get(marketSymbolCatalogFailedFeedsAtom);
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
  const failedFeeds = failed.map((result) => result.feed);
  if (failedFeeds.join() !== previousFailed.join()) {
    set(marketSymbolCatalogFailedFeedsAtom, failedFeeds);
  }
  for (const result of failed) {
    const title = `${backendFeedLabel(result.feed)} symbol catalog failed`;
    reportFrontendError(result.error, {
      title,
      logPrefix: title,
      // useMarketSymbolCatalog retries every few seconds while a feed is
      // down: toast its first failure only, the chart notice says the rest.
      toast: !previousFailed.includes(result.feed),
    });
  }
  const answered = results.filter((result) => result.state !== "error");
  if (answered.length === 0) {
    set(marketSymbolCatalogStatusAtom, "error");
    return;
  }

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
      // Without MT5, open Binance BTCUSDT, not the alphabetically first pair.
      (getMarketSymbol(DEFAULT_BINANCE_SYMBOL) ? DEFAULT_BINANCE_SYMBOL : undefined) ??
      symbols.find((symbol) => symbol.streamable)?.id ??
      symbols[0].id;
    // A symbol of a feed that failed this time is not unknown: keep it. No
    // symbol yet (new profile) waits for MT5 rather than opening a Binance pair.
    const currentFeedFailed =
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

const DEFAULT_BINANCE_SYMBOL = appSymbolId("binance", "BTCUSDT");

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

/** Registry entry for `id`; re-renders when the catalog loads or changes. */
export function useMarketSymbol(id: string): MarketSymbol | undefined {
  return findMarketSymbol(useAtomValue(marketSymbolsAtom), id);
}

/** `displaySymbol(id)` that follows the catalog. */
export function useDisplaySymbol(id: string): string {
  return displaySymbolIn(useAtomValue(marketSymbolsAtom), id);
}
