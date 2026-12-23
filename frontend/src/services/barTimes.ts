import type { Candle } from "@/types";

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

/** Seconds of a bar. A weekend is longer than a bar: the shortest of the last steps up to `bar` is one. */
function barSeconds(candles: readonly Candle[], bar: number): number {
  let step = Infinity;
  for (let index = Math.max(1, bar - 9); index <= bar; index += 1) {
    step = Math.min(step, candles[index].time - candles[index - 1].time);
  }
  return Number.isFinite(step) && step > 0 ? step : 0;
}

/** Bars from the bar with the index `bar` to `time`: over the chart's bars before it, in steps of a bar after it. */
export function barsFrom(candles: readonly Candle[], bar: number, time: number): number {
  const after = time - candles[bar].time;
  if (after <= 0) return barIndexAt(candles, time) - bar;
  const step = barSeconds(candles, bar);
  return step > 0 ? Math.round(after / step) : 0;
}

/** Open time of a bar by its index, which can be after the last one. */
export function timeAtBar(candles: readonly Candle[], bar: number): number {
  const last = candles.length - 1;
  return bar <= last ? candles[bar].time : candles[last].time + (bar - last) * barSeconds(candles, last);
}
