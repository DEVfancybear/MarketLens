import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing, Point } from "../../src/types/drawing";
import { EMOJI_KINDS } from "../../src/types/emojiCatalog";
import { hitTest } from "../../src/components/chart/drawing/hittest/HitTestEngine";
import { decodeDrawing } from "../../src/components/chart/drawing/persistence/drawingCodec";
import { getTool } from "../../src/components/chart/drawing/tools/ToolRegistry";

// Numbers measured on the TradingView charting library, 2026-12-23.
const identity = (value: number) => value;
const projection = { toX: identity, toY: identity, fromXY: (x: number, y: number) => ({ time: x, price: y }), paneTop: 0 };
const icon = (extra: Partial<Drawing> = {}): Drawing => ({
  id: "icon", tool: "icon", color: "#2962ff", lineWidth: 2, text: "★\uFE0E", points: [{ time: 400, price: 400 }], iconSize: 72, ...extra,
});
const adapter = getTool("icon")!;

function drag(drawing: Drawing, anchor: number, from: readonly [number, number], to: readonly [number, number]) {
  const point = ([time, price]: readonly [number, number]): Point => ({ time, price });
  const live = adapter.moveAnchor(drawing.points, anchor, point(to), { drawing, projection, dragStart: point(from) });
  return adapter.settleTransform!(drawing, live, projection);
}

test("Emoji, Sticker and Icon are one tool with three sets of pictures", () => {
  for (const kind of EMOJI_KINDS) assert.ok(getTool(kind), kind);
});

test("the corners stand around the middle of the point's pixel and turn with the picture", () => {
  const corners = (rotation: number) => adapter.getAnchors(icon({ rotation }), identity, identity)
    .map(({ x, y }) => [x!, y!].map((value) => Math.round(value * 10) / 10));
  assert.deepEqual(corners(0), [[359.5, 359.5], [441.5, 359.5], [441.5, 441.5], [359.5, 441.5]]);
  assert.deepEqual(corners(Math.PI / 2), [[441.5, 359.5], [441.5, 441.5], [359.5, 441.5], [359.5, 359.5]]);
});

test("the frame leaves 4 px around a small picture and grows with a large one", () => {
  const reach = (iconSize: number) => 400.5 - adapter.getAnchors(icon({ iconSize }), identity, identity)[0].x!;
  const measured = [[20, 15], [30, 20], [60, 35], [72, 41], [73, 41], [80, 45], [90, 51], [100, 56], [120, 67], [127, 71],
    [128, 72], [140, 79], [150.5, 84], [160, 90], [200, 112], [300, 167], [500, 279]];
  assert.deepEqual(measured.map(([size]) => Math.round(reach(size) * 10) / 10), measured.map(([, half]) => half));
});

test("a corner scales the picture around its point, down to 20 px", () => {
  assert.deepEqual(drag(icon(), 2, [441, 441], [482, 482]), { points: icon().points, iconSize: 144, rotation: 0 });
  assert.equal(drag(icon(), 2, [441, 441], [405, 405])?.iconSize, 20);
  assert.equal(drag(icon(), 2, [441, 441], [1220, 1220])?.iconSize, 1440);
});

test("a corner pulled into another quarter turns the picture over", () => {
  const over = drag(icon(), 2, [441, 441], [441, 359]);
  assert.deepEqual([over?.iconSize, over?.rotation], [72, 3.1416]);
});

test("beside a corner of the selected picture a drag turns it", () => {
  const turned = drag(icon(), 6, [450, 450], [350, 450]);
  assert.deepEqual([turned?.iconSize, turned?.rotation], [72, 1.5708]);
  const at = (x: number, y: number, selected: boolean) => hitTest([icon()], { time: x, price: y }, identity, identity, {
    pointerType: "mouse", selectedDrawingIds: new Set(selected ? ["icon"] : []),
  });
  assert.equal(at(452, 452, true)?.anchorIndex, 6);
  assert.match(at(452, 452, true)?.cursor ?? "", /^url\(/);
  assert.equal(at(452, 452, false), null);
  // A corner scales a picture that is only hovered, too.
  for (const selected of [true, false]) {
    assert.deepEqual([at(442, 442, selected)?.anchorIndex, at(442, 442, selected)?.cursor], [2, "nwse-resize"]);
    assert.equal(at(400, 440, selected)?.target, "body");
  }
  assert.equal(at(400, 450, true), null);
});

test("the resize arrow of a turned picture is the one closest to its corner's direction", () => {
  const cursors = (degrees: number) => {
    const turned = icon({ rotation: (degrees * Math.PI) / 180 });
    return adapter.getAnchors(turned, identity, identity).slice(1, 3).map(({ x, y, index }) =>
      adapter.hitTest(turned, x!, y!, identity, identity).find((hit) => hit.anchorIndex === index)?.cursor);
  };
  assert.deepEqual(cursors(0), ["nesw-resize", "nwse-resize"]);
  assert.deepEqual(cursors(45), ["ew-resize", "ns-resize"]);
  assert.deepEqual(cursors(60), ["ew-resize", "ns-resize"]);
});

test("emoji saved before the three tools become the tool of their tab, about as large as they were", () => {
  const saved = (text: string, extra: object = {}) => decodeDrawing({
    id: "old", tool: "emoji", color: "#fff", lineWidth: 2, points: [{ time: 1, price: 2 }], text, fontSize: 32, ...extra,
  });
  const shape = ({ drawing }: ReturnType<typeof decodeDrawing>) => [drawing?.tool, drawing?.iconSize, drawing?.fontSize];
  assert.deepEqual(shape(saved("🫠")), ["emoji", 38, undefined]);
  assert.deepEqual(shape(saved("🐂📈")), ["sticker", 77, undefined]);
  assert.deepEqual(shape(saved("★\uFE0E")), ["icon", 32, undefined]);
  assert.equal(saved("🫠").migrated, true);
  assert.equal(saved("🫠", { schemaVersion: 1, iconSize: 72 }).migrated, false);
});
