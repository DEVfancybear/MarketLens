"use client";
/**
 * Market Data Store (Phase 1, Step 3) — the single source of truth for all
 * realtime market data: quotes, candles, the active symbol/timeframe, the
 * connection status, and the live subscription registry.
 *
 * Converted from Zustand to Jotai atoms. Each state field is an individual
 * atom; each action is a write atom. A compatibility `useMarketDataStore`
 * hook and `getMarketDataState()` for non-React code keep the existing API.
 */
import { atom, useAtomValue, type Atom } from "jotai";
import { getDefaultStore } from "jotai";
import {
  subscriptionKey,
  type ConnectionStatus,
  type MarketCandle,
  type MarketChannel,
  type MarketQuote,
  type MarketSessionStatus,
  type DrawingDataTick,
  type MarketSubscription,
  type SubscriptionKey,
  type Timeframe,
} from "@/types";
import {
  marketCandleSeriesEqual,
  shareUnchangedCandles,
  mergeHistoryWithLiveCandles,
  normalizeMarketCandle,
  normalizeMarketCandleSeries,
  upsertMarketCandleIntoSeries,
} from "@/services/market-data/candleSeries";
import {
  createCandleRepository,
  evictCandleRepositories,
  pruneFlatCandleSeries,
  materializeCandleRepository,
  mergeHistoryIntoCandleRepository,
  upsertCandleRepository,
  type CandleRepository,
} from "@/services/market-data/candleRepository";
import {
  beginChartPerformanceMeasure,
  incrementChartPerformanceCounter,
} from "@/services/chartPerformanceProbe";
import { getChartOptimizationDecision } from "@/services/chartOptimizationRollout";
import {
  measuredCumulativeVolumeDelta,
  normalizedCumulativeVolume,
} from "@/services/market-data/quoteVolume";
import {
  clearMarketSessionsByProvider,
  mergeMarketSessionStatuses,
} from "@/services/market-data/mt5SessionStatus";
import { resolveObservedSymbol } from "@/services/alertSymbols";

/** Keep realtime candle arrays bounded for memory/perf (Step 16). */
export const MAX_CANDLES_PER_SERIES = 5000;
const MAX_CANDLES = MAX_CANDLES_PER_SERIES;
// Bars bound the memory. The series count leaves room for the eight date-range
// intervals of a symbol next to the watchlist windows read before them.
const CANDLE_CACHE_BUDGET = { maxRepositories: 24, maxCandles: 50_000 } as const;

const DEFAULT_SYMBOL = "";
const DEFAULT_TIMEFRAME: Timeframe = "1m";
const DEFAULT_CHANNELS: MarketChannel[] = ["kline"];

const EMPTY: MarketCandle[] = [];

/** Minimal surface the store calls on the (Step 6) service. */
export interface MarketDataServiceBinding {
  connect(): void;
  disconnect(): void;
  subscribe(sub: MarketSubscription): void;
  unsubscribe(symbol: string, timeframe?: Timeframe): void;
}

/** Module-level service binding (not React state — services don't belong in state). */
let service: MarketDataServiceBinding | null = null;

/** Attach the realtime service (called once from app bootstrap in Step 6+). */
export function attachMarketDataService(svc: MarketDataServiceBinding | null) {
  service = svc;
}

// ── State atoms ──────────────────────────────────────────────────────────────
export const quotesAtom = atom<Record<string, MarketQuote>>({});
export const candlesAtom = atom<Record<SubscriptionKey, MarketCandle[]>>({});
export const candleRepositoriesAtom = atom<Record<SubscriptionKey, CandleRepository>>({});
export const selectedSymbolAtom = atom<string>(DEFAULT_SYMBOL);
export const selectedTimeframeAtom = atom<Timeframe>(DEFAULT_TIMEFRAME);
export const connectionStatusAtom = atom<ConnectionStatus>("disconnected");
export const marketSessionsAtom = atom<Record<string, MarketSessionStatus>>({});
export const subscriptionsAtom = atom<
  Record<SubscriptionKey, MarketSubscription>
