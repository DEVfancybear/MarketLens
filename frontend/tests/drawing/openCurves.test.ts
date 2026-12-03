import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing, Point } from "../../src/types/drawing";
import {
  curveBulgePoint,
  curveExtendOf,
  quadControlThroughPoint,
  quadraticAt,
  sampleParametricCurve,
} from "../../src/components/chart/drawing/tools/plugins/shapeGeometry";
import { shapeFill } from "../../src/components/chart/drawing/tools/plugins/shared";
import { applyCreationDerivedPoint } from "../../src/components/chart/drawing/interaction/creationDerivedPoints";
import { getDrawingToolManifestEntry } from "../../src/types/drawingToolManifest";

// Pixel values measured on TradingView's Curve (charting library, 2026-12-03):
// ends (298.875, 400)-(700.875, 400) -> third anchor (502.875, 460.3) (the time
// snaps to a bar, +3 px); ends (298.875, 400)-(400.875, 100) -> (394.875, 265.3).
test("curve through-point sits 15% of the chord off its midpoint, clockwise", () => {
  const flat = curveBulgePoint({ x: 298.875, y: 400 }, { x: 700.875, y: 400 });
  assert.ok(Math.abs(flat.x - 499.875) < 0.01);
  assert.ok(Math.abs(flat.y - 460.3) < 0.01);
  const steep = curveBulgePoint({ x: 298.875, y: 400 }, { x: 400.875, y: 100 });
  assert.ok(Math.abs(steep.x - 394.875) < 0.01);
  assert.ok(Math.abs(steep.y - 265.3) < 0.01);
  const reversed = curveBulgePoint({ x: 598.875, y: 300 }, { x: 298.875, y: 300 });
  assert.ok(Math.abs(reversed.y - 255) < 0.01);
});

test("curve creation inserts the derived anchor between the two clicks", () => {
  const points: Point[] = [{ time: 0, price: 0 }, { time: 400, price: 0 }];
  const derived = applyCreationDerivedPoint(
    "curve-through",
    points,
    (point) => ({ x: point.time, y: 400 - point.price }),
    (screen) => ({ time: screen.x, price: 400 - screen.y }),
  );
  assert.deepEqual(derived, [
    { time: 0, price: 0 },
    { time: 200, price: -60 },
    { time: 400, price: 0 },
  ]);
  assert.equal(applyCreationDerivedPoint(undefined, points, () => null, () => null), points);
  assert.equal(getDrawingToolManifestEntry("curve").creationDerivedPoint, "curve-through");
  assert.equal(getDrawingToolManifestEntry("curve").creationMode, "two-point");
});

test("the parabola passes through the stored middle anchor", () => {
  const a = { x: 0, y: 0 };
  const b = { x: 200, y: 0 };
  const through = { x: 100, y: 40 };
  const at = quadraticAt(a, quadControlThroughPoint(a, b, through), b);
  assert.deepEqual(at(0.5), through);
});

test("extend keeps the curve polynomial going until it leaves the pane", () => {
  const a = { x: 100, y: 100 };
  const b = { x: 300, y: 100 };
  const at = quadraticAt(a, quadControlThroughPoint(a, b, { x: 200, y: 130 }), b);
  const plain = sampleParametricCurve(at, { width: 400, height: 300 });
  assert.deepEqual(plain.samples, plain.body);
  const both = sampleParametricCurve(at, { width: 400, height: 300 }, curveExtendOf("both"));
  assert.ok(both.samples.length > plain.body.length);
  const first = both.samples[0];
  const last = both.samples[both.samples.length - 1];
  // The bulge points down on screen, so both tails climb out through the top.
  assert.ok(first.y < -400 || first.x < -400);
  assert.ok(last.y < -400 || last.x > 400 + 400);
  const right = sampleParametricCurve(at, { width: 400, height: 300 }, curveExtendOf("right"));
  assert.deepEqual(right.samples[0], plain.body[0]);
});

test("the Background checkbox switches shape fills off; old payloads keep theirs", () => {
  const base: Drawing = { id: "r", tool: "rectangle", color: "#9c27b0", lineWidth: 2, points: [] };
  assert.equal(shapeFill({ ...base, fillColor: "#9c27b0" }), "#9c27b0");
  assert.equal(shapeFill({ ...base, fillColor: "#9c27b0", channelBackground: false }), null);
  assert.equal(shapeFill({ ...base }), null);
  assert.equal(shapeFill({ ...base, fillColor: "none" }), null);
  // Curve's Background is off by default (manifest), on when ticked.
  const curve: Drawing = { ...base, tool: "curve", color: "#2962ff", fillColor: "#2962ff" };
  assert.equal(shapeFill(curve), null);
  assert.equal(shapeFill({ ...curve, channelBackground: true }), "#2962ff");
});
