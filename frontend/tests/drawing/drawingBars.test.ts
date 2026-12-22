import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing, DrawingDataBar } from "../../src/types/drawing";
import {
  bindDrawingMarket,
  drawingBarRange,
  drawingBars,
  lastDrawingBars,
  readsBarValuesAt,
} from "../../src/components/chart/drawing/data/drawingBars";
import "../../src/components/chart/drawing/tools/adapters";

const bar = (time: number, close = time): DrawingDataBar =>
  ({ time, open: close, high: close + 1, low: close - 1, close, volume: 1 });
const drawing = (tool: Drawing["tool"], times: number[], extra: Partial<Drawing> = {}): Drawing => ({
  id: tool, tool, color: "#fff", lineWidth: 1, points: times.map((time) => ({ time, price: 0 })), ...extra,
});
const snapshot = (...times: number[]) => ({ version: 1 as const, symbol: "X", capturedAt: 0, samples: times.map((time) => bar(time, 0)) });
const chart = (...times: number[]) => {
  const toX = (time: number) => time;
  const show = (bars: DrawingDataBar[]) => bindDrawingMarket([toX], { candles: bars, barIntervalSeconds: 10 });
  show(times.map((time) => bar(time)));
  return { toX, show };
};
const times = (bars: readonly DrawingDataBar[]) => bars.map(({ time }) => time);

test("a data tool follows the chart's bars, not the ones it was placed on", () => {
  const { toX, show } = chart(10, 20, 30, 40);
  const vwap = drawing("anchoredVWAP", [20], { dataSnapshot: snapshot(20, 30) });
  const range = drawing("fixedVolumeProfile", [30, 10]);
  assert.deepEqual(times(drawingBars(vwap, toX)), [20, 30, 40]);
  assert.deepEqual(times(drawingBars(range, toX)), [10, 20, 30]);
  assert.deepEqual(times(drawingBars({ ...range, study: { extendRight: true } }, toX)), [10, 20, 30, 40]);

  const before = drawingBars(range, toX);
  show([10, 20, 30, 40, 50].map((time) => bar(time)));
  assert.equal(drawingBars(range, toX), before, "a new bar outside the range computes nothing again");
  assert.deepEqual(times(drawingBars(vwap, toX)), [20, 30, 40, 50]);
  assert.deepEqual(times(lastDrawingBars(vwap)), [20, 30, 40, 50], "alerts read the same bars");
});

test("the anchor's bar is the one its time lies in", () => {
  const candles = [{ time: 0 }, { time: 60 }, { time: 120 }];
  assert.deepEqual(drawingBarRange(drawing("anchoredVWAP", [75]), candles, 60), { from: 1, to: 3 });
  assert.deepEqual(drawingBarRange(drawing("anchoredVWAP", [60]), candles, 60), { from: 1, to: 3 });
  // A gap (weekend) between bars belongs to none of them.
  assert.deepEqual(drawingBarRange(drawing("anchoredVWAP", [500]), [{ time: 0 }, { time: 900 }], 60), { from: 1, to: 2 });
});

test("bars captured with the drawing fill in until the chart has loaded back to it", () => {
  const { toX, show } = chart(30, 40);
  const vwap = drawing("anchoredVWAP", [10], { dataSnapshot: snapshot(10, 20, 30) });
  const range = drawing("regressionTrend", [10, 30], { dataSnapshot: snapshot(10, 20, 30) });
  assert.deepEqual(drawingBars(vwap, toX).map(({ time, close }) => [time, close]), [[10, 0], [20, 0], [30, 30], [40, 40]]);
  assert.deepEqual(times(drawingBars(range, toX)), [10, 20, 30]);
  show([10, 20, 30, 40].map((time) => bar(time)));
  assert.deepEqual(drawingBars(range, toX).map(({ close }) => close), [10, 20, 30]);
  assert.deepEqual(times(drawingBars(range, (time) => time)), [10, 20, 30], "no chart: the captured bars");
});

test("a live price repaints only for tools that reach the last bar", () => {
  assert.equal(readsBarValuesAt(drawing("anchoredVWAP", [10]), 500), true);
  assert.equal(readsBarValuesAt(drawing("fixedVolumeProfile", [10, 100]), 500), false);
  assert.equal(readsBarValuesAt(drawing("fixedVolumeProfile", [10, 500]), 500), true);
  assert.equal(readsBarValuesAt(drawing("fixedVolumeProfile", [10, 100], { study: { extendRight: true } }), 500), true);
  assert.equal(readsBarValuesAt(drawing("long", [10, 100]), 500), true);
  assert.equal(readsBarValuesAt(drawing("trendline", [10, 500]), 500), false);
});
