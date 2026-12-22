/**
 * HistoricalDataService (Phase 1, Step 7).
 *
 * Loads historical candles over REST before the realtime feed takes over,
 * routed to the right provider via the symbol registry and normalized to
 * unified `MarketCandle[]` (ascending by time, all `closed: true`).
 *
 *  - MT5, FXCM, OANDA, Binance: the Go API (`/api/v1/<feed>/history`), which
 *    caches, single-flights and pages the upstream (broker rates, Binance klines).
 *  - TwelveData: `GET /time_series` (`outputsize` up to 5000, `order=ASC`).
 *
 * Pure service layer — returns candles; callers (hooks/chart) push them into
 * `marketDataStore.setCandles`. CORS-friendly endpoints (client fetch).
 */
import { TF_SECONDS, type HistoryRequest, type MarketCandle, type Timeframe } from "@/types";
import { getMarketSymbol, twelveDataSymbol } from "./symbols";
import { getFeedHistory, getFeedHistoryAround } from "@/services/api/resources/marketFeedApi";
import { backendFeedLabel, isBackendFeed, type BackendFeed } from "./backendFeeds";
import {
  isAuthoritativeHistorySnapshot,
  historyFreshnessError,
} from "./historyFreshness";

const TWELVEDATA_TS = "https://api.twelvedata.com/time_series";
const MAX_LIMIT = 5000;
const FEED_HISTORY_ATTEMPTS = 2;
const FEED_HISTORY_RETRY_DELAY_MS = 1500;

/** Unified Timeframe → TwelveData interval. */
const TF_TO_TD: Record<Timeframe, string> = {
  "1m": "1min",
  "3m": "5min",
  "5m": "5min",
  "15m": "15min",
  "30m": "30min",
  "1H": "1h",
  "2H": "2h",
  "4H": "4h",
  "1D": "1day",
  "1W": "1week",
  "1M": "1month",
};

export interface HistoricalDataServiceOptions {
  twelveDataApiKey?: string;
}

export interface LoadHistoryOptions {
  signal?: AbortSignal;
  /** Longest the server may hold a pending first window until it is full. */
  waitMs?: number;
  /** Bars the chart's indicators run on; the server reads the missing ones ahead. */
  contextBars?: number;
}

export interface LoadHistoryAroundRequest {
  symbol: string;
  timeframe: Timeframe;
  time: number;
  limit?: number;
}

export interface HistoryAroundResult {
  candles: MarketCandle[];
  requestedTime: number;
  resolvedTime: number;
}

/** A history window plus pagination state returned by providers that expose it. */
export interface HistoryPageResult {
  candles: MarketCandle[];
  /** For a `before` request, whether the provider has more bars to the left. */
  hasMore?: boolean;
  stale?: boolean;
  refreshPending?: boolean;
  freshnessKnown?: boolean;
  lastBarTime?: number;
  minimumFreshBarTime?: number;
  refreshExhausted?: boolean;
}

export class HistoricalDataService {
  private readonly tdKey: string;

  constructor(opts: HistoricalDataServiceOptions = {}) {
    this.tdKey = opts.twelveDataApiKey ?? process.env.NEXT_PUBLIC_TWELVEDATA_API_KEY ?? "";
  }

  /** Load up to `limit` (capped 5000) candles, optionally ending before `before` (sec). */
  async loadHistory(req: HistoryRequest, options: LoadHistoryOptions = {}): Promise<MarketCandle[]> {
    const page = await this.loadHistoryPage(req, options);
    if (page.candles.length === 0 && page.hasMore === undefined && (req.before ?? 0) > 0) {
      // Only a backend feed leaves an empty older page unannotated (cold or
      // first bar). Callers without page state must not cache it as a real
      // empty window.
      throw new Error(`No history candles returned for ${req.symbol} ${req.timeframe}`);
    }
    return page.candles;
  }

