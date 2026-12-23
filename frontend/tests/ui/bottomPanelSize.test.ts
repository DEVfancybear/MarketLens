import assert from "node:assert/strict";
import { test } from "node:test";

import {
  lowestToolbarTop,
  maxBottomPanelHeight,
  shownBottomPanelHeight,
} from "../../src/components/layout/bottomPanelSize";
import { keepAbove } from "../../src/hooks/useDraggableDialog";

test("the bottom panel leaves 380 px to the chart, whatever height was chosen before", () => {
  assert.equal(shownBottomPanelHeight(560, 756), 330);
  assert.equal(shownBottomPanelHeight(240, 756), 240);
  assert.equal(shownBottomPanelHeight(560, 1080), 560);
  assert.equal(maxBottomPanelHeight(1440), 560);
});

test("in a very low window the panel stays usable", () => {
  assert.equal(shownBottomPanelHeight(560, 400), 140);
  assert.equal(shownBottomPanelHeight(20, 900), 140);
});

test("a floating toolbar is moved up only where it would stand on the panel", () => {
  const maxTop = lowestToolbarTop(330, 756, 38, 8);
  assert.equal(maxTop, 376);
  assert.deepEqual(keepAbove({ left: 290, top: 541 }, maxTop, 8), { left: 290, top: 376 });
  const above = { left: 290, top: 120 };
  assert.equal(keepAbove(above, maxTop, 8), above);
  assert.equal(keepAbove({ left: 0, top: 50 }, -20, 8).top, 8);
});
