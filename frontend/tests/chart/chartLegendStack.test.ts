import assert from "node:assert/strict";
import { test } from "node:test";

import { LEGEND_STACK_GAP, legendStackOffset } from "../../src/components/chart/chartLegendStack";

test("a one-line symbol legend keeps the indicator legend at 32px", () => {
  // Symbol legend: top 6px, one 20px line -> bottom 26px (+ the 6px gap).
  assert.equal(legendStackOffset(42 + 26, 42), 32);
});

test("a wrapped symbol legend pushes the indicator legend below it", () => {
  // Narrow multi-chart cell: symbol line + OHLC line wrap to 48px.
  assert.equal(legendStackOffset(42 + 48, 42), 48 + LEGEND_STACK_GAP);
});

test("the offset never goes above the chart frame", () => {
  assert.equal(legendStackOffset(10, 42), 0);
});
