import assert from "node:assert/strict";
import { test } from "node:test";

import type { Candle } from "../../src/types";
import { mergeWarmupCandles } from "../../src/services/indicatorWarmupCandles";

const bar = (time: number, close: number): Candle => ({
  time,
  open: close,
  high: close,
  low: close,
  close,
  volume: 1,
});

test("every indicator of one update gets the same merged array (so the batcher groups them)", () => {
  // Production 2026-12-07: a 1m chart with fewer bars than the warm-up target sent
  // SMA, EMA and MACD as three /compute requests, never one /compute-batch.
  const history = [bar(60, 1), bar(120, 2), bar(180, 3)];
  const chart = [bar(180, 30), bar(240, 4)];
  const first = mergeWarmupCandles(history, chart);
  assert.equal(mergeWarmupCandles(history, chart), first);
  assert.notEqual(mergeWarmupCandles(history, [...chart]), first, "a new chart snapshot is a new array");
});

test("warm-up bars only fill in before the chart's first candle; chart bars win", () => {
  const merged = mergeWarmupCandles(
    [bar(60, 1), bar(120, 2), bar(180, 3), bar(240, 99)],
    [bar(180, 30), bar(240, 4)],
  );
  assert.deepEqual(merged.map((candle) => [candle.time, candle.close]), [
    [60, 1],
    [120, 2],
    [180, 30],
    [240, 4],
  ]);
  assert.deepEqual(mergeWarmupCandles([bar(60, 1)], []).map((candle) => candle.time), [60]);
});
