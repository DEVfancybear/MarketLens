import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing, DrawingTool } from "../../src/types/drawing";
import { hitTest } from "../../src/components/chart/drawing/hittest/HitTestEngine";
import { resolveDrawingCreationDefaults } from "../../src/components/chart/drawing/settings/drawingToolPreferences";
import type { PlacedText } from "../../src/components/chart/drawing/tools/plugins/attachedText";
import { identity, placedTexts } from "./canvasRecorder";
import "../../src/components/chart/drawing/tools/adapters";

type At = readonly [number, number];

/** Measured on TradingView's charting library 2026-12-22: lines and text are clickable, fills are not. */
const drawing = (tool: DrawingTool, points: readonly At[], extra: Partial<Drawing> = {}): Drawing => ({
  ...resolveDrawingCreationDefaults(tool, undefined, "#000000"),
  id: tool,
  tool,
  points: points.map(([time, price]) => ({ time, price })),
  ...extra,
} as Drawing);
const press = (target: Drawing, [x, y]: At, pointerType = "mouse", texts?: ReadonlyMap<string, readonly PlacedText[]>) =>
  hitTest([target], { time: x, price: y }, identity, identity, { selectedDrawingIds: new Set(), pointerType, texts })?.target ?? null;
/** First and last y of the clickable run across the line at y = 400. */
const run = (target: Drawing, x: number, pointerType?: string) => {
  const hits = Array.from({ length: 121 }, (_, i) => 340 + i).filter((y) => press(target, [x, y], pointerType) === "body");
  return [hits[0], hits.at(-1)];
};

test("a line is hit 3px past its edge", () => {
  const line = (lineWidth: number) => drawing("trendline", [[300, 400], [450, 400]], { lineWidth });
  assert.deepEqual(run(line(2), 375), [396, 404]);
  assert.deepEqual(run(line(4), 375), [395, 405]);
  assert.deepEqual(run(line(10), 375), [392, 408]);
  assert.deepEqual(run(line(2), 375, "touch"), [381, 419], "a finger reaches further");
});

test("a handle is hit within 7px", () => {
  const line = drawing("trendline", [[300, 400], [450, 400]]);
  assert.equal(press(line, [293, 400]), "p1");
  assert.equal(press(line, [292, 400]), null);
  assert.equal(press(line, [308, 400]), "body");
});

const A: At = [300, 400], B: At = [420, 300], C: At = [440, 380];

test("the chart pans under a fill, its outline moves the drawing", () => {
  const shapes: [DrawingTool, readonly At[], At, At, Partial<Drawing>?][] = [
    ["rectangle", [A, B], [360, 320], [360, 400]],
    ["rotatedRect", [A, B, C], [360, 350], [300, 300]],
    ["circle", [[360, 350], [420, 350]], [380, 350], [360, 410]],
    ["ellipse", [A, B, C], [360, 350], [437, 330]],
    ["triangle", [A, B, C], [390, 360], [360, 350]],
    ["arc", [[300, 380], [440, 380], [370, 300]], [370, 350], [320, 340]],
    ["curve", [[300, 380], [440, 380], [370, 340]], [370, 365], [335, 350], { fillColor: "#2962ff", channelBackground: true }],
    ["polyline", [A, B, C, A], [390, 360], [360, 350]],
    ["brush", [A, [330, 340], [370, 320], B, C], [380, 350], [315, 370], { fillColor: "#2962ff", channelBackground: true }],
    ["channel", [A, B, [300, 480]], [340, 390], [360, 350]],
    ["flatTopBottom", [A, B, [420, 380]], [400, 350], [360, 350]],
    ["disjointChannel", [A, B, [420, 380]], [400, 350], [360, 350]],
    ["pitchfork", [[300, 350], [380, 300], [380, 400]], [400, 365], [340, 350]],
    ["priceRange", [A, B], [330, 330], [330, 400]],
    ["dateRange", [A, B], [330, 330], [300, 330]],
    ["datePriceRange", [A, B], [330, 330], [330, 400]],
    ["sector", [[300, 380], [420, 300], [440, 380]], [380, 355], [360, 340]],
    ["fibRetracement", [A, B], [400, 392], [360, 400]],
  ];
  for (const [tool, points, inside, onLine, extra] of shapes) {
    const target = drawing(tool, points, extra);
    assert.equal(press(target, inside), null, `${tool}: fill`);
    assert.notEqual(press(target, onLine), null, `${tool}: line`);
  }
});