>({});

const MAX_RECENT_MARKET_TICKS = 20_000;
const recentMarketTicks = new Map<string, { ticks: DrawingDataTick[]; next: number }>();
/** Last cumulative/session quote volume, used to derive per-update volume. */
const recentMarketQuoteVolumes = new Map<string, number>();

function recordRecentMarketTick(quote: MarketQuote): void {
  if (!Number.isFinite(quote.last) || quote.last <= 0 || !Number.isFinite(quote.timestamp)) return;
  const symbol = quote.symbol.trim().toUpperCase();
  const ring = recentMarketTicks.get(symbol) ?? { ticks: [] as DrawingDataTick[], next: 0 };
  const previous = ring.ticks[ring.next === 0 ? MAX_RECENT_MARKET_TICKS - 1 : ring.next - 1];
  const time = quote.timestamp >= 100_000_000_000
    ? quote.timestamp / 1000
    : quote.timestamp;
  const cumulativeVolume = normalizedCumulativeVolume(quote.volume);
  const previousCumulativeVolume = recentMarketQuoteVolumes.get(symbol);
  const measuredVolume = measuredCumulativeVolumeDelta(
    quote.volume,
    previousCumulativeVolume,
  );
  if (cumulativeVolume != null) recentMarketQuoteVolumes.set(symbol, cumulativeVolume);
  const volume = measuredVolume;
  if (previous?.time === time && previous.price === quote.last) {
    if (volume != null) previous.volume = (previous.volume ?? 0) + volume;
    return;
  }
  const direction = previous
    ? quote.last > previous.price
      ? "up" as const
      : quote.last < previous.price
        ? "down" as const
        : undefined
    : undefined;
  ring.ticks[ring.next] = {
    time,
    price: quote.last,
    ...(volume != null ? { volume } : {}),
    ...(direction ? { direction } : {}),
  };
  ring.next = (ring.next + 1) % MAX_RECENT_MARKET_TICKS;
  recentMarketTicks.set(symbol, ring);
}

/** Immutable tick-volume evidence retained for newly created profile drawings. */
export function getRecentMarketTicks(
  symbol: string,
  start = Number.NEGATIVE_INFINITY,
  end = Number.POSITIVE_INFINITY,
): DrawingDataTick[] {
  const ring = recentMarketTicks.get(symbol.trim().toUpperCase());
  if (!ring) return [];
  const result: DrawingDataTick[] = [];
  const first = ring.ticks.length === MAX_RECENT_MARKET_TICKS ? ring.next : 0;
  for (let i = 0; i < ring.ticks.length; i++) {
    const tick = ring.ticks[(first + i) % MAX_RECENT_MARKET_TICKS];
    if ((tick.time ?? 0) >= start && (tick.time ?? 0) <= end) result.push({ ...tick });
  }
  return result;
}

/**
 * Explicit retained-ring bounds for completeness checks. A caller may use
 * ticks only when its entire requested interval sits inside these bounds.
 */
export function getRecentMarketTickCoverage(
  symbol: string,
): { start: number; end: number } | undefined {
  const ring = recentMarketTicks.get(symbol.trim().toUpperCase());
  if (!ring) return undefined;
  let start = Infinity, end = -Infinity;
  for (const { time } of ring.ticks) {
    if (time == null || !Number.isFinite(time)) continue;
    start = Math.min(start, time);
    end = Math.max(end, time);
  }
  return start === Infinity ? undefined : { start, end };
}
export const subRefsAtom = atom<Record<SubscriptionKey, number>>({});
export const lastUpdateAtom = atom<number>(0);

/** Incremented on every data mutation so external subscribers can react. */
export const marketDataTickAtom = atom<number>(0);

