import type { MarketCandle } from "@/types";
import { beginChartPerformanceMeasure } from "../chartPerformanceProbe";
import { closedBars, withFormingBar } from "../formingBar";

export type RealtimeSeriesUpdatePlan = "replace" | "update-latest" | "append";

/** Small rates corrections on an unchanged timeline need no scale rebuild.
 * The native candle series only consumes OHLC. The lookup and indicators
 * still receive the entire corrected snapshot, including volume changes. */
export function candlePriceCorrections<T extends Pick<MarketCandle, "time" | "open" | "high" | "low" | "close">>(
  previous: readonly T[], next: readonly T[],
): T[] | null {
  if (previous.length !== next.length || !next.length) return null;
  const changes: T[] = [];
  for (let i = 0; i < next.length; i++) {
    const a = previous[i];
    const b = next[i];
    if (a === b) continue;
    if (a.time !== b.time) return null;
    if (a.open === b.open && a.high === b.high && a.low === b.low && a.close === b.close) continue;
    if (changes.length >= 8) return null;
    changes.push(b);
  }
  return changes;
}

export interface CandleGap {
  afterTime: number;
  beforeTime: number;
  missingBars: number;
}

/**
 * Detect a stale live-history tail before merging a small refresh page.
 *
 * MT5 can briefly return an older, terminal-cached window while it warms the
 * requested timeframe. A later refresh then starts strictly after that stale
 * window. Merging the two pages preserves the stale prices forever and creates
 * the large visual price gap seen on the chart. A normal refresh overlaps the
 * existing tail, or begins at most one bar after it.
 */
export function hasDiscontinuousHistoryTail(
  current: readonly { time: number }[],
  refresh: readonly { time: number }[],
  expectedStepSeconds: number,
): boolean {
  if (
    current.length === 0 ||
    refresh.length === 0 ||
    !Number.isFinite(expectedStepSeconds) ||
    expectedStepSeconds <= 0
  ) {
    return false;
  }

  const currentLastTime = current[current.length - 1]?.time;
  let refreshFirstTime = Number.POSITIVE_INFINITY;
  for (const candle of refresh) {
    if (Number.isFinite(candle.time)) {
      refreshFirstTime = Math.min(refreshFirstTime, candle.time);
    }
  }
  if (!Number.isFinite(currentLastTime) || !Number.isFinite(refreshFirstTime)) {
    return false;
  }

  return refreshFirstTime > currentLastTime + expectedStepSeconds;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function normalizeMarketCandle(
  candle: MarketCandle,
): MarketCandle | null {
  if (
    !isFiniteNumber(candle.time) ||
    !isFiniteNumber(candle.open) ||
    !isFiniteNumber(candle.high) ||
    !isFiniteNumber(candle.low) ||
    !isFiniteNumber(candle.close)
  ) {
    return null;
  }

  const high = Math.max(candle.high, candle.open, candle.close);
  const low = Math.min(candle.low, candle.open, candle.close);

  return {
    ...candle,
    time: Math.floor(candle.time),
    open: candle.open,
    high,
    low,
    close: candle.close,
    volume: isFiniteNumber(candle.volume) ? candle.volume : 0,
  };
}

/**
 * Bars to drop from the front of a series bounded to `maxCandles`. Live bars
 * may overrun the bound by a fifth before the oldest go in one step: dropping
 * one for every new bar gave the chart, and the `bar_index` of its Pine
 * scripts, another first bar each time.
 */
export function excessCandles(length: number, maxCandles?: number): number {
  return maxCandles && length > maxCandles + Math.floor(maxCandles / 5) ? length - maxCandles : 0;
}

export function normalizeMarketCandleSeries(
  candles: readonly MarketCandle[],
  maxCandles?: number,
): MarketCandle[] {
  const endMeasure = beginChartPerformanceMeasure("history.normalize", {
    inputCandles: candles.length,
  });
  try {
    const ordered: MarketCandle[] = [];
    let needsSort = false;
    for (const candle of candles) {
      const normalized = normalizeMarketCandle(candle);
      if (!normalized) continue;
      if (ordered.length && normalized.time <= ordered[ordered.length - 1].time) needsSort = true;
      ordered.push(normalized);
    }

    let sorted = ordered;
    if (needsSort) {
      const byTime = new Map<number, MarketCandle>();
      for (const candle of ordered) byTime.set(candle.time, candle);
      sorted = [...byTime.values()].sort((a, b) => a.time - b.time);
    }
    const excess = excessCandles(sorted.length, maxCandles);
    return excess ? sorted.slice(excess) : sorted;
  } finally {
    endMeasure();
  }
}

function candlesEqual(a: MarketCandle, b: MarketCandle): boolean {
  return (
    a.time === b.time &&
    a.open === b.open &&
    a.high === b.high &&
    a.low === b.low &&
    a.close === b.close &&
    a.volume === b.volume &&
    a.closed === b.closed
  );
}

/**
 * `next` with every candle that equals the one at the same time in
 * `previous` replaced by that object (both sorted by time). A history refresh
 * builds new objects for every bar; without this the chart saw a new prefix,
 * rewrote the whole candle series and every indicator ~150 ms after each
 * interval switch, although only the forming bar had moved. The chunked
 * repository keeps the same sharing (`mergeHistoryIntoCandleRepository`).
 */
export function shareUnchangedCandles(
  previous: readonly MarketCandle[],
  next: MarketCandle[],
): MarketCandle[] {
  if (previous.length === 0 || next.length === 0) return next;
  let p = 0;
  for (let index = 0; index < next.length; index += 1) {
    const candle = next[index];
    while (p < previous.length && previous[p].time < candle.time) p += 1;
    if (p >= previous.length) break;
    if (previous[p].time === candle.time && candlesEqual(previous[p], candle)) {
      next[index] = previous[p];
    }
  }
  return next;
}

export function marketCandleSeriesEqual(
  a: readonly MarketCandle[],
  b: readonly MarketCandle[],
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index += 1) {
    if (!candlesEqual(a[index], b[index])) return false;
  }
  return true;
}

