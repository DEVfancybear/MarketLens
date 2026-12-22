import type { Candle, IndicatorSeries, LinePoint } from "@/types";
import type { UTCTimestamp } from "lightweight-charts";
import { closedBars, withFormingBar } from "./formingBar";
import { candleTimesUnchanged } from "./indicatorSeriesWritePlan";

/** A bar of plotcandle() or plotbar(), its four outputs joined; `value` is the close. */
export interface BarPoint extends LinePoint {
  open: number;
  high: number;
  low: number;
  close: number;
  borderColor?: string;
  wickColor?: string;
}

export type ProjectedIndicatorPoint = LinePoint & Partial<BarPoint> & { time: UTCTimestamp; runStart?: true };

// Reopening a warm market can return the very same immutable runtime data.
// Keep native chart points separate: the library annotates incremental updates.
const projectedByData = new WeakMap<readonly LinePoint[], {
  breaks?: ReadonlySet<number>;
  points: ProjectedIndicatorPoint[];
}>();

export function projectIndicatorPoints(data: readonly LinePoint[], breaks?: ReadonlySet<number>): ProjectedIndicatorPoint[] {
  const cached = projectedByData.get(data);
  if (cached && cached.breaks === breaks) return cached.points;
  const base = closedBars(data);
  const project = (p: LinePoint | BarPoint) => "open" in p ? p as ProjectedIndicatorPoint : ({
    time: p.time as UTCTimestamp,
    value: p.value,
    ...(p.color ? { color: p.color } : {}),
    ...(p.base != null ? { base: p.base } : {}),
    ...(p.gradient ? { gradient: p.gradient } : {}),
    ...(breaks?.has(p.time) ? { runStart: true as const } : {}),
  });
  const points = base === data
    ? data.map(project)
    : withFormingBar(projectIndicatorPoints(base, breaks), project(data[data.length - 1]));
  projectedByData.set(data, { breaks, points });
  return points;
}

export interface IndicatorLogicalRange {
  from: number;
  to: number;
}

const finiteIndicatorSeriesCache = new WeakMap<
  readonly LinePoint[],
  LinePoint[]
>();

/**
 * Runtime indicator payloads cross a JSON boundary, where Pine warm-up values
 * can arrive as `null` even though the frontend type is numeric. Lightweight
 * Charts throws synchronously when any native series receives a non-finite
 * time/value, so sanitize once before viewport/cutoff projection.
 *
 * Runtime results are immutable cache snapshots. Cache the projection by input
 * identity so every mounted chart sanitizes a snapshot once, preserving the
 * original array when valid and the same filtered array when invalid. This
 * avoids repeated full-series scans and projection churn on live/Replay ticks.
 */
export function finiteIndicatorSeriesData(
  points: readonly LinePoint[],
): LinePoint[] {
  const cached = finiteIndicatorSeriesCache.get(points);
  if (cached) return cached;

  // A new quote can reuse the finite prefix even if the chart just
  // switched windows. The proxy substitutes only the final value.
  const base = closedBars(points);
  if (base !== points && finiteIndicatorSeriesData(base) === base) {
    const result = Number.isFinite(points[points.length - 1].value)
      ? points as LinePoint[]
      : base.slice(0, -1);
    finiteIndicatorSeriesCache.set(points, result);
    return result;
  }

  let finite: LinePoint[] | null = null;
  for (let index = 0; index < points.length; index++) {
    const point = points[index];
    if (Number.isFinite(point.time) && Number.isFinite(point.value)) {
      finite?.push(point);
      continue;
    }
    finite ??= points.slice(0, index);
  }
  const result = finite ?? (points as LinePoint[]);
  finiteIndicatorSeriesCache.set(points, result);
  return result;
}

/**
 * Keep indicator geometry inside a Replay data boundary. Object indicators
 * commonly encode a right extension as a future point; when that happens we
 * carry the last known value to the cutoff rather than allowing the extension
 * to recreate a future chart region.
 */
export function indicatorSeriesDataThroughCutoff(
  points: readonly LinePoint[],
  cutoff?: number,
  carryBoundary = true,
): LinePoint[] {
  if (cutoff == null || !Number.isFinite(cutoff)) return points as LinePoint[];
  const bounded: LinePoint[] = [];
  let crossed = false;
  for (const point of points) {
    if (point.time <= cutoff) {
      bounded.push(point);
      continue;
    }
    crossed = true;
    break;
  }
  const last = bounded.at(-1);
  if (carryBoundary && crossed && last && last.time < cutoff) {
    bounded.push({ ...last, time: cutoff });
  }
  return bounded;
}

function lastFinitePoint(points: readonly LinePoint[]): LinePoint | null {
  for (let index = points.length - 1; index >= 0; index--) {
    const point = points[index];
    if (Number.isFinite(point.value)) return point;
  }
  return null;
}

// Short object segments near the newest bar used to walk the whole history
// per segment. Share a lazy membership index across this immutable window.
const timesByWindow = new WeakMap<readonly Candle[], Set<number>>();
const validWindows = new WeakMap<readonly LinePoint[], readonly Candle[]>();
const matchingWindows = new WeakMap<readonly Candle[], WeakMap<readonly Candle[], boolean>>();