/**
 * Granular read atoms.
 *
 * The compatibility store below intentionally exposes one aggregate object,
 * but chart/watchlist consumers must not subscribe to that object: every quote
 * or candle write changes it. These cached derived atoms keep a stable atom
 * identity per market/symbol and let Jotai suppress notifications when the
 * selected value keeps the same reference.
 */
const marketCandleSeriesAtoms = new Map<string, Atom<MarketCandle[]>>();
const marketQuoteAtoms = new Map<string, Atom<MarketQuote | undefined>>();
const marketLastPriceAtoms = new Map<string, Atom<number | undefined>>();
const marketSessionAtoms = new Map<string, Atom<MarketSessionStatus | undefined>>();

export function marketCandleSeriesAtom(
  symbol?: string,
  timeframe?: Timeframe,
): Atom<MarketCandle[]> {
  const cacheKey = JSON.stringify([symbol ?? null, timeframe ?? null]);
  const cached = marketCandleSeriesAtoms.get(cacheKey);
  if (cached) return cached;
  const selected = atom((get) => {
    const selectedSymbol = symbol ?? get(selectedSymbolAtom);
    const selectedTimeframe = timeframe ?? get(selectedTimeframeAtom);
    return get(candlesAtom)[subscriptionKey(selectedSymbol, selectedTimeframe)] ?? EMPTY;
  });
  marketCandleSeriesAtoms.set(cacheKey, selected);
  return selected;
}

export function marketQuoteAtom(symbol: string): Atom<MarketQuote | undefined> {
  const normalizedSymbol = symbol.trim().toUpperCase();
  const cached = marketQuoteAtoms.get(normalizedSymbol);
  if (cached) return cached;
  const selected = atom((get) => {
    const quotes = get(quotesAtom);
    const direct = quotes[normalizedSymbol];
    if (direct) return direct;
    const resolved = resolveObservedSymbol(normalizedSymbol, Object.keys(quotes));
    return resolved ? quotes[resolved] : undefined;
  });
  marketQuoteAtoms.set(normalizedSymbol, selected);
  return selected;
}

export function marketLastPriceAtom(symbol: string): Atom<number | undefined> {
  const normalizedSymbol = symbol.trim().toUpperCase();
  const cached = marketLastPriceAtoms.get(normalizedSymbol);
  if (cached) return cached;
  const quoteAtom = marketQuoteAtom(normalizedSymbol);
  const selected = atom((get) => {
    const price = get(quoteAtom)?.last;
    return price !== undefined && Number.isFinite(price) && price > 0
      ? price
      : undefined;
  });
  marketLastPriceAtoms.set(normalizedSymbol, selected);
  return selected;
}

/** How often the wall clock atom moves while something reads it. */
export const WALL_CLOCK_STEP_MS = 15_000;

const wallClockBaseAtom = atom(Date.now());
wallClockBaseAtom.onMount = (set) => {
  set(Date.now());
  const timer = setInterval(() => set(Date.now()), WALL_CLOCK_STEP_MS);
  return () => clearInterval(timer);
};

/**
 * The wall clock as state (ms), stepped every WALL_CLOCK_STEP_MS while a
 * component or atom reads it. Render code reads time through this (or
 * marketTimeAtom), never Date.now(): the React Compiler caches a render-time
 * call per arguments, so the clock would stop at the first render.
 */
export const wallClockAtom: Atom<number> = wallClockBaseAtom;

const marketTimeAtoms = new Map<string, Atom<number>>();

/**
 * Market time for a symbol (ms): its last valid quote's timestamp, else the
 * wall clock. The wall clock is read (and ticks) only while there is no quote.
 * Time targets (Vertical line alerts, dynamic lines) are judged against this.
 */
