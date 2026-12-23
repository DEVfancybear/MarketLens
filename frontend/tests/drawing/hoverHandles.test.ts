import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing, DrawingTool } from "../../src/types/drawing";
import { hitTest } from "../../src/components/chart/drawing/hittest/HitTestEngine";
import { resolveDrawingCreationDefaults } from "../../src/components/chart/drawing/settings/drawingToolPreferences";
import { getTool, previewHandlesAt } from "../../src/components/chart/drawing/tools/ToolRegistry";
import { collectHandles, paintHandleHalo, paintHoverHandles, setDraggedHandle } from "../../src/components/chart/drawing/tools/plugins/shared";
import { identity, projector, record, renderTool } from "./canvasRecorder";
import "../../src/components/chart/drawing/tools/adapters";

/** Measured on TradingView's charting library 2026-12-22. */
const drawing = (tool: DrawingTool, points: readonly (readonly [number, number])[]): Drawing => ({
  ...resolveDrawingCreationDefaults(tool, undefined, "#000000"),
  id: tool,
  tool,
  points: points.map(([time, price]) => ({ time, price })),
} as Drawing);
const hovered = (target: Drawing) =>
  record((g) => paintHoverHandles(g, () => getTool(target.tool)!.render(g, target, projector, true)));

test("a hovered drawing shows its own handles with a thin ring and nothing else", () => {
  const cases: [DrawingTool, (readonly [number, number])[], string[]][] = [
    ["trendline", [[300, 400], [450, 300]], ["round 300.5,400.5", "round 450.5,300.5"]],
    ["arrow", [[300, 400], [450, 300]], ["round 300.5,400.5", "round 450.5,300.5"]],
    ["arrowMarker", [[300, 400], [450, 300]], ["round 300.5,400.5", "round 450.5,300.5"]],
    ["arrowMarkUp", [[300, 300]], ["small 300.5,300.5"]],
    ["circle", [[380, 350], [420, 350]], ["round 380.5,350.5", "round 420.5,350.5"]],
    ["rectangle", [[300, 400], [450, 300]], [
      "round 300.5,300.5", "round 300.5,400.5", "round 450.5,300.5", "round 450.5,400.5",
      "square 300.5,350.5", "square 375.5,300.5", "square 375.5,400.5", "square 450.5,350.5",
    ]],
  ];
  for (const [tool, points, expected] of cases) {
    const scene = hovered(drawing(tool, points));
    assert.deepEqual([...scene.thinHandles].sort(), expected, tool);
    assert.deepEqual([scene.strokes, scene.fills, scene.boxes, scene.texts, scene.handles], [[], [], [], [], []], tool);
  }
});

test("the selection keeps the 2px ring", () => {
  const scene = renderTool(drawing("trendline", [[300, 400], [450, 300]]), true);
  assert.deepEqual(scene.handles, [[300.5, 400.5, 5.5], [450.5, 300.5, 5.5]]);
  assert.deepEqual(scene.thinHandles, []);
});

test("a mouse resizes from a handle before any selection, a finger moves the whole drawing", () => {
  const line = drawing("trendline", [[300, 400], [450, 300]]);
  const press = (pointerType: string, x: number, y: number) => {
    const hit = hitTest([line], { time: x, price: y }, identity, identity, { selectedDrawingIds: new Set(), pointerType });
    return [hit?.target, hit?.anchorIndex];
  };
  assert.deepEqual(press("mouse", 450, 300), ["p2", 1]);
  assert.deepEqual(press("mouse", 375, 350), ["body", -1]);
  assert.deepEqual(press("touch", 450, 300), ["body", -1]);
});