/**
 * Upsert one realtime candle into an already-sorted series.
 *
 * Realtime providers are not guaranteed to deliver bars strictly in order after
 * reconnects, tab sleep, or REST/history races. Dropping every candle older
 * than the current last bar leaves visible holes on the chart. This helper
 * inserts/replaces by timestamp while preserving object references for the
 * unchanged prefix/suffix, so PriceChart can still choose the O(1) append/update
 * path for normal in-order ticks and fall back to setData() only for structural
 * repairs.
 */
export function upsertMarketCandleIntoSeries(
  series: readonly MarketCandle[],
  candle: MarketCandle,
  maxCandles?: number,
): MarketCandle[] {
  const normalized = normalizeMarketCandle(candle);
  if (!normalized) return [...series];
  const last = series.at(-1);
  if (last?.time === normalized.time && !excessCandles(series.length, maxCandles)) {
    return candlesEqual(last, normalized) ? series as MarketCandle[] : withFormingBar(series, normalized);
  }

  let low = 0;
  let high = series.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (series[mid].time < normalized.time) low = mid + 1;
    else high = mid;
  }

  let next: MarketCandle[];
  if (low < series.length && series[low].time === normalized.time) {
    if (candlesEqual(series[low], normalized)) return [...series];
    next = [...series.slice(0, low), normalized, ...series.slice(low + 1)];
  } else {
    next = [...series.slice(0, low), normalized, ...series.slice(low)];
  }

  const excess = excessCandles(next.length, maxCandles);
  return excess ? next.slice(excess) : next;
}