export function marketTimeAtom(symbol: string): Atom<number> {
  const normalizedSymbol = symbol.trim().toUpperCase();
  const cached = marketTimeAtoms.get(normalizedSymbol);
  if (cached) return cached;
  const quoteAtom = marketQuoteAtom(normalizedSymbol);
  const selected = atom((get) => {
    const quote = get(quoteAtom);
    // Same validity rule as useQuote: a quote without a price has no clock.
    return quote && Number.isFinite(quote.last) && quote.last > 0
      ? quote.timestamp
      : get(wallClockAtom);
  });
  marketTimeAtoms.set(normalizedSymbol, selected);
  return selected;
}

export function marketSessionAtom(
  symbol: string,
): Atom<MarketSessionStatus | undefined> {
  const normalizedSymbol = symbol.trim().toUpperCase();
  const cached = marketSessionAtoms.get(normalizedSymbol);
  if (cached) return cached;
  const selected = atom((get) => get(marketSessionsAtom)[normalizedSymbol]);
  marketSessionAtoms.set(normalizedSymbol, selected);
  return selected;
}

function countSharedChunks(
  previous: CandleRepository | undefined,
  next: CandleRepository,
) {
  if (!previous) return 0;
  const previousChunks = new Set(previous.chunks);
  return next.chunks.filter((chunk) => previousChunks.has(chunk)).length;
}

function commitCandleRepository(
  repositories: Record<SubscriptionKey, CandleRepository>,
  flatSeries: Record<SubscriptionKey, MarketCandle[]>,
  key: SubscriptionKey,
  repository: CandleRepository,
  protectedKeys: ReadonlySet<string>,
  activeSymbol: string,
  preparedFlat?: MarketCandle[],
) {
  const withRepository = { ...repositories, [key]: repository };
  const budgeted = evictCandleRepositories(
    withRepository,
    protectedKeys,
    CANDLE_CACHE_BUDGET,
  ) as Record<SubscriptionKey, CandleRepository>;
  let materialized = preparedFlat;
  if (!materialized) {
    const endMaterialize = beginChartPerformanceMeasure("candle.repository.materialize", {
      candles: repository.length,
      chunks: repository.chunkStarts.length,
    });
    materialized = materializeCandleRepository(repository);
    endMaterialize();
  }
  const { flatSeries: nextFlat, evictions } = pruneFlatCandleSeries(
    { ...flatSeries, [key]: materialized },
    budgeted,
    protectedKeys,
    activeSymbol,
    repositories,
  );
  if (evictions > 0) incrementChartPerformanceCounter("candle.repository.evictions", evictions);
  return {
    repositories: budgeted,
    flatSeries: nextFlat as Record<SubscriptionKey, MarketCandle[]>,
  };
}

// ── Write atoms: intents (UI → service) ──────────────────────────────────────

export const connectAtom = atom(null, (_get, set) => {
  set(connectionStatusAtom, "connecting");
  service?.connect();
});

export const disconnectAtom = atom(null, (_get, set) => {
  service?.disconnect();
  set(connectionStatusAtom, "disconnected");
});

export const subscribeAtom = atom(null, (get, set, sub: MarketSubscription) => {
  const key = subscriptionKey(
    sub.symbol,
    sub.channels.includes("kline") ? sub.timeframe : undefined,
  );
  const refs = get(subRefsAtom)[key] ?? 0;
  set(subscriptionsAtom, { ...get(subscriptionsAtom), [key]: sub });
  set(subRefsAtom, { ...get(subRefsAtom), [key]: refs + 1 });
  if (refs === 0) service?.subscribe(sub); // first subscriber opens the stream
});

export const unsubscribeAtom = atom(
  null,
  (get, set, symbol: string, timeframe?: Timeframe) => {
    const key = subscriptionKey(symbol, timeframe);
    const refs = get(subRefsAtom)[key] ?? 0;
    if (refs === 0) return;
    if (refs > 1) {
      // Other consumers still need this stream — just drop a reference.
      set(subRefsAtom, { ...get(subRefsAtom), [key]: refs - 1 });
      return;
    }
    // Last subscriber → tear the stream down.
    const nextSubs = { ...get(subscriptionsAtom) };
    const nextRefs = { ...get(subRefsAtom) };
    delete nextSubs[key];
    delete nextRefs[key];
    set(subscriptionsAtom, nextSubs);
    set(subRefsAtom, nextRefs);
    service?.unsubscribe(symbol, timeframe);
  },
);

