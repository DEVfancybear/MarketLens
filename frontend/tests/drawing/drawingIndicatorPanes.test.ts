import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing } from "../../src/types/drawing";
import { renderDrawing, type Projector } from "../../src/components/chart/drawing/drawingRenderer";
import { TransformSession } from "../../src/components/chart/drawing/interaction/TransformSession";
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

function recordingContext() {
  const calls: { name: string; args: unknown[] }[] = [];
  const context = new Proxy({ canvas: { width: 800, height: 771 } } as Record<string, unknown>, {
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
  return { calls, context };
}

// TradingView draws in every pane, also one moved above the price pane: the
// canvas reaches up over it and coordinates there are negative.
const ABOVE: DrawingPaneSpace = { ...RSI, top: -171, height: 170 };
const panesAbove: DrawingPaneResolver = {
  space: (owner) => (owner === undefined ? PRICE : owner === "rsi" ? ABOVE : null),
  ownerAt: (y) => (y >= -171 && y < -1 ? { owner: "rsi" } : y >= 0 && y <= 400 ? { owner: undefined } : null),
  signature: (owners) => [...owners].join(","),
};
const aboveProjector: Projector = {
  toX,
  toY: priceToY,
  width: 800,
  height: 600,
  top: -171,
  priceScaleWidth: 60,
  timeScaleHeight: 28,
  paneHeight: 400,
  panes: panesAbove,
};

test("a pane above the price pane is drawn at negative coordinates", () => {
  const { calls, context } = recordingContext();
  renderDrawing(context, line("a", [{ time: 100, price: 100 }, { time: 300, price: 0 }], "rsi"), aboveProjector, false);
  assert.deepEqual(calls.find((call) => call.name === "translate")?.args, [0, -171]);
  assert.deepEqual(calls.find((call) => call.name === "rect")?.args, [0, 0, 740, 170]);
  assert.equal(Math.round(drawingCanvasToY(line("b", [], "rsi"), priceToY, panesAbove)!(50)!), Math.round(-171 + 50 * 1.71));
  assert.equal(isInDrawingPane(line("b", [], "rsi"), -100, panesAbove), true);
});

test("a vertical line runs through the panes above the price pane too", () => {
  const { calls, context } = recordingContext();
  const vertical = { ...line("v", [{ time: 200, price: 100 }]), tool: "vertical" } as Drawing;
  renderDrawing(context, vertical, aboveProjector, false);
  // Clipped from the canvas top down to the time scale, stroked from there.
  assert.deepEqual(calls.find((call) => call.name === "rect")?.args, [0, -171, 740, 572 + 171]);
  assert.equal(calls.find((call) => call.name === "moveTo")?.args[1], -171);
});

test("drawings of a hidden price pane (another pane maximized) are not shown", () => {
  const maximized: DrawingPaneResolver = { ...panes, space: (owner) => (owner === "rsi" ? RSI : null) };
  const { calls, context } = recordingContext();
  renderDrawing(context, line("p", [{ time: 100, price: 100 }, { time: 300, price: 0 }]), { ...aboveProjector, top: 0, panes: maximized }, false);
  assert.equal(calls.length, 0);
  assert.equal(drawingCanvasToY(line("p", []), priceToY, maximized), null);
  assert.ok(drawingCanvasToY(line("r", [], "rsi"), priceToY, maximized));
});

test("a selection moved across panes keeps each drawing's screen offset", () => {
  const priceLine = line("price-line", [{ time: 100, price: 300 }, { time: 300, price: 200 }]);
  const rsiLine = line("rsi-line", [{ time: 100, price: 70 }, { time: 300, price: 30 }], "rsi");
  // Same canvas y on the target pane's scale (TradingView: 70 px on both panes).
  const map = (owner: string | undefined, point: { time: number; price: number }) => {
    const y = PRICE.toLocalY(point.price)!;
    const target = owner === "rsi" ? RSI : PRICE;
    return { time: point.time, price: target.valueAtLocalY(PRICE.top + y - target.top)! };
  };
  const session = new TransformSession({
    drawing: priceLine,
    dragStart: { time: 150, price: 250 },
    anchorIndex: -1,
    mode: "move",
    selectedDrawings: [priceLine, rsiLine],
    otherPanes: { owners: new Map([["rsi-line", "rsi"]]), map },
  });
  // 70 px down on the price scale (1 price per px).
  const moved = session.update({ time: 160, price: 180 });
  assert.deepEqual(moved.get("price-line")?.map((point) => point.price), [230, 130]);
  const rsiMoved = moved.get("rsi-line")!;
  assert.deepEqual(rsiMoved.map((point) => Math.round(RSI.toLocalY(point.price)! - RSI.toLocalY(70)!)), [70, 70 + Math.round(40 * 1.71)]);
  assert.equal(rsiMoved[0].time - 100, moved.get("price-line")![0].time - 100);
});
