import assert from "node:assert/strict";
import test from "node:test";
import type { Time } from "lightweight-charts";
import type { Candle, IndicatorPlotMark, IndicatorResult, IndicatorSeries } from "../../src/types";
import { overlayValuesAt } from "../../src/components/chart/drawing/interaction/OhlcMagnetSnap";
import { indicatorResultForTheme } from "../../src/components/chart/indicators/indicatorThemeColors";
import { PineMarkPrimitive, pineMarkStyleFor, usesPineMarkRenderer, type PineMarkPoint } from "../../src/components/chart/pineMarkPrimitive";
import {
  firstCharacter, layoutPineMark, paintPineArrows, paintPineMarks, pineArrowLengths,
} from "../../src/components/chart/pineMarkShapes";
import { continuesPastItsBars, projectIndicatorPoints } from "../../src/services/indicatorSeriesProjection";
import { indicatorStatusLineValues } from "../../src/services/indicatorStyle";

const measure = (line: string, _look: unknown, px: number) => (line.length * px) / 2;
const mark = (rest: Partial<IndicatorPlotMark> = {}): IndicatorPlotMark => ({ kind: "shape", shape: "circle", location: "abovebar", ...rest });
const layout = (rest: Partial<IndicatorPlotMark> = {}, at = { barSpacing: 6, inverted: false }) => layoutPineMark(mark(rest), at, measure);
const RATIOS = { horizontalPixelRatio: 1, verticalPixelRatio: 1 };

