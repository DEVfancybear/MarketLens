import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Time } from "lightweight-charts";
import {
  pineArrowArms,
  pineBoxTextLayout,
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

  it("draws TradingView arrowheads: 45° arms reaching 5w + 0.5 px along and across", () => {
    // Measured w1/w4/w8 on tradingview.com: 5.5/20.5/40.5 px.
    for (const [width, reach] of [[1, 5.5], [4, 20.5], [8, 40.5]] as const) {
      const arms = pineArrowArms({ x: 100, y: 50 }, { x: 300, y: 50 }, width);
      assert.deepEqual(arms, [
        { x: 100 + reach, y: 50 + reach },
        { x: 100 + reach, y: 50 - reach },
      ]);
    }
    // A right-end arrow points the arms back along the line, in bitmap pixels.
    const [upper] = pineArrowArms({ x: 300, y: 50 }, { x: 100, y: 50 }, 2, 2) ?? [];
    assert.deepEqual(upper, { x: 300 - 21, y: 50 - 21 });
    assert.equal(pineArrowArms({ x: 1, y: 1 }, { x: 1, y: 1 }, 2), null);
  });

  it("keeps extend.left and arrows on line shapes, text and left fill on box shapes", () => {
    const line = pineDrawingShapeFor(
      { type: "line", drawing: "line", color: "#ff9800", extendLeft: true, arrow: "both" },
      points,
    );
    assert.equal(line?.kind === "line" && line.extendLeft && line.arrow, "both");
    const text = { text: "Zone", color: "#ffffff", size: "auto", halign: "center" as const, valign: "center" as const };
    const box = pineDrawingShapeFor(
      { type: "baselineFill", drawing: "box", color: "rgba(41, 98, 255, 0.2)", baseValue: 3, boxText: text, extendLeft: true },
      points,
    );
    assert.equal(box?.kind, "box");
    if (box?.kind !== "box") return;
    assert.equal(box.stroke, undefined);
    assert.equal(box.extendLeft, true);
    assert.equal(box.fill, "rgba(41, 98, 255, 0.2)");
    assert.deepEqual(box.text, text);
  });

  it("lays out box text like TradingView: size px, 0.35·size padding, auto fit, wrap", () => {
    // A monospace-like measure: every character is 0.5·size wide.
    const measure = (value: string, fontPx: number) => value.length * fontPx * 0.5;
    const box = { left: 100, right: 340, top: 20, bottom: 120 };
    const base = { text: "Hxgy", color: "#fff", halign: "left" as const, valign: "top" as const };
    const sizes = Object.fromEntries(
      ["tiny", "small", "normal", "large", "huge"].map((size) => [size, pineBoxTextLayout({ ...base, size }, box, measure)?.fontPx]),
    );
    assert.deepEqual(sizes, { tiny: 8, small: 10, normal: 14, large: 20, huge: 36 });
    const topLeft = pineBoxTextLayout({ ...base, size: "large" }, box, measure);
    assert.deepEqual([topLeft?.x, topLeft?.top, topLeft?.align], [107, 27, "left"]);
    const bottomRight = pineBoxTextLayout({ ...base, size: "normal", halign: "right", valign: "bottom" }, box, measure);
    assert.deepEqual([bottomRight?.x, bottomRight?.top, bottomRight?.align], [335.1, 101.1, "right"]);
    // size.auto: height-limited (100 − 1) / 1.5 = 66 unless 90% of the width is tighter.
    const tall = pineBoxTextLayout({ ...base, size: "auto", halign: "center", valign: "center" }, box, measure);
    assert.equal(tall?.fontPx, 66);
    assert.equal(tall?.top, 70 - 33);
    const wide = pineBoxTextLayout({ ...base, text: "Hxgy 123 long text", size: "auto" }, box, measure);
    assert.equal(wide?.fontPx, (0.9 * 240) / (18 * 0.5));
    // Two lines share the height: (100 − 1) / 2.5.
    assert.equal(pineBoxTextLayout({ ...base, text: "a\nb", size: "auto" }, box, measure)?.fontPx, 99 / 2.5);
    // text.wrap_auto breaks at spaces inside the padded width (240 − 2·7 = 226 px at 20 px: 22 chars).
    const wrapped = pineBoxTextLayout(
      { ...base, text: "one two three four five six seven", size: "large", wrap: true },
      box,
      measure,
    );
    assert.deepEqual(wrapped?.lines, ["one two three four", "five six seven"]);
    assert.equal(pineBoxTextLayout({ ...base, text: "" , size: "normal" }, box, measure), null);
  });
});
