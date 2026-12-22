import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Time } from "lightweight-charts";
import {
  PINE_PLOT_PRICE_LINE_DASH,
  PinePlotLinePrimitive,
  pinePlotCircleRadius,
  pinePlotCrispOffset,
  pinePlotCrossRects,
  pinePlotDiamondRows,
  steppedPinePlotItems,
  usesPinePlotLineRenderer,
  walkPinePlotLine,
  type PinePlotLineItem,
  type PinePlotLineSink,
} from "../../src/components/chart/pinePlotLinePrimitive";
import { tradingViewDashPattern } from "../../src/components/chart/dashPattern";

type Command = [string, ...(number | string)[]];

function record(items: readonly (PinePlotLineItem | null)[], barSpacing: number, dashPattern: number[] = []) {
  const commands: Command[] = [];
  const sink: PinePlotLineSink = {
    beginStroke: (color, offset) => commands.push(["begin", color, offset]),
    moveTo: (x, y) => commands.push(["M", x, y]),
    lineTo: (x, y) => commands.push(["L", x, y]),
    endStroke: () => commands.push(["stroke"]),
  };
  walkPinePlotLine(items, barSpacing, dashPattern, sink);
  return commands;
}

const red = "#F23645";
const blue = "#2962FF";

it("reprojects visible points and clears stale colours and gaps across interval switches", () => {
  const plot = new PinePlotLinePrimitive();
  const strokes: Command[] = [];
  const context = {
    save() {}, restore() {}, scale() {}, setLineDash() {}, beginPath() {}, stroke() {},
    strokeStyle: "",
    moveTo(x: number, y: number) { strokes.push(["M", x, y, this.strokeStyle]); },
    lineTo(x: number, y: number) { strokes.push(["L", x, y, this.strokeStyle]); },
  };
  let offset = 0;
  plot.attached({
    requestUpdate() {},
    chart: { timeScale: () => ({
      getVisibleRange: () => ({ from: 1, to: 5 }),
      logicalToCoordinate: (x: number) => 4 * x,
      timeToCoordinate: (x: number) => x * 4 + offset,
    }) },
    series: { priceToCoordinate: (y: number) => y },
  } as unknown as Parameters<typeof plot.attached>[0]);
  const draw = () => {
    strokes.length = 0;
    const renderer = plot.paneViews()[0].renderer()!;
    renderer.draw({
      useBitmapCoordinateSpace: (fn: (scope: object) => void) =>
        fn({ context, bitmapSize: { height: 200 }, horizontalPixelRatio: 1, verticalPixelRatio: 1 }),
    } as unknown as Parameters<typeof renderer.draw>[0]);
  };
  const points = [1, 2, 3, 4].map(x => ({ time: x as Time, value: x * 2 }));
  const style = { color: red, lineStyle: 0, lineWidth: 1 };
  plot.update(points, style);
  draw();
  assert.deepEqual(strokes.at(-1), ["L", 16, 8, red]);
  offset = 2;
  plot.update([points[0], { ...points[1], runStart: true, value: 9 }], { ...style, color: blue });
  draw();
  assert.deepEqual(strokes.filter(s => s[0] === "L"), [["L", 7, 2, blue], ["L", 11, 9, blue]]);
  plot.update(points, style);
  draw();
  assert.deepEqual(strokes.filter(s => s[0] === "L"), [["L", 10, 4, red], ["L", 14, 6, red], ["L", 18, 8, red]]);
});

describe("walkPinePlotLine (TradingView plot renderer geometry)", () => {
  it("draws an isolated value as a dash half a bar long centred on the bar", () => {
    // TradingView: moveTo(x - spacing/4), lineTo(x + spacing/4) with round caps;
    // measured 8/10/14/22 px at width 8 and spacing 3/6/14/30.
    for (const spacing of [3, 6, 14, 30]) {
      assert.deepEqual(record([{ x: 100, y: 50, color: red }], spacing), [
        ["begin", red, 0],
        ["M", 100, 50],
        ["M", 100 - spacing / 4, 50],
        ["L", 100 + spacing / 4, 50],
        ["stroke"],
      ]);
    }
  });

  it("joins consecutive values from bar centre to bar centre", () => {
    const commands = record([
      { x: 100, y: 50, color: red },
      { x: 114, y: 50, color: red },
    ], 14);
    assert.deepEqual(commands, [["begin", red, 0], ["M", 100, 50], ["M", 100, 50], ["L", 114, 50], ["stroke"]]);
  });

  it("colours the segment ending on a bar with that bar's colour", () => {
    // Measured: yellow for m < 6, purple from m = 6; the 5 -> 6 segment is purple.
    const commands = record([
      { x: 0, y: 10, color: red },
      { x: 10, y: 10, color: red },
      { x: 20, y: 10, color: blue },
      { x: 30, y: 10, color: blue },
    ], 10);
    assert.deepEqual(commands, [
      ["begin", red, 0], ["M", 0, 10], ["M", 0, 10], ["L", 10, 10], ["stroke"],
      ["begin", blue, 0], ["M", 10, 10], ["L", 20, 10], ["L", 30, 10], ["stroke"],
    ]);
  });

  it("treats a value next to a hole as an isolated dash", () => {
    const commands = record([null, { x: 50, y: 5, color: red }, null], 8);
    assert.deepEqual(commands, [["begin", red, 0], ["M", 50, 5], ["M", 48, 5], ["L", 52, 5], ["stroke"]]);
  });

  it("phases dashes to end on a full dash at the last value and across colour changes", () => {
    const pattern = tradingViewDashPattern(2, 2); // [10, 12]
    const commands = record([
      { x: 0, y: 0, color: red },
      { x: 30, y: 0, color: red },
      { x: 50, y: 0, color: blue },
    ], 10, pattern);
    // total 50, period 22: initial offset = 22 - 50 % 22 - 12 = 4
    assert.deepEqual(commands[0], ["begin", red, 4]);
    // blue starts after 30 px: 30 % 22 + 4 = 12
    assert.deepEqual(commands.find((command) => command[0] === "begin" && command[1] === blue), ["begin", blue, 12]);
  });
});

