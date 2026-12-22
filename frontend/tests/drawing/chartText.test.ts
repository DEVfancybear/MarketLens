import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing, DrawingTool } from "../../src/types/drawing";
import { hitTest } from "../../src/components/chart/drawing/hittest/HitTestEngine";
import { drawingHoverCursor } from "../../src/components/chart/drawing/interaction/drawingCursor";
import { SelectionSession } from "../../src/components/chart/drawing/interaction/SelectionSession";
import { textPromptDrawing, type TextPromptInput } from "../../src/components/chart/drawing/renderer/textPrompt";
import { withPlacedTexts, type PlacedText } from "../../src/components/chart/drawing/tools/plugins/attachedText";
import { identity, renderTool, textAt } from "./canvasRecorder";
import "../../src/components/chart/drawing/tools/adapters";

/** Text on lines and shapes, measured on TradingView's charting library 2026-12-22. */
const drawing = (tool: DrawingTool, patch: Partial<Drawing> = {}): Drawing => ({
  id: tool, tool, color: "#2962ff", lineWidth: 2, fontSize: 15,
  points: [{ time: 300, price: 400 }, { time: 700, price: 400 }], ...patch,
});
const placedTexts = (...drawings: Drawing[]) => {
  const texts = new Map<string, PlacedText>();
  withPlacedTexts((d, placed) => texts.set(d.id, placed), () => drawings.forEach((d) => renderTool(d)));
  return texts;
};

test("a one-line text on the line leaves a gap in it, any other text does not", () => {
  const cut = (tool: DrawingTool, patch: Partial<Drawing>) => renderTool(drawing(tool, patch)).strokes[0].cut;
  // 40px of text and margins of 5px around the middle of the line.
  assert.equal(cut("trendline", { text: "Hello", textVAlign: "middle" }), "M475,387.5 L525,387.5 L525,412.5 L475,412.5 Z");
  assert.equal(cut("trendline", { text: "Hello", textVAlign: "middle", textHAlign: "left" }), "M300,387.5 L350,387.5 L350,412.5 L300,412.5 Z");
  assert.equal(cut("trendline", { text: "Hello\nQW", textVAlign: "middle" }), undefined);
  assert.equal(cut("trendline", { text: "Hello", textVAlign: "top" }), undefined);
  assert.equal(cut("trendline", { textVAlign: "middle" }), undefined);
  assert.ok(cut("horizontal", { text: "Hello", textVAlign: "middle" }));
  assert.ok(cut("vertical", { text: "Hello", textHAlign: "center" }));
  assert.ok(cut("horizRay", { text: "Hello", textVAlign: "middle" }));
});

test("\"+ Add text\" is painted half as strong, with a plus sign and the same gap", () => {
  const scene = renderTool(drawing("trendline", { textVAlign: "middle", textColor: "#ff0000", _textPrompt: true }));
  const [line, plus] = scene.strokes;
  assert.ok(line.cut);
  assert.deepEqual([plus.color, plus.width, plus.alpha], ["#ff0000", 2, 0.5]);
  assert.equal(textAt(scene).length, 1);
  assert.equal(scene.texts[0].text, "Add text");
  assert.equal(renderTool(drawing("trendline")).texts.length, 0);
});

test("the selected drawing without a text offers one while the pointer is on it", () => {
  const offered = (tool: DrawingTool, input: Partial<TextPromptInput>, patch: Partial<Drawing> = {}) => textPromptDrawing({
    drawings: [drawing(tool, patch)], selectedDrawingId: tool, selectedDrawingIds: new Set([tool]),
    machine: { state: "Idle" }, draggingId: null, hoveredId: tool, hoveredAnchor: -1, ...input,
  }) !== null;
  for (const tool of ["trendline", "rectangle"] as const) {
    assert.equal(offered(tool, {}), true, tool);
    assert.equal(offered(tool, { hoveredId: null }), false);
    assert.equal(offered(tool, { hoveredId: null, touch: true }), true);
    assert.equal(offered(tool, { hoveredId: null, draggingId: tool, machine: { state: "MovingDrawing" } }), true);
    assert.equal(offered(tool, { selectedDrawingId: null }), false);
    assert.equal(offered(tool, { selectedDrawingIds: new Set([tool, "other"]) }), false);
    assert.equal(offered(tool, { machine: { state: "Drawing" } }), false);
    assert.equal(offered(tool, {}, { text: "Hello" }), false);
    assert.equal(offered(tool, {}, { _textEditing: true }), false);
    assert.equal(offered(tool, {}, { locked: true }), true);
  }
  // A line's handles hide it, a shape's do not.
  assert.equal(offered("trendline", { hoveredAnchor: 0 }), false);
  assert.equal(offered("rectangle", { hoveredAnchor: 0 }), true);
  const resizing = { draggingId: "trendline", machine: { state: "ResizingHandle" } };
  assert.equal(offered("trendline", resizing), false);
  assert.equal(offered("rectangle", { ...resizing, draggingId: "rectangle" }), true);
  for (const tool of ["trendAngle", "crossLine", "triangle", "channel", "priceNote", "callout"] as const) {
    assert.equal(offered(tool, {}), false, tool);
  }
});

