import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing } from "../../src/types/drawing";
import {
  anchorDrawingPatch,
  screenAnchoredProjectors,
  settleScreenAnchorPatch,
  unanchorDrawingPatch,
} from "../../src/components/chart/drawing/coordinates/screenAnchor";
import { getDrawingToolManifestEntry } from "../../src/types/drawingToolManifest";

const size = { width: 800, height: 400 };
const text: Drawing = {
  id: "t",
  tool: "text",
  color: "#2962ff",
  lineWidth: 1,
  text: "Probe",
  points: [{ time: 1_000, price: 50 }],
};

/** A viewport: x = (time - offset) * scale, y = 400 - price * 4. */
function viewport(offset: number, scale: number) {
  return {
    toX: (time: number) => (time - offset) * scale,
    toY: (price: number) => 400 - price * 4,
    fromScreen: (x: number, y: number) => ({ time: x / scale + offset, price: (400 - y) / 4 }),
  };
}

// TradingView (charting library, 2026-12-03): an anchored Text keeps its
// screen position while the chart zooms; unanchoring moves the point there.
test("an anchored drawing keeps its screen position when the chart scrolls and zooms", () => {
  assert.equal(getDrawingToolManifestEntry("text").screenAnchorable, true);
  const before = viewport(0, 0.5);
  const patch = anchorDrawingPatch(text, before.toX, before.toY, size);
  assert.deepEqual(patch, {
    anchored: true,
    anchorPosition: { x: 500 / 800, y: 200 / 400 },
    anchorRef: { time: 1_000, price: 50 },
  });
  const anchored = { ...text, ...patch } as Drawing;
  const zoomed = viewport(600, 2);
  const shown = screenAnchoredProjectors(anchored, zoomed.toX, zoomed.toY, size);
  assert.equal(shown.toX(1_000), 500);
  assert.equal(shown.toY(50), 200);
  // A live drag keeps its pixel offset from the anchor.
  assert.equal(shown.toX(1_010), 520);
  // Unanchored drawings are projected as before.
  assert.equal(screenAnchoredProjectors(text, zoomed.toX, zoomed.toY, size).toX(1_000), 800);
});

test("a committed move re-bases the anchor, so a later zoom keeps the moved position", () => {
  const view = viewport(0, 0.5);
  const anchored = { ...text, ...anchorDrawingPatch(text, view.toX, view.toY, size) } as Drawing;
  const moved = [{ time: 1_100, price: 45 }];
  const settled = settleScreenAnchorPatch(anchored, moved, view.toX, view.toY, size);
  assert.ok(settled);
  assert.deepEqual(settled.anchorRef, moved[0]);
  const next = { ...anchored, ...settled, points: moved } as Drawing;
  const zoomed = viewport(300, 3);
  const shown = screenAnchoredProjectors(next, zoomed.toX, zoomed.toY, size);
  assert.equal(shown.toX(1_100), 550);
  assert.equal(shown.toY(45), 220);
});

test("unanchoring moves the points to where the drawing is shown", () => {
  const view = viewport(0, 0.5);
  const anchored = { ...text, ...anchorDrawingPatch(text, view.toX, view.toY, size) } as Drawing;
  const zoomed = viewport(600, 2);
  const patch = unanchorDrawingPatch(anchored, zoomed.toX, zoomed.toY, size, zoomed.fromScreen);
  assert.equal(patch.anchored, false);
  assert.equal(patch.anchorPosition, undefined);
  assert.deepEqual(patch.points, [{ time: 850, price: 50 }]);
  assert.equal(zoomed.toX(patch.points![0].time), 500);
});
