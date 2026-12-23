import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing, Point } from "../../src/types/drawing";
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

// Shift on the handles, measured on TradingView's charting library 2026-12-23
// (bars 6 px apart, a box from 303,400 to 483,280).
const SHIFT_BOX = [{ time: 303, price: -400 }, { time: 483, price: -280 }];
/** A drag through these pointer positions; `true` or `false` presses or releases Shift. */
function shiftDrag(handle: number, moves: readonly (readonly [number, number] | boolean)[]) {
  let constrained = true;
  let live: Point[] = SHIFT_BOX;
  return moves.flatMap((move) => {
    if (typeof move === "boolean") {
      constrained = move;
      return [];
    }
    live = moveBoxSelectionAnchor(SHIFT_BOX, handle, { time: move[0], price: -move[1] }, {
      constrained,
      live,
      barSpacing: 6,
      projection: {
        toX: (time) => time,
        toY: (price) => -price,
        fromXY: (px, y, onBar) => ({ time: onBar ? Math.round((px - 3) / 6) * 6 + 3 : px, price: -y }),
        paneTop: 0,
      },
    });
    return [live.map(({ time, price }) => [time, -price])];
  });
}

test("Shift keeps a dragged corner square and grows the box around a dragged side", () => {
  // The longer way decides: 240 across, so 240 up.
  assert.deepEqual(shiftDrag(BOX_HANDLES.TOP_RIGHT, [[543, 300]]), [[[303, 400], [543, 160]]]);
  // Sideways: 60 px wider is 60 px higher, half of it on each side.
  assert.deepEqual(shiftDrag(BOX_HANDLES.RIGHT_CENTER, [[543, 999]]), [[[303, 430], [543, 250]]]);
  // Up: 60 px higher is 60 px further out at both ends.
  assert.deepEqual(shiftDrag(BOX_HANDLES.TOP_CENTER, [[0, 220]]), [[[243, 400], [543, 220]]]);
  // The side goes in steps of a bar: 10 px are one, 4 px none, 12 px two.
  assert.deepEqual(shiftDrag(BOX_HANDLES.TOP_CENTER, [[0, 290], [0, 294], [0, 302]]), [
    [[309, 400], [477, 286]],
    [[315, 400], [471, 292]],
    [[321, 400], [465, 298]],
  ]);
});

test("Shift on a side goes on from the last move, over the opposite side too", () => {
  // Each move adds its own part, so a flat box turns over and grows again.
  assert.deepEqual(
    shiftDrag(BOX_HANDLES.RIGHT_CENTER, [[387, 0], [363, 0], [339, 0], [303, 0], [279, 0]]),
    [
      [[303, 352], [387, 328]],
      [[303, 340], [363, 340]],
      [[303, 328], [339, 352]],
      [[303, 346], [303, 334]],
      [[303, 358], [279, 322]],
    ],
  );
  // What the box grew with Shift stays when the key is released.
  assert.deepEqual(shiftDrag(BOX_HANDLES.TOP_CENTER, [false, [0, 340], true, [0, 352], [0, 370], false, [0, 376]]), [
    [[303, 400], [483, 340]],
    [[315, 400], [471, 352]],
    [[333, 400], [453, 370]],
    [[333, 400], [453, 376]],
  ]);
});
