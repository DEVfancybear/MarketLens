import assert from "node:assert/strict";
import test from "node:test";

import type { Drawing, DrawingTool } from "../../src/types/drawing";
import {
  channelTextPlacement,
  horizontalTextPlacement,
  isOnText,
  layoutTextBlock,
  layoutTextPrompt,
  lineTextPlacement,
  shapeTextPlacement,
  verticalTextPlacement,
  wrapParagraph,
} from "../../src/components/chart/drawing/tools/plugins/attachedText";

// Reference: TradingView charting library, positions read from fillText hooks
// (Rectangle 358..744 x 197..434 on 2026-12-03, lines on 2026-12-22).
const measure = (s: string) => s.length * 7;
type Style = Partial<Pick<Drawing, "textHAlign" | "textVAlign" | "textOrientation" | "fontSize">>;
const styled = (tool: DrawingTool, style: Style = {}) => ({ tool, fontSize: 14, ...style });
const box = { x: 551, y: 315.5, width: 386, height: 237 };
const linesOf = (text: string, style: Style = {}, tool: DrawingTool = "rectangle", frame = box) =>
  layoutTextBlock(text, 14, shapeTextPlacement(styled(tool, { textHAlign: "center", textVAlign: "middle", ...style }), frame), measure).lines;

test("inside a shape: a line sits on the centre row, more lines around it", () => {
  assert.deepEqual(linesOf("Hello QW"), [{ text: "Hello QW", x: 551, y: 316, align: "center" }]);
  assert.deepEqual(linesOf("A\nB\nC").map((line) => line.y), [302, 316, 330]);
});

test("inside a shape: left and right alignment are inset by fontSize / 3", () => {
  assert.equal(linesOf("x", { textHAlign: "left" })[0].x, 363);
  assert.equal(linesOf("x", { textHAlign: "right" })[0].x, 739);
});

test("Top puts the last line above the box, Bottom the first line below it, both flush", () => {
  const above = linesOf("a\nb", { textVAlign: "top", textHAlign: "left" });
  assert.deepEqual(above.map((line) => [line.x, line.y]), [[358, 172], [358, 186]]);
  assert.deepEqual(linesOf("a\nb", { textVAlign: "bottom" }).map((line) => line.y), [446, 460]);
});

test("text wraps inside a shape, not above or below it", () => {
  const text = "word ".repeat(30).trim();
  // 386 - 2 * 14/3 = 376.7px, 53 characters of 7px.
  const inside = linesOf(text);
  assert.ok(inside.length > 1);
  for (const line of inside) assert.ok(measure(line.text) <= 376.7);
  assert.equal(linesOf(text, { textVAlign: "top" }).length, 1);
});

test("a line keeps the spaces at its end where they fit, a long word breaks", () => {
  const wrap = (text: string, characters: number) => wrapParagraph(text, characters * 7, measure);
  assert.deepEqual(wrap("ab cd  ef", 3), ["ab ", "cd", "ef"]);
  assert.deepEqual(wrap("ab cd  ef", 4), ["ab ", "cd  ", "ef"]);
  assert.deepEqual(wrap("ab cd  ef", 5), ["ab cd", "ef"]);
  assert.deepEqual(wrap("abcdefghij kl", 4), ["abcd", "efgh", "ij ", "kl"]);
  assert.deepEqual(wrap("  ab", 9), ["  ab"]);
  assert.deepEqual(wrap("", 9), [""]);
  assert.deepEqual(wrap("\u{1F600}\u{1F600}", 1), ["\u{1F600}", "\u{1F600}"], "never inside a character");
});

test("inside a shape only the first lines that fit its height are painted", () => {
  const rows = (height: number, tool: DrawingTool = "rectangle", textVAlign: "top" | "middle" = "middle") =>
    linesOf("a\nb\nc", { textVAlign }, tool, { x: 100, y: 100, width: 200, height }).map((line) => line.text).join("");
  assert.deepEqual([13, 15, 27, 28, 60].map((height) => rows(height)), ["", "a", "a", "ab", "abc"]);
  assert.deepEqual([19, 20, 40].map((height) => rows(height, "circle")), ["", "a", "ab"]);
  assert.equal(rows(5, "rectangle", "top"), "abc", "above it there is room");
});

