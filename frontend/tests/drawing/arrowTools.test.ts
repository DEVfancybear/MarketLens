import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing, DrawingTool } from "../../src/types/drawing";
import { resolveDrawingCreationDefaults } from "../../src/components/chart/drawing/settings/drawingToolPreferences";
import { getTool } from "../../src/components/chart/drawing/tools/ToolRegistry";
import {
  arrowMarkerGeometry,
  arrowMarkerSize,
} from "../../src/components/chart/drawing/tools/plugins/ArrowTools";
import { identity, r1, renderTool, textAt } from "./canvasRecorder";
import "../../src/components/chart/drawing/tools/plugins/LineFamilyTools";
import "../../src/components/chart/drawing/tools/plugins/RangeTools";
import "../../src/components/chart/drawing/tools/plugins/PathTool";
import "../../src/components/chart/drawing/tools/plugins/BrushTool";
import "../../src/components/chart/drawing/tools/plugins/DoubleCurveTool";

/**
 * Every expected number was read from TradingView's canvas calls (charting
 * library, factory defaults, 2026-12-22). Time and price are pixels here.
 */
type XY = readonly [number, number];
const drawing = (tool: DrawingTool, points: readonly XY[], patch: Partial<Drawing> = {}): Drawing => ({
  ...resolveDrawingCreationDefaults(tool, undefined, "#000000"),
  id: tool,
  tool,
  points: points.map(([time, price]) => ({ time, price })),
  ...patch,
} as Drawing);
const hits = (target: Drawing, x: number, y: number) =>
  getTool(target.tool)!.hitTest(target, x, y, identity, identity).map((hit) => hit.target);
/** Width of "Abcd" in TradingView's regular font. */
const abcd = (_text: string, size: number) => 2.199 * size;

test("Arrow marker: head, shaft and outline of TradingView's markers, 24 to 699px long", () => {
  // Length: tip to neck, half neck, tip to barbs, half barbs, outline width.
  const samples: Record<number, readonly number[]> = {
    23.97: [18, 5.49, 18, 10.98, 2],
    33.96: [18, 5.49, 18, 10.98, 2],
    35.96: [16.2, 5.49, 18, 10.98, 2],
    72.91: [16.2, 5.49, 18, 10.98, 2],
    91.89: [16.2, 5.49, 18, 10.98, 2],
    92.89: [20.9, 7.08, 23.22, 14.16, 2],
    123.85: [27.87, 9.44, 30.96, 18.89, 2],
    125.84: [28.32, 9.6, 31.46, 19.19, 3],
    173.78: [39.1, 13.25, 43.45, 26.5, 3],
    175.78: [39.55, 13.4, 43.95, 26.81, 4],
    223.72: [50.34, 17.06, 55.93, 34.12, 4],
    225.72: [50.79, 17.21, 56.43, 34.42, 5],
    399.5: [89.89, 30.46, 99.88, 60.92, 5],
    439.45: [95.4, 32.33, 106, 64.66, 5],
    699.12: [95.4, 32.33, 106, 64.66, 5],
  };
  for (const [length, expected] of Object.entries(samples)) {
    const size = arrowMarkerSize(Number(length));
    const actual = [size.neckLength, size.neckHalfWidth, size.barbLength, size.barbHalfWidth, size.strokeWidth];
    actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 0.02, `${length}px [${i}]: ${value} vs ${expected[i]}`));
  }
});

test("Arrow marker: pointed tail, filled and outlined in one colour with round corners", () => {
  const scene = renderTool(drawing("arrowMarker", [[100, 300], [500, 300]]), true);
  const ops = "M100,300 L410,330.5 L400,361 L500,300 L400,239 L410,269.5 Z";
  assert.deepEqual(scene.fills.map((fill) => [fill.ops, fill.color]), [[ops, "#1e53e5"]]);
  assert.deepEqual(
    scene.strokes.map(({ ops: path, color, width, cap, dash }) => ({ path, color, width, cap, dash })),
    [{ path: ops, color: "#1e53e5", width: 5, cap: "round", dash: [] }],
  );
  assert.deepEqual(scene.handles, [[100.5, 300.5, 5.5], [500.5, 300.5, 5.5]]);
});

test("Arrow marker never gets shorter than 22px: the tail backs away from the tip", () => {
  const tiny = arrowMarkerGeometry({ x: 300, y: 106 }, { x: 300, y: 100 });
  assert.deepEqual(tiny?.polygon[0], { x: 300, y: 122 });
  assert.deepEqual(tiny?.polygon[3], { x: 300, y: 100 });
  assert.equal(arrowMarkerGeometry({ x: 0, y: 0 }, { x: 0.5, y: 0 }), null);
});

