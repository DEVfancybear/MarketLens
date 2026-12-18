import type { Candle, Point } from "../../../../types";
import type { IChartApi, UTCTimestamp } from "lightweight-charts";
import { closedBars } from "../../../../services/formingBar";
import {
  formatDateInput,
  formatTimeInput,
  parseLocalDateTime,
} from "../../chartTimeNavigation";

export interface TimeCoordinateExtrapolation {
  time: number;
  anchorTime: number;
  anchorX: number;
  referenceTime: number;
  referenceX: number;
  indexSpan: number;
  /** Canonical chart timeframe. Candle spacing is only a legacy fallback. */
  barIntervalSeconds?: number;
}

// The chart publishes immutable windows. Quote views share all timestamps,
// including that of their forming bar. Hover and drawing projection can ask
// for this median hundreds of times before any bar time changes.
const observedIntervals = new WeakMap<readonly Pick<Candle, "time">[], number>();

/**
 * Resolve the logical interval represented by the candle slice. A median of
 * several samples ignores isolated weekend/session gaps, while also keeping
 * fixture/replay slices whose actual cadence differs from the selected toolbar
 * timeframe internally reversible.
 */
export function resolveCandleBarIntervalSeconds(
  candles: readonly Pick<Candle, "time">[],
  configuredInterval?: number,
  fallbackInterval = 3600,
): number {
  const window = closedBars(candles);
  const interval = observedIntervals.get(window);
  if (interval !== undefined) return interval;
  const deltas: number[] = [];
  const firstSample = Math.max(1, window.length - 65);
  for (let index = firstSample; index < window.length; index++) {
    const delta = window[index].time - window[index - 1].time;
    if (Number.isFinite(delta) && delta > 0) deltas.push(delta);
  }
  deltas.sort((left, right) => left - right);
  if (deltas.length >= 3) {
    const median = deltas[Math.floor(deltas.length / 2)];
    observedIntervals.set(window, median);
    return median;
  }
  if (Number.isFinite(configuredInterval) && Number(configuredInterval) > 0) {
    return Number(configuredInterval);
  }
  if (deltas.length > 0) return deltas[Math.floor(deltas.length / 2)];
  return Number.isFinite(fallbackInterval) && fallbackInterval > 0
    ? fallbackInterval
    : 3600;
}

/**
 * Project a time that Lightweight Charts does not currently know (normally
 * future whitespace). Pixel spacing comes from the time scale's logical bars,
 * while elapsed bars come from the active timeframe. Wall-clock gaps between
 * adjacent candles must not compress or expand a nominal N-bar drawing.
 */
export function extrapolateTimeCoordinate({
  time,
  anchorTime,
  anchorX,
  referenceTime,
  referenceX,
  indexSpan,
  barIntervalSeconds,
}: TimeCoordinateExtrapolation): number | null {
  if (
    !Number.isFinite(time) ||
    !Number.isFinite(anchorTime) ||
    !Number.isFinite(anchorX) ||
    !Number.isFinite(referenceTime) ||
    !Number.isFinite(referenceX) ||
    !Number.isFinite(indexSpan) ||
    indexSpan <= 0
  ) {
    return null;
  }

  const observedInterval = Math.abs(anchorTime - referenceTime) / indexSpan;
  const secondsPerBar =
    Number.isFinite(barIntervalSeconds) && Number(barIntervalSeconds) > 0
      ? Number(barIntervalSeconds)
      : observedInterval;
  const pixelsPerBar = (anchorX - referenceX) / indexSpan;
  if (
    !Number.isFinite(secondsPerBar) ||
    secondsPerBar <= 0 ||
    !Number.isFinite(pixelsPerBar) ||
    Math.abs(pixelsPerBar) < Number.EPSILON
  ) {
    return null;
  }

  const projected = anchorX + ((time - anchorTime) / secondsPerBar) * pixelsPerBar;
  return Number.isFinite(projected) ? projected : null;
}

/**
 * Project drawing timestamps through the chart's logical bar spacing.
 *
 * Lightweight Charts returns null for future whitespace and can map session
 * gaps by wall-clock duration. Drawings instead own bar-relative geometry, so
 * active and read-only multi-chart layers share this exact projection.
 */
