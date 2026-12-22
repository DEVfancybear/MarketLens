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

function positionDrawing(id: string, entry: number, target: number, stop: number): Drawing {
  return {
    id,
    tool: "long",
    color: "#089981",
    lineWidth: 1,
    alwaysShowStats: true,
    points: [
      { time: 100, price: entry },
      { time: 600, price: target },
      { time: 600, price: stop },
    ],
  };
}

test("a position scrolled out of the pane draws no stats labels", () => {
  // Production 2026-12-07 (ETHUSDm 1m): a closed Long far above and left of the
  // visible range pinned its three labels to the pane's top-left corner, over the legend.
  const { context, calls } = clipTrackingContext();
  renderDrawing(context, positionDrawing("off-pane-long", -300, -400, -250), projector, false);
  const statsText = calls.filter((call) => call.name === "fillText" && call.clipped);
  assert.deepEqual(statsText.map((call) => call.args[0]), []);
});

test("stats labels pinned to the pane edge are stacked, not drawn over each other", () => {
  const { context, calls } = clipTrackingContext();
  // Target and entry above the pane, stop visible: target and middle labels both pin to the top.
  renderDrawing(context, positionDrawing("pinned-long", -50, -150, 300), projector, false);
  const boxes = calls
    .filter((call) => call.name === "roundRect" && call.clipped)
    .map((call) => call.args as number[]);
  assert.equal(boxes.length, 3, "target, middle and stop labels");
  for (const [i, a] of boxes.entries()) {
    assert.ok(a[1] >= 0 && a[1] + a[3] <= 570, `label ${i} stays inside the pane`);
    for (const b of boxes.slice(i + 1)) {
      const overlapY = a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
      const overlapX = a[0] < b[0] + b[2] && b[0] < a[0] + a[2];
      assert.ok(!(overlapX && overlapY), `labels ${JSON.stringify(a)} and ${JSON.stringify(b)} overlap`);
    }
  }
});

test("stats labels of a position inside the pane keep their TradingView places", () => {
  const { context, calls } = clipTrackingContext();
  renderDrawing(context, positionDrawing("inside-long", 300, 200, 350), projector, false);
  const tops = calls
    .filter((call) => call.name === "roundRect" && call.clipped)
    .map((call) => (call.args as number[])[1])
    .sort((a, b) => a - b);
  // Target on top of the box (200 - 20), middle centred on the entry (300 - 32 / 2),
  // stop right under the box: TradingView, charting library 2026-12-22.
  assert.deepEqual(tops, [180, 284, 350]);
});

test("labels wider than the box: the middle label moves into the larger zone like TradingView", () => {
  // User report 2026-12-11 (USDCHFm 1h): an 80 px box with target 80 and stop 39 ticks.
  // TradingView: target/stop labels stand 6 + 8 px off the box and the middle label sits
  // 6 + 8 px off the entry, inside the larger (target) zone.
  const { context, calls } = clipTrackingContext();
  const narrow = { ...positionDrawing("narrow-long", 300, 220, 339) };
  narrow.points = [
    { time: 300, price: 300 },
    { time: 380, price: 220 },
    { time: 380, price: 339 },
  ];
  renderDrawing(context, narrow, projector, false);
  const tops = calls
    .filter((call) => call.name === "roundRect" && call.clipped)
    .map((call) => (call.args as number[])[1])
    .sort((a, b) => a - b);
  // target 220 - 14 - 20, middle centred at 300 - (32 / 2 + 14), stop 339 + 14.
  assert.deepEqual(tops, [186, 254, 353]);
});

test("Short labels mirror Long: stop above, target below, middle into the larger zone", () => {
  // TradingView charting library 2026-12-11, short_position: the stop label sits above the box,
  // the target label below it; with labels wider than the box the middle label leaves the
  // entry towards the larger zone (stop when the stop is farther, target otherwise).
  const tops = (entry: number, target: number, stop: number) => {
    const { context, calls } = clipTrackingContext();
    const short: Drawing = {
      ...positionDrawing("narrow-short", entry, target, stop),
      tool: "short",
      points: [
        { time: 300, price: entry },
        { time: 380, price: target },
        { time: 380, price: stop },
      ],
    };
    renderDrawing(context, short, projector, false);
    return calls
      .filter((call) => call.name === "roundRect" && call.clipped)
      .map((call) => (call.args as number[])[1])
      .sort((a, b) => a - b);
  };
  // Stop 80 above, target 39 below: stop 220 - 14 - 20, middle 300 - 30 - 16, target 339 + 14.
  assert.deepEqual(tops(300, 339, 220), [186, 254, 353]);
  // Target 80 below, stop 39 above: stop 261 - 34, middle 300 + 30 - 16, target 380 + 14.
  assert.deepEqual(tops(300, 380, 261), [227, 314, 394]);
});

