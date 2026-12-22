import type { Candle, IndicatorResult, Point } from "../../../../types";
import { indicatorHasValues } from "../../../../services/indicatorSeriesProjection";
import type { DrawingMagnetMode } from "../settings/drawingToolPreferences";

/** Reach of the weak magnet, straight up or down (TradingView 2026-12-22: 50.0 px snaps, 50.2 px does not, at any zoom). */
export const WEAK_MAGNET_DISTANCE_PX = 50;

/** Values the price-pane indicators have on one bar. */
export type IndicatorValuesAt = (time: number) => readonly number[];

export interface MagnetSnapOptions {
  point: Point;
  candles: readonly Candle[];
  mode: DrawingMagnetMode;
  /** "Snap to indicators": their values on the bar join its OHLC. */
  indicatorValuesAt?: IndicatorValuesAt;
  toX: (time: number) => number | null;
  toY: (price: number) => number | null;
}

/** Index of the first item at or after `time`. */
function lowerBound(items: readonly { time: number }[], time: number): number {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (items[middle].time < time) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Reads the overlays' values on one bar; nothing past the replay cutoff. */
export function overlayValuesAt(
  overlays: readonly { result: IndicatorResult }[],
  time: number,
  cutoff?: number,
): number[] {
  if (cutoff != null && time > cutoff) return [];
  const values: number[] = [];
  for (const { result } of overlays) {
    for (const series of result.series) {
      if (!indicatorHasValues(series)) continue;
      const { data } = series;
      const point = data[lowerBound(data, time)];
      if (point?.time === time && Number.isFinite(point.value)) values.push(point.value);
    }
  }
  return values;
}

/** Resolve persisted mode plus TradingView's Ctrl/Cmd temporary inversion. */
export function effectiveMagnetMode(
  enabled: boolean,
  mode: DrawingMagnetMode,
  temporaryToggle: boolean,
): DrawingMagnetMode | null {
  return enabled !== temporaryToggle ? mode : null;
}

/** The bar a point stands on; none in the empty space beside the data. */
function barUnder({ point, candles, toX }: MagnetSnapOptions): Candle | null {
  const pointX = toX(point.time);
  if (pointX == null) return null;
  const next = lowerBound(candles, point.time);
  let index = -1;
  let distance = Infinity;
  for (const candidate of [next, next - 1]) {
    const x = candles[candidate] ? toX(candles[candidate].time) : null;
    if (x == null || Math.abs(x - pointX) >= distance) continue;
    index = candidate;
    distance = Math.abs(x - pointX);
  }
  if (index < 0) return null;
  const beside = candles[index + 1] ?? candles[index - 1];
  const x = toX(candles[index].time);
  const besideX = beside ? toX(beside.time) : null;
  const halfBar = x == null || besideX == null ? 0 : Math.abs(besideX - x) / 2;
  return distance <= halfBar ? candles[index] : null;
}

/**
 * TradingView's magnet: the point moves to the bar under the pointer and to the
 * nearest of its values (OHLC, then indicators), measured straight up or down.
 * The strong magnet always takes it, the weak one within its reach. Returns
 * the same point when nothing catches it.
 */
export function snapPointToMagnet(options: MagnetSnapOptions): Point {
  const { point, mode, indicatorValuesAt, toY } = options;
  const pointY = toY(point.price);
  const bar = barUnder(options);
  if (pointY == null || !bar) return point;
  let price: number | null = null;
  let distance = mode === "strong" ? Infinity : WEAK_MAGNET_DISTANCE_PX;
  for (const value of [bar.open, bar.high, bar.low, bar.close, ...(indicatorValuesAt?.(bar.time) ?? [])]) {
    const y = toY(value);
    if (y == null) continue;
    const candidate = Math.abs(y - pointY);
    if (price === null ? candidate > distance : candidate >= distance) continue;
    price = value;
    distance = candidate;
  }
  return price === null ? point : { ...point, time: bar.time, price };
}