test("Arrow marker label: beside the tail, above or below a steeper marker", () => {
  const tail: XY = [501, 399.49];
  const at = (size: number, dx: number, dy: number, text = "Abcd") => textAt(renderTool(
    drawing("arrowMarker", [tail, [501 + dx, 399.49 + dy]], { text, fontSize: size, bold: false }), false, abcd,
  ));
  const samples: Record<number, readonly string[]> = {
    10: ["476,400", "501,418", "501,382"],
    12: ["474,400", "501,420", "501,380"],
    14: ["471,400", "501,421", "501,378"],
    16: ["468,400", "501,423", "501,377"],
    20: ["462,401", "501,427", "501,374"],
    28: ["451,401", "501,434", "501,368"],
    40: ["433,401", "501,444", "501,358"],
  };
  for (const [size, expected] of Object.entries(samples)) {
    assert.deepEqual(
      [at(+size, 240, 0), at(+size, 0, -150), at(+size, 0, 150)].flat(),
      expected.map((point) => `Abcd@${point}`),
      `${size}px`,
    );
  }
  assert.deepEqual(at(16, 120, -200), ["Abcd@501,423"], "mostly vertical");
  assert.deepEqual(at(16, -200, 0), ["Abcd@534,400"], "tip on the left: label on the right");
  assert.deepEqual(at(16, 0, -150, "Abcd\nEf"), ["Abcd@501,423", "Ef@501,439"], "one font size per line");
});

test("Arrow marks: whole-pixel glyph 22px long with its tip on the anchor", () => {
  const glyph = (tool: DrawingTool, y = 299.62) => {
    const [fill, ...rest] = renderTool(drawing(tool, [[303.2, y]])).fills;
    assert.equal(rest.length, 0);
    return fill;
  };
  assert.equal(glyph("arrowMarkUp").ops, "M303.5,300 L314,312 L309,312 L309,322 L298,322 L298,312 L293,312 Z");
  assert.equal(glyph("arrowMarkUp").color, "#089981");
  assert.equal(glyph("arrowMarkUp", 300.9).ops.split(" ")[0], "M303.5,301");
  assert.equal(glyph("arrowMarkDown").ops, "M303.5,300 L293,288 L298,288 L298,278 L309,278 L309,288 L314,288 Z");
  assert.equal(glyph("arrowMarkDown").color, "#cc2f3c");
  assert.equal(glyph("arrowMarkLeft").ops, "M303.5,300.5 L316,290 L316,295 L326,295 L326,306 L316,306 L316,311 Z");
  assert.equal(glyph("arrowMarkRight").ops, "M303.5,300.5 L292,311 L292,306 L282,306 L282,295 L292,295 L292,290 Z");
});

test("Arrow mark labels sit past the tail at TradingView's pixels", () => {
  const at = (tool: DrawingTool, fontSize: number, text = "Abcd") =>
    textAt(renderTool(drawing(tool, [[303, 299.62]], { text, fontSize }), false, abcd));
  const samples: Record<number, readonly string[]> = {
    10: ["303,329", "303,272", "328,300", "278,300"],
    11: ["303,330", "303,271", "329,300", "277,300"],
    12: ["303,331", "303,271", "329,301", "277,301"],
    14: ["303,332", "303,268", "330,300", "276,300"],
    16: ["303,334", "303,267", "330,300", "276,300"],
    20: ["303,338", "303,264", "332,301", "274,301"],
    24: ["303,341", "303,261", "333,301", "273,301"],
    28: ["303,345", "303,258", "334,301", "272,301"],
    32: ["303,348", "303,254", "336,301", "270,301"],
    40: ["303,355", "303,248", "338,301", "268,301"],
  };
  for (const [size, expected] of Object.entries(samples)) {
    assert.deepEqual(
      (["arrowMarkUp", "arrowMarkDown", "arrowMarkLeft", "arrowMarkRight"] as const).flatMap((tool) => at(tool, +size)),
      expected.map((point) => `Abcd@${point}`),
      `${size}px`,
    );
  }
  assert.deepEqual(at("arrowMarkDown", 14, "Abcd\nEf"), ["Abcd@303,254", "Ef@303,268"], "extra lines grow away from the mark");
});

test("Arrow marks: small ring when selected, clicked anywhere in their box", () => {
  const mark = drawing("arrowMarkUp", [[303, 300]]);
  const scene = renderTool(mark, true);
  assert.deepEqual(scene.handles, []);
  assert.deepEqual([scene.strokes, scene.thinHandles], [[], ["small 303.5,300.5"]]);
  assert.deepEqual(hits(mark, 312, 318), ["p1", "body"], "beside the stem");
  assert.deepEqual(hits(mark, 303, 345), []);
});