export function drawingTimeToCoordinate(
  chart: IChartApi,
  candles: readonly Candle[],
  configuredInterval: number | undefined,
  time: number,
): number | null {
  const timeScale = chart.timeScale();
  const rawX = timeScale.timeToCoordinate(time as UTCTimestamp);
  const firstTime = candles[0]?.time;
  const lastTime = candles[candles.length - 1]?.time;
  if (
    rawX != null &&
    firstTime != null &&
    lastTime != null &&
    time >= firstTime &&
    time <= lastTime
  ) {
    return rawX;
  }
  if (candles.length < 2) return rawX;

  const floorIndex = candleIndexAtOrBefore(candles, time);
  const interval = resolveCandleBarIntervalSeconds(
    candles,
    configuredInterval,
    60,
  );
  let anchorIndex = Math.min(
    candles.length - 1,
    Math.max(0, floorIndex ?? candles.length - 1),
  );
  let anchorX: number | null = null;
  for (; anchorIndex >= 0; anchorIndex--) {
    anchorX = timeScale.timeToCoordinate(
      candles[anchorIndex].time as UTCTimestamp,
    );
    if (anchorX != null) break;
  }
  if (anchorX == null) {
    for (
      anchorIndex = Math.min(candles.length - 1, (floorIndex ?? 0) + 1);
      anchorIndex < candles.length;
      anchorIndex++
    ) {
      anchorX = timeScale.timeToCoordinate(
        candles[anchorIndex].time as UTCTimestamp,
      );
      if (anchorX != null) break;
    }
  }
  if (anchorX == null) return null;

  let referenceX: number | null = null;
  let referenceIndex = anchorIndex - 1;
  for (; referenceIndex >= 0; referenceIndex--) {
    referenceX = timeScale.timeToCoordinate(
      candles[referenceIndex].time as UTCTimestamp,
    );
    if (referenceX != null) break;
  }
  if (referenceX == null) {
    for (
      referenceIndex = anchorIndex + 1;
      referenceIndex < candles.length;
      referenceIndex++
    ) {
      referenceX = timeScale.timeToCoordinate(
        candles[referenceIndex].time as UTCTimestamp,
      );
      if (referenceX != null) break;
    }
  }
  if (referenceX == null) {
    const barSpacing = timeScale.options().barSpacing;
    return extrapolateTimeCoordinate({
      time,
      anchorTime: candles[anchorIndex].time,
      anchorX,
      referenceTime: candles[anchorIndex].time - interval,
      referenceX: anchorX - barSpacing,
      indexSpan: 1,
      barIntervalSeconds: interval,
    }) ?? anchorX;
  }

  if (referenceIndex > anchorIndex) {
    [anchorIndex, referenceIndex] = [referenceIndex, anchorIndex];
    [anchorX, referenceX] = [referenceX, anchorX];
  }
  const indexSpan = anchorIndex - referenceIndex;
  const observedInterval =
    (candles[anchorIndex].time - candles[referenceIndex].time) / indexSpan || 1;
  return extrapolateTimeCoordinate({
    time,
    anchorTime: candles[anchorIndex].time,
    anchorX,
    referenceTime: candles[referenceIndex].time,
    referenceX,
    indexSpan,
    barIntervalSeconds:
      Number.isFinite(interval) && interval > 0 ? interval : observedInterval,
  });
}

export function updateDrawingPoint(
  points: readonly Point[],
  index: number,
  patch: Partial<Point>,
): Point[] {
  if (index < 0 || index >= points.length) return points.map((point) => ({ ...point }));
  const next = points.map((point) => ({ ...point }));
  const time = patch.time ?? next[index].time;
  const price = patch.price ?? next[index].price;
  if (!Number.isFinite(time) || !Number.isFinite(price)) return next;
  next[index] = { time, price };
  return next;
}

export function nearestCandleIndex(
  candles: readonly Pick<Candle, "time">[],
  time: number,
): number | null {
  if (candles.length === 0 || !Number.isFinite(time)) return null;
  let low = 0;
  let high = candles.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (candles[middle].time < time) low = middle + 1;
    else high = middle;
  }
  const right = Math.min(low, candles.length - 1);
  const left = Math.max(0, low - 1);
  return Math.abs(candles[left].time - time) <= Math.abs(candles[right].time - time)
    ? left
    : right;
}

/** Index of the candle at/before a timestamp, clamped to the first candle. */
export function candleIndexAtOrBefore(
  candles: readonly Pick<Candle, "time">[],
  time: number,
): number | null {
  if (candles.length === 0 || !Number.isFinite(time)) return null;
  let low = 0;
  let high = candles.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (candles[middle].time <= time) low = middle + 1;
    else high = middle;
  }
  return Math.max(0, low - 1);
}

/**
 * Timestamp between two candles for freehand strokes (Brush/Highlighter).
 *
 * `barTime` is the candle the pointer snapped to and `offset` the pointer's
 * distance from that candle in bars, (pointerX - barX) / barSpacing, about
 * -0.5..0.5 (LWC's coordinateToLogical is a whole index, unusable). The result
 * is expressed from the candle at/before the pointer, `fraction` bar intervals
 * later, which is exactly what `drawingTimeToCoordinate` projects back to
 * (anchor candle X + fraction * bar spacing). TradingView strokes follow the
 * pointer instead of stepping from bar to bar; snapping every sample to a bar
 * time drew a staircase whenever bars were wider than a few pixels.
 */
export function freehandTimeBetweenBars(
  candles: readonly Pick<Candle, "time">[],
  barTime: number,
  offset: number,
  barIntervalSeconds: number,
): number {
  if (!Number.isFinite(offset) || !(barIntervalSeconds > 0)) return barTime;
  const index = candleIndexAtOrBefore(candles, barTime);
  if (index == null || candles[index].time !== barTime) return barTime;
  let baseIndex = index;
  let fraction = offset;
  if (fraction < 0 && index > 0) {
    baseIndex = index - 1;
    fraction += 1;
  }
  const base = candles[baseIndex].time;
  const next = candles[baseIndex + 1]?.time;
  let time = Math.round(base + fraction * barIntervalSeconds);
  // Never cross into the next candle (irregular slices narrower than the interval).
  if (next != null && time >= next) time = next - 1;
  return time;
}

export function timeAtCandleIndex(
  candles: readonly Pick<Candle, "time">[],
  index: number,
): number | null {
  if (candles.length === 0 || !Number.isFinite(index)) return null;
  const safe = Math.max(0, Math.min(candles.length - 1, Math.round(index)));
  return candles[safe].time;
}

export function toLocalDateTimeInput(
  unixSeconds: number,
  timeZone?: string,
): string {
  if (!Number.isFinite(unixSeconds)) return "";
  const timeMs = unixSeconds * 1000;
  return `${formatDateInput(timeMs, timeZone)}T${formatTimeInput(timeMs, timeZone)}`;
}

export function fromLocalDateTimeInput(
  value: string,
  timeZone?: string,
): number | null {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2})?$/.exec(value);
  if (!match) return null;
  return parseLocalDateTime(match[1], match[2], timeZone);
}