test("handles while drawing: after one point placed, and after two", () => {
  const at = (tool: DrawingTool) => [previewHandlesAt(getTool(tool), 1), previewHandlesAt(getTool(tool), 2)].join(" ");
  const groups: Record<string, DrawingTool[]> = {
    "placed placed": [
      "trendline", "ray", "extendedLine", "arrow", "arrowMarker", "fibRetracement", "fibExtension", "fibChannel",
      "trendFibTime", "fibWedge", "fibSpiral", "fibCircles", "fibSpeedArcs", "fibSpeedFan", "gannFan", "gannSquare",
      "triangle", "curve", "doubleCurve", "path", "polyline", "priceRange", "dateRange", "datePriceRange",
      "pitchfork", "pitchfan", "ghostFeed", "forecast", "callout", "xabcdPattern", "cypherPattern", "timeCycles",
      "sineLine",
    ],
    "live live": ["circle", "cyclicLines", "fibTimeZone", "fixedVolumeProfile", "regressionTrend", "trendAngle", "priceNote"],
    "own own": ["rectangle", "gannBox"],
    "live own": ["rotatedRect"],
    "placed own": ["arc", "ellipse", "flatTopBottom", "disjointChannel"],
    "none own": ["channel"],
    "none none": ["barsPattern"],
  };
  for (const [expected, tools] of Object.entries(groups)) {
    for (const tool of tools) assert.equal(at(tool), expected, tool);
  }
});

test("the handle under the pointer glows, the one being dragged is left out", () => {
  const box = drawing("rectangle", [[300, 400], [450, 300]]);
  const paint = (g: CanvasRenderingContext2D) => getTool("rectangle")!.render(g, box, projector, true);
  const glow = (at: { x: number; y: number }) =>
    record((g) => paintHandleHalo(g, collectHandles(g, () => paint(g)), at)).fills;
  assert.deepEqual(glow({ x: 450, y: 300 }).map(({ color, alpha, ops }) => [color, alpha, ops]), [
    ["#1e53e5", 0.2, "A450.5,300.5,9.5 Z A450.5,300.5,6.5"],
  ]);
  assert.deepEqual(glow({ x: 400, y: 350 }), []);

  setDraggedHandle({ x: 450, y: 300 });
  try {
    const scene = record((g) => paintHoverHandles(g, () => paint(g)));
    assert.equal(scene.thinHandles.length, 7);
    assert.ok(!scene.thinHandles.includes("round 450.5,300.5"));
    const mark = drawing("arrowMarkUp", [[450, 300]]);
    assert.equal(hovered(mark).thinHandles.length, 1, "Arrow marks keep theirs while they move");
  } finally {
    setDraggedHandle(null);
  }
});

test("choosing the bars of a data-driven tool shows thin grey guides only", () => {
  const guide = (tool: DrawingTool) =>
    renderTool({ ...drawing(tool, [[300, 400], [420, 300]]), _creation: "live" } as Drawing).strokes
      .map(({ ops, color, width }) => [ops, color, width]);
  const ends = [["M300.5,0 L300.5,791", "#808080", 1], ["M420.5,0 L420.5,791", "#808080", 1]];
  const joined = [...ends, ["M300,400 L420,300", "#808080", 1]];
  assert.deepEqual(guide("regressionTrend"), joined);
  assert.deepEqual(guide("fixedVolumeProfile"), joined);
  assert.deepEqual(guide("barsPattern"), ends);
  assert.equal(getTool("channel")!.previewPoints, 3, "two points of a channel are only a line");
});

test("Flat top/bottom: all round handles, its left one only once placed", () => {
  const shape = (tool: DrawingTool, creation?: "live") =>
    hovered({ ...drawing(tool, [[300, 400], [420, 300], [420, 380]]), _creation: creation } as Drawing).thinHandles;
  assert.deepEqual(shape("flatTopBottom"), ["round 300.5,400.5", "round 420.5,300.5", "round 300.5,380.5", "round 420.5,380.5"]);
  assert.deepEqual(shape("flatTopBottom", "live"), ["round 300.5,400.5", "round 420.5,300.5", "round 420.5,380.5"]);
  assert.deepEqual(shape("disjointChannel", "live"), ["round 300.5,400.5", "round 420.5,300.5", "round 300.5,280.5", "square 420.5,380.5"]);
});
