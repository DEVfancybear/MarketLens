import assert from "node:assert/strict";
import { test } from "node:test";

import {
  clampDialogPosition,
  fitDialogPosition,
  isDialogInteractiveTarget,
} from "../../src/hooks/useDraggableDialog";

test("dialog positions stay inside the viewport margin", () => {
  assert.deepEqual(
    clampDialogPosition(
      { left: -50, top: -20 },
      { width: 300, height: 200 },
      { width: 1000, height: 800 },
      8,
    ),
    { left: 8, top: 8 },
  );

  assert.deepEqual(
    clampDialogPosition(
      { left: 900, top: 760 },
      { width: 300, height: 200 },
      { width: 1000, height: 800 },
      8,
    ),
    { left: 692, top: 592 },
  );
});

test("large dialogs remain reachable when they are wider than the viewport", () => {
  assert.deepEqual(
    clampDialogPosition(
      { left: 240, top: 120 },
      { width: 900, height: 700 },
      { width: 600, height: 500 },
      12,
    ),
    { left: 12, top: 12 },
  );
});

// TradingView, windows of 1300x800, 1300x660 and 1400x900 (2026-12-22).
test("a dialog that grows keeps its corner and moves only as far as it has to", () => {
  const at = { left: 460, top: 244 };
  assert.equal(fitDialogPosition(at, { width: 453, height: 499 }, { width: 1300, height: 800 }), at);
  assert.deepEqual(
    fitDialogPosition({ left: 760, top: 424 }, { width: 380, height: 499 }, { width: 1300, height: 800 }),
    { left: 760, top: 301 },
  );
  assert.deepEqual(
    fitDialogPosition({ left: 880, top: 102 }, { width: 453, height: 499 }, { width: 1300, height: 800 }),
    { left: 847, top: 102 },
  );
  assert.deepEqual(
    fitDialogPosition({ left: 460, top: 182 }, { width: 380, height: 597 }, { width: 1300, height: 660 }),
    { left: 460, top: 63 },
  );
});

test("a dialog as tall as the window allows stands in the middle", () => {
  assert.deepEqual(
    fitDialogPosition({ left: 474, top: 201 }, { width: 452, height: 860 }, { width: 1400, height: 900 }),
    { left: 474, top: 20 },
  );
});

test("svg icons inside buttons are treated as no-drag controls", () => {
  const svgPathTarget = {
    closest(selector: string) {
      return selector.includes("button") ? { tagName: "BUTTON" } : null;
    },
  } as unknown as EventTarget;

  assert.equal(isDialogInteractiveTarget(svgPathTarget), true);
});

test("non-element dialog targets can still start dragging", () => {
  assert.equal(isDialogInteractiveTarget({} as EventTarget), false);
  assert.equal(isDialogInteractiveTarget(null), false);
});
