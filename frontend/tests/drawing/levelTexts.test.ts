import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing, DrawingTool } from "../../src/types/drawing";
import { hitTest } from "../../src/components/chart/drawing/hittest/HitTestEngine";
import { drawingHoverCursor } from "../../src/components/chart/drawing/interaction/drawingCursor";
import { TextEditSession } from "../../src/components/chart/drawing/interaction/TextEditSession";
import { textPromptOf } from "../../src/components/chart/drawing/renderer/textPrompt";
import { resolveDrawingCreationDefaults } from "../../src/components/chart/drawing/settings/drawingToolPreferences";
import { ownText } from "../../src/components/chart/drawing/tools/plugins/attachedText";
import { clipToPane } from "../../src/components/chart/drawing/tools/plugins/lineGeometry";
import { identity, placedTexts, projector, renderTool, textAt } from "./canvasRecorder";
import "../../src/components/chart/drawing/tools/adapters";

/** Lines, channels and Fibonacci levels as TradingView's charting library paints them, 2026-12-22. */
type At = readonly [number, number];
const A: At = [300, 400], B: At = [480, 280];
const drawing = (tool: DrawingTool, points: readonly At[], patch: Partial<Drawing> = {}): Drawing => ({
  ...resolveDrawingCreationDefaults(tool, undefined, "#000000"),
  id: tool, tool, points: points.map(([time, price]) => ({ time, price })), ...patch,
} as Drawing);
/** Levels at y 280 (0, row 0) and 325.8 (0.382, row 2) alone, the latter with a text. */
const levels = (patch: Partial<Drawing> = {}) => {
  const plain = drawing("fibRetracement", [A, B]);
  const rows = plain.fibLevels ?? [];
  return {
    ...plain, fibTrendLine: false, fibShowPrices: false,
    fibLevels: rows.map((row, index) => ({ ...row, enabled: index === 0 || index === 2, text: index === 2 ? "abc" : "" })),
    ...patch,
  };
};
const at = (target: Drawing, [x, y]: At) =>
  hitTest([target], { time: x, price: y }, identity, identity, { pointerType: "mouse", texts: placedTexts(target) });

test("the dashes of an extended line count from its first point", () => {
  const { ops, dash } = renderTool(drawing("trendline", [A, B], { lineStyle: "dashed", lineWidth: 2, extend: "both" })).strokes[0];
  const [x, y] = /^M(-?[\d.]+),(-?[\d.]+)/.exec(ops)!.slice(1).map(Number);
  assert.ok(x < 0, "it starts a little outside the pane");
  const cycles = Math.hypot(x - A[0], y - A[1]) / dash.reduce((sum, part) => sum + part, 0);
  assert.ok(cycles > 1 && Math.abs(cycles - Math.round(cycles)) < 0.02, String(cycles));
});

test("bands that leave the pane are cut at its edge", () => {
  const pane = { right: 100, bottom: 50 };
  const inside = [{ x: 10, y: 10 }, { x: 20, y: 10 }, { x: 20, y: 20 }];
  assert.deepEqual(clipToPane(inside, pane), inside);
  assert.deepEqual(clipToPane([{ x: 50, y: -10 }, { x: 900, y: -10 }, { x: 900, y: 900 }, { x: 50, y: 900 }], pane), [
    { x: 50, y: 50 }, { x: 50, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 },
  ]);
  assert.deepEqual(clipToPane([{ x: -9, y: 1 }, { x: -5, y: 1 }, { x: -5, y: 9 }], pane), []);
  const { fills } = renderTool(drawing("pitchfork", [[250, 420], [360, 250], [420, 380]]));
  assert.ok(fills.length > 0);
  for (const { ops } of fills) {
    for (const [, x, y] of ops.matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/g)) {
      assert.ok(+x >= 0 && +x <= projector.width && +y >= 0 && +y <= projector.height, ops);
    }
  }
});

test("a text of a level stands in the middle of its line, which leaves a gap for it", () => {
  const scene = renderTool(levels());
  const [first, second] = scene.strokes;
  assert.equal(first.cut, undefined, "a label beside the line needs none");
  // 24px of text and margins of 4px around 390.
  assert.equal(second.cut, "M374,315.8 L406,315.8 L406,335.8 L374,335.8 Z");
  assert.deepEqual(scene.texts.map(({ text }) => text), ["0", "0.382", "abc"]);
  assert.equal(scene.texts[2].color, scene.texts[1].color, "in the colour of the level");
  const above = renderTool(levels({ fibTextVAlign: "top" }));
  assert.equal(above.strokes[1].cut, undefined);
  assert.ok(above.texts[2].y < scene.texts[2].y);
  assert.deepEqual(renderTool(levels({ fibShowText: false })).texts.map(({ text }) => text), ["0", "0.382"]);
});

