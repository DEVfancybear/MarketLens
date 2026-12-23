import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing } from "../../src/types/drawing";
import { smoothStroke } from "../../src/components/chart/drawing/tools/plugins/shapeGeometry";
import { getTool } from "../../src/components/chart/drawing/tools/ToolRegistry";
import { brushStrokeWidth, pressureStrokeWidth } from "../../src/components/chart/drawing/tools/plugins/BrushTool";
import { CreationSession } from "../../src/components/chart/drawing/interaction/CreationSession";
import { DRAWING_TOOLS, getDrawingToolManifestEntry } from "../../src/types/drawingToolManifest";
import { renderTool } from "./canvasRecorder";
import { decodeDrawing } from "../../src/components/chart/drawing/persistence/drawingCodec";

const samples = (points: readonly (readonly [number, number, number?])[]) =>
  points.map(([x, y, width = 2]) => ({ x, y, width }));

test("mouse strokes keep the configured width, pen pressure stays within bounds", () => {
  assert.equal(pressureStrokeWidth(4), 4);
  assert.equal(pressureStrokeWidth(10, 0), 3.5);
  assert.equal(pressureStrokeWidth(10, 1), 12.5);
  assert.equal(pressureStrokeWidth(10, -4), 3.5);
  assert.equal(pressureStrokeWidth(10, 4), 12.5);
});

// The path TradingView painted for this stroke (charting library, 2026-12-23).
test("a stroke is averaged as TradingView does, up to its last sample", () => {
  const line = smoothStroke(samples([
    [249, 399.5], [291, 339.6], [333, 329.6], [369, 379.5], [423, 419.5], [471, 349.6], [519, 259.7],
  ]));
  const at = (index: number) => [line.at(index)!.x, line.at(index)!.y].map((value) => Math.round(value * 10) / 10);
  assert.equal(line.length, 32);
  assert.deepEqual(at(0), [254, 392.3]);
  assert.deepEqual(at(1), [258.2, 386.3]);
  assert.deepEqual(at(2), [263.3, 379.1]);
  assert.deepEqual(at(-1), [519, 259.7]);
  assert.ok(line.every(({ width }) => Math.abs(width - 2) < 1e-9));
});

test("samples closer than 5 px add no steps, and the pen's width is averaged too", () => {
  assert.equal(smoothStroke(samples([[0, 0], [3, 0], [6, 0]])).length, 2);
  const widths = smoothStroke(samples([[0, 0, 2], [100, 0, 10]])).map(({ width }) => width);
  assert.ok(widths.every((width, index) => index === 0 || width >= widths[index - 1]));
  assert.ok(widths[0] > 2 && widths.at(-1) === 10);
});

test("both ends of a stroke move it whole; strokes from before 2026-12-23 keep their shape", () => {
  const brush = getTool("brush")!;
  const toX = (time: number) => time, toY = (price: number) => price;
  const corner: Drawing = {
    id: "b", tool: "brush", color: "#00bcd4", lineWidth: 2,
    points: [{ time: 0, price: 0 }, { time: 100, price: 0 }, { time: 100, price: 100 }],
  };
  const smooth: Drawing = { ...corner, strokeSmoothing: "average" };
  assert.deepEqual(brush.getAnchors(smooth, toX, toY), []);
  const hits = brush.hitTest(smooth, 100, 100, toX, toY);
  assert.deepEqual(hits.map((hit) => [hit.target, hit.distance]), [["body", 0]]);
  // The old curve bends at the corner itself; the average cuts it wider.
  const cut = (d: Drawing) => brush.hitTest(d, 100, 0, toX, toY)[0]?.distance ?? Infinity;
  assert.ok(cut(corner) < cut(smooth), `${cut(corner)} ${cut(smooth)}`);
  assert.equal(decodeDrawing({ ...smooth, schemaVersion: 1 }).drawing!.strokeSmoothing, "average");
  assert.equal(decodeDrawing({ ...smooth, schemaVersion: 1, strokeSmoothing: 5 }).drawing!.strokeSmoothing, undefined);
});

test("brush widths keep the configured value; highlighter never drops below its smallest preset", () => {
  assert.equal(brushStrokeWidth({ tool: "brush", lineWidth: 2 }), 2);
  assert.equal(brushStrokeWidth({ tool: "highlighter", lineWidth: 20 }), 20);
  // Older highlighters stored 1-4 px but always rendered at the 8 px floor.
  assert.equal(brushStrokeWidth({ tool: "highlighter", lineWidth: 2 }), 8);
});

// TradingView, 2026-12-23: a click with Brush in hand leaves a dot as wide as its line.
test("a click leaves a dot, and Brush stays in hand", () => {
  const dot: Drawing = { id: "d", tool: "highlighter", color: "#f23645", lineWidth: 20, points: [{ time: 100, price: 100 }], strokeSmoothing: "average" };
  const scene = renderTool(dot, true);
  assert.equal(scene.strokes.length, 1);
  assert.equal(scene.strokes[0].width, 20);
  assert.deepEqual(new Set(scene.thinHandles), new Set(["small 100.5,100.5"]));
  const highlighter = getTool("highlighter")!;
  assert.equal(highlighter.hitTest(dot, 104, 100, (x) => x, (y) => y)[0].target, "body");
  assert.equal(decodeDrawing({ ...dot, schemaVersion: 1 }).drawing!.points.length, 1);
  const session = new CreationSession("brush");
  session.pointerDown({ point: { time: 1, price: 1 }, clientX: 0, clientY: 0, timeStamp: 0 });
  assert.deepEqual(session.pointerUp(), { kind: "commit", points: [{ time: 1, price: 1 }] });
  assert.deepEqual(
    DRAWING_TOOLS.filter((tool) => getDrawingToolManifestEntry(tool).staysActive),
    ["brush", "highlighter"],
  );
});
