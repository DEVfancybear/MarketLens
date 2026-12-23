import type { Time } from "lightweight-charts";
import type { Candle } from "@/types/market";
import { barIndexAt, barsFrom, timeAtBar } from "../../services/barTimes";

/** A bar that is drawn. `ahead` counts the bars from there to a point after the last one drawn. */
export interface BarPlace {
  time: Time;
  ahead: number;
}

/** How many of the bars are drawn. `cutoff`: in Replay, the bar up to which the chart is drawn. */
export function drawnBars(candles: readonly Candle[], cutoff: number | undefined): number {
  if (candles.length === 0 || cutoff == null) return candles.length;
  return cutoff < candles[0].time ? 0 : barIndexAt(candles, cutoff) + 1;
}

/** The place of a time while the first `drawn` bars are drawn. Null before the first bar. */
export function barPlace(candles: readonly Candle[], time: number, drawn = candles.length): BarPlace | null {
  if (drawn === 0 || time < candles[0].time) return null;
  const last = candles.length - 1;
  const after = time > candles[last].time;
  const bar = after ? last : barIndexAt(candles, time);
  const from = Math.min(bar, drawn - 1);
  return { time: candles[from].time as Time, ahead: bar - from + (after ? barsFrom(candles, last, time) : 0) };
}

/**
 * `time` moved from the script's last bar `movesWith` to the last one drawn (`withLastBarDrawings`).
 * Null before the first bar.
 */
export function movedTime(candles: readonly Candle[], time: number, movesWith: number, drawn: number): number | null {
  const bar = drawn - 1 + barsFrom(candles, barIndexAt(candles, movesWith), time);
  return bar < 0 ? null : timeAtBar(candles, bar);
}
