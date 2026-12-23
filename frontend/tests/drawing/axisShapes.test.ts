import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing, DrawingTool, Point } from "../../src/types/drawing";
import { drawingHoverCursor } from "../../src/components/chart/drawing/interaction/drawingCursor";
import { decodeDrawing } from "../../src/components/chart/drawing/persistence/drawingCodec";
import { resolveDrawingCreationDefaults } from "../../src/components/chart/drawing/settings/drawingToolPreferences";
import { getTool } from "../../src/components/chart/drawing/tools/ToolRegistry";
import { identity, placedTexts, renderTool } from "./canvasRecorder";
import "../../src/components/chart/drawing/tools/adapters";

/** Ellipse and Rotated rectangle, measured on TradingView's charting library 2026-12-22. */
const toPoints = (at: readonly (readonly [number, number])[]): Point[] => at.map(([time, price]) => ({ time, price }));
const drawing = (tool: DrawingTool, at: readonly (readonly [number, number])[]): Drawing => ({
  ...resolveDrawingCreationDefaults(tool, undefined, "#000000"), id: tool, tool, points: toPoints(at),
} as Drawing);
const anchors = (d: Drawing) =>
  getTool(d.tool)!.getAnchors(d, identity, identity).map(({ x, y }) => `${Math.round(x!)},${Math.round(y!)}`);
const drag = (d: Drawing, index: number, x: number, y: number): Drawing => ({
  ...d,
  points: getTool(d.tool)!.moveAnchor(d.points, index, { time: x, price: y }, {
    drawing: d,
    projection: { toX: identity, toY: identity, fromXY: (time, price) => ({ time, price }), paneTop: 0 },
  }),
});
const AXIS = [[300, 400], [420, 300], [440, 380]] as const;

test("the first two points are the middle axis, the third is half the width", () => {
  assert.deepEqual(anchors(drawing("ellipse", AXIS)), ["300,400", "420,300", "408,407", "312,293"]);
  assert.deepEqual(anchors(drawing("rotatedRect", AXIS)), [
    "300,400", "420,300", "252,343", "348,457", "468,357", "372,243",
  ]);
});

test("an axis end keeps the width, any other handle sets it on both sides", () => {
  for (const tool of ["ellipse", "rotatedRect"] as const) {
    const turned = drag(drawing(tool, AXIS), 0, 340, 430);
    assert.deepEqual(turned.points.slice(0, 2), toPoints([[340, 430], [420, 300]]), tool);
    const [a, b, side] = turned.points;
    const length = Math.hypot(b.time - a.time, b.price - a.price);
    const width = Math.abs((side.time - a.time) * (b.price - a.price) - (side.price - a.price) * (b.time - a.time)) / length;
    assert.ok(Math.abs(width - 74.27) < 0.01, `${tool}: ${width}`);
  }
  const wider = drag(drawing("ellipse", AXIS), 2, 447, 437);
  assert.deepEqual(wider.points.slice(0, 2), toPoints([[300, 400], [420, 300]]));
  assert.deepEqual(anchors(wider), ["300,400", "420,300", "438,444", "282,256"]);
});

test("until the third point only the axis shows", () => {
  const strokes = (tool: DrawingTool) => {
    const scene = renderTool({ ...drawing(tool, AXIS.slice(0, 2)), _creation: "live" } as Drawing);
    assert.equal(scene.fills.length, 0);
    return scene.strokes.map(({ ops, width }) => [ops, width]);
  };
  assert.deepEqual(strokes("ellipse"), [["M300,400 L420,300", 2]]);
  assert.deepEqual(strokes("rotatedRect"), [["M300,400 L420,300", 1]]);
});

test("the text of an ellipse follows its axis, read from the left", () => {
  const angle = (at: readonly (readonly [number, number])[]) => {
    const placed = placedTexts({ ...drawing("ellipse", at), text: "Hello" }).get("ellipse")!;
    assert.equal(placed.length, 1);
    return Math.round((placed[0].placement.angle * 180) / Math.PI);
  };
  assert.equal(angle(AXIS), -40);
  assert.equal(angle([AXIS[1], AXIS[0], AXIS[2]]), -40);
  assert.equal(angle([[360, 240], [360, 420], [400, 330]]), -90);
});

