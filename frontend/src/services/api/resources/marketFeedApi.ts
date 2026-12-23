import { getJson } from "@/services/api/client";
import type { Timeframe } from "@/types";
import type { Options } from "ky";
import type { BackendFeed } from "@/services/market-data/backendFeeds";

/**
 * REST client for the backend market feeds (`/api/v1/mt5/*`, `/api/v1/binance/*`).
 * Both feeds answer with the same shapes; symbols are the feed's own names.
 */

export interface FeedSymbol {
  name: string;
  path?: string;
  description?: string;
  visible: boolean;
  digits: number;
  point: number;
  spread: number;
  trade_mode: number;
  currency_base?: string;
  currency_profit?: string;
  currency_margin?: string;
}

export interface FeedSymbolSnapshot {
  connected: boolean;
  bridgeUrl: string;
  source: string;
  count: number;
  streamSymbols: string[];
  symbols: FeedSymbol[];
  updatedAt?: string;
  lastError?: string;
  /** This backend does not offer the feed (an older one answers 404). */
  disabled?: boolean;
}

export interface FeedCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface FeedHistorySnapshot {
  connected: boolean;
  bridgeUrl: string;
  source: string;
  symbol: string;
  timeframe: Timeframe;
  candles: FeedCandle[];
  /** For a `before` page, whether the provider reports more bars to the left. */
  hasMore?: boolean;
  /** True when the returned data is a cache fallback rather than a fresh read. */
  stale?: boolean;
  /** True while a background refresh is still pending. */
  refreshPending?: boolean;
  /** Whether the feed had a tick/clock reference for its freshness decision. */
  freshnessKnown?: boolean;
  /** Latest bar-open timestamp observed in the returned window. */
  lastBarTime?: number;
  /** Oldest bar-open timestamp that can still be the current timeframe bar. */
  minimumFreshBarTime?: number;
  /** True when an explicit refresh exhausted its bounded stale-rate retries. */
  refreshExhausted?: boolean;
  updatedAt?: string;
  lastError?: string;
}

export interface FeedHistoryAroundSnapshot extends FeedHistorySnapshot {
  requestedTime: number;
  resolvedTime?: number;
}

export async function getFeedSymbols(feed: BackendFeed): Promise<FeedSymbolSnapshot> {
  return getJson<FeedSymbolSnapshot>(`${feed}/symbols`);
}

export async function getFeedHistory(
  feed: BackendFeed,
  params: {
    symbol: string;
    timeframe: Timeframe;
    limit?: number;
    before?: number;
    refresh?: boolean;
    /** Longest the server may hold a pending first window until it is full. */
    waitMs?: number;
    /** Bars the chart's indicators run on: the server reads the ones before this answer ahead. */
    contextBars?: number;
  },
  options?: Options,
): Promise<FeedHistorySnapshot> {
  const query = new URLSearchParams({
    symbol: params.symbol,
    timeframe: params.timeframe,
    limit: String(params.limit ?? 1500),
  });
  if (params.before) query.set("before", String(params.before));
  if (params.refresh) query.set("refresh", "true");
  if (params.waitMs) query.set("waitMs", String(params.waitMs));
  if (params.contextBars) query.set("contextBars", String(params.contextBars));
  return getJson<FeedHistorySnapshot>(`${feed}/history?${query.toString()}`, {
    // MT5 can spend a full retry window warming history for cold symbols or
    // higher timeframes. The Go endpoint has a 70s HTTP budget (Binance 30s);
    // keep the browser above that so it does not cancel first and fall back to
    // realtime-only UI.
    timeout: 75_000,
    retry: { limit: 0 },
    ...options,
  });
}

export async function getFeedHistoryAround(
  feed: BackendFeed,
  params: {
    symbol: string;
    timeframe: Timeframe;
    time: number;
    limit?: number;
  },
  options?: Options,
): Promise<FeedHistoryAroundSnapshot> {
  const query = new URLSearchParams({
    symbol: params.symbol,
    timeframe: params.timeframe,
    time: String(params.time),
    limit: String(params.limit ?? 600),
  });
  return getJson<FeedHistoryAroundSnapshot>(`${feed}/history/around?${query.toString()}`, {
    timeout: 75_000,
    retry: { limit: 0 },
    ...options,
  });
}
