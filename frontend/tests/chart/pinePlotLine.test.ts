import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PINE_PLOT_PRICE_LINE_DASH,
  pinePlotDashPattern,
  pinePlotMarkerSize,
  steppedPinePlotItems,
  usesPinePlotLineRenderer,
  walkPinePlotLine,
  type PinePlotLineItem,
  type PinePlotLineSink,
} from "../../src/components/chart/pinePlotLinePrimitive";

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
    const pattern = pinePlotDashPattern(2, 2); // [10, 12]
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

describe("pinePlotDashPattern", () => {
  it("uses TradingView's ratios per line style", () => {
    assert.deepEqual(pinePlotDashPattern(2, 0), []);
    assert.deepEqual(pinePlotDashPattern(2, 1), [2, 6]);
    assert.deepEqual(pinePlotDashPattern(2, 2), [10, 12]);
    assert.deepEqual(pinePlotDashPattern(2, 3), [12, 12]);
    assert.deepEqual(pinePlotDashPattern(2, 4), [2, 8]);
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

  it("marker sizes follow the line width", () => {
    // Cross: 3x3 at 1px, 9x9 at 3px (half-arm 1 and 4 beside the centre pixel).
    assert.equal(pinePlotMarkerSize("cross", 1), 1);
    assert.equal(pinePlotMarkerSize("cross", 3), 4);
    // Circles: discs 3 and 7 px across.
    assert.equal(2 * pinePlotMarkerSize("circles", 1), 3);
    assert.equal(2 * pinePlotMarkerSize("circles", 3), 7);
    // Step-line diamond: 9 px across at 1px.
    assert.equal(2 * pinePlotMarkerSize("stepline_diamond", 1), 9);
  });

  it("the price line is 1px dotted, 1 on / 3 off", () => {
    assert.deepEqual([...PINE_PLOT_PRICE_LINE_DASH], [1, 3]);
  });
});
