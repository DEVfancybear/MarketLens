import assert from "node:assert/strict";
import { test } from "node:test";

import {
  FAVORITE_TOOL_WIDTH as W,
  favoriteDropIndex,
  favoriteItemOffset,
  moveItem,
} from "../../src/components/toolbar/favoriteToolsToolbarModel";

test("favorite drop index rounds to the nearest slot and stays inside the toolbar", () => {
  assert.equal(favoriteDropIndex(0, 0, 5), 0);
  assert.equal(favoriteDropIndex(0, W * 0.49, 5), 0);
  assert.equal(favoriteDropIndex(0, W * 0.51, 5), 1);
  assert.equal(favoriteDropIndex(1, W * 2, 5), 3);
  assert.equal(favoriteDropIndex(3, -W * 3, 5), 0);
  assert.equal(favoriteDropIndex(2, W * 10, 5), 4);
  assert.equal(favoriteDropIndex(2, -W * 10, 5), 0);
});

test("dragging right slides the passed tools one slot left", () => {
  // Tool 1 dragged two slots right: tools 2 and 3 move left, 0 and 4 stay.
  const dx = W * 2;
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((index) => favoriteItemOffset(index, 1, dx, 5)),
    [0, dx, -W, -W, 0],
  );
});

test("dragging left slides the passed tools one slot right", () => {
  const dx = -W * 2;
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((index) => favoriteItemOffset(index, 3, dx, 5)),
    [0, W, W, dx, 0],
  );
});

test("the dragged tool is clamped to the toolbar ends", () => {
  assert.equal(favoriteItemOffset(0, 0, -100, 3), 0);
  assert.equal(favoriteItemOffset(0, 0, 500, 3), W * 2);
});

test("moveItem matches the drop the user sees", () => {
  const tools = ["a", "b", "c", "d", "e"];
  assert.deepEqual(moveItem(tools, 1, favoriteDropIndex(1, W * 2, 5)), ["a", "c", "d", "b", "e"]);
  assert.deepEqual(moveItem(tools, 3, favoriteDropIndex(3, -W * 2, 5)), ["a", "d", "b", "c", "e"]);
  assert.deepEqual(moveItem(tools, 2, 2), tools);
});