export function findRecentCandleGap(
  series: readonly { time: number }[],
  expectedStepSeconds: number,
  maxMissingBars = 50,
): CandleGap | null {
  if (!Number.isFinite(expectedStepSeconds) || expectedStepSeconds <= 0) {
    return null;
  }

  for (let index = series.length - 1; index > 0; index -= 1) {
    const before = series[index];
    const after = series[index - 1];
    const delta = before.time - after.time;
    if (delta <= expectedStepSeconds) continue;

    const missingBars = Math.round(delta / expectedStepSeconds) - 1;
    if (missingBars <= 0) continue;
    if (missingBars > maxMissingBars) return null;

    return {
      afterTime: after.time,
      beforeTime: before.time,
      missingBars,
    };
  }

  return null;
}

export function mergeHistoryWithLiveCandles(
  history: readonly MarketCandle[],
  live: readonly MarketCandle[],
  maxCandles?: number,
): MarketCandle[] {
  const endMeasure = beginChartPerformanceMeasure("history.merge", {
    historyCandles: history.length,
    liveCandles: live.length,
  });
  try {
    const normalizedHistory = normalizeMarketCandleSeries(history);
    const normalizedLive = normalizeMarketCandleSeries(live);
    if (normalizedLive.length === 0) {
      return normalizeMarketCandleSeries(normalizedHistory, maxCandles);
    }
    if (normalizedHistory.length === 0) {
      return normalizeMarketCandleSeries(normalizedLive, maxCandles);
    }

    const historyFirstTime = normalizedHistory[0].time;
    const historyLastTime = normalizedHistory.at(-1)?.time ?? -Infinity;
    if (historyLastTime < normalizedLive[0].time) {
      // An older page fills the bound; it never pushes out bars that are shown.
      const room = maxCandles ? maxCandles - normalizedLive.length : normalizedHistory.length;
      return room > 0
        ? normalizedHistory.slice(-room).concat(normalizedLive)
        : normalizeMarketCandleSeries(normalizedLive, maxCandles);
    }
    const byTime = new Map<number, MarketCandle>(
      normalizedHistory.map((candle) => [candle.time, candle]),
    );

    for (const candle of normalizedLive) {
      const liveFormingBar = candle.closed === false;
      const outsideHistoryWindow =
        candle.time < historyFirstTime || candle.time > historyLastTime;
      if (
        outsideHistoryWindow ||
        (liveFormingBar && candle.time >= historyLastTime)
      ) {
        byTime.set(candle.time, candle);
      }
    }

    return normalizeMarketCandleSeries([...byTime.values()], maxCandles);
  } finally {
    endMeasure();
  }
}

function prefixReferencesMatch<T>(
  previous: readonly T[],
  next: readonly T[],
  count: number,
): boolean {
  for (let index = 0; index < count; index += 1) {
    if (previous[index] !== next[index]) return false;
  }
  return true;
}

export function resolveRealtimeSeriesUpdatePlan<T extends { time: number }>(
  previous: readonly T[],
  next: readonly T[],
  sameStyleContext: boolean,
): RealtimeSeriesUpdatePlan {
  if (!sameStyleContext || previous.length === 0 || next.length === 0) {
    return "replace";
  }

  const previousLast = previous[previous.length - 1];
  const nextLast = next[next.length - 1];
  if (closedBars(previous) === closedBars(next)) return "update-latest";

  if (
    next.length === previous.length &&
    nextLast?.time === previousLast?.time &&
    prefixReferencesMatch(previous, next, Math.max(0, next.length - 1))
  ) {
    return "update-latest";
  }

  // A new bar may arrive with the closing values of the bar before it (a
  // latest-bars refresh after a switch): the append path rewrites that bar
  // first, so only the bars before it must be unchanged.
  if (
    next.length === previous.length + 1 &&
    next[next.length - 2]?.time === previousLast?.time &&
    prefixReferencesMatch(previous, next, previous.length - 1)
  ) {
    return "append";
  }

  return "replace";
}
