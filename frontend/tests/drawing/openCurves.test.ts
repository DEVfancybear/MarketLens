import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing, Point } from "../../src/types/drawing";
import {
  curveAlong,
  curveEnds,
  curveTails,
  curveThrough,
  sampleCurve,
} from "../../src/components/chart/drawing/tools/plugins/shapeGeometry";
import { shapeFill } from "../../src/components/chart/drawing/tools/plugins/shared";
import { getTool, type DrawingTransformProjection } from "../../src/components/chart/drawing/tools/ToolRegistry";
import "../../src/components/chart/drawing/tools/adapters";
import { decodeDrawing } from "../../src/components/chart/drawing/persistence/drawingCodec";
import { getDrawingToolManifestEntry } from "../../src/types/drawingToolManifest";

/** Screen px as time and negative price; bars 6 px apart. */
const screen = (paneTop = 0): DrawingTransformProjection => ({
  toX: (time) => time,
  toY: (price) => -price,
  fromXY: (x, y, onBar) => ({ time: onBar ? Math.round(x / 6) * 6 : x, price: -y }),
  paneTop,
});
const at = (x: number, y: number): Point => ({ time: x, price: -y });
const near = (actual: Point, x: number, y: number) => {
  assert.ok(Math.abs(actual.time - x) <= 3 && Math.abs(actual.price + y) < 0.6, `${actual.time},${-actual.price} is not ${x},${y}`);
};
const complete = (tool: "curve" | "doubleCurve", a: Point, b: Point, paneTop = 0) =>
  getTool(tool)!.completePoints!([a, b], screen(paneTop));

// Pixel values measured on TradingView's Curve (charting library, 2026-12-03):
// ends (298.875, 400)-(700.875, 400) -> third point (502.875, 460.3) (the time
// snaps to a bar, +3 px); ends (298.875, 400)-(400.875, 100) -> (394.875, 265.3).
test("Curve adds a point 15% of the chord off its middle, clockwise, on a bar", () => {
  const flat = complete("curve", at(298.875, 400), at(700.875, 400));
  assert.equal(flat.length, 3);
  assert.deepEqual(flat.slice(0, 2), [at(298.875, 400), at(700.875, 400)], "both ends come first");
  near(flat[2], 499.875, 460.3);
  assert.equal(flat[2].time % 6, 0);
  near(complete("curve", at(298.875, 400), at(400.875, 100))[2], 394.875, 265.3);
  near(complete("curve", at(598.875, 300), at(298.875, 300))[2], 448.875, 255);
});

// tradingview.com, 2026-12-23: two clicks at (206, 329) and (314, 571).
test("Double curve adds two points, weighed from the corner of its pane", () => {
  const points = complete("doubleCurve", at(206, 329), at(314, 571));
  assert.equal(points.length, 4);
  near(points[2], 0.66 * 260 - 0.15 * 242, 0.66 * 450 + 0.15 * 108);
  near(points[3], 1.34 * 260 + 0.15 * 242, 1.34 * 450 - 0.15 * 108);
  // The same clicks in a pane 200 px further down count from that pane's top.
  const lower = complete("doubleCurve", at(206, 529), at(314, 771), 200);
  assert.ok(Math.abs(lower[2].price - (points[2].price - 200)) < 1e-9);
  assert.equal(getDrawingToolManifestEntry("doubleCurve").creationMode, "two-point");
  assert.equal(getDrawingToolManifestEntry("curve").creationMode, "two-point");
});

// Control points TradingView drew for these four points (2026-12-23).
test("the curve runs through its points, parallel to their neighbours", () => {
  const [a, c1, c2, b] = [{ x: 249, y: 420 }, { x: 333, y: 250 }, { x: 471, y: 460 }, { x: 561, y: 300 }];
  assert.deepEqual(curveThrough([a, c1, c2, b]), [
    [a, { x: 277.5, y: 240 }, c1],
    [c1, { x: 388.5, y: 260 }, { x: 414, y: 447.5 }, c2],
    [c2, { x: 528, y: 472.5 }, b],
  ]);
  assert.deepEqual(curveThrough([a, { x: 333, y: 200 }, b]), [
    [a, { x: 255, y: 230 }, { x: 333, y: 200 }],
    [{ x: 333, y: 200 }, { x: 411, y: 170 }, b],
  ]);
});

test("extend keeps the curve going from its ends until it leaves the pane", () => {
  const a = { x: 100, y: 100 }, b = { x: 300, y: 100 };
  const curve = curveThrough([a, { x: 200, y: 130 }, b]);
  const pane = { width: 400, height: 300 };
  assert.deepEqual(curveTails(curve, "none", pane), []);
  const [left, right] = curveTails(curve, "both", pane);
  assert.deepEqual(left[0], a);
  assert.deepEqual(right[0], b);
  // The bulge points down on screen, so both tails climb out through the top.
  assert.ok(left.at(-1)!.y < -400 || left.at(-1)!.x < -400);
  assert.ok(right.at(-1)!.y < -400 || right.at(-1)!.x > 800);
  assert.deepEqual(curveTails(curve, "right", pane), [right]);
  const [start, end] = curveEnds(curve);
  assert.deepEqual([start.tip, end.tip], [a, b]);
  assert.ok(start.from.x > a.x && start.from.y > a.y && end.from.x < b.x);
  assert.ok(sampleCurve(curve).some(({ x, y }) => x === 200 && y === 130));
});

const saved = (tool: Drawing["tool"], points: Point[], extra: Partial<Drawing> = {}): Drawing =>
  ({ id: tool, tool, color: "#2962ff", lineWidth: 2, points, ...extra });
const { toX, toY } = screen();
const onBody = (d: Drawing, x: number, y: number) =>
  Math.min(Infinity, ...getTool(d.tool)!.hitTest(d, x, y, toX, toY).filter((hit) => hit.target === "body").map((hit) => hit.distance));

test("curves saved before 2026-12-23 keep their points in order along the curve", () => {
  // [start, through, end]; a new one is [start, end, through].
  const old = saved("curve", [at(100, 100), at(200, 130), at(300, 100)]);
  assert.ok(onBody(old, 200, 130) < 0.1);
  assert.ok(onBody(saved("curve", [at(100, 100), at(300, 100), at(200, 130)], { pointOrder: "ends-first" }), 200, 130) < 0.1);
  // Four clicks: a cubic that only leans on its two inner points.
  const cubic = saved("doubleCurve", [at(100, 100), at(200, 0), at(300, 200), at(400, 100)]);
  assert.ok(onBody(cubic, 250, 100) < 0.1);
  assert.ok(onBody(cubic, 200, 0) > 15);
  assert.ok(onBody(saved("doubleCurve", [at(100, 100), at(400, 100), at(200, 0), at(300, 200)], { pointOrder: "ends-first" }), 200, 0) < 0.1);
  assert.equal(decodeDrawing({ ...old, schemaVersion: 1, pointOrder: "sideways" }).drawing!.pointOrder, undefined);
  assert.equal(decodeDrawing({ ...old, schemaVersion: 1, pointOrder: "ends-first" }).drawing!.pointOrder, "ends-first");
  // The oldest curves kept every click.
  const many = [{ x: 0, y: 0 }, { x: 10, y: 20 }, { x: 30, y: 20 }, { x: 40, y: 0 }];
  assert.deepEqual(curveAlong(many)[0], [many[0], many[1], { x: 20, y: 20 }]);
  assert.deepEqual(curveAlong(many).at(-1)![2], many[3]);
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
