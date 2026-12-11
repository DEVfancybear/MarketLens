import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing } from "../../src/types";
import {
  DRAWING_INTERVAL_UNITS,
  drawingIntervalUnitRange,
  setDrawingIntervalUnitRange,
  intervalVisibilityForPreset,
  isDrawingVisibleAtTimeframe,
  matchesDrawingIntervalPreset,
  normalizeDrawingIntervalVisibility,
  toggleDrawingInterval,
} from "../../src/components/chart/drawing/visibility/drawingIntervalVisibility";

const drawing = (intervalVisibility?: Drawing["intervalVisibility"]): Drawing => ({
  id: "visibility",
  tool: "trendline",
  color: "#2962ff",
  lineWidth: 1.5,
  points: [{ time: 1, price: 2 }, { time: 3, price: 4 }],
  intervalVisibility,
});

test("historical drawings remain visible on every interval by default", () => {
  assert.equal(isDrawingVisibleAtTimeframe(drawing(), "1m"), true);
  assert.equal(isDrawingVisibleAtTimeframe(drawing(), "1M"), true);
  assert.equal(isDrawingVisibleAtTimeframe({ ...drawing(), visible: false }, "15m"), false);
});

test("quick presets resolve current, above, below, and all intervals", () => {
  assert.equal(intervalVisibilityForPreset("all", "15m"), undefined);
  assert.deepEqual(intervalVisibilityForPreset("current", "15m"), {
    timeframes: ["15m"],
  });
  assert.deepEqual(intervalVisibilityForPreset("current-and-above", "1H"), {
    timeframes: ["1H", "2H", "4H", "1D", "1W", "1M"],
  });
  assert.deepEqual(intervalVisibilityForPreset("current-and-below", "1H"), {
    timeframes: ["1m", "3m", "5m", "15m", "30m", "1H"],
  });
});

test("manual interval toggles support disjoint selections and collapse all to default", () => {
  let visibility = intervalVisibilityForPreset("current", "15m");
  visibility = toggleDrawingInterval(visibility, "1D");
  assert.deepEqual(visibility, { timeframes: ["15m", "1D"] });
  assert.equal(isDrawingVisibleAtTimeframe(drawing(visibility), "15m"), true);
  assert.equal(isDrawingVisibleAtTimeframe(drawing(visibility), "1H"), false);

  const allButOne = toggleDrawingInterval(undefined, "1m");
  assert.equal(toggleDrawingInterval(allButOne, "1m"), undefined);
});

test("boundary normalization orders, deduplicates, and drops unknown intervals", () => {
  const normalized = normalizeDrawingIntervalVisibility({
    timeframes: ["1D", "15m", "15m", "future"],
  });
  assert.deepEqual(normalized, { timeframes: ["15m", "1D"] });
  assert.equal(matchesDrawingIntervalPreset(normalized, "current", "15m"), false);
  assert.equal(matchesDrawingIntervalPreset({ timeframes: ["15m"] }, "current", "15m"), true);
});

test("TradingView unit rows round-trip through the timeframe list", () => {
  const minutes = DRAWING_INTERVAL_UNITS[0];
  const hours = DRAWING_INTERVAL_UNITS[1];
  // All intervals: every row enabled with its full range.
  assert.deepEqual(drawingIntervalUnitRange(undefined, minutes), { enabled: true, from: 1, to: 59 });

  // Minutes 5–30 keeps 5m/15m/30m and drops 1m/3m; other units untouched.
  const narrowed = setDrawingIntervalUnitRange(undefined, minutes, { enabled: true, from: 5, to: 30 });
  assert.deepEqual(narrowed?.timeframes, ["5m", "15m", "30m", "1H", "2H", "4H", "1D", "1W", "1M"]);
  assert.deepEqual(drawingIntervalUnitRange(narrowed, minutes), { enabled: true, from: 5, to: 30 });

  // Unchecking Hours removes every hourly interval.
  const noHours = setDrawingIntervalUnitRange(narrowed, hours, { enabled: false, from: 1, to: 24 });
  assert.equal(noHours?.timeframes.some((tf) => tf.endsWith("H")), false);
  assert.equal(drawingIntervalUnitRange(noHours, hours).enabled, false);

  // Restoring everything collapses back to "all intervals" (undefined).
  const restored = setDrawingIntervalUnitRange(
    setDrawingIntervalUnitRange(noHours, hours, { enabled: true, from: 1, to: 24 }),
    minutes,
    { enabled: true, from: 1, to: 59 },
  );
  assert.equal(restored, undefined);
});

test("typed Visibility bounds stay as typed, like tradingview.com", () => {
  const minutes = DRAWING_INTERVAL_UNITS[0];
  const hours = DRAWING_INTERVAL_UNITS[1];
  // 2-58 minutes: the chart has 3m/5m/15m/30m in it, the row still reads 2-58.
  const typed = setDrawingIntervalUnitRange(undefined, minutes, { enabled: true, from: 2, to: 58 });
  assert.deepEqual(typed?.timeframes.filter((tf) => tf.endsWith("m")), ["3m", "5m", "15m", "30m"]);
  assert.deepEqual(drawingIntervalUnitRange(typed, minutes), { enabled: true, from: 2, to: 58 });
  // 1-58 selects every minute interval the chart has, yet is not "all intervals".
  const almostAll = setDrawingIntervalUnitRange(undefined, minutes, { enabled: true, from: 1, to: 58 });
  assert.equal(almostAll?.timeframes.length, 11);
  assert.deepEqual(drawingIntervalUnitRange(almostAll, minutes), { enabled: true, from: 1, to: 58 });
  // Editing another row keeps this one; the stored rows survive the codec boundary.
  const both = setDrawingIntervalUnitRange(typed, hours, { enabled: true, from: 3, to: 24 });
  assert.deepEqual(drawingIntervalUnitRange(both, minutes), { enabled: true, from: 2, to: 58 });
  assert.deepEqual(normalizeDrawingIntervalVisibility(JSON.parse(JSON.stringify(both))), both);
  // A preset rewrites the list; a stale typed row falls back to the list.
  const stale = { ...intervalVisibilityForPreset("current", "15m")!, ranges: typed!.ranges };
  assert.deepEqual(drawingIntervalUnitRange(stale, minutes), { enabled: true, from: 15, to: 15 });
  // Back to the full range collapses to "all intervals".
  assert.equal(setDrawingIntervalUnitRange(typed, minutes, { enabled: true, from: 1, to: 59 }), undefined);
});
