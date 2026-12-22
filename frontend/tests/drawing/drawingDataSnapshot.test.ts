import assert from "node:assert/strict";
import { test } from "node:test";
import type { Drawing } from "../../src/types/drawing";
import {
  MAX_DRAWING_DATA_SAMPLES,
  buildDrawingDataSnapshot,
  movedDataSnapshot,
} from "../../src/components/chart/drawing/data/drawingDataSnapshot";
import "../../src/components/chart/drawing/tools/adapters";

const candle = (time: number) => ({ time, open: time, high: time + 2, low: time - 2, close: time + 1, volume: time });
const at = (tool: Drawing["tool"], ...times: number[]) => ({ tool, points: times.map((time) => ({ time, price: 1 })) });

test("a range snapshot selects an inclusive immutable candle range", () => {
  const candles = [candle(10), candle(20), candle(30), candle(40)];
  const result = buildDrawingDataSnapshot(at("regressionTrend", 35, 15), candles, " EURUSD ", 123);
  assert.deepEqual(result?.samples.map((sample) => sample.time), [20, 30]);
  assert.equal(result?.symbol, "EURUSD");
  assert.equal(result?.capturedAt, 123);
  candles[1].close = 999;
  assert.notEqual(result?.samples[0].close, 999);
});

test("a snapshot from one anchor on is capped at the newest 1000 bars", () => {
  const candles = Array.from({ length: MAX_DRAWING_DATA_SAMPLES + 25 }, (_, index) => candle(index));
  const result = buildDrawingDataSnapshot(at("anchoredVWAP", 0), candles, "BTCUSD");
  assert.equal(result?.samples.length, MAX_DRAWING_DATA_SAMPLES);
  assert.equal(result?.samples[0].time, 25);
  assert.equal(result?.samples.at(-1)?.time, 1024);
});

test("there is no snapshot without points, bars or for tools that need none", () => {
  assert.equal(buildDrawingDataSnapshot(at("anchoredVWAP"), [candle(1)], "X"), undefined);
  assert.equal(buildDrawingDataSnapshot(at("anchoredVWAP", 1), [], "X"), undefined);
  assert.equal(buildDrawingDataSnapshot(at("fixedVolumeProfile", 100, 200), [candle(1)], "X"), undefined);
  assert.equal(buildDrawingDataSnapshot(at("trendline", 1, 2), [candle(1)], "X"), undefined);
});

test("moving a tool computed from the bars captures the ones now under it", () => {
  const candles = [10, 20, 30, 40, 50].map(candle);
  const moved = (tool: Drawing["tool"], ...times: number[]) => {
    const drawing = { id: "d", color: "#fff", lineWidth: 1, ...at(tool, 10, 20) } as Drawing;
    return movedDataSnapshot(drawing, at(tool, ...times).points, candles, "X")?.dataSnapshot?.samples.map(({ time }) => time);
  };
  assert.deepEqual(moved("regressionTrend", 30, 40), [30, 40]);
  assert.deepEqual(moved("fixedVolumeProfile", 40, 20), [20, 30, 40]);
  assert.deepEqual(moved("anchoredVWAP", 40), [40, 50]);
  // Copied bars stay the ones first chosen.
  assert.equal(moved("barsPattern", 30, 40), undefined);
  // The chart has not loaded these: the drawing keeps the bars it has.
  assert.equal(moved("regressionTrend", 5, 20), undefined);
});