test("Line ends: open 45 degree heads that grow with the line and share its dash", () => {
  const ends = (patch: Partial<Drawing>) => renderTool(drawing("arrow", [[303, 399.49], [543, 399.49]], patch)).strokes;
  const both = { lineStart: "arrow", lineEnd: "arrow" } as const;
  assert.deepEqual(ends({ ...both, lineWidth: 1 }).map(({ ops }) => ops), [
    "M303,399.5 L543,399.5",
    "M308,394.5 L303,399.5 L308,404.5",
    "M538,404.5 L543,399.5 L538,394.5",
  ]);
  assert.deepEqual(ends({ lineWidth: 4 }).map(({ ops, cap }) => [ops, cap]), [
    ["M303,399 L543,399", "round"],
    ["M523,419.5 L543,399.5 L523,379.5", "round"],
  ]);
  for (const stroke of ends({ lineWidth: 2, lineStyle: "dashed" })) {
    assert.deepEqual([stroke.dash, stroke.cap], [[10, 12], "butt"], stroke.ops);
  }
  const extended = ends({ lineWidth: 2, extend: "right" });
  assert.notEqual(extended[0].ops, "M303,399 L543,399", "the line runs on");
  assert.equal(extended[1].ops, "M533,409.5 L543,399.5 L533,389.5", "its head stays on the point");
  // Full size even when the line is shorter than the head.
  const short = renderTool(drawing("arrow", [[303, 399.5], [309, 399.5]])).strokes;
  assert.equal(short[1].ops, "M299,409.5 L309,399.5 L299,389.5");
});

test("Dashes grow with the line on every tool: dotted 1:3, dashed 5:6", () => {
  for (const tool of ["trendline", "path"] as const) {
    for (const width of [1, 2, 3, 4]) {
      const dash = (lineStyle: Drawing["lineStyle"]) =>
        renderTool(drawing(tool, [[10, 10], [200, 90]], { lineWidth: width, lineStyle })).strokes[0].dash;
      assert.deepEqual(dash("dotted"), [width, 3 * width]);
      assert.deepEqual(dash("dashed"), [5 * width, 6 * width]);
      assert.deepEqual(dash("solid"), []);
    }
  }
});

test("Ranges get the same head once they are longer than 15 line widths", () => {
  const heads = (length: number, lineWidth: number) =>
    renderTool(drawing("priceRange", [[303, 399.5], [399, 399.5 - length]], { lineWidth })).strokes
      .filter(({ ops }) => ops.split(" ").length === 3).map(({ ops }) => ops);
  assert.deepEqual(heads(99.9, 2), [`M361,${r1(309.6)} L351,299.6 L341,309.6`]);
  assert.deepEqual(heads(28, 2), []);
  assert.equal(heads(31, 2).length, 1);
  assert.deepEqual(heads(59.9, 4), []);
  assert.equal(heads(65.9, 4).length, 1);
});


test("arrow heads of Path, Brush and Curve: how far out, and which way", () => {
  const head = (target: Drawing) => renderTool(target).strokes.at(-1)!;
  const last = (tool: DrawingTool, points: readonly XY[], width: number, patch: Partial<Drawing> = {}) =>
    head(drawing(tool, points, { lineWidth: width, lineStart: "none", lineEnd: "arrow", ...patch } as Partial<Drawing>));
  const straight: XY[] = [[300, 400], [380, 300], [460, 300]];
  assert.equal(last("path", straight, 1).ops, "M455.5,305 L460.5,300 L455.5,295");
  assert.equal(last("path", straight, 4).ops, "M442,320 L462,300 L442,280", "a solid path ends half its width further");
  assert.deepEqual(
    [last("path", straight, 4, { lineStyle: "dashed" })].map(({ ops, cap }) => [ops, cap]),
    [["M440,320 L460,300 L440,280", "butt"]],
  );
  assert.equal(last("path", [[300, 400], [450, 300], [450, 296]], 4).ops, "M470,314 L450,294 L430,314", "a short last leg still aims it");
  assert.equal(last("brush", straight, 4).ops, "M442,320 L462,300 L442,280");
  assert.equal(last("arrow", [[300, 300], [460, 300]], 4).ops, "M440,320 L460,300 L440,280");
  // The curve's head follows its tangent, whatever the width, and stays round.
  const curved = last("doubleCurve", [[300, 400], [460, 300], [217, 243], [540, 456]], 4, { lineStyle: "dashed" });
  const [, a, tip, b] = /M(.+) L(.+) L(.+)/.exec(curved.ops)!.map((part) => part.split(",").map(Number));
  assert.deepEqual([tip, curved.cap], [[460, 300], "round"]);
  const back = [(a[0] + b[0]) / 2 - tip[0], (a[1] + b[1]) / 2 - tip[1]];
  assert.ok(Math.abs(Math.atan2(back[1], back[0]) - Math.atan2(170.25, 140.75)) < 0.02, String(back));
});
