import type { Candle } from "@/types";

/**
 * Warm-up history (bars strictly older than the chart's first candle) merged
 * in front of the chart candles.
 *
 * The result is memoized per (history array, chart array): every indicator of
 * one chart update then gets the same array, which is what the runtime batcher
 * groups by. A fresh array per indicator sent each indicator of a short chart
 * (fewer bars than the warm-up target, e.g. production 1m with ~900 bars) as
 * its own /compute request instead of one /compute-batch.
 */
const mergedByHistory = new WeakMap<
  readonly Candle[],
  WeakMap<readonly Candle[], readonly Candle[]>
>();

export function mergeWarmupCandles(
  history: readonly Candle[],
  chartCandles: readonly Candle[],
): readonly Candle[] {
  let byChart = mergedByHistory.get(history);
  if (!byChart) {
    byChart = new WeakMap();
    mergedByHistory.set(history, byChart);
  }
  const cached = byChart.get(chartCandles);
  if (cached) return cached;
  // History context is warm-up only: anything overlapping or newer belongs to
  // the chart's own series (which may be Replay, a fixture or a lagging feed).
  const firstChartTime = chartCandles[0]?.time;
  const byTime = new Map<number, Candle>();
  for (const candle of history) {
    if (firstChartTime == null || candle.time < firstChartTime) byTime.set(candle.time, candle);
  }
  for (const candle of chartCandles) byTime.set(candle.time, candle);
  const merged = [...byTime.values()].sort((a, b) => a.time - b.time);
  byChart.set(chartCandles, merged);
  return merged;
}
