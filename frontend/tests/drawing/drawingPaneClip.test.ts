import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing } from "../../src/types/drawing";
import { renderDrawing, type Projector } from "../../src/components/chart/drawing/drawingRenderer";

/**
 * Records every canvas call together with whether a clip was active, so the
 * test can tell drawing-body pixels (must stay inside the pane) from axis
 * badges (must be painted on the scales, outside the clip).
 */
function clipTrackingContext() {
  const calls: { name: string; args: unknown[]; clipped: boolean }[] = [];
  const clipStack: boolean[] = [];
  let clipped = false;
  const target: Record<string, unknown> = {
    canvas: { width: 800, height: 600 },
    measureText: (text: string) => ({
      width: text.length * 7,
      actualBoundingBoxAscent: 9,
      actualBoundingBoxDescent: 3,
    }),
  };
  const context = new Proxy(target, {
    get(object, property) {
      if (property in object) return object[property as string];
      return (...args: unknown[]) => {
        const name = String(property);
        if (name === "save") clipStack.push(clipped);
        if (name === "restore") clipped = clipStack.pop() ?? false;
        if (name === "clip") clipped = true;
        calls.push({ name, args, clipped });
      };
    },
    set(object, property, value) {
      object[property as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { context, calls };
}

// 800x600 canvas = 726x570 pane + 74px price scale (PRICE_SCALE_MIN_WIDTH) + 30px time scale.
const projector: Projector = {
  toX: (time) => time,
  toY: (price) => price,
  width: 800,
  height: 600,
  priceScaleWidth: 74,
  timeScaleHeight: 30,
  market: { symbol: "TEST", candles: [], pricePrecision: 2 },
};

const ray: Drawing = {
  id: "pane-clip-ray",
  tool: "ray",
  color: "#2962ff",
  lineWidth: 2,
  extend: "right",
  showPriceLabels: true,
  points: [
    { time: 100, price: 300 },
    { time: 200, price: 250 },
  ],
};

test("renderDrawing clips a ray to the pane and paints its price badges on the scale", () => {
  const { context, calls } = clipTrackingContext();
  renderDrawing(context, ray, projector, false);

  const clipRect = calls.find((call) => call.name === "rect");
  assert.deepEqual(clipRect?.args, [0, 0, 726, 570]);

  const strokes = calls.filter((call) => call.name === "stroke");
  assert.ok(strokes.length > 0);
  assert.ok(strokes.every((call) => call.clipped), "the ray body is clipped to the pane");

  const labels = calls.filter((call) => call.name === "fillText");
  assert.deepEqual(labels.map((call) => call.args[0]), ["300.00", "250.00"]);
  assert.ok(labels.every((call) => !call.clipped), "price badges are painted outside the clip");
  const badgeRects = calls.filter((call) => call.name === "moveTo" && !call.clipped);
  assert.ok(badgeRects.every((call) => (call.args[0] as number) >= 726), "badges sit on the price scale");
});

test("horizontal and vertical line badges are deferred past the pane clip", () => {
  const { context, calls } = clipTrackingContext();
  renderDrawing(
    context,
    { id: "pane-clip-cross", tool: "crossLine", color: "#f23645", lineWidth: 1, points: [{ time: 400, price: 200 }] },
    projector,
    false,
  );
  const labels = calls.filter((call) => call.name === "fillText");
  assert.equal(labels.length, 2, "one price badge and one time badge");
  assert.ok(labels.every((call) => !call.clipped));
  const lines = calls.filter((call) => call.name === "lineTo" && call.clipped);
  assert.ok(lines.some((call) => call.args[0] === 726), "the horizontal line ends at the pane edge");
});

test("position tool price-axis labels stay on the scale", () => {
  const { context, calls } = clipTrackingContext();
  renderDrawing(
    context,
    {
      id: "pane-clip-long",
      tool: "long",
      color: "#089981",
      lineWidth: 1,
      points: [
        { time: 100, price: 300 },
        { time: 900, price: 200 },
        { time: 900, price: 350 },
      ],
    },
    projector,
    true,
  );
  const axisFills = calls.filter((call) => call.name === "fillRect" && !call.clipped);
  // Selection band plus target / entry / stop labels.
  assert.equal(axisFills.length, 4);
  assert.ok(axisFills.every((call) => (call.args[0] as number) >= 726));
  const zoneFills = calls.filter((call) => call.name === "fillRect" && call.clipped);
  assert.ok(zoneFills.length >= 2, "the profit and stop zones are clipped to the pane");
});

test("without measured scales renderDrawing draws directly and does not clip", () => {
  const { context, calls } = clipTrackingContext();
  renderDrawing(
    context,
    ray,
    { toX: projector.toX, toY: projector.toY, width: 800, height: 600 },
    false,
  );
  assert.equal(calls.some((call) => call.name === "clip"), false);
  assert.equal(calls.filter((call) => call.name === "fillText").length, 2);
});
