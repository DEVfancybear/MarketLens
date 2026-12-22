import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing } from "../../src/types/drawing";
import { getTool } from "../../src/components/chart/drawing/tools/ToolRegistry";
import { getDrawingToolManifestEntry } from "../../src/types/drawingToolManifest";
import "../../src/components/chart/drawing/tools/plugins/LabeledPatternTools";
import "../../src/components/chart/drawing/tools/plugins/SineLineTool";
import "../../src/components/chart/drawing/tools/plugins/TimeCyclesTool";

/** Generic contracts of the Wave C tools; TradingView's numbers are in patternTools.test.ts. */
const WAVE_C = [
  "abcdPattern", "xabcdPattern", "cypherPattern", "trianglePattern", "threeDrivesPattern", "headShouldersPattern",
  "elliottImpulse", "elliottTriangle", "elliottTripleCombo", "elliottCorrection", "elliottDoubleCombo", "timeCycles",
  "sineLine",
] as const;
/** The labelled patterns: a fixed number of named points. */
const LABELLED = WAVE_C.filter((tool) => tool !== "timeCycles" && tool !== "sineLine");
const PRICES = [120, 80, 110, 60, 100, 70, 115];
const projector = { toX: (value: number) => value, toY: (value: number) => value, width: 800, height: 600 };

function fixture(tool: Drawing["tool"]): Drawing {
  const { maxPoints, minPoints } = getDrawingToolManifestEntry(tool);
  const points = PRICES.map((price, index) => ({ time: 100 + index * 60, price })).slice(0, maxPoints ?? minPoints);
  return { id: `wave-c-${tool}`, tool, color: "#2962ff", lineWidth: 2, fillColor: "#2962ff", opacity: 0.1, points };
}

function context(): CanvasRenderingContext2D {
  const target: Record<string, unknown> = {
    canvas: { width: 800, height: 600 },
    measureText: (text: string) => ({ width: text.length * 7 }),
  };
  return new Proxy(target, {
    get: (object, property) => property in object ? object[property as string] : () => undefined,
    set: (object, property, value) => { object[property as string] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
}

test("Phase 8 Wave C adapters satisfy labeled render, bounds, anchors, move, and JSON contracts", () => {
  for (const tool of WAVE_C) {
    const adapter = getTool(tool);
    assert.ok(adapter, `${tool} adapter`);
    const drawing = fixture(tool);
    assert.doesNotThrow(() => adapter.render(context(), drawing, projector, true), tool);
    const bounds = adapter.boundingBox(drawing, projector.toX, projector.toY);
    assert.ok(bounds, `${tool} bounds`);
    assert.ok([bounds.x, bounds.y, bounds.w, bounds.h].every(Number.isFinite), `${tool} finite bounds`);
    assert.equal(adapter.getAnchors(drawing, projector.toX, projector.toY).length, drawing.points.length);
    assert.equal(adapter.move(drawing.points, { time: 150, price: 150 }, { time: 100, price: 100 }).length, drawing.points.length);
    assert.doesNotThrow(() => JSON.parse(JSON.stringify(drawing)));
  }
});

test("harmonic, Elliott, head-and-shoulders, and cycle bodies are selectable", () => {
  for (const tool of LABELLED) {
    const hits = getTool(tool)!.hitTest(fixture(tool), 130, 100, projector.toX, projector.toY);
    assert.ok(hits.some((hit) => hit.target === "body"), tool);
  }
  const cycles: Drawing = { ...fixture("timeCycles"), points: [{ time: 100, price: 120 }, { time: 200, price: 120 }] };
  assert.ok(getTool("timeCycles")!.hitTest(cycles, 150, 70, projector.toX, projector.toY).some((hit) => hit.target === "body"));
});

test("manifest labels and fixed point counts define every Wave C topology", () => {
  for (const tool of LABELLED) {
    const definition = getDrawingToolManifestEntry(tool);
    assert.equal(definition.creationMode, "fixed-multi-point");
    assert.equal(definition.coordinateLabels?.length, definition.maxPoints, tool);
  }
});

test("Time Cycles uses one baseline for render, handles, and the full hit range", () => {
  const adapter = getTool("timeCycles")!;
  const drawing: Drawing = { ...fixture("timeCycles"), points: [{ time: 10, price: 100 }, { time: 12, price: 180 }] };
  assert.equal(adapter.getAnchors(drawing, projector.toX, projector.toY)[1]?.y, 100, "second handle sits on the baseline");
  assert.ok(
    adapter.hitTest(drawing, 10 + 2 * 150 + 1, 99, projector.toX, projector.toY).some((hit) => hit.target === "body"),
    "cycle after index 128 must be selectable",
  );
  // TradingView: either handle carries the baseline (measured 2026-12-22).
  assert.deepEqual(adapter.moveAnchor(drawing.points, 1, { time: 350, price: 90 }), [
    { time: 10, price: 90 }, { time: 350, price: 90 },
  ]);
});