export const changeSymbolAtom = atom(null, (get, set, symbol: string) => {
  const selectedSymbol = get(selectedSymbolAtom);
  const selectedTimeframe = get(selectedTimeframeAtom);
  if (symbol === selectedSymbol) return;
  set(selectMarketAtom, symbol, selectedTimeframe);
});

export const changeTimeframeAtom = atom(
  null,
  (get, set, timeframe: Timeframe) => {
    const selectedSymbol = get(selectedSymbolAtom);
    const selectedTimeframe = get(selectedTimeframeAtom);
    if (timeframe === selectedTimeframe) return;
    set(selectMarketAtom, selectedSymbol, timeframe);
  },
);

export const selectMarketAtom = atom(
  null,
  (get, set, symbol: string, timeframe: Timeframe) => {
    const selectedSymbol = get(selectedSymbolAtom);
    const selectedTimeframe = get(selectedTimeframeAtom);
    const sameSelection =
      symbol === selectedSymbol && timeframe === selectedTimeframe;
    const key = subscriptionKey(symbol, timeframe);
    if (sameSelection && (get(subRefsAtom)[key] ?? 0) > 0) return;
    // Subscribe the new series before releasing the old one: on an interval
    // switch the symbol then never drops to zero subscriptions, so its feed
    // stream stays open and its newest tick is kept for the cached series'
    // catch-up (unsubscribing first deleted it, and the cached 1m window
    // showed the new minute's bar only when the refresh landed).
    set(subscribeAtom, { symbol, channels: DEFAULT_CHANNELS, timeframe });
    if (!sameSelection) {
      set(unsubscribeAtom, selectedSymbol, selectedTimeframe);
      set(selectedSymbolAtom, symbol);
      set(selectedTimeframeAtom, timeframe);
    }
  },
);

// ── Write atoms: data ingress (service → store) ──────────────────────────────

export const updateQuoteAtom = atom(null, (get, set, quote: MarketQuote) => {
  recordRecentMarketTick(quote);
  set(quotesAtom, { ...get(quotesAtom), [quote.symbol]: quote });
  set(lastUpdateAtom, Date.now());
  set(marketDataTickAtom, get(marketDataTickAtom) + 1);
});

export const updateCandleAtom = atom(
  null,
  (get, set, symbol: string, timeframe: Timeframe, candle: MarketCandle) => {
    const normalized = normalizeMarketCandle(candle);
    if (!normalized) return;

    const key = subscriptionKey(symbol, timeframe);
    const all = get(candlesAtom);
    const series = all[key] ?? [];
    const rollout = getChartOptimizationDecision(Math.max(series.length, 1));
    incrementChartPerformanceCounter(
      rollout.chunkRepository
        ? "rollout.repository.optimizedWrites"
        : "rollout.repository.legacyWrites",
    );
    if (!rollout.chunkRepository) {
      const next = upsertMarketCandleIntoSeries(series, normalized, MAX_CANDLES);
      if (next === series || (normalized.time !== series.at(-1)?.time &&
        next.length === series.length && next.every((item, index) => item === series[index]))) return;
      set(candlesAtom, { ...all, [key]: next });
      set(lastUpdateAtom, Date.now());
      set(marketDataTickAtom, get(marketDataTickAtom) + 1);
      return;
    }
    const repositories = get(candleRepositoriesAtom);
    const previous = repositories[key] ?? createCandleRepository(series, MAX_CANDLES);
    const endUpsert = beginChartPerformanceMeasure("candle.repository.upsert", {
      candles: previous.length,
      chunks: previous.chunkStarts.length,
    });
    const next = upsertCandleRepository(previous, normalized, MAX_CANDLES);
    endUpsert();
    if (next === previous) return;
    const shared = normalized.time === previous.lastTime
      ? previous.chunkStarts.length - 1 : countSharedChunks(previous, next);
    incrementChartPerformanceCounter("candle.repository.chunksReused", shared);
    incrementChartPerformanceCounter(
      "candle.repository.chunksCreated",
      Math.max(0, next.chunkStarts.length - shared),
    );
    const activeKey = subscriptionKey(get(selectedSymbolAtom), get(selectedTimeframeAtom));
    const committed = commitCandleRepository(
      repositories,
      all,
      key,
      next,
      new Set([key, activeKey]),
      get(selectedSymbolAtom),
    );
    set(candleRepositoriesAtom, committed.repositories);
    set(candlesAtom, committed.flatSeries);
    set(lastUpdateAtom, Date.now());
    set(marketDataTickAtom, get(marketDataTickAtom) + 1);
  },
);

