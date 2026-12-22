import assert from "node:assert/strict";
import { test } from "node:test";

import type { Candle } from "../../src/types";
import {
  effectiveMagnetMode,
  overlayValuesAt,
  snapPointToMagnet,
  type IndicatorValuesAt,
} from "../../src/components/chart/drawing/interaction/OhlcMagnetSnap";

// Measured on TradingView (2026-12-22): bars 40px apart, 1 unit of price = 1px.
const candles: Candle[] = [
  { time: 100, open: 100, high: 150, low: 80, close: 120, volume: 1 },
  { time: 140, open: 200, high: 240, low: 180, close: 220, volume: 1 },
];
const toX = (time: number) => time;
const toY = (price: number) => 1000 - price;
const snap = (
  time: number,
  price: number,
  mode: "weak" | "strong" = "strong",
  indicatorValuesAt?: IndicatorValuesAt,
) => snapPointToMagnet({ point: { time, price }, candles, mode, indicatorValuesAt, toX, toY });

test("strong magnet takes the nearest value of the bar under the pointer, however far", () => {
  assert.deepEqual(snap(135, 234), { time: 140, price: 240 });
  assert.deepEqual(snap(119, 234), { time: 100, price: 150 });
  assert.deepEqual(snap(140, 900), { time: 140, price: 240 });
});

test("weak magnet reaches 50px straight up or down; the sideways distance does not count", () => {
  assert.deepEqual(snap(140, 290, "weak"), { time: 140, price: 240 });
  assert.deepEqual(snap(121, 290, "weak"), { time: 140, price: 240 });
  assert.deepEqual(snap(140, 290.2, "weak"), { time: 140, price: 290.2 });
});

test("the empty space beside the data has no bar to catch a point", () => {
  assert.deepEqual(snap(160, 234), { time: 140, price: 240 });
  assert.deepEqual(snap(161, 234), { time: 161, price: 234 });
  assert.deepEqual(snap(79, 100), { time: 79, price: 100 });
  const point = { time: 100, price: 1 };
  assert.equal(snapPointToMagnet({ point, candles: [], mode: "strong", toX, toY }), point);
});

test("a caught point keeps its pen pressure, a free one stays the same object", () => {
  const point = { time: 139, price: 234, pressure: 0.7 };
  assert.deepEqual(snapPointToMagnet({ point, candles, mode: "strong", toX, toY }), { time: 140, price: 240, pressure: 0.7 });
  const free = { time: 139, price: 400 };
  assert.equal(snapPointToMagnet({ point: free, candles, mode: "weak", toX, toY }), free);
});

test("Snap to indicators adds their values on that bar, with the same reach", () => {
  const valuesAt: IndicatorValuesAt = (time) => (time === 140 ? [235, 330] : [1]);
  assert.deepEqual(snap(135, 234, "strong", valuesAt), { time: 140, price: 235 });
  assert.deepEqual(snap(135, 239, "strong", valuesAt), { time: 140, price: 240 });
  assert.deepEqual(snap(135, 281, "weak", valuesAt), { time: 140, price: 240 });
  assert.deepEqual(snap(135, 300, "weak", valuesAt), { time: 140, price: 330 });
});

test("indicator values are read for one bar only and never past the replay cutoff", () => {
  let reads = 0;
  const overlays = [{
    result: { id: "plot", series: [{
      key: "line", color: "#fff", type: "line" as const,
      data: [{ time: 10, get value() { reads++; return 1; } }, { time: 20, value: 2 },
        { time: 30, value: Number.NaN }, { time: 40, value: 4 }],
    }, { key: "short", color: "#fff", type: "line" as const, data: [{ time: 20, value: 5 }] }] },
  }];
  assert.deepEqual(overlayValuesAt(overlays, 20), [2, 5]);
  assert.deepEqual(overlayValuesAt(overlays, 30), []);
  assert.deepEqual(overlayValuesAt(overlays, 25), []);
  assert.deepEqual(overlayValuesAt(overlays, 50), []);
  assert.deepEqual(overlayValuesAt(overlays, 40, 30), []);
  assert.equal(reads, 0);
});

test("Ctrl/Cmd temporary toggle inverts persisted magnet enablement", () => {
  assert.equal(effectiveMagnetMode(false, "strong", false), null);
  assert.equal(effectiveMagnetMode(false, "strong", true), "strong");
  assert.equal(effectiveMagnetMode(true, "weak", false), "weak");
  assert.equal(effectiveMagnetMode(true, "weak", true), null);
});