  /**
   * Load a history page while retaining provider pagination metadata.
   * Existing callers should use loadHistory(); the chart's left-pagination path
   * uses this method so a transient empty page is not mistaken for exhaustion.
   */
  async loadHistoryPage(req: HistoryRequest, options: LoadHistoryOptions = {}): Promise<HistoryPageResult> {
    const { symbol, timeframe, limit = 1500, before, refresh } = req;
    const capped = Math.min(Math.max(limit, 1), MAX_LIMIT);
    const meta = getMarketSymbol(symbol);
    const providerSymbol = meta?.providerSymbol ?? symbol;
    const provider = meta?.provider;

    if (isBackendFeed(provider)) {
      return this.loadFeedPage(provider, providerSymbol, timeframe, capped, before, refresh, options);
    }

    if (provider === "twelvedata") {
      const candles = await this.loadTwelveData(twelveDataSymbol(symbol), timeframe, capped, before);
      return {
        candles,
        hasMore: candles.length >= capped,
      };
    }
    throw new Error(`No history provider for ${symbol}`);
  }

  /** Load a bounded candle window containing the first tradable bar at/after `time`. */
  async loadHistoryAround(
    req: LoadHistoryAroundRequest,
    options: LoadHistoryOptions = {},
  ): Promise<HistoryAroundResult> {
    const { symbol, timeframe, time } = req;
    const limit = Math.min(Math.max(req.limit ?? 600, 10), MAX_LIMIT);
    const meta = getMarketSymbol(symbol);
    const providerSymbol = meta?.providerSymbol ?? symbol;

    if (isBackendFeed(meta?.provider)) {
      const feed = meta.provider;
      const snapshot = await getFeedHistoryAround(
        feed,
        {
          symbol: providerSymbol,
          timeframe,
          time,
          limit,
        },
        {
          signal: options.signal,
        },
      );
      const candles = dedupeAscending(
        snapshot.candles.map((candle) => ({
          time: candle.time,
          open: candle.open,
          high: candle.high,
          low: candle.low,
          close: candle.close,
          volume: candle.volume,
          closed: true,
        })),
      );
      const resolvedTime = snapshot.resolvedTime ?? candles.find((candle) => candle.time >= time)?.time;
      if (!resolvedTime) {
        throw new Error(
          snapshot.lastError ||
            `${backendFeedLabel(feed)} has no candle at or after the selected time for ${symbol} ${timeframe}`,
        );
      }
      return {
        candles,
        requestedTime: snapshot.requestedTime || time,
        resolvedTime,
      };
    }

    // Other providers already expose a `before` cursor. Ask for a window
    // whose right half is after the target, then resolve the first tradable bar.
    const step = TF_SECONDS[timeframe];
    const before = time + step * Math.max(2, Math.ceil(limit / 2));
    const candles = await this.loadHistory(
      {
        symbol,
        timeframe,
        limit,
        before,
      },
      options,
    );
    const resolvedTime = candles.find((candle) => candle.time >= time)?.time;
    if (!resolvedTime) {
      throw new Error(`No candle exists at or after the selected time for ${symbol} ${timeframe}`);
    }
    return { candles, requestedTime: time, resolvedTime };
  }

  // ---------------------------------------------------- Go API feeds (MT5, Binance)
  private async loadFeedPage(
    feed: BackendFeed,
    symbol: string,
    timeframe: Timeframe,
    limit: number,
    before?: number,
    refresh?: boolean,
    options: LoadHistoryOptions = {},
  ): Promise<HistoryPageResult> {
    const cursor = before != null && before > 0 ? before : undefined;
    let snapshot = await getFeedHistory(
      feed,
      {
        symbol,
        timeframe,
        limit,
        before: cursor,
        refresh,
        waitMs: options.waitMs,
        contextBars: options.contextBars,
      },
      {
        signal: options.signal,
      },
    );
    for (
      let attempt = 1;
      snapshot.candles.length === 0 &&
      !snapshot.lastError &&
      snapshot.hasMore !== false &&
      attempt < FEED_HISTORY_ATTEMPTS;
      attempt += 1
    ) {
      await delay(FEED_HISTORY_RETRY_DELAY_MS, options.signal);
      snapshot = await getFeedHistory(
        feed,
        {
          symbol,
          timeframe,
          limit,
          before: cursor,
          refresh,
        },
        {
          signal: options.signal,
        },
      );
    }
    if (snapshot.candles.length === 0) {
      // A provider-reported end is a valid result for a left-pagination page.
      // Without that explicit bit, treat an empty feed response as retryable;
      // cold terminals can briefly return an empty window while history warms.
      // An unannotated empty page stays retryable (hasMore undefined); the
      // caller bounds how often it asks for the same cursor.
      if (cursor !== undefined && !snapshot.lastError) {
        return { candles: [], hasMore: snapshot.hasMore === false ? false : undefined };
      }
      throw new Error(
        snapshot.lastError ||
          `${backendFeedLabel(feed)} returned no history candles for ${symbol} ${timeframe}`,
      );
    }
    if (snapshot.lastError && (cursor !== undefined || refresh)) {
      throw new Error(snapshot.lastError);
    }
    // An explicit refresh is a read-through: it must reach the current bar.
    if (refresh && cursor === undefined && !isAuthoritativeHistorySnapshot(snapshot)) {
      throw new Error(historyFreshnessError(snapshot, symbol, timeframe));
    }
    return {
      candles: dedupeAscending(
        snapshot.candles.map((candle) => ({
          time: candle.time,
          open: candle.open,
          high: candle.high,
          low: candle.low,
          close: candle.close,
          volume: candle.volume,
          closed: true,
        })),
      )
        .filter((candle) => cursor === undefined || candle.time < cursor)
        .slice(-limit),
      hasMore: snapshot.hasMore,
      stale: snapshot.stale,
      refreshPending: snapshot.refreshPending,
      freshnessKnown: snapshot.freshnessKnown,
      lastBarTime: snapshot.lastBarTime,
      minimumFreshBarTime: snapshot.minimumFreshBarTime,
      refreshExhausted: snapshot.refreshExhausted,
    };
  }