test("the first middle lies a whole number of px below the block's top, for every font size", () => {
  // Read from TradingView for a line at y = 400: 400 - 5/6 * size + these.
  const below = { 10: 9, 11: 10, 12: 11, 14: 12, 16: 14, 20: 18, 24: 21, 28: 25, 32: 28, 40: 35 };
  for (const [size, first] of Object.entries(below)) {
    const at = { x: 0, y: 0, angle: 0, along: 0, across: 0 } as const;
    assert.equal(layoutTextBlock("x", Number(size), at, measure).lines[0].y, first, size);
  }
});

test("in a circle the text is centred and wraps to width / sqrt 2", () => {
  const lines = linesOf("word ".repeat(10).trim(), { textHAlign: "left", textVAlign: "top" }, "circle", { x: 100, y: 100, width: 200, height: 200 });
  for (const line of lines) {
    assert.equal(line.x, 100);
    assert.ok(measure(line.text) <= 200 / Math.SQRT2);
  }
  assert.ok(Math.abs((lines[0].y + lines.at(-1)!.y) / 2 - 100) <= 1);
});

test("on a line the block hangs on its left end, middle or right end, above, on or below", () => {
  const a = { x: 700, y: 400 }, b = { x: 300, y: 400 };
  const blockAt = (textHAlign: "left" | "center" | "right", textVAlign: "top" | "middle" | "bottom") => {
    const { left, top, width, height } = layoutTextBlock(
      "Hello", 15, lineTextPlacement(styled("trendline", { textHAlign, textVAlign }), a, b), measure,
    );
    return [left, top, width, height];
  };
  // 35px of text, margins of 5px, one line of 15px.
  assert.deepEqual(blockAt("left", "top"), [300, 375, 45, 25]);
  assert.deepEqual(blockAt("center", "middle"), [477.5, 387.5, 45, 25]);
  assert.deepEqual(blockAt("right", "bottom"), [655, 400, 45, 25]);
  const slanted = lineTextPlacement(styled("trendline"), { x: 700, y: 800 }, { x: 300, y: 400 });
  assert.deepEqual([slanted.x, slanted.y, slanted.angle], [500, 600, Math.PI / 4], "read from the left end");
});

test("text on a horizontal line stays 3px from the edge of the pane, a ray's starts at its point", () => {
  const xOf = (textHAlign: "left" | "center" | "right", from: number | null) =>
    horizontalTextPlacement(styled("horizontal", { textHAlign }), from, 300, 1290).x;
  assert.deepEqual([xOf("left", null), xOf("center", null), xOf("right", null)], [3, 645, 1287]);
  assert.deepEqual([xOf("left", 399), xOf("center", 399), xOf("right", 399)], [399, 844.5, 1287]);
});

test("a channel's text lies above its upper line, below its lower one or midway", () => {
  const base = { a: { x: 300, y: 400 }, b: { x: 420, y: 400 } }, lower = { a: { x: 300, y: 460 }, b: { x: 420, y: 460 } };
  const lineAt = (textVAlign: "top" | "middle" | "bottom", first = base, second = lower) => {
    const placement = channelTextPlacement(styled("channel", { textHAlign: "left", textVAlign }), first, second);
    const [line] = layoutTextBlock("Hello", 14, placement, measure).lines;
    return [line.x, line.y];
  };
  assert.deepEqual([lineAt("top"), lineAt("middle"), lineAt("bottom")], [[300, 389], [305, 430], [300, 472]]);
  assert.deepEqual(lineAt("top", lower, base), [300, 389], "whichever line was drawn first");
});

