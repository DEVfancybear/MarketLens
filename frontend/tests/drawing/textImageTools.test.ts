import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing } from "../../src/types/drawing";
import { decodeDrawing } from "../../src/components/chart/drawing/persistence/drawingCodec";
import {
  DEFAULT_IMAGE_SIZE,
  imageRect,
  resizedImageRect,
} from "../../src/components/chart/drawing/tools/plugins/ImageTool";
import { layoutTextBox, TEXT_BOX_PADDING } from "../../src/components/chart/drawing/tools/plugins/TextTool";
import { getTool } from "../../src/components/chart/drawing/tools/ToolRegistry";
import {
  decodeDrawingToolPreferences,
  hiddenChartLayers,
} from "../../src/components/chart/drawing/settings/drawingToolPreferences";
import { resolveDrawingProperty } from "../../src/types/drawingToolManifest";

const identity = (value: number) => value;

function image(extra: Partial<Drawing> = {}): Drawing {
  return {
    id: "img",
    tool: "image",
    color: "#2962ff",
    lineWidth: 1,
    points: [{ time: 100, price: 50 }],
    content: { kind: "image" },
    ...extra,
  };
}

test("codec migrates the legacy two-corner image box to its centre", () => {
  const result = decodeDrawing({
    id: "legacy-image",
    tool: "image",
    color: "#2962ff",
    lineWidth: 1,
    points: [
      { time: 100, price: 10 },
      { time: 200, price: 30 },
    ],
    content: { kind: "image" },
  });
  assert.ok(result.drawing);
  assert.deepEqual(result.drawing.points, [{ time: 150, price: 20 }]);
});

test("codec keeps a bounded imageSize only on image drawings", () => {
  const huge = decodeDrawing({ ...image(), imageSize: { width: 99_999, height: 2 } });
  assert.deepEqual(huge.drawing?.imageSize, { width: 4000, height: 8 });
  const bad = decodeDrawing({ ...image(), imageSize: { width: -1, height: 10 } });
  assert.equal(bad.drawing?.imageSize, undefined);
  const onText = decodeDrawing({
    id: "t",
    tool: "text",
    color: "#2962ff",
    lineWidth: 1,
    points: [{ time: 1, price: 1 }],
    imageSize: { width: 20, height: 20 },
  });
  assert.equal(onText.drawing?.imageSize, undefined);
});

test("codec keeps textOrigin only when it is the TradingView top-left origin", () => {
  const base = { id: "t", tool: "text", color: "#2962ff", lineWidth: 1, points: [{ time: 1, price: 1 }] };
  assert.equal(decodeDrawing({ ...base, textOrigin: "top-left" }).drawing?.textOrigin, "top-left");
  assert.equal(decodeDrawing({ ...base, textOrigin: "centre" }).drawing?.textOrigin, undefined);
});

test("image corner drag keeps the aspect ratio and the opposite corner fixed", () => {
  // Measured on tradingview.com 2026-12-04: dragging the bottom-right corner of
  // a 200x100 picture by +80 px gives 280x140 with the top-left corner fixed.
  const original = { x: 0, y: 0, w: 200, h: 100 };
  assert.deepEqual(resizedImageRect(original, { x: 280, y: 100 }), { x: 0, y: 0, w: 280, h: 140 });
  // Dragging the top-left corner up-left keeps the bottom-right corner.
  const grown = resizedImageRect(original, { x: -100, y: 0 });
  assert.equal(grown.x + grown.w, 200);
  assert.equal(grown.y + grown.h, 100);
  assert.equal(grown.w / grown.h, 2);
});

test("image is centred on its single anchor with its CSS-pixel size", () => {
  assert.deepEqual(imageRect(image(), identity, identity), {
    x: 100 - DEFAULT_IMAGE_SIZE.width / 2,
    y: 50 - DEFAULT_IMAGE_SIZE.height / 2,
    w: DEFAULT_IMAGE_SIZE.width,
    h: DEFAULT_IMAGE_SIZE.height,
  });
});

test("image transform commits a new centre point and a rounded pixel size", () => {
  const adapter = getTool("image");
  assert.ok(adapter?.settleTransform);
  const drawing = image();
  // Grab the bottom-right corner (200,100) and pull it to (240,100).
  const live = adapter.moveAnchor(drawing.points, 2, { time: 240, price: 100 });
  const settled = adapter.settleTransform(drawing, live, {
    toX: identity,
    toY: identity,
    fromXY: (x, y) => ({ time: x, price: y }),
    paneTop: 0,
  });
  assert.deepEqual(settled, {
    points: [{ time: 120, price: 60 }],
    imageSize: { width: 240, height: 120 },
  });
});

test("TradingView text box: top-left at the anchor, line height = font size, 2 px padding", () => {
  const drawing: Drawing = {
    id: "text",
    tool: "text",
    color: "#2962ff",
    lineWidth: 2,
    points: [{ time: 1, price: 1 }],
    text: "ab\ncd",
    textOrigin: "top-left",
  };
  const layout = layoutTextBox(drawing, 400, 300);
  assert.equal(layout.x, 400);
  assert.equal(layout.y, 300);
  assert.equal(layout.fontSize, 14);
  assert.equal(layout.lineHeight, 14);
  assert.equal(layout.h, 2 * 14 + TEXT_BOX_PADDING * 2);
  assert.equal(layout.textX, 400 + TEXT_BOX_PADDING);
  assert.deepEqual(layout.lines, ["ab", "cd"]);
});

test("text defaults resolve to TradingView's measured values", () => {
  const drawing: Drawing = {
    id: "text",
    tool: "text",
    color: "#2962ff",
    lineWidth: 2,
    points: [{ time: 1, price: 1 }],
  };
  assert.equal(resolveDrawingProperty(drawing, "fontSize"), 14);
  assert.equal(resolveDrawingProperty(drawing, "textBackgroundColor"), "rgba(41, 98, 255, 0.25)");
  assert.equal(resolveDrawingProperty(drawing, "textBorderColor"), "#707070");
});

test("hide modes map to chart layers like TradingView's Hide menu", () => {
  assert.deepEqual(hiddenChartLayers({ hideScope: "drawings", hideActive: false }), {
    drawings: false,
    indicators: false,
    positions: false,
  });
  assert.deepEqual(hiddenChartLayers({ hideScope: "indicators", hideActive: true }), {
    drawings: false,
    indicators: true,
    positions: false,
  });
  assert.deepEqual(hiddenChartLayers({ hideScope: "all", hideActive: true }), {
    drawings: true,
    indicators: true,
    positions: true,
  });
});

test("lock and hide modes are decoded from synced preferences", () => {
  const decoded = decodeDrawingToolPreferences({
    version: 1,
    lockDrawings: true,
    hideScope: "positions",
    hideActive: true,
  });
  assert.equal(decoded.lockDrawings, true);
  assert.equal(decoded.hideScope, "positions");
  assert.equal(decoded.hideActive, true);
  const unsafe = decodeDrawingToolPreferences({
    version: 1,
    lockDrawings: "yes",
    hideScope: "everything",
    hideActive: 1,
  });
  assert.equal(unsafe.lockDrawings, false);
  assert.equal(unsafe.hideScope, "drawings");
  assert.equal(unsafe.hideActive, false);
});
