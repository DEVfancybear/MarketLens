import type { Time } from "lightweight-charts";
import type { Candle } from "@/types/market";

/** A bar of the chart. `ahead` counts the bars from there to a point after the last one. */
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

/** Null before the first bar. */
export function barPlace(candles: readonly Candle[], time: number): BarPlace | null {
  if (candles.length === 0 || time < candles[0].time) return null;
  const last = candles[candles.length - 1].time;
  const bar = time < last ? barIndexAt(candles, time) : candles.length - 1;
  return { time: candles[bar].time as Time, ahead: time > last ? barsAhead(candles, time) : 0 };
}