// A refresh or prepend can preserve every time of the old window. Verify
// the full suffix once per pair, not once per indicator while dragging.
function keepsTimeline(previous: readonly Candle[], current: readonly Candle[]): boolean {
  if (previous === current) return true;
  const offset = current.length - previous.length;
  if (offset < 0) return false;
  let comparisons = matchingWindows.get(current);
  if (!comparisons) matchingWindows.set(current, comparisons = new WeakMap());
  const known = comparisons.get(previous);
  if (known !== undefined) return known;
  const kept = offset === 0 ? candleTimesUnchanged(previous, current) :
    previous.every((bar, i) => bar === current[offset + i] || bar.time === current[offset + i].time);
  comparisons.set(previous, kept);
  return kept;
}

// Compact columns are created with exactly the numeric chart fields, in
// candle order. Reuse that allocation for bulk setData. Incremental writes
// still pass a copy to update(), which adds library-specific properties.
export function registerCompactPlot(points: LinePoint[], window: readonly Candle[]): void {
  validWindows.set(points, window);
  finiteIndicatorSeriesCache.set(points, points);
  projectedByData.set(points, { points: points as ProjectedIndicatorPoint[] });
}

// A server recomputation can produce a fresh array even if only the open
// bar changed. Verify every closed point before retaining a native prefix.
export function shareIndicatorPrefix(previous: LinePoint[], incoming: LinePoint[]): LinePoint[] {
  if (incoming.length < 512 || previous.length !== incoming.length) return incoming;
  const base = closedBars(previous);
  const last = incoming.length - 1;
  // A verified same-bar response already references the immutable prefix.
  const first = closedBars(incoming) === base ? last : 0;
  for (let i = first; i <= last; i++) {
    const a = i === last ? previous[i] : base[i];
    const b = incoming[i];
    if (a.time !== b.time) return incoming;
    if (a.value !== b.value || a.color !== b.color || a.base !== b.base) {
      return i === last ? withFormingBar(base, b) : incoming;
    }
  }
  return previous;
}

function candleTimes(candles: readonly Candle[]): Set<number> {
  let times = timesByWindow.get(candles);
  if (!times) {
    times = new Set<number>();
    for (const bar of candles) times.add(bar.time);
    timesByWindow.set(candles, times);
  }
  return times;
}

/**
 * True when every point sits on a candle time. Both arrays are ascending, so
 * one merge walk answers it without allocating: a live tick replaces the
 * candle array, and a per-array `Set` of 5,000 times cost ~0.3 ms per tick.
 */
function everyPointOnCandleTime(
  points: readonly LinePoint[],
  candles: readonly Candle[],
): boolean {
  let candleIndex = 0;
  for (let index = 0; index < points.length; index += 1) {
    const time = points[index].time;
    while (candleIndex < candles.length && candles[candleIndex].time < time) {
      candleIndex += 1;
    }
    if (candleIndex >= candles.length || candles[candleIndex].time !== time) {
      return false;
    }
  }
  return true;
}

const WITHOUT_VALUES: ReadonlySet<IndicatorSeries["type"]> = new Set(["background", "barcolor", "gradient", "marks"] as const);

/**
 * The points of bgcolor(), barcolor() and of a fill's gradient hold a colour per bar
 * and no value; those of a mark have the place where it stands.
 */
export function indicatorHasValues(series: Pick<IndicatorSeries, "type">): boolean {
  return !WITHOUT_VALUES.has(series.type);
}

/** Only a line goes on to the Replay boundary; a mark stands on its own bar. */
export function continuesPastItsBars(series: Pick<IndicatorSeries, "type">): boolean {
  return (series.type ?? "line") === "line" || series.type === "baselineFill";
}

/** Extend horizontal guides only to the last chart bar. The primitive
 * paints any extension into the future without adding time-scale slots. */
export function indicatorSeriesDataForCandles(
  series: IndicatorSeries,
  candles: readonly Candle[],
): LinePoint[] {
  const base = closedBars(series.data);
  const window = closedBars(candles);
  const previous = validWindows.get(base);
  if (!series.extendToVisibleRange && previous && keepsTimeline(previous, window) &&
    Number.isFinite(series.data.at(-1)?.value)) return series.data;
  const data = finiteIndicatorSeriesData(series.data);
  if (!series.extendToVisibleRange) {
    // Indicator values exist only on the chart's own bars (TradingView).
    // Warm-up or foreign-feed points would add empty time-scale slots, let
    // the chart scroll past its data and desynchronise panes.
    if (candles.length === 0 || data.length === 0) return data;
    // A dense series already touches O(candles) points: keep the
    // allocation-free merge walk for that common path.
    const dense = data.length * 2 >= candles.length;
    // withFormingBar guarantees the same timestamps. Checking the plain
    // arrays avoids walking both proxies for every plot on a cache miss.
    if (dense && everyPointOnCandleTime(closedBars(data), window)) {
      if (data === series.data) validWindows.set(base, window);
      return data;
    }
    const times = candleTimes(window);
    if (!dense && closedBars(data).every((point) => times.has(point.time))) {
      if (data === series.data) validWindows.set(base, window);
      return data;
    }
    return data.filter((point) => times.has(point.time));
  }
  if (candles.length === 0) return [];

  const point = lastFinitePoint(data);
  if (!point) return [];

  const firstTime = candles[0].time;
  const lastTime = candles[candles.length - 1].time;
  const first: LinePoint = { time: firstTime, value: point.value };
  const last: LinePoint = { time: lastTime, value: point.value };
  if (point.color) {
    first.color = point.color;
    last.color = point.color;
  }
  return firstTime === lastTime ? [first] : [first, last];
}