describe("tradingViewDashPattern", () => {
  it("uses TradingView's ratios per line style", () => {
    assert.deepEqual(tradingViewDashPattern(2, 0), []);
    assert.deepEqual(tradingViewDashPattern(2, 1), [2, 6]);
    assert.deepEqual(tradingViewDashPattern(2, 2), [10, 12]);
    assert.deepEqual(tradingViewDashPattern(2, 3), [12, 12]);
    assert.deepEqual(tradingViewDashPattern(2, 4), [2, 8]);
  });
});

describe("usesPinePlotLineRenderer", () => {
  it("applies to plot() lines only, never to hlines, drawings or histograms", () => {
    assert.equal(usesPinePlotLineRenderer({ type: "line", plot: true }), true);
    assert.equal(usesPinePlotLineRenderer({ plot: true }), true);
    assert.equal(usesPinePlotLineRenderer({ type: "histogram", plot: true }), false);
    assert.equal(usesPinePlotLineRenderer({ type: "line" }), false);
  });
});

describe("TradingView plot types (measured on the RSI pane, 2026-12-11)", () => {
  it("steps: a horizontal run to the next bar, then the jump to its value", () => {
    const stepped = steppedPinePlotItems([
      { x: 0, y: 10, color: red },
      { x: 6, y: 20, color: blue },
      null,
      { x: 18, y: 5, color: red },
    ]);
    assert.deepEqual(stepped, [
      { x: 0, y: 10, color: red },
      { x: 6, y: 10, color: blue },
      { x: 6, y: 20, color: blue },
      null,
      { x: 18, y: 5, color: red },
    ]);
  });

  it("step lines sit on whole device pixels", () => {
    assert.deepEqual([1, 2, 3, 4].map((w) => pinePlotCrispOffset(w, 1)), [0.5, 0, 0.5, 0]);
    // dpr 2: a 1 px line is 2 device pixels wide, already whole.
    assert.equal(pinePlotCrispOffset(1, 2), 0);
    assert.equal(pinePlotCrispOffset(1, 3), 0.5 / 3);
  });

  it("circles are discs 2w + 1 across", () => {
    assert.deepEqual([1, 2, 3, 4].map((w) => 2 * pinePlotCircleRadius(w)), [3, 5, 7, 9]);
  });

  it("cross arms are 3w long and w thick, even widths leaning left / up", () => {
    assert.deepEqual(pinePlotCrossRects(3), [
      { x: -4, y: -1, width: 9, height: 3 },
      { x: -1, y: -4, width: 3, height: 9 },
    ]);
    // Width 2: horizontal arm on columns -3..2, vertical arm on columns -1..0.
    assert.deepEqual(pinePlotCrossRects(2), [
      { x: -3, y: -1, width: 6, height: 2 },
      { x: -1, y: -3, width: 2, height: 6 },
    ]);
    assert.equal(pinePlotCrossRects(4)[0].width, 12);
  });

  it("step-line diamonds match the canvas rows", () => {
    const widths = (w: number) => pinePlotDiamondRows(w).map((row) => row.width);
    assert.deepEqual(widths(1), [3, 5, 7, 9, 9, 9, 7, 5, 3]);
    assert.deepEqual(widths(3), [3, 5, 7, 9, 11, 13, 15, 17, 17, 17, 15, 13, 11, 9, 7, 5, 3]);
    assert.deepEqual([2, 3, 4].map((w) => pinePlotDiamondRows(w).length), [14, 17, 20]);
    // Centred on the value pixel: 4 rows above and below at 1px.
    const rows = pinePlotDiamondRows(1);
    assert.deepEqual([rows[0].y, rows[rows.length - 1].y, rows[0].x, rows[4].x], [-4, 4, -1, -4]);
    // Width 2: the 2 px top sits on the 2 px step line (columns -1..0).
    assert.deepEqual([pinePlotDiamondRows(2)[0].x, pinePlotDiamondRows(2)[0].width], [-1, 2]);
  });

  it("the price line is 1px dotted, 1 on / 3 off", () => {
    assert.deepEqual([...PINE_PLOT_PRICE_LINE_DASH], [1, 3]);
  });
});
