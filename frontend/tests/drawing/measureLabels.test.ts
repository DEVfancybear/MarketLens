import assert from "node:assert/strict";
import { test } from "node:test";
import type { Drawing } from "../../src/types/drawing";
import {
  formatRangeDuration,
  formatVolume,
  rangeStatLines,
} from "../../src/components/chart/drawing/tools/plugins/measureLabels";

// Values measured on tradingview.com (XAUUSD 1h, tick 0.001, 2026-12-03):
// Price range "97.631 (2.74%) 9,763.1", Date range "45 bars, 1d 23h" + "Vol 1.71 M".
const HOUR = 3_600;
const candles = Array.from({ length: 60 }, (_, index) => ({
  time: index * HOUR,
  open: 100,
  high: 101,
  low: 99,
  close: 100,
  volume: 38_000,
}));
const projector = {
  toX: (value: number) => value,
  toY: (value: number) => value,
  width: 800,
  height: 600,
  barIntervalSeconds: HOUR,
  market: { symbol: "XAUUSD", candles, tickSize: 0.001, pricePrecision: 3 },
};

function range(points: Drawing["points"]): Drawing {
  return { id: "r", tool: "datePriceRange", color: "#2962ff", lineWidth: 2, points };
}

test("price stats follow TradingView's format and sign", () => {
  const up = range([{ time: 0, price: 3_563.736 }, { time: 45 * HOUR, price: 3_661.367 }]);
  assert.deepEqual(rangeStatLines(up, ["priceRange", "percentChange", "pips"], projector), [
    "97.631 (2.74%) 9,763.1",
  ]);
  const down = range([{ time: 0, price: 3_661.367 }, { time: 45 * HOUR, price: 3_563.736 }]);
  assert.equal(
    rangeStatLines(down, ["priceRange", "percentChange", "pips"], projector)[0],
    "−97.631 (−2.67%) −9,763.1",
  );
});

test("date stats count bars, show the duration and sum the bars' volume", () => {
  const drawing = range([{ time: 0, price: 1 }, { time: 45 * HOUR, price: 2 }]);
  assert.deepEqual(rangeStatLines(drawing, ["barsRange", "dateTimeRange", "volume"], projector), [
    "45 bars, 1d 21h",
    // 46 bars (both ends included) x 38 000.
    "Vol 1.75 M",
  ]);
  const backwards = range([{ time: 45 * HOUR, price: 1 }, { time: 0, price: 2 }]);
  assert.equal(rangeStatLines(backwards, ["barsRange", "dateTimeRange"], projector)[0], "-45 bars, -1d 21h");
});

test("disabled stats are left out and volume needs volume data", () => {
  const drawing = range([{ time: 0, price: 1 }, { time: 2 * HOUR, price: 2 }]);
  assert.deepEqual(rangeStatLines(drawing, [], projector), []);
  const noVolume = { ...projector, market: { ...projector.market, candles: candles.map(({ volume: _volume, ...bar }) => bar) } };
  assert.deepEqual(rangeStatLines(drawing, ["volume"], noVolume), []);
});

test("duration and volume helpers", () => {
  assert.equal(formatRangeDuration(47 * HOUR), "1d 23h");
  assert.equal(formatRangeDuration(48 * HOUR), "2d");
  assert.equal(formatRangeDuration(90 * 60), "1h 30m");
  assert.equal(formatRangeDuration(0), "0m");
  assert.equal(formatVolume(1_710_000), "1.71 M");
  assert.equal(formatVolume(950_250), "950.25 K");
  assert.equal(formatVolume(512), "512");
});