test("a vertical line's text reads upwards; its vertical alignment runs along the pane", () => {
  const place = (style: Style) => verticalTextPlacement(styled("vertical", { fontSize: 15, ...style }), 200, 600);
  assert.deepEqual(
    place({ textOrientation: "vertical", textVAlign: "top", textHAlign: "left" }),
    { x: 200, y: 0, angle: -Math.PI / 2, along: 1, across: 1 },
  );
  assert.deepEqual(
    place({ textOrientation: "vertical", textVAlign: "bottom", textHAlign: "right" }),
    { x: 200, y: 600, angle: -Math.PI / 2, along: 0, across: 0 },
  );
  // Upright text stands 5px away from the line.
  assert.deepEqual(
    place({ textOrientation: "horizontal", textVAlign: "top", textHAlign: "right" }),
    { x: 205, y: 0, angle: 0, along: 0, across: 0 },
  );
  assert.deepEqual(
    place({ textOrientation: "horizontal", textVAlign: "bottom", textHAlign: "left" }),
    { x: 195, y: 600, angle: 0, along: 1, across: 1 },
  );
});

test("\"+ Add text\" takes the place of the text, the plus sign before it", () => {
  const prompt = (textHAlign: "left" | "center" | "right") =>
    layoutTextPrompt(15, lineTextPlacement(styled("trendline", { textHAlign }), { x: 300, y: 400 }, { x: 700, y: 400 }), measure)!;
  // Text 56px, sign 12 + 5px, margins 10px.
  assert.equal(prompt("left").width, 83);
  assert.deepEqual([prompt("left").plus!.x, prompt("left").lines[0].x], [305, 322]);
  assert.deepEqual([prompt("center").plus!.x, prompt("center").lines[0].x], [463.5, 509]);
  assert.deepEqual([prompt("right").plus!.x, prompt("right").lines[0].x], [622, 695]);
});

test("\"+ Add text\" shows in a shape only where it fits, and always outside it", () => {
  const prompt = (width: number, textVAlign: "top" | "middle", tool: DrawingTool = "rectangle") =>
    layoutTextPrompt(14, shapeTextPlacement(styled(tool, { textVAlign }), { x: 100, y: 100, width, height: 10 }), measure);
  // 56 + 11 + 14/3 + 28/3 = 81px of block; the box gives its width less 28/3.
  assert.equal(prompt(90, "middle"), null);
  assert.ok(prompt(91, "middle"));
  assert.ok(prompt(20, "top"));
  assert.equal(prompt(114, "middle", "circle"), null);
  assert.ok(prompt(115, "middle", "circle"));
});

test("the pointer is on a text within its margins, along its own direction", () => {
  const placement = lineTextPlacement(styled("trendline", { textVAlign: "top" }), { x: 200, y: 600 }, { x: 200, y: 200 });
  const placed = { placement, block: layoutTextBlock("Hello", 15, placement, measure) };
  assert.ok(Math.abs(Math.abs(placement.angle) - Math.PI / 2) < 1e-9);
  // Above a line read downwards or upwards: the block lies beside it, 25px wide.
  const side = placement.angle > 0 ? 1 : -1;
  assert.equal(isOnText(placed, 200 + side * 24, 400), true);
  assert.equal(isOnText(placed, 200 + side * 26, 400), false);
  assert.equal(isOnText(placed, 200 - side * 2, 400), false);
  assert.equal(isOnText(placed, 200 + side * 12, 421), true);
  assert.equal(isOnText(placed, 200 + side * 12, 424), false);
});

test("the pointer on the line itself is not on the text that stands on it", () => {
  // TradingView, font 14 on a level line: the text is 1..23px above it, the line takes over at 0.
  const placement = lineTextPlacement(styled("trendline", { textVAlign: "top" }), { x: 100, y: 400 }, { x: 500, y: 400 });
  const placed = { placement, block: layoutTextBlock("Hello", 14, placement, measure) };
  const above = Array.from({ length: 30 }, (_, px) => px - 3).filter((px) => isOnText(placed, 300, 400 - px));
  assert.deepEqual([above[0], above.at(-1), above.length], [1, 23, 23]);
});
