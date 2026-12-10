import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Time } from "lightweight-charts";
import {
  pineDrawingDashPattern,
  pineDrawingShapeFor,
  usesPineDrawingRenderer,
} from "../../src/components/chart/pineDrawingPrimitive";
import { referenceExtensionFor } from "../../src/components/chart/referenceExtensionPrimitive";

const points = [
  { time: 100 as Time, value: 4.5 },
  { time: 200 as Time, value: 4.5 },
];

describe("Pine drawings (line.new, box.new)", () => {
  it("uses TradingView's drawing dashes: dashed [5w, 6w], dotted [w, 2w]", () => {
    assert.deepEqual(pineDrawingDashPattern(2, 2), [10, 12]);
    assert.deepEqual(pineDrawingDashPattern(8, 2), [40, 48]);
    assert.deepEqual(pineDrawingDashPattern(1, 1), [1, 2]);
    assert.deepEqual(pineDrawingDashPattern(2, 1), [2, 4]);
    assert.deepEqual(pineDrawingDashPattern(2, 0), []);
  });

  it("strokes a line.new line whole, future part included", () => {
    const series = {
      type: "line" as const,
      drawing: "line" as const,
      color: "#f23645",
      lineWidth: 2,
      lineStyle: 2,
      futureExtension: { bars: 5, value: 4.5, toEdge: true },
    };
    assert.equal(usesPineDrawingRenderer(series), true);
    const shape = pineDrawingShapeFor(series, points);
    assert.equal(shape?.kind, "line");
    if (shape?.kind !== "line") return;
    assert.deepEqual(shape.stroke, { color: "#f23645", width: 2, style: 2 });
    assert.equal(shape.future?.toEdge, true);
    // The reference primitive no longer paints the future part of a drawing line.
    assert.equal(referenceExtensionFor(series, points), null);
  });

  it("outlines a box from its top-left to its right edge and bottom", () => {
    const shape = pineDrawingShapeFor(
      {
        type: "baselineFill",
        drawing: "box",
        color: "transparent",
        baseValue: 3,
        border: { color: "#9c27b0", width: 2, style: 2 },
      },
      points,
    );
    assert.equal(shape?.kind, "box");
    if (shape?.kind !== "box") return;
    assert.equal(shape.left, 100);
    assert.equal(shape.right, 200);
    assert.equal(shape.top, 4.5);
    assert.equal(shape.bottom, 3);
    assert.deepEqual(shape.stroke, { color: "#9c27b0", width: 2, style: 2 });
  });

  it("leaves plots, hlines and borderless boxes alone", () => {
    assert.equal(pineDrawingShapeFor({ type: "line", color: "#2962ff" }, points), null);
    assert.equal(pineDrawingShapeFor({ type: "baselineFill", drawing: "box", color: "#2962ff" }, points), null);
    assert.equal(usesPineDrawingRenderer({ type: "line", color: "#2962ff" }), false);
    assert.equal(pineDrawingShapeFor({ type: "line", drawing: "line", color: "#2962ff" }, []), null);
  });
});