// Commit the quote and all subscribed bars together. Listeners should not
// redraw against the old OHLC and then immediately redraw for the same tick.
type TickCandle = { symbol: string; timeframe: Timeframe; candle: MarketCandle };
const publishTickAtom = atom(null, (_get, set, quote: MarketQuote, updates: TickCandle[]) => {
  set(updateQuoteAtom, quote);
  for (const { symbol, timeframe, candle } of updates) set(updateCandleAtom, symbol, timeframe, candle);
});

export function publishMarketTick(quote: MarketQuote, updates: TickCandle[]) {
  getDefaultStore().set(publishTickAtom, quote, updates);
}

export const setCandlesAtom = atom(
  null,
  (
    get,
    set,
    symbol: string,
    timeframe: Timeframe,
    candles: MarketCandle[],
    mode: "merge" | "replace" = "merge",
  ) => {
    const key = subscriptionKey(symbol, timeframe);
    const all = get(candlesAtom);
    const existing = all[key] ?? [];
    const rollout = getChartOptimizationDecision(Math.max(existing.length, candles.length));
    incrementChartPerformanceCounter(
      rollout.chunkRepository
        ? "rollout.repository.optimizedWrites"
        : "rollout.repository.legacyWrites",
    );
    if (!rollout.chunkRepository) {
      const trimmed = shareUnchangedCandles(
        existing,
        mode === "replace"
          ? normalizeMarketCandleSeries(candles, MAX_CANDLES)
          : existing.length > 0
          ? mergeHistoryWithLiveCandles(candles, existing, MAX_CANDLES)
          : normalizeMarketCandleSeries(candles, MAX_CANDLES),
      );
      if (marketCandleSeriesEqual(existing, trimmed)) return;
      if (mode === "replace") {
        const repositories = get(candleRepositoriesAtom);
        if (repositories[key]) {
          const nextRepositories = { ...repositories };
          delete nextRepositories[key];
          set(candleRepositoriesAtom, nextRepositories);
        }
      }
      set(candlesAtom, { ...all, [key]: trimmed });
      set(lastUpdateAtom, Date.now());
      set(marketDataTickAtom, get(marketDataTickAtom) + 1);
      return;
    }
    const repositories = get(candleRepositoriesAtom);
    const previous = repositories[key] ?? createCandleRepository(existing, MAX_CANDLES);
    const endMerge = beginChartPerformanceMeasure("candle.repository.merge", {
      historyCandles: candles.length,
      existingCandles: previous.length,
      chunks: previous.chunks.length,
    });
    const next = mode === "replace"
      ? createCandleRepository(candles, MAX_CANDLES)
      : existing.length > 0
      ? mergeHistoryIntoCandleRepository(previous, candles, MAX_CANDLES)
      : createCandleRepository(candles, MAX_CANDLES);
    endMerge();
    if (next === previous) return;
    const endMaterialize = beginChartPerformanceMeasure("candle.repository.materialize", {
      candles: next.length,
      chunks: next.chunks.length,
    });
    const materialized = materializeCandleRepository(next);
    endMaterialize();
    if (marketCandleSeriesEqual(existing, materialized) && repositories[key]) return;
    const shared = countSharedChunks(previous, next);
    incrementChartPerformanceCounter("candle.repository.chunksReused", shared);
    incrementChartPerformanceCounter(
      "candle.repository.chunksCreated",
      Math.max(0, next.chunks.length - shared),
    );
    const activeKey = subscriptionKey(get(selectedSymbolAtom), get(selectedTimeframeAtom));
    const committed = commitCandleRepository(
      repositories,
      all,
      key,
      next,
      new Set([key, activeKey]),
      get(selectedSymbolAtom),
      materialized,
    );
    set(candleRepositoriesAtom, committed.repositories);
    set(candlesAtom, committed.flatSeries);
    set(lastUpdateAtom, Date.now());
    set(marketDataTickAtom, get(marketDataTickAtom) + 1);
  },
);

