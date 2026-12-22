import type { Candle, Timeframe } from "@/types";
import { TF_SECONDS } from "../types";

/** Bars an indicator runs on at least, when the chart holds more: what TradingView gives a script. */
const MIN_BARS = 5_000;

// What the backend computes on. An older one does not say and stops at 5000.
let maxBars = MIN_BARS;

export function setIndicatorCandleLimit(limit: number | undefined): void {
  maxBars = Math.max(limit ?? 0, MIN_BARS);
}

export function indicatorCandleLimit(): number {
  return maxBars;
}

const windows = new WeakMap<readonly Candle[], { limit: number; bars: readonly Candle[] }>();

/**
 * The bars of a chart that its indicators run on: all of them up to the
 * backend's limit, else the newest from a step of a fixed time grid on. The
 * window must not slide with every new bar: `bar_index` counts from its first
 * one, so the marks of a script like `bar_index % 20 == 0` would move along.
 *
 * Candle arrays are immutable snapshots, so the same array is returned (and
 * its window cached) instead of copied per indicator: the request body caches
 * its candle JSON by array identity.
 */
export function indicatorCandleWindow(
  candles: readonly Candle[],
  timeframe: Timeframe | undefined,
): readonly Candle[] {
  if (candles.length <= maxBars) return candles;
  const cached = windows.get(candles);
  if (cached?.limit === maxBars) return cached.bars;
  const oldest = candles.length - maxBars;
  const step = (maxBars - MIN_BARS) * (timeframe ? TF_SECONDS[timeframe] : 0);
  let start = oldest;
  if (step > 0) {
    for (let index = candles.length - MIN_BARS; index > oldest; index -= 1) {
      if (Math.floor(candles[index].time / step) === Math.floor(candles[index - 1].time / step)) continue;
      start = index;
      break;
    }
  }
  const bars = candles.slice(start);
  windows.set(candles, { limit: maxBars, bars });
  return bars;
}