test("a text is part of its drawing, margins included", () => {
  const line = drawing("trendline", { text: "Hello" });
  const texts = placedTexts(line);
  const hitAt = (x: number, y: number, options = {}) =>
    hitTest([line], { time: x, price: y }, identity, identity, { pointerType: "mouse", texts, ...options });
  // The block above the line: 475..525 x 375..400.
  assert.deepEqual(
    [hitAt(480, 376)?.target, hitAt(480, 376)?.onText, hitAt(470, 380), hitAt(480, 374)],
    ["body", true, null, null],
  );
  assert.equal(hitAt(480, 376, { texts: undefined }), null);
  assert.equal(hitAt(320, 400)?.onText, undefined);
  assert.deepEqual([hitAt(500, 400)?.target, hitAt(500, 400)?.onText], ["body", undefined], "on the line, under the text");
  const cursorAt = (d: Drawing, selected: boolean) => {
    const texts = placedTexts(d);
    const { left, top } = texts.get(d.id)!.block;
    const hit = hitTest([d], { time: left + 4, price: top + 4 }, identity, identity, { pointerType: "mouse", texts });
    return drawingHoverCursor(hit, identity, identity, selected);
  };
  assert.deepEqual([cursorAt(line, false), cursorAt(line, true)], ["pointer", "text"]);
  // A channel's text is only edited in the settings.
  const channel = drawing("channel", { text: "Hello", points: [...line.points, { time: 300, price: 500 }] });
  assert.equal(cursorAt(channel, true), "pointer");
});

test("a Circle's text takes the place of its centre handle", () => {
  const circle = (patch: Partial<Drawing> = {}) =>
    drawing("circle", { points: [{ time: 400, price: 400 }, { time: 500, price: 400 }], ...patch });
  const at = (d: Drawing) => {
    const hit = hitTest([d], { time: 400, price: 400 }, identity, identity, {
      pointerType: "mouse", texts: placedTexts(d), selectedDrawingIds: new Set([d.id]),
    });
    return [renderTool(d, true).handles.map(([x]) => x), hit?.target, hit?.onText];
  };
  assert.deepEqual(at(circle()), [[400, 500], "p1", undefined]);
  assert.deepEqual(at(circle({ text: "Hello" })), [[500], "body", true]);
  assert.deepEqual(at(circle({ _textPrompt: true })), [[500], "body", true]);
  const small = [{ time: 400, price: 400 }, { time: 420, price: 400 }];
  assert.deepEqual(at(circle({ _textPrompt: true, points: small })), [[400, 420], "p1", undefined], "no room for it");
});

test("a click on the text of the selected drawing edits it, a drag does not", () => {
  const line = drawing("trendline", { text: "Hello" });
  const press = (selected: string[], patch: Partial<Drawing> = {}, onText = true) => {
    const session = new SelectionSession();
    const target = { ...line, ...patch };
    const outcomes = session.pointerDown({
      hit: { drawing: target, target: "body", anchorIndex: -1, distance: 0, ...(onText ? { onText: true as const } : {}) },
      clientX: 10, clientY: 10, timeStamp: 1000, button: 0, toggleSelection: false, drawingsLocked: false,
      selectedDrawingIds: new Set(selected), drawings: [target],
    });
    return { session, kinds: outcomes.map(({ kind }) => kind) };
  };
  const release = ({ session }: ReturnType<typeof press>, clientX = 11) => session.pointerUp({ clientX, clientY: 10 });
  assert.equal(release(press([])), null, "the first click selects");
  assert.equal(release(press([line.id])), line.id);
  assert.equal(release(press([line.id]), 20), null, "the text drags its drawing");
  assert.equal(release(press([line.id], {}, false)), null);
  assert.equal(release(press([line.id, "other"])), null);
  const locked = press([line.id], { locked: true });
  assert.deepEqual(locked.kinds, []);
  assert.equal(release(locked), line.id, "a locked drawing's text is still edited");
  const once = press([line.id]);
  release(once);
  assert.equal(release(once), null);
});