export const setConnectionStatusAtom = atom(
  null,
  (_get, set, status: ConnectionStatus) => {
    set(connectionStatusAtom, status);
  },
);

export const setMarketSessionsAtom = atom(
  null,
  (get, set, sessions: MarketSessionStatus[]) => {
    const current = get(marketSessionsAtom);
    const next = mergeMarketSessionStatuses(current, sessions);
    if (next !== current) set(marketSessionsAtom, next);
  },
);

export const clearMarketSessionsAtom = atom(
  null,
  (get, set, provider: MarketSessionStatus["provider"]) => {
    const current = get(marketSessionsAtom);
    const next = clearMarketSessionsByProvider(current, provider);
    if (next !== current) set(marketSessionsAtom, next);
  },
);

export const clearMarketSessionAtom = atom(
  null,
  (get, set, symbol: string) => {
    const key = symbol.trim().toUpperCase();
    const current = get(marketSessionsAtom);
    if (!key || !current[key]) return;
    const next = { ...current };
    delete next[key];
    set(marketSessionsAtom, next);
  },
);

export const resetAtom = atom(null, (_get, set) => {
  recentMarketTicks.clear();
  recentMarketQuoteVolumes.clear();
  set(quotesAtom, {});
  set(candlesAtom, {});
  set(candleRepositoriesAtom, {});
  set(marketSessionsAtom, {});
  set(subscriptionsAtom, {});
  set(subRefsAtom, {});
  set(connectionStatusAtom, "disconnected");
  set(lastUpdateAtom, 0);
});

// ── Combined interface (for compatibility hook + getState) ───────────────────

interface MarketDataState {
  quotes: Record<string, MarketQuote>;
  candles: Record<SubscriptionKey, MarketCandle[]>;
  selectedSymbol: string;
  selectedTimeframe: Timeframe;
  connectionStatus: ConnectionStatus;
  marketSessions: Record<string, MarketSessionStatus>;
  subscriptions: Record<SubscriptionKey, MarketSubscription>;
  subRefs: Record<SubscriptionKey, number>;
  lastUpdate: number;
}

export interface MarketDataActions {
  connect: () => void;
  disconnect: () => void;
  subscribe: (sub: MarketSubscription) => void;
  unsubscribe: (symbol: string, timeframe?: Timeframe) => void;
  changeSymbol: (symbol: string) => void;
  changeTimeframe: (timeframe: Timeframe) => void;
  selectMarket: (symbol: string, timeframe: Timeframe) => void;
  updateQuote: (quote: MarketQuote) => void;
  updateCandle: (
    symbol: string,
    timeframe: Timeframe,
    candle: MarketCandle,
  ) => void;
  setCandles: (
    symbol: string,
    timeframe: Timeframe,
    candles: MarketCandle[],
  ) => void;
  replaceCandles: (
    symbol: string,
    timeframe: Timeframe,
    candles: MarketCandle[],
  ) => void;
  setConnectionStatus: (status: ConnectionStatus) => void;
  setMarketSessions: (sessions: MarketSessionStatus[]) => void;
  clearMarketSessions: (provider: MarketSessionStatus["provider"]) => void;
  clearMarketSession: (symbol: string) => void;
  getCandles: (symbol?: string, timeframe?: Timeframe) => MarketCandle[];
  getQuote: (symbol: string) => MarketQuote | undefined;
  reset: () => void;
}

