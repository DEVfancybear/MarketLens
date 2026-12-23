import type { Time } from "lightweight-charts";
import type { Candle } from "@/types/market";

/** A bar that is drawn. `ahead` counts the bars from there to a point after the last one drawn. */
export interface BarPlace {
  time: Time;
  ahead: number;
}

/** Bars from `last` to `time`, in steps of the chart's bars. */
function barsAhead(candles: readonly Candle[], time: number): number {
  const last = candles[candles.length - 1].time;
  let step = Infinity;
  // A weekend is longer than a bar: the shortest of the last steps is one.
  for (let index = Math.max(1, candles.length - 10); index < candles.length; index += 1) {
    step = Math.min(step, candles[index].time - candles[index - 1].time);
  }
  return Number.isFinite(step) && step > 0 ? Math.round((time - last) / step) : 0;
}

/** Index of the bar that a time belongs to, which is the bar before it when it is between two. */
export function barIndexAt(candles: readonly Candle[], time: number): number {
  let low = 0;
  let high = candles.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (candles[middle].time <= time) low = middle;
    else high = middle - 1;
  }
  return low;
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
  return { time: candles[from].time as Time, ahead: bar - from + (after ? barsAhead(candles, time) : 0) };
}