test("the handles across the axis show a resize arrow across it", () => {
  const cursor = (tool: DrawingTool, target: "p0" | "p1" | "p2" | "p3" | "p5") =>
    drawingHoverCursor({ drawing: drawing(tool, AXIS), target }, identity, identity);
  assert.deepEqual([cursor("ellipse", "p1"), cursor("ellipse", "p2"), cursor("ellipse", "p3")], ["default", "nwse-resize", "nwse-resize"]);
  assert.deepEqual([cursor("rotatedRect", "p0"), cursor("rotatedRect", "p5")], ["default", "nwse-resize"]);
});

test("saved ellipses keep their box", () => {
  const saved = { id: "old", tool: "ellipse", schemaVersion: 1, color: "#f23645", lineWidth: 2, points: toPoints([[500, 100], [300, 300]]) };
  const decoded = decodeDrawing(saved);
  assert.equal(decoded.migrated, true);
  assert.deepEqual(decoded.drawing!.points, toPoints([[300, 200], [500, 200], [400, 300]]));
  assert.deepEqual(getTool("ellipse")!.boundingBox(decoded.drawing!, identity, identity), { x: 299, y: 99, w: 202, h: 202 });
  assert.equal(decodeDrawing(decoded.drawing!).migrated, false);
});

test("saved rotated rectangles still measure their width from the first side", () => {
  const decoded = decodeDrawing({
    id: "old", tool: "rotatedRect", schemaVersion: 1, color: "#4caf50", lineWidth: 2, points: toPoints([[300, 400], [500, 400], [520, 300]]),
  }).drawing!;
  assert.equal(decoded.widthOrigin, undefined);
  const box = () => getTool("rotatedRect")!.boundingBox(decoded, identity, identity);
  assert.deepEqual(box(), { x: 299, y: 299, w: 202, h: 102 });
  assert.deepEqual(anchors(decoded).slice(0, 2), ["300,350", "500,350"], "handles sit where TradingView's do");
  const resized = drag(decoded, 3, 300, 280);
  assert.deepEqual(getTool("rotatedRect")!.boundingBox(resized, identity, identity), { x: 299, y: 279, w: 202, h: 142 });
  const moved = drag(decoded, 1, 550, 350);
  assert.deepEqual(getTool("rotatedRect")!.boundingBox(moved, identity, identity), { x: 299, y: 299, w: 252, h: 102 });
  assert.equal(decodeDrawing({ ...drawing("rotatedRect", AXIS), schemaVersion: 1 }).drawing!.widthOrigin, "axis");
});

// TradingView, 2026-12-23.
test("Shift on an axis end makes an ellipse a circle, a width handle ignores it", () => {
  const shifted = (tool: DrawingTool, index: number, x: number, y: number) => {
    const d = drawing(tool, AXIS);
    return anchors({
      ...d,
      points: getTool(tool)!.moveAnchor(d.points, index, { time: x, price: y }, {
        drawing: d,
        projection: { toX: identity, toY: identity, fromXY: (time, price) => ({ time, price }), paneTop: 0 },
        constrained: true,
      }),
    });
  };
  assert.deepEqual(shifted("ellipse", 1, 400, 400), ["300,400", "400,400", "350,450", "350,350"]);
  assert.deepEqual(shifted("ellipse", 2, 447, 437), anchors(drag(drawing("ellipse", AXIS), 2, 447, 437)));
  assert.deepEqual(shifted("rotatedRect", 1, 400, 400), anchors(drag(drawing("rotatedRect", AXIS), 1, 400, 400)));
});

test("Arc stands on its axis with a handle at its top", () => {
  const [from, to, top] = anchors(drawing("arc", [[300, 400], [500, 400], [430, 340]]));
  assert.deepEqual([from, to, top], ["300,400", "500,400", "400,340"]);
  const moved = drag(drawing("arc", [[300, 400], [500, 400], [430, 340]]), 2, 450, 460);
  assert.deepEqual(anchors(moved)[2], "400,460");
});
