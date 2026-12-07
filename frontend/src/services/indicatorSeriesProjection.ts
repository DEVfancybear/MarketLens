import type { Candle, IndicatorSeries, LinePoint } from "@/types";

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

/**
 * Pine reference outputs such as `hline()` and `fill()` are horizontal guides,
 * not ordinary time series. The backend marks them with
 * `extendToVisibleRange`; the frontend projects the sparse reference value
 * from the first to the last loaded candle, so panning never exposes a gap.
 * It never emits future points: those would add time-scale slots and let the
 * chart scroll right without limit. The chart paints the empty area right of
 * the last bar with `ReferenceExtensionPrimitive` instead.
 */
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

export function indicatorSeriesDataForCandles(
  series: IndicatorSeries,
  candles: readonly Candle[],
): LinePoint[] {
  const data = finiteIndicatorSeriesData(series.data);
  if (!series.extendToVisibleRange) {
    // Indicator values exist only on the chart's own bars (TradingView).
    // Warm-up or foreign-feed points would add empty time-scale slots, let
    // the chart scroll past its data and desynchronise panes.
    if (candles.length === 0 || everyPointOnCandleTime(data, candles)) return data;
    const times = new Set(candles.map((candle) => candle.time));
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