test("a box of a few pixels keeps Target and Stop readable above the middle label", () => {
  // User report 2026-12-22 (USDCADm 1W): a 1m position on the weekly chart. TradingView lets
  // the labels cover each other there, but paints the middle one first.
  const { context, calls } = clipTrackingContext();
  const tiny = positionDrawing("tiny-long", 300, 292, 304);
  tiny.points = [{ time: 300, price: 300 }, { time: 301, price: 292 }, { time: 301, price: 304 }];
  renderDrawing(context, tiny, projector, false);
  const texts = calls.filter((call) => call.name === "fillText" && call.clipped).map((call) => String(call.args[0]));
  assert.deepEqual(texts.map((text) => text.split(":")[0]), [
    "Open PnL", "Risk/reward ratio", "Target", "Stop",
  ]);
  const boxes = calls.filter((call) => call.name === "roundRect" && call.clipped).map((call) => call.args as number[]);
  assert.deepEqual(boxes.map(([, y, , h]) => [y, h]), [[254, 32], [258, 20], [318, 20]]);
});

test("stats label lines are as high as their font size", () => {
  const heights = (fontSize: number) => {
    const { context, calls } = clipTrackingContext();
    renderDrawing(context, { ...positionDrawing("font-long", 300, 200, 350), fontSize }, projector, false);
    return calls.filter((call) => call.name === "roundRect" && call.clipped).map((call) => (call.args as number[])[3]);
  };
  // Middle, target, stop on the charting library (2026-12-22).
  assert.deepEqual(heights(12), [32, 20, 20]);
  assert.deepEqual(heights(20), [53, 33, 33]);
});

test("position price-axis badges outside the visible price range are not pinned to the scale edge", () => {
  // Production 2026-12-07 (ETHUSDm 1m): the stop of a Long far above the view showed as a
  // "1523.44" badge at the top of the price scale.
  const offscreen = clipTrackingContext();
  renderDrawing(offscreen.context, positionDrawing("off-scale-long", -300, -400, -250), projector, true);
  assert.deepEqual(
    offscreen.calls.filter((call) => call.name === "fillText" && !call.clipped).map((call) => call.args[0]),
    [],
  );
  const band = offscreen.calls.filter((call) => call.name === "fillRect" && !call.clipped);
  assert.ok(band.every((call) => (call.args[3] as number) <= 0), "no selection band on the scale");

  // Target above the pane, entry and stop visible: only those two badges, band from the top.
  const partial = clipTrackingContext();
  renderDrawing(partial.context, positionDrawing("partly-off-scale-long", 300, -150, 350), projector, true);
  assert.deepEqual(
    partial.calls.filter((call) => call.name === "fillText" && !call.clipped).map((call) => call.args[0]),
    ["300.00", "350.00"],
  );
  const bandRect = partial.calls.find((call) => call.name === "fillRect" && !call.clipped)?.args as number[];
  assert.deepEqual([bandRect[1], bandRect[1] + bandRect[3]], [0, 350]);
});

test("with indicator panes below, drawings stay in the price pane and time badges on the time scale", () => {
  // Live test 2026-12-12 (AUDJPYm 15m, all eight indicators): Fib levels and position zones of
  // the price pane were drawn over the VSA pane below it. The canvas covers the price pane,
  // every pane below it and the time scale; the price pane is 300 of the 570 px above the scale.
  const withPanes: Projector = { ...projector, paneHeight: 300 };
  const { context, calls } = clipTrackingContext();
  renderDrawing(
    context,
    { id: "pane-clip-cross-panes", tool: "crossLine", color: "#f23645", lineWidth: 1, points: [{ time: 400, price: 280 }] },
    withPanes,
    true,
  );
  const clipRect = calls.find((call) => call.name === "rect");
  assert.deepEqual(clipRect?.args, [0, 0, 726, 300]);
  const verticals = calls.filter((call) => call.name === "lineTo" && call.clipped && call.args[0] === 400.5);
  assert.ok(verticals.length > 0 && verticals.every((call) => call.args[1] === 300), "the vertical line ends at the price pane");
  const badgeTops = calls
    .filter((call) => call.name === "moveTo" && !call.clipped)
    .map((call) => call.args[1] as number);
  // Price badge clamped inside the price pane (280 - 10 = 270), time badge on the scale (570 + 5).
  assert.ok(badgeTops.includes(270), `price badge top in ${badgeTops}`);
  assert.ok(badgeTops.includes(575), `time badge top in ${badgeTops}`);
});

test("a vertical line crosses the indicator panes down to the time scale", () => {
  // tradingview.com 2026-12-12 (AUDJPY 15m + RSI): Vertical line runs through the RSI pane to
  // the time scale; Crossline (test above) stays in the price pane.
  const withPanes: Projector = { ...projector, paneHeight: 300 };
  const { context, calls } = clipTrackingContext();
  renderDrawing(
    context,
    { id: "pane-clip-vertical", tool: "vertical", color: "#2962ff", lineWidth: 1, points: [{ time: 400, price: 280 }] },
    withPanes,
    true,
  );
  const clipRect = calls.find((call) => call.name === "rect");
  assert.deepEqual(clipRect?.args, [0, 0, 726, 570]);
  const verticals = calls.filter((call) => call.name === "lineTo" && call.clipped && call.args[0] === 400.5);
  assert.ok(verticals.length > 0 && verticals.every((call) => call.args[1] === 570), "the line ends at the time scale");
  const badgeTops = calls
    .filter((call) => call.name === "moveTo" && !call.clipped)
    .map((call) => call.args[1] as number);
  assert.ok(badgeTops.includes(575), `time badge top in ${badgeTops}`);
});
