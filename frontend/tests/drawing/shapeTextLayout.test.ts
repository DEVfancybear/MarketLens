import assert from "node:assert/strict";
import test from "node:test";

import {
  layoutShapeText,
  wrapParagraph,
} from "../../src/components/chart/drawing/tools/plugins/shapeTextLayout";

// Reference: TradingView charting library, Rectangle 358..744 x 197..434,
// 14px text, positions read from fillText hooks (2026-12-03).
const box = { left: 358, top: 197, width: 386, height: 237 };
const measure = (s: string) => s.length * 7;
const base = { fontSize: 14, hAlign: "center" as const, vAlign: "middle" as const, layout: "box" as const };

test("inside: single line sits on the box centre row", () => {
  const [line] = layoutShapeText({ ...base, text: "Hello QW" }, box, measure);
  assert.equal(line.y, 316);
  assert.equal(line.x, 551);
  assert.equal(line.align, "center");
});

test("inside: lines are fontSize apart and the block is centred", () => {
  const lines = layoutShapeText({ ...base, text: "A\nB\nC" }, box, measure);
  assert.deepEqual(lines.map((l) => l.y), [302, 316, 330]);
});

test("inside: left/right alignment is inset by fontSize / 3", () => {
  assert.equal(layoutShapeText({ ...base, hAlign: "left", text: "x" }, box, measure)[0].x, 363);
  assert.equal(layoutShapeText({ ...base, hAlign: "right", text: "x" }, box, measure)[0].x, 739);
});

test("Top puts the last line above the box, Bottom the first line below it", () => {
  const above = layoutShapeText({ ...base, vAlign: "top", hAlign: "left", text: "a\nb" }, box, measure);
  assert.deepEqual(above.map((l) => l.y), [172, 186]);
  assert.equal(above[0].x, 358, "outside text is flush with the border");
  const below = layoutShapeText({ ...base, vAlign: "bottom", text: "a\nb" }, box, measure);
  assert.deepEqual(below.map((l) => l.y), [446, 460]);
});

test("inside text wraps to the box width minus both paddings", () => {
  // 386 - 2 * 14/3 = 376.7px → 53 chars at 7px.
  const text = "word ".repeat(30).trim();
  const lines = layoutShapeText({ ...base, text }, box, measure);
  assert.ok(lines.length > 1);
  for (const line of lines) assert.ok(measure(line.text) <= 376.7);
});

test("outside text never wraps", () => {
  const text = "word ".repeat(30).trim();
  assert.equal(layoutShapeText({ ...base, vAlign: "top", text }, box, measure).length, 1);
});

test("an over-long word breaks between characters", () => {
  assert.deepEqual(wrapParagraph("abcdefghij", 28, measure), ["abcd", "efgh", "ij"]);
});

test("inscribed layout centres the block and wraps to width / sqrt 2", () => {
  const circle = { left: 0, top: 0, width: 200, height: 200 };
  const lines = layoutShapeText({ ...base, layout: "inscribed", text: "word ".repeat(10).trim() }, circle, measure);
  for (const line of lines) {
    assert.equal(line.x, 100);
    assert.ok(measure(line.text) <= 200 / Math.SQRT2);
  }
  const mid = (lines[0].y + lines[lines.length - 1].y) / 2;
  assert.ok(Math.abs(mid - 100) <= 1);
});

test("empty text paints nothing", () => {
  assert.deepEqual(layoutShapeText({ ...base, text: "  " }, box, measure), []);
});
