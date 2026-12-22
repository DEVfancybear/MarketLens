import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing } from "../../src/types/drawing";
import {
  drawingHoverCursor,
  resizeCursorForDirection,
} from "../../src/components/chart/drawing/interaction/drawingCursor";

const identity = (value: number) => value;

function drawing(tool: Drawing["tool"], points: Array<[number, number]>): Drawing {
  return { id: tool, tool, color: "#2962ff", lineWidth: 2, points: points.map(([time, price]) => ({ time, price })) };
}

// Measured on tradingview.com and the charting library, 2026-12-03.
test("point anchors show the default arrow, bodies the pointer", () => {
  const line = drawing("trendline", [[100, 100], [300, 200]]);
  assert.equal(drawingHoverCursor({ drawing: line, target: "p0" }), "default");
  assert.equal(drawingHoverCursor({ drawing: line, target: "body" }), "pointer");
  const curve = drawing("curve", [[100, 100], [200, 160], [300, 100]]);
  assert.equal(drawingHoverCursor({ drawing: curve, target: "p1" }, identity, identity), "default");
  assert.equal(drawingHoverCursor(null), null);
});

test("box handles and minor-axis anchors show resize arrows", () => {
  const rectangle = drawing("rectangle", [[100, 100], [300, 200]]);
  assert.equal(drawingHoverCursor({ drawing: rectangle, target: "p0" }), "nwse-resize");
  assert.equal(drawingHoverCursor({ drawing: rectangle, target: "p3" }), "ew-resize");
  const ellipse = drawing("ellipse", [[100, 100], [300, 100], [200, 150]]);
  assert.equal(drawingHoverCursor({ drawing: ellipse, target: "p0" }, identity, identity), "default");
  assert.equal(drawingHoverCursor({ drawing: ellipse, target: "p3" }, identity, identity), "ns-resize");
  // Arc peak: resize across the chord, e.g. nwse for a chord rising to the right.
  const flat = drawing("arc", [[400, 400], [600, 400], [500, 300]]);
  assert.equal(drawingHoverCursor({ drawing: flat, target: "p2" }, identity, identity), "ns-resize");
  const tilted = drawing("arc", [[400, 450], [600, 300], [560, 460]]);
  assert.equal(drawingHoverCursor({ drawing: tilted, target: "p2" }, identity, identity), "nwse-resize");
  assert.equal(drawingHoverCursor({ drawing: tilted, target: "p0" }, identity, identity), "default");
});

test("resize directions are binned to the four CSS arrows", () => {
  assert.equal(resizeCursorForDirection(1, 0), "ew-resize");
  assert.equal(resizeCursorForDirection(-1, 0.2), "ew-resize");
  assert.equal(resizeCursorForDirection(0, -1), "ns-resize");
  assert.equal(resizeCursorForDirection(1, 1), "nwse-resize");
  assert.equal(resizeCursorForDirection(1, -1), "nesw-resize");
});