test("a label and a text in the same place stand in one row", () => {
  const scene = renderTool(levels({ fibLabelsHAlign: "center" }));
  // Blocks of 48 and 32px with a dot of 2px between them around 390, one gap for all.
  assert.equal(scene.strokes[1].cut, "M349,315.8 L431,315.8 L431,335.8 L349,335.8 Z");
  const [, label, text] = scene.texts;
  assert.equal(label.y, text.y);
  assert.ok(label.x < text.x, textAt(scene).join());
});

test("the level under the pointer offers \"+ Add text\" in its middle", () => {
  const offered = (target: Drawing, hoveredLevel?: number) => textPromptOf({
    drawings: [target], selectedDrawingId: target.id, selectedDrawingIds: new Set([target.id]),
    machine: { state: "Idle" }, draggingId: null, hoveredId: target.id, hoveredAnchor: -1, hoveredLevel,
  })?.level;
  assert.equal(offered(levels(), 0), 0);
  assert.equal(offered(levels(), 2), undefined, "it has a text");
  assert.equal(offered(levels()), undefined);
  assert.equal(offered(levels({ fibShowText: false }), 0), undefined);
  assert.equal(offered(drawing("fibExtension", [A, B, [500, 380]]), 0), 0);
  assert.equal(offered(drawing("fibChannel", [A, B, [300, 300]]), 0), undefined);
  // Wherever the texts of the levels stand.
  const prompted = levels({ fibTextHAlign: "left", fibTextVAlign: "top", _textPrompt: true, _textLevel: 0 });
  const scene = renderTool(prompted);
  assert.ok(scene.strokes[0].cut);
  assert.ok(scene.texts.some(({ text, x }) => text === "Add text" && x > 380 && x < 400), textAt(scene).join());
  assert.equal(ownText(placedTexts(prompted).get("fibRetracement"), 0)?.level, 0);
});

test("the text of a level is edited in its place, the labels only select", () => {
  const target = levels();
  const cursor = (point: At, selected: boolean) => drawingHoverCursor(at(target, point), identity, identity, selected);
  assert.deepEqual([at(target, [390, 332])?.level, at(target, [390, 332])?.onText], [2, true]);
  assert.deepEqual([cursor([390, 332], false), cursor([390, 332], true)], ["pointer", "text"]);
  assert.deepEqual([at(target, [280, 326])?.level, at(target, [280, 326])?.onText], [2, undefined]);
  assert.equal(cursor([280, 326], true), "pointer");
  assert.equal(at(target, [450, 281])?.level, 0, "on the line itself");

  const session = TextEditSession.attached(target, 2);
  assert.equal(session.initialText, "abc");
  assert.equal(session.styled.textColor, target.fibLevels[2].color);
  const outcome = session.finish("two words");
  assert.ok(outcome.kind === "update");
  assert.deepEqual(outcome.before, { fibLevels: target.fibLevels });
  assert.deepEqual(outcome.after.fibLevels?.map(({ text }) => text).slice(0, 4), ["", "", "two words", ""]);
  assert.deepEqual(session.finish("abc"), { kind: "close" });
  // While it is edited the others keep their texts.
  const editing = renderTool({ ...target, _textEditing: true, _textLevel: 2 });
  assert.deepEqual(editing.texts.map(({ text }) => text), ["0", "0.382"]);
  assert.ok(editing.strokes[1].cut, "the line leaves room for the editor");
});

test("levels and rings are hit as far as on TradingView", () => {
  const run = (target: Drawing, x: number, from: number, to: number) => {
    const hits = Array.from({ length: to - from + 1 }, (_, i) => from + i).filter((y) => at(target, [x, y]));
    return [hits[0], hits.at(-1)];
  };
  assert.deepEqual(run(levels({ fibBackground: false }), 340, 300, 350), [321, 330]);
  const circles = drawing("fibCircles", [A, B], { fibTrendLine: false });
  const only = { ...circles, fibLevels: circles.fibLevels?.map((level) => ({ ...level, enabled: level.value === 1, lineWidth: 6 })) };
  assert.deepEqual(run(only, 390, 265, 288), [278, 282], "however thick the ring is");
});