export type MarketDataStoreInterface = MarketDataState & MarketDataActions;

const marketDataStateAtom = atom<MarketDataState>((get) => ({
  quotes: get(quotesAtom),
  candles: get(candlesAtom),
  selectedSymbol: get(selectedSymbolAtom),
  selectedTimeframe: get(selectedTimeframeAtom),
  connectionStatus: get(connectionStatusAtom),
  marketSessions: get(marketSessionsAtom),
  subscriptions: get(subscriptionsAtom),
  subRefs: get(subRefsAtom),
  lastUpdate: get(lastUpdateAtom),
}));

const marketDataCombinedAtom = atom<MarketDataStoreInterface>((get) => {
  const state = get(marketDataStateAtom);
  const store = getDefaultStore();
  return {
    ...state,
    connect: () => store.set(connectAtom),
    disconnect: () => store.set(disconnectAtom),
    subscribe: (sub) => store.set(subscribeAtom, sub),
    unsubscribe: (symbol, timeframe) =>
      store.set(unsubscribeAtom, symbol, timeframe),
    changeSymbol: (symbol) => store.set(changeSymbolAtom, symbol),
    changeTimeframe: (timeframe) => store.set(changeTimeframeAtom, timeframe),
    selectMarket: (symbol, timeframe) =>
      store.set(selectMarketAtom, symbol, timeframe),
    updateQuote: (quote) => store.set(updateQuoteAtom, quote),
    updateCandle: (symbol, timeframe, candle) =>
      store.set(updateCandleAtom, symbol, timeframe, candle),
    setCandles: (symbol, timeframe, candles) =>
      store.set(setCandlesAtom, symbol, timeframe, candles),
    replaceCandles: (symbol, timeframe, candles) =>
      store.set(setCandlesAtom, symbol, timeframe, candles, "replace"),
    setConnectionStatus: (status) => store.set(setConnectionStatusAtom, status),
    setMarketSessions: (sessions) => store.set(setMarketSessionsAtom, sessions),
    clearMarketSessions: (provider) => store.set(clearMarketSessionsAtom, provider),
    clearMarketSession: (symbol) => store.set(clearMarketSessionAtom, symbol),
    getCandles: (symbol, timeframe) => {
      const s = store.get(marketDataStateAtom);
      const key = subscriptionKey(
        symbol ?? s.selectedSymbol,
        timeframe ?? s.selectedTimeframe,
      );
      return s.candles[key] ?? EMPTY;
    },
    getQuote: (symbol) => store.get(quotesAtom)[symbol],
    reset: () => store.set(resetAtom),
  };
});

// ── Compatibility hook ───────────────────────────────────────────────────────
export function useMarketDataStore(): MarketDataStoreInterface;
export function useMarketDataStore<T>(
  selector: (state: MarketDataStoreInterface) => T,
): T;
export function useMarketDataStore<T>(
  selector?: (state: MarketDataStoreInterface) => T,
): MarketDataStoreInterface | T {
  const combined = useAtomValue(marketDataCombinedAtom);
  if (!selector) return combined;
  return selector(combined);
}

// Static getState() for non-React code.
export function getMarketDataState(): MarketDataStoreInterface {
  return getDefaultStore().get(marketDataCombinedAtom);
}