  // --------------------------------------------------------------- TwelveData
  private async loadTwelveData(
    symbol: string,
    timeframe: Timeframe,
    limit: number,
    before?: number,
  ): Promise<MarketCandle[]> {
    if (!this.tdKey) throw new Error("TwelveData API key missing (NEXT_PUBLIC_TWELVEDATA_API_KEY)");
    const params = new URLSearchParams({
      symbol,
      interval: TF_TO_TD[timeframe],
      outputsize: String(limit),
      order: "ASC",
      format: "JSON",
      apikey: this.tdKey,
    });
    if (before) params.set("end_date", isoFromSeconds(before));

    const res = await fetch(`${TWELVEDATA_TS}?${params.toString()}`);
    if (!res.ok) throw new Error(`TwelveData time_series ${res.status} for ${symbol}`);
    const data = (await res.json()) as {
      status?: string;
      message?: string;
      values?: Array<{
        datetime: string;
        open: string;
        high: string;
        low: string;
        close: string;
        volume?: string;
      }>;
    };
    if (data.status === "error") throw new Error(`TwelveData: ${data.message ?? "error"} (${symbol})`);
    if (!Array.isArray(data.values)) return [];

    const candles = data.values.map<MarketCandle>((v) => ({
      time: parseTwelveDataTime(v.datetime),
      open: +v.open,
      high: +v.high,
      low: +v.low,
      close: +v.close,
      volume: v.volume != null ? +v.volume : 0,
      closed: true,
    }));
    return dedupeAscending(candles).slice(-limit);
  }
}

// ---- helpers ----------------------------------------------------------------

function dedupeAscending(candles: MarketCandle[]): MarketCandle[] {
  // Backend pages normally arrive in strict time order. Keep their array
  // and avoid allocating a map, a second array and sorting on every drag.
  let index = 1;
  while (index < candles.length && candles[index].time > candles[index - 1].time) index++;
  if (index >= candles.length) return candles;
  const map = new Map<number, MarketCandle>();
  for (const c of candles) map.set(c.time, c);
  return [...map.values()].sort((a, b) => a.time - b.time);
}

function parseTwelveDataTime(dt: string): number {
  const iso = dt.includes(" ") ? `${dt.replace(" ", "T")}Z` : `${dt}T00:00:00Z`;
  return Math.floor(Date.parse(iso) / 1000);
}

function isoFromSeconds(sec: number): string {
  return new Date(sec * 1000).toISOString().slice(0, 19).replace("T", " ");
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? Object.assign(new Error("Aborted"), { name: "AbortError" });
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortReason(signal));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(abortReason(signal));
      },
      { once: true },
    );
  });
}

// ---- singleton --------------------------------------------------------------
let singleton: HistoricalDataService | null = null;

export function getHistoricalDataService(opts?: HistoricalDataServiceOptions): HistoricalDataService {
  if (!singleton) singleton = new HistoricalDataService(opts);
  return singleton;
}