/** A canvas that writes down what is done to it. */
function canvas() {
  const calls: unknown[][] = [];
  const context = new Proxy({} as Record<string, unknown>, {
    get: (state, name: string) => state[name] ?? ((...args: unknown[]) => void calls.push([name, ...args])),
    set: (state, name: string, value) => {
      state[name] = value;
      calls.push([name, value]);
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { calls, context, of: (...names: string[]) => calls.filter(([name]) => names.includes(name as string)) };
}

test("a character is twice as high as a shape, size.auto follows the bars", () => {
  const heights = (kind: "shape" | "char") => ["tiny", "small", "normal", "large", "huge", "18", undefined]
    .map((size) => layout({ kind, size, char: "x" }, { barSpacing: 9.4, inverted: false }).height);
  assert.deepEqual(heights("shape"), [7.5, 15, 25, 37.5, 50, 18, 5]);
  assert.deepEqual(heights("char"), [15, 30, 50, 75, 100, 18, 9]);
  assert.equal(layout({}, { barSpacing: 0.5, inverted: false }).height, 1);
});

test("a mark stands 1.5 of its height from the bar, and on an absolute value", () => {
  const offsets = (inverted: boolean) => (["abovebar", "belowbar", "top", "bottom", "absolute"] as const)
    .map((location) => layout({ location, size: "small" }, { barSpacing: 6, inverted }).offset + 0);
  assert.deepEqual(offsets(false), [-23, 23, 23, -23, 0]);
  assert.deepEqual(offsets(true), [23, -23, -23, 23, 0]);
  assert.deepEqual([layout({ kind: "char", size: "small" }).offset, layout({ kind: "char", size: "small", location: "belowbar" }).offset], [-30, 30]);
});

test("a label with a text grows away from its bar", () => {
  const box = layout({ shape: "labelup", location: "belowbar", size: "normal", text: "Buy\nnow" });
  assert.deepEqual([box.offset, box.box!.width, box.box!.height, box.box!.pointer], [38, 36, 43, 8.5]);
  assert.equal(layout({ shape: "labeldown", location: "belowbar", size: "normal", text: "Buy\nnow" }).offset, 38 + 43);
  assert.equal(layout({ shape: "labeldown", location: "belowbar", size: "normal" }).offset, 38, "without a text it hangs over the price");
  assert.equal(layout({ text: "  " }).text, null);
});

test("the scale leaves room for marks and their texts", () => {
  const margins = (rest: Partial<IndicatorPlotMark>) => Object.values(layout({ size: "small", ...rest }).margins);
  assert.deepEqual(margins({}), [34, 0]);
  assert.deepEqual(margins({ location: "belowbar" }), [0, 34]);
  assert.deepEqual(margins({ text: "a\nb" }), [67, 0]);
  assert.deepEqual(margins({ shape: "labeldown", text: "a" }), [57, 0]);
  assert.deepEqual(margins({ location: "absolute" }), [11, 11]);
  assert.deepEqual(margins({ kind: "char", char: "x", text: "a" }), [74, 0]);
  assert.deepEqual(margins({ location: "top" }), [0, 0]);
});

test("plotchar() draws the first character, whatever it is made of", () => {
  assert.deepEqual(["❄", "Up", "👍🏽x", "", " ", undefined].map(firstCharacter), ["❄", "U", "👍🏽", "", "", ""]);
});

test("neighbours of one colour are one path, and all texts come after the shapes", () => {
  const { context, of } = canvas();
  const place = (x: number, color: string) => ({ x, y: 50, color, textColor: "#000000" });
  paintPineMarks(context, layout({ size: "small", text: "T" }), [place(10, "red"), place(30, "red"), place(50, "blue")], 6, RATIOS, measure);
  assert.deepEqual(of("beginPath", "arc", "fill", "fillText").map(([name]) => name), [
    "beginPath", "arc", "arc", "fill", "beginPath", "arc", "fill", "fillText", "fillText", "fillText",
  ]);
  const [, x, y, radius] = of("arc")[0];
  assert.deepEqual([x, y, radius], [10, 27, 7.5]);
  assert.deepEqual(of("translate")[0].slice(1), [7, -2], "text of 14 px over the shape");
});

test("arrows are as long as their values among those in view", () => {
  assert.deepEqual(pineArrowLengths([2, -4, 1], { kind: "arrow", minHeight: 10, maxHeight: 50 }), [30, 50, 20]);
  assert.deepEqual(pineArrowLengths([1, 2], { kind: "arrow", minHeight: 50, maxHeight: -10 }), [30, 50], "the smaller limit is the least");
  assert.deepEqual(pineArrowLengths([3], { kind: "arrow" }), [100]);
  const { context, of } = canvas();
  const arrows = [{ x: 100, y: 200, value: 5, color: "rgba(0, 128, 0, 0.500)" }, { x: 150, y: 80, value: -5, color: "#ff0000" }];
  paintPineArrows(context, arrows, { kind: "arrow", maxHeight: 40 }, 20, RATIOS);
  // Up from a quarter of a bar under the low, down from as far over the high.
  assert.deepEqual(of("moveTo").map(([, x, y]) => [x, y]), [[100.5, 205.5], [150.5, 75.5]]);
  assert.deepEqual(of("lineTo").slice(0, 3).map(([, x, y]) => [x, y]), [[110.5, 215.5], [105.5, 215.5], [105.5, 245.5]]);
  assert.deepEqual(of("strokeStyle").map(([, color]) => color), ["rgba(0, 0, 0, 0.5)", "rgba(0, 0, 0, 1)"]);
});

const candles = Array.from({ length: 10 }, (_, index): Candle =>
  ({ time: index * 60, open: 5, high: 8 + index, low: 2, close: 6, volume: 1 }));

/** A primitive on bars 10 px wide, of which those from 2 to 6 are in view; prices are px from the bottom of 100. */
function attached(view = { from: 2, to: 6 }) {
  let repaints = 0;
  const timeScale = {
    timeToCoordinate: (time: number) => (time / 60) * 10,
    timeToIndex: (time: number) => time / 60,
    getVisibleLogicalRange: () => view,
    options: () => ({ barSpacing: 10 }),
  };
  const series = {
    priceToCoordinate: (price: number) => 100 - price,
    priceScale: () => ({ options: () => ({ invertScale: false, scaleMargins: { top: 0.1, bottom: 0.2 } }) }),
    dataByIndex: (index: number) => candles[index] ?? null,
    applyOptions: () => { repaints += 1; },
  };
  const primitive = new PineMarkPrimitive();
  primitive.attached({ chart: { timeScale: () => timeScale }, series, requestUpdate() {} } as never);
  return {
    primitive, series: series as never,
    repaints: () => repaints,
    drawn: () => {
      const board = canvas();
      const target = { useBitmapCoordinateSpace: (draw: (scope: object) => void) =>
        draw({ context: board.context, mediaSize: { width: 100, height: 100 }, ...RATIOS }) };
      primitive.paneViews()[0].renderer()!.draw(target as never);
      return board.of("arc").map(([, x, y]) => [x, y]);
    },
  };
}

const series = (rest: Partial<IndicatorSeries> = {}, look: Partial<IndicatorPlotMark> = {}): IndicatorSeries =>
  ({ key: "s", type: "marks", color: "#ff0000", data: [], mark: mark({ size: "10", ...look }), ...rest });
const point = (bar: number, value = 20): PineMarkPoint => ({ time: (bar * 60) as Time, value });

test("only the marks of the bars in view are drawn", () => {
  const { primitive, drawn } = attached({ from: 2.4, to: 5.2 });
  primitive.update([0, 1, 2, 4, 6, 7, 8].map((bar) => point(bar)), pineMarkStyleFor(series(), candles, undefined));
  assert.deepEqual(drawn(), [[20, 65], [40, 65], [60, 65]], "a bar at the edge is partly in view");
  primitive.update([], null);
  assert.deepEqual(drawn(), []);
});

test("location.top and location.bottom are where the margins of the scale begin", () => {
  const { primitive, drawn } = attached();
  primitive.update([point(3)], pineMarkStyleFor(series({}, { location: "top" }), candles, undefined));
  assert.deepEqual(drawn(), [[30, 25]]);
  primitive.update([point(3)], pineMarkStyleFor(series({}, { location: "bottom" }), candles, undefined));
  assert.deepEqual(drawn(), [[30, 65]]);
});

test("marks to come stand after the last bar, in a Replay after the last one drawn", () => {
  const ahead = [{ time: 540, value: 10 }, { time: 660, value: 10 }];
  const { primitive, drawn } = attached({ from: 5, to: 12 });
  const style = pineMarkStyleFor(series({}, { ahead }), candles, undefined);
  assert.deepEqual(style.ahead.map((item) => [item.time, item.ahead]), [[540, 0], [540, 2]]);
  primitive.update([], style);
  assert.deepEqual(drawn(), [[90, 75], [110, 75]]);

  // A fast Replay draws the bars of a step one by one. The script ran up to 540; its
  // marks stand two bars after their own.
  const data = [300, 360, 420, 540].map((time) => ({ time, value: 20 }));
  const places = (cutoff: number) => pineMarkStyleFor(series({ data }, { ahead: [ahead[1]], offset: 2 }), candles, cutoff)
    .ahead.map((item) => [item.time, item.ahead]);
  assert.deepEqual(places(300), [[300, 1], [300, 2]], "those of the bars 240 and 300, not that of 420");
  assert.deepEqual(places(420), [[420, 2]]);
  assert.deepEqual(places(540), [[540, 2]]);
  assert.deepEqual(places(-60), []);
  // They tell nothing of the bars that are not drawn: their price is that of the last one.
  const priced = candles.map((candle, index) => ({ ...candle, high: 50 + index, low: 40 - index }));
  const price = (look: Partial<IndicatorPlotMark>, base?: number) =>
    pineMarkStyleFor(series({ data: [{ time: 360, value: 20, base }] }, { offset: 2, ...look }), priced, 300).ahead[0].point.value;
  assert.deepEqual([price({}), price({ location: "belowbar" }), price({ location: "absolute" })], [55, 35, 20]);
  const arrow: Partial<IndicatorPlotMark> = { kind: "arrow", location: undefined };
  assert.deepEqual([price(arrow, 1), price(arrow, -1)], [35, 55]);
});

test("a tick that changes no look asks for no repaint of its own", () => {
  const { primitive, repaints } = attached();
  const next = () => pineMarkStyleFor(series({}, { textColors: ["#fff"], ahead: [{ time: 600, value: 1 }] }), candles, undefined);
  primitive.update([point(3)], next());
  assert.equal(repaints(), 1);
  primitive.update([point(3), point(4)], next());
  assert.equal(repaints(), 1, "the write of the points paints them");
  primitive.update([point(3)], pineMarkStyleFor(series({ color: "#00ff00" }), candles, undefined));
  assert.equal(repaints(), 2);
});

test("marks at bars bring their prices to a scale of their own", () => {
  const { primitive, series: bars } = attached();
  const range = (start: number, end: number) => primitive.autoscaleInfo(start as never, end as never);
  primitive.update([point(3), point(8)], pineMarkStyleFor(series(), candles, undefined), null, bars);
  assert.deepEqual(range(2, 6), { priceRange: { minValue: 2, maxValue: 14 }, margins: { above: 23, below: 0 } });
  assert.deepEqual(range(4, 6), { priceRange: { minValue: 2, maxValue: 14 }, margins: undefined }, "no mark in view");
  primitive.update([point(3)], pineMarkStyleFor(series(), candles, undefined));
  assert.deepEqual(range(2, 6)?.priceRange, null, "the bars are on this scale");
  primitive.update([point(3)], pineMarkStyleFor(series({}, { location: "absolute" }), candles, undefined), null, bars);
  assert.deepEqual(range(2, 6), { priceRange: null, margins: { above: 8, below: 8 } });
});

test("marks have no value in the legend and none to snap to", () => {
  const marks = series({ data: [{ time: 60, value: 4 }] });
  assert.equal(usesPineMarkRenderer(marks), true);
  assert.equal(continuesPastItsBars(marks), false);
  assert.deepEqual(overlayValuesAt([{ result: { series: [marks] } }] as never, 60), []);
  assert.deepEqual(indicatorStatusLineValues({ id: "i", series: [{ ...marks, statusLineVisible: false }] } as unknown as IndicatorResult, 60, 2), []);
  assert.deepEqual(projectIndicatorPoints([{ time: 60, value: 4, base: -2 }]), [{ time: 60, value: 4, base: -2 }]);
});

test("white marks and texts can be read on the light theme, those of a label stay", () => {
  const themed = (item: IndicatorSeries) =>
    indicatorResultForTheme({ id: "i", series: [item] } as unknown as IndicatorResult, "light").series[0];
  const plain = themed(series({ color: "#ffffff" }, { textColors: ["#ffffff", "#ff0000"], ahead: [{ time: 1, value: 1, color: "#ffffff" }] }));
  assert.notEqual(plain.color, "#ffffff");
  assert.deepEqual([plain.mark!.textColors![0], plain.mark!.textColors![1], plain.mark!.ahead![0].color], [plain.color, "#ff0000", plain.color]);
  const label = series({}, { shape: "labelup", textColors: ["#ffffff"] });
  assert.equal(themed(label), label);
  const unchanged = series({}, { textColors: ["#ff0000"] });
  assert.equal(themed(unchanged), unchanged);
});
