import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing } from "../../src/types/drawing";
import {
  shapeBackground,
  shapeBackgroundPatch,
} from "../../src/components/chart/drawing/tools/plugins/shared";

const rectangle: Drawing = {
  id: "rect",
  tool: "rectangle",
  color: "#ffa726",
  fillColor: "#ffa726",
  opacity: 0.75,
  lineWidth: 2,
  points: [{ time: 10, price: 100 }, { time: 20, price: 120 }],
};

test("Background off keeps the colour and opacity, like TradingView's fillBackground", () => {
  const off = { ...rectangle, ...shapeBackgroundPatch(rectangle, false) };
  assert.deepEqual(shapeBackgroundPatch(rectangle, false), { channelBackground: false });
  assert.equal(shapeBackground(off), null);
  assert.equal(off.fillColor, "#ffa726");
  assert.equal(off.opacity, 0.75);

  const on = { ...off, ...shapeBackgroundPatch(off, true) };
  assert.equal(shapeBackground(on), "#ffa726");
});

test("Background on restores a default colour when an old payload has none", () => {
  const cleared: Drawing = { ...rectangle, fillColor: undefined };
  assert.equal(shapeBackground(cleared), null);
  assert.deepEqual(shapeBackgroundPatch(cleared, true), { channelBackground: true, fillColor: "#9c27b0" });
  // Callout and table always painted a body: their fallback counts as Background on.
  const callout: Drawing = { ...rectangle, tool: "callout", fillColor: undefined };
  assert.equal(shapeBackground(callout), "#2a2e39");
  assert.equal(shapeBackground({ ...callout, channelBackground: false }), null);
});
