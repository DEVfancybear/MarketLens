import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing } from "../../src/types/drawing";
import { renderDrawing, type Projector } from "../../src/components/chart/drawing/drawingRenderer";
import { hitTest } from "../../src/components/chart/drawing/hittest/HitTestEngine";
import { drawingAlertTargets } from "../../src/components/chart/drawing/alerts/drawingAlertCapabilities";
import {
  clampToPane,
  drawingCanvasToY,
  drawingPaneOwners,
  isInDrawingPane,
  type DrawingPaneResolver,
  type DrawingPaneSpace,
} from "../../src/components/chart/drawing/coordinates/drawingPanes";

// Canvas 600 px: price pane 0-400 (price = 500 - y), RSI pane 401-572 on a
// 0-100 scale (100 at its top), time scale 572-600.
const PRICE: DrawingPaneSpace = { top: 0, height: 400, toLocalY: (v) => 500 - v, valueAtLocalY: (y) => 500 - y };
const RSI: DrawingPaneSpace = {
  top: 401,
  height: 171,
  toLocalY: (v) => (100 - v) * 1.71,
  valueAtLocalY: (y) => 100 - y / 1.71,
};
const panes: DrawingPaneResolver = {
  space: (owner) => (owner === undefined ? PRICE : owner === "rsi" ? RSI : null),
  ownerAt: (y) => (y >= 0 && y <= 400 ? { owner: undefined } : y >= 401 && y <= 572 ? { owner: "rsi" } : null),
  signature: (owners) => [...owners].join(","),
};
const priceToY = PRICE.toLocalY;
const toX = (time: number) => time;

function line(id: string, points: Drawing["points"], owner?: string): Drawing {
  return {
    id,
    tool: "trendline",
    color: "#2962ff",
    lineWidth: 2,
    points,
    ...(owner ? { ownerIndicatorId: owner } : {}),
  } as Drawing;
}

test("an indicator's drawing is projected on its scale in its pane", () => {
  const rsiLine = line("a", [{ time: 100, price: 70 }, { time: 300, price: 30 }], "rsi");
  const toY = drawingCanvasToY(rsiLine, priceToY, panes)!;
  assert.equal(Math.round(toY(70)!), Math.round(401 + 30 * 1.71));
  assert.equal(toY(100), 401);
  // Price drawings keep the price projection; an indicator off the chart hides its drawings.
  assert.equal(drawingCanvasToY(line("b", []), priceToY, panes), priceToY);
  assert.equal(drawingCanvasToY(line("c", [], "gone"), priceToY, panes), null);
  assert.equal(drawingCanvasToY(rsiLine, priceToY, undefined), null);
  assert.deepEqual([...drawingPaneOwners([rsiLine, line("b", []), rsiLine])], ["rsi"]);
});

test("a point is kept inside its pane and a drawing is hit only there", () => {
  assert.equal(clampToPane(120, RSI), 401);
  assert.equal(clampToPane(700, RSI), 572);
  assert.equal(clampToPane(450, RSI), 450);
  const rsiLine = line("a", [{ time: 100, price: 70 }, { time: 300, price: 30 }], "rsi");
  assert.equal(isInDrawingPane(rsiLine, 450, panes), true);
  assert.equal(isInDrawingPane(rsiLine, 300, panes), false);
  assert.equal(isInDrawingPane(line("b", []), 300, panes), true);
  assert.equal(isInDrawingPane(line("b", []), 450, panes), false);
});

test("hit testing uses each drawing's pane", () => {
  // Both lines pass through canvas y 500 at x 200 in raw price terms; only
  // the RSI line is really drawn there.
  const rsiLine = line("rsi-line", [{ time: 100, price: 50 }, { time: 300, price: 50 }], "rsi");
  const priceLine = line("price-line", [{ time: 100, price: 0 }, { time: 300, price: 0 }]);
  const rsiY = 401 + 50 * 1.71;
  const pointer = { time: 200, price: 500 - rsiY };
  const hit = hitTest([priceLine, rsiLine], pointer, toX, priceToY, { panes });
  assert.equal(hit?.drawing.id, "rsi-line");
  // Without panes (no chart) the indicator drawing cannot be placed.
  assert.equal(hitTest([rsiLine], pointer, toX, priceToY)?.drawing.id, undefined);
});

test("rendering moves the canvas to the pane and clips at its bottom", () => {
  const calls: { name: string; args: unknown[] }[] = [];
  const context = new Proxy({ canvas: { width: 800, height: 600 } } as Record<string, unknown>, {
    get(object, property) {
      if (property in object) return object[property as string];
      return (...args: unknown[]) => {
        calls.push({ name: String(property), args });
      };
    },
    set(object, property, value) {
      object[property as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  const projector: Projector = {
    toX,
    toY: priceToY,
    width: 800,
    height: 600,
    priceScaleWidth: 60,
    timeScaleHeight: 28,
    paneHeight: 400,
    panes,
  };
  renderDrawing(context, line("a", [{ time: 100, price: 100 }, { time: 300, price: 0 }], "rsi"), projector, false);
  const translate = calls.find((call) => call.name === "translate");
  assert.deepEqual(translate?.args, [0, 401]);
  const clip = calls.find((call) => call.name === "rect");
  assert.deepEqual(clip?.args, [0, 0, 740, 171]);
  // The line runs from the pane top (RSI 100) to its bottom (RSI 0), pane-local.
  const moveTo = calls.find((call) => call.name === "moveTo");
  const lineTo = calls.find((call) => call.name === "lineTo");
  assert.equal(moveTo?.args[1], 0);
  assert.equal(Math.round(Number(lineTo?.args[1])), 171);

  calls.length = 0;
  renderDrawing(context, line("b", [{ time: 100, price: 1 }, { time: 300, price: 2 }], "gone"), projector, false);
  assert.equal(calls.length, 0);
});

test("only time alerts are offered on a drawing in an indicator pane", () => {
  const rsiLine = line("a", [{ time: 100, price: 70 }, { time: 300, price: 30 }], "rsi");
  assert.ok(drawingAlertTargets(line("b", rsiLine.points), 0).length > 0);
  assert.deepEqual(drawingAlertTargets(rsiLine, 0), []);
});