test("the inside of a selected shape with text drags it, over anything drawn there", () => {
  const pressSelected = (target: Drawing, [x, y]: At, others: Drawing[] = [], pointerType = "mouse") => {
    const hit = hitTest([target, ...others], { time: x, price: y }, identity, identity, { selectedDrawingIds: new Set([target.id]), pointerType });
    return hit && `${hit.drawing.tool} ${hit.target}`;
  };
  const rectangle = drawing("rectangle", [A, B]);
  const line = drawing("trendline", [[280, 330], [460, 330]], { zIndex: 9 });
  assert.equal(pressSelected(rectangle, [330, 330], [line]), "rectangle body");
  assert.equal(pressSelected(rectangle, [450, 330], [line]), "trendline body");
  assert.equal(pressSelected(rectangle, [330, 330], [], "touch"), "rectangle body");
  assert.equal(pressSelected(rectangle, [418, 302]), "rectangle p4", "its own handles stay in front");
  assert.equal(pressSelected(drawing("rectangle", [A, B], { extend: "right" }), [600, 330]), "rectangle body");
  assert.equal(pressSelected(drawing("circle", [[360, 350], [420, 350]]), [380, 330]), "circle body");
  assert.equal(pressSelected(drawing("circle", [[360, 350], [420, 350]]), [410, 395]), null);
  assert.equal(pressSelected(drawing("ellipse", [A, B, [400, 370]]), [340, 350]), "ellipse body");
  assert.equal(pressSelected(drawing("ellipse", [A, B, [400, 370]]), [410, 390]), null);
  for (const tool of ["triangle", "rotatedRect"] as const) {
    assert.equal(pressSelected(drawing(tool, [A, B, C]), tool === "triangle" ? [390, 360] : [360, 350]), null, tool);
  }
});

test("a finger reaches further around the lines, not into the fill", () => {
  const box = drawing("rectangle", [A, [500, 200]]);
  assert.equal(press(box, [400, 300], "touch"), null);
  assert.equal(press(box, [400, 385], "touch"), "body");
});

test("a position and an arrow marker are clickable all over", () => {
  const long = drawing("long", [A, [420, 250], [420, 460]]);
  assert.equal(press(long, [360, 380]), "body");
  assert.equal(press(drawing("arrowMarker", [A, [450, 400]]), [430, 410]), "body");
  assert.equal(press(drawing("arrowMarkUp", [[360, 350]]), [365, 362]), "body");
});

test("text in a shape is clickable, the fill around it is not", () => {
  const text = { text: "Hello world" };
  for (const target of [
    drawing("rectangle", [A, [450, 300]], text),
    drawing("circle", [[375, 350], [445, 350]], text),
    drawing("ellipse", [[275, 350], [475, 350], [375, 400]], text),
  ]) {
    const texts = placedTexts(target);
    assert.equal(press(target, [360, 352], "mouse", texts), "body", target.tool);
    assert.equal(press(target, [360, 370], "mouse", texts), null, target.tool);
  }
});

// First and last pixel of TradingView's hits beside the handles, with lines of
// 2 and 10 px (charting library, 2026-12-23).
test("shapes are hit 3px from their outline, paths all over their line", () => {
  const across = (target: Drawing, x: number, from: number, to: number) => {
    const hits = Array.from({ length: to - from + 1 }, (_, i) => from + i).filter((y) => press(target, [x, y]) === "body");
    return [hits[0] ?? 0, hits.at(-1) ?? 0];
  };
  const wide = { lineWidth: 10 };
  for (const extra of [{}, wide]) {
    assert.deepEqual(across(drawing("rectangle", [A, [500, 280]], extra), 430, 260, 300), [277, 283]);
    assert.deepEqual(across(drawing("triangle", [A, [500, 400], [400, 200]], extra), 430, 390, 410), [397, 403]);
    assert.deepEqual(across(drawing("circle", [[400, 340], [500, 340]], extra), 400, 230, 250), [237, 243]);
    assert.deepEqual(across(drawing("curve", [A, [500, 400], [400, 340]], extra), 414, 325, 355), [339, 344]);
  }
  const path = (extra: Partial<Drawing>) => across(drawing("path", [A, [500, 400]], extra), 400, 380, 420);
  assert.deepEqual(path({}), [397, 403]);
  assert.deepEqual(path(wide), [395, 405]);
  assert.deepEqual(across(drawing("highlighter", [A, [350, 400], [500, 400]]), 400, 380, 420), [390, 410]);
  // Measured where an Arc and an Ellipse are still the circle they are stretched from.
  const arc = (height: number) => {
    const [first, last] = across(drawing("arc", [[300, 350], [500, 350], [400, 350 - height]]), 370, 0, 350);
    return last - first + 1;
  };
  assert.ok(arc(10) <= 3, String(arc(10)));
  assert.ok(arc(120) >= 24 && arc(120) <= 30, String(arc(120)));
  const thin = across(drawing("ellipse", [[300, 350], [500, 350], [400, 380]]), 360, 365, 390);
  assert.ok(thin[1] - thin[0] <= 2, String(thin));
});
