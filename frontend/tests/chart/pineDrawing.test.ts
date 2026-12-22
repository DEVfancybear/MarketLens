import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Time } from "lightweight-charts";
import {
  PineDrawingPrimitive,
  pineArrowArms,
  pineBoxTextLayout,
  pineDrawingDashPattern,
  pineDrawingShapeFor,
  pinePolylineSegments,
  polylineArrowStrokes,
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

describe("polyline.new", () => {
  const path = { bars: [-4, -2, 0], prices: [10, 40, 10] };
  const series = { type: "line" as const, drawing: "polyline" as const, color: "#ff0000", lineWidth: 2, lineStyle: 1, path };

  it("is one path in the order of the script, counted from the series' point", () => {
    assert.equal(usesPineDrawingRenderer(series), true);
    assert.deepEqual(pineDrawingShapeFor(series, [points[1]]), {
      kind: "polyline", anchor: 200, path, from: -4, to: 0, stroke: { color: "#ff0000", width: 2, style: 1 }, arrow: undefined,
    });
    assert.equal(pineDrawingShapeFor({ ...series, path: undefined }, points), null);
    assert.deepEqual(pinePolylineSegments(path), [{ from: [-4, 10], to: [-2, 40] }, { from: [-2, 40], to: [0, 10] }]);
    assert.deepEqual(pinePolylineSegments({ ...path, closed: true })[2], { from: [0, 10], to: [-4, 10] });
  });

  it("curves through its points as TradingView does (2026-12-22)", () => {
    const [first, second] = pinePolylineSegments({ ...path, curved: true });
    // At the middle point the line runs as from the first to the last one.
    assert.deepEqual([first.control![1], second.control![0]].map(([bar, price]) => [+bar.toFixed(3), price]), [[-3.333, 40], [-0.667, 40]]);
    assert.deepEqual(first.control![0].map((value) => +value.toFixed(3)), [-3.667, 25]);
    assert.deepEqual(second.control![1].map((value) => +value.toFixed(3)), [-0.333, 25]);
    const closed = pinePolylineSegments({ ...path, curved: true, closed: true });
    assert.equal(closed.length, 3);
    assert.deepEqual(closed[0].control![0].map((value) => +value.toFixed(3)), [-4.667, 20], "a closed one goes round");
    assert.equal(pinePolylineSegments({ bars: [0, 1], prices: [1, 2], curved: true })[0].control, undefined, "two points are a straight line");
  });

  it("has an arrowhead no longer than a third of its line", () => {
    const reach = (distance: number, width: number, length?: number) => {
      const strokes = polylineArrowStrokes({ x: 0, y: 0 }, { x: distance, y: 0 }, width, length);
      return strokes.length ? Math.max(...strokes.flat().map(({ x }) => x)) : 0;
    };
    assert.deepEqual([reach(100, 1), reach(100, 4), reach(10, 1)], [5, 20, 3.5]);
    assert.deepEqual([reach(100, 1, 10), reach(100, 2, 10)], [3.5, 0], "on a curve only a thin line has one");
    assert.equal(reach(0, 1), 0);
  });

  it("fills, then strokes, and keeps its points in view", () => {
    const calls: string[] = [];
    const context = new Proxy({} as Record<string, unknown>, {
      get: (state, name: string) => state[name] ?? ((...args: number[]) => void calls.push([name, ...args].join(" "))),
      set: (state, name: string, value) => { state[name] = value; return true; },
    });
    const primitive = new PineDrawingPrimitive();
    primitive.attached({
      chart: { timeScale: () => ({
        timeToCoordinate: (time: number) => time, timeToIndex: (time: number) => time / 10, options: () => ({ barSpacing: 10 }),
      }) },
      series: { priceToCoordinate: (price: number) => 100 - price },
      requestUpdate() {},
    } as never);
    const paint = (rest: object) => {
      calls.length = 0;
      primitive.update(pineDrawingShapeFor({ ...series, ...rest }, [points[0]]));
      primitive.paneViews()[0].renderer()!.draw({ useBitmapCoordinateSpace: (draw: (scope: object) => void) =>
        draw({ context, mediaSize: { width: 300, height: 100 }, horizontalPixelRatio: 2, verticalPixelRatio: 2 }) } as never);
      return calls.filter((call) => /To|fill|stroke|closePath/.test(call));
    };
    const lines = ["moveTo 60 90", "lineTo 80 60", "lineTo 100 90"];
    assert.deepEqual(paint({}), [...lines, "stroke"]);
    assert.deepEqual(paint({ path: { ...path, fill: "#00ff00" } }), [...lines, "fill", "stroke"], "an open one is filled too");
    assert.deepEqual(paint({ color: "transparent", path: { ...path, closed: true, fill: "#00ff00" } }), [...lines, "lineTo 60 90", "closePath", "fill"]);
    assert.deepEqual(paint({ path: { bars: [-20, -12], prices: [1, 2] } }), [], "left of the pane");
    assert.equal(paint({ path: { bars: [-20, 40], prices: [1, 2] } }).length, 3, "from one side of the pane to the other");
    primitive.update(pineDrawingShapeFor({ ...series, path: { bars: [-9, -4, 0, 5], prices: [1, 10, 30, 90] } }, [points[0]]));
    assert.deepEqual(primitive.autoscaleInfo(5 as never, 12 as never), { priceRange: { minValue: 10, maxValue: 30 } });
    assert.equal(primitive.autoscaleInfo(20 as never, 30 as never), null);
  });
});
