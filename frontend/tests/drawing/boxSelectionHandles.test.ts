import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing } from "../../src/types/drawing";
import {
  BOX_HANDLES,
  boxSelectionAnchors,
  moveBoxSelectionAnchor,
} from "../../src/components/chart/drawing/tools/boxSelectionHandles";
import { getTool } from "../../src/components/chart/drawing/tools/ToolRegistry";
import "../../src/components/chart/drawing/tools/plugins/RectangleTool";

const fixture: Drawing = {
  id: "rectangle",
  tool: "rectangle",
  color: "#2962ff",
  lineWidth: 2,
  points: [
    { time: 10, price: 10 },
    { time: 30, price: 30 },
  ],
};

const toX = (value: number) => value;
const toY = (value: number) => 100 - value;

test("two persisted rectangle corners expose eight derived edit handles", () => {
  assert.deepEqual(
    boxSelectionAnchors(fixture, toX, toY).map((anchor) => ({
      index: anchor.index,
      x: anchor.x,
      y: anchor.y,
    })),
    [
      { index: 0, x: 10, y: 70 },
      { index: 1, x: 20, y: 70 },
      { index: 2, x: 30, y: 70 },
      { index: 3, x: 30, y: 80 },
      { index: 4, x: 30, y: 90 },
      { index: 5, x: 20, y: 90 },
      { index: 6, x: 10, y: 90 },
      { index: 7, x: 10, y: 80 },
    ],
  );

  const rectangle = getTool("rectangle");
  assert.ok(rectangle);
  for (const anchor of rectangle.getAnchors(fixture, toX, toY)) {
    assert.ok(anchor.x != null && anchor.y != null);
    assert.ok(
      rectangle
        .hitTest(fixture, anchor.x, anchor.y, toX, toY)
        .some((hit) => hit.anchorIndex === anchor.index),
      `handle ${anchor.index} keeps its hit identity`,
    );
  }
});

test("rectangle corner handles resize two axes and edge handles resize one", () => {
  assert.deepEqual(
    moveBoxSelectionAnchor(
      fixture.points,
      BOX_HANDLES.TOP_LEFT,
      { time: 5, price: 40 },
    ),
    [
      { time: 5, price: 10 },
      { time: 30, price: 40 },
    ],
  );

  assert.deepEqual(
    moveBoxSelectionAnchor(
      fixture.points,
      BOX_HANDLES.TOP_CENTER,
      { time: 999, price: 40 },
    ),
    [
      { time: 10, price: 10 },
      { time: 30, price: 40 },
    ],
    "top edge changes price without changing time",
  );

  assert.deepEqual(
    moveBoxSelectionAnchor(
      fixture.points,
      BOX_HANDLES.RIGHT_CENTER,
      { time: 40, price: 999 },
    ),
    [
      { time: 10, price: 10 },
      { time: 40, price: 30 },
    ],
    "right edge changes time without changing price",
  );
});

test("rectangle handles can cross the opposite edge without invalid geometry", () => {
  assert.deepEqual(
    moveBoxSelectionAnchor(
      fixture.points,
      BOX_HANDLES.TOP_LEFT,
      { time: 40, price: 5 },
    ),
    [
      { time: 40, price: 10 },
      { time: 30, price: 5 },
    ],
    "each point keeps its side of the box (TradingView, 2026-12-23)",
  );
});

// Shift on the handles, measured on TradingView's charting library 2026-12-23.
test("Shift keeps a dragged corner square and grows the box around a dragged side", () => {
  const box = [{ time: 303, price: -400 }, { time: 483, price: -280 }];
  const drag = (handle: number, x: number, y: number) =>
    moveBoxSelectionAnchor(box, handle, { time: x, price: -y }, {
      constrained: true,
      barSpacing: 6,
      projection: {
        toX: (time) => time,
        toY: (price) => -price,
        fromXY: (px, y, onBar) => ({ time: onBar ? Math.round((px - 3) / 6) * 6 + 3 : px, price: -y }),
        paneTop: 0,
      },
    }).map(({ time, price }) => [time, -price]);
  // The longer way decides: 240 across, so 240 up.
  assert.deepEqual(drag(BOX_HANDLES.TOP_RIGHT, 543, 300), [[303, 400], [543, 160]]);
  // Sideways: 60 px wider is 60 px higher, half of it on each side.
  assert.deepEqual(drag(BOX_HANDLES.RIGHT_CENTER, 543, 999), [[303, 430], [543, 250]]);
  // Up: 60 px higher is 60 px further out at both ends.
  assert.deepEqual(drag(BOX_HANDLES.TOP_CENTER, 0, 220), [[243, 400], [543, 220]]);
});
