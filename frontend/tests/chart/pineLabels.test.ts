import assert from "node:assert/strict";
import test from "node:test";
import type { IndicatorOverlayLabel, IndicatorResult } from "../../src/types/indicators";
import type { Candle } from "../../src/types/market";
import { layoutPineLabel, pineLabelBounds, pineLabelStyle } from "../../src/components/chart/pineLabelShapes";
import { placeLabels } from "../../src/components/chart/pineLabelPrimitive";
import { pineLabelSize, pineTextPx } from "../../src/components/chart/pineText";
import { withTextLayer } from "../../src/components/chart/indicatorTextLayer";
import { indicatorDrawnParts } from "../../src/components/chart/indicatorDrawnParts";
import type { IndicatorConfig } from "../../src/types";

const measure = (line: string, _look: unknown, px: number) => (line.length * px) / 2;
const label = (rest: Partial<IndicatorOverlayLabel>): IndicatorOverlayLabel =>
  ({ key: "l", price: 1, text: "ab", color: "#ffffff", backgroundColor: "#2962ff", ...rest });
const layout = (rest: Partial<IndicatorOverlayLabel>, at = { barSpacing: 6, inverted: false }) => layoutPineLabel(label(rest), at, measure);
/** Left, right, top and bottom edge of a label at (0, 0). */
const edges = (rest: Partial<IndicatorOverlayLabel>) => {
  const { x, y, width, height } = pineLabelBounds(layout(rest), 0, 0)!;
  return [x, x + width, y, y + height];
};

test("one table gives the size of labels, boxes and cells", () => {
  assert.deepEqual(["tiny", "small", undefined, "large", "huge", "24"].map((size) => [pineLabelSize(size, 6).font.toFixed(1), pineTextPx(size)]),
    [["7.2", 8], ["9.6", 10], ["12.0", 14], ["18.0", 20], ["24.0", 36], ["24.0", 24]]);
  assert.equal(pineTextPx("auto"), null);
  assert.equal(pineLabelSize("auto", 20).height, 20, "size.auto follows the bars");
});

test("a box stands on the side of its point that the style names", () => {
  assert.equal(pineLabelStyle("label.style_label_upper_left"), "label_upper_left");
  assert.equal(pineLabelStyle(undefined), "label_down");
  const side = (style: string) => {
    const [left, right, top, bottom] = edges({ style });
    return [Math.sign(left + right), Math.sign(top + bottom)];
  };
  assert.deepEqual(Object.fromEntries(["down", "up", "left", "right", "center", "lower_left", "lower_right", "upper_left", "upper_right"]
    .map((name) => [name, side(`label.style_label_${name}`)])), {
    down: [0, -1], up: [0, 1], left: [1, 0], right: [-1, 0], center: [0, 0],
    lower_left: [1, -1], lower_right: [-1, -1], upper_left: [1, 1], upper_right: [-1, 1],
  });
});

test("a label over a bar goes up, under it down, and round on an inverted scale", () => {
  const offset = (yloc: IndicatorOverlayLabel["yloc"], inverted = false) => Math.sign(layout({ yloc, style: "circle" }, { barSpacing: 6, inverted }).offset);
  assert.deepEqual([offset(undefined), offset("abovebar"), offset("belowbar"), offset("abovebar", true)], [0, -1, 1, 1]);
  // The room for the labels when the scale fits the data.
  assert.deepEqual(layout({}).margins, { above: 13, below: 0 });
  assert.deepEqual(layout({ style: "label.style_label_up" }).margins, { above: 0, below: 13 });
});

const candles = [100, 200, 300, 700, 800].map((time) => ({ time }) as Candle);
const at = (key: string, time?: number, rest: Partial<IndicatorOverlayLabel> = {}) => label({ key, time, ...rest });

test("labels stand on the bar they belong to, in the order of the script", () => {
  const placed = placeLabels([at("later", 700), at("between", 450), at("first", 100), at("before", 50), at("none"), at("ahead", 1000)], candles);
  assert.deepEqual(placed.map(({ label: { key }, time, ahead }) => [key, time, ahead]), [
    ["later", 700, 0], ["between", 300, 0], ["first", 100, 0], ["none", 800, 0], ["ahead", 800, 2],
  ]);
  assert.deepEqual(placeLabels([at("a", 100)], []), []);
});

test("in a Replay a label waits for its bar, one after the last bar does not", () => {
  const labels = [at("first", 100), at("later", 700), at("none"), at("ahead", 1000, { ahead: 2 }), at("reached", 700, { ahead: 1 })];
  const places = (cutoff: number) => placeLabels(labels, candles, cutoff).map(({ label: { key }, time, ahead }) => [key, time, ahead]);
  // The bars 700 and 800 of a step are not drawn yet; 1000 is two bars after 800.
  assert.deepEqual(places(350), [["first", 100, 0], ["none", 300, 0], ["ahead", 300, 2], ["reached", 300, 1]]);
  assert.deepEqual(places(700), [["first", 100, 0], ["later", 700, 0], ["none", 700, 0], ["ahead", 700, 2], ["reached", 700, 0]]);
  assert.deepEqual(places(800), placeLabels(labels, candles).map(({ label: { key }, time, ahead }) => [key, time, ahead]));
  assert.deepEqual(places(50), []);
});

test("labels and tables are one more output, over the others", () => {
  const plot = { key: "plot", color: "#fff", data: [] };
  const labels = [at("ahead", 900), at("top", 200, { yloc: "top" }), at("a", 300, { price: 7 })];
  assert.equal(withTextLayer([plot], {}, candles, undefined).length, 1);
  const outputs = withTextLayer([plot], { labels }, candles, undefined);
  assert.equal(outputs[0], plot);
  assert.deepEqual(outputs[1].data, [{ time: 800, value: 1 }], "a point on a bar of the chart, never after the last one");
  assert.equal(outputs[1].textLayer?.labels.length, 3);
  // A scale has a price for a series only while a point is in view or to the right of it.
  assert.deepEqual(withTextLayer([], { labels: [at("late", 300, { price: 5 }), at("early", 100)] }, candles, undefined)[0].data,
    [{ time: 300, value: 5 }], "at the last label, whatever the order");
  assert.deepEqual(withTextLayer([], { labels: [at("ahead", 900), at("on", 800, { price: 6 }), at("top", 800, { yloc: "top" })] }, candles, undefined)[0].data,
    [{ time: 800, value: 6 }], "of a label on the bar rather than one ahead of it");
  assert.equal(withTextLayer([plot], { labels }, candles, undefined)[1].data, outputs[1].data, "the same labels on the same bars");
  assert.deepEqual(withTextLayer([plot], { labels }, candles, 250)[1].textLayer?.labels.map((item) => item.label.key), ["top"], "Replay");
});

test("force_overlay outputs of an indicator with its own pane are a part on the price chart", () => {
  const cfg = { id: "i", type: "x", name: "X", separatePane: true } as unknown as IndicatorConfig;
  const own = { key: "own", color: "#fff", data: [] };
  const forced = { key: "forced", color: "#fff", data: [], forceOverlay: true };
  const result: IndicatorResult = {
    id: "i", series: [own, forced], labels: [at("a"), at("b", 100, { forceOverlay: true })],
    tables: [{ key: "t", position: "top_left", columns: 1, rows: 1, forceOverlay: true, cells: [] }],
  };
  const scales = new Map([["i", "right"]]);
  const parts = indicatorDrawnParts([{ cfg, result }], scales);
  assert.deepEqual(parts.map(({ key, pane, scaleId, result: { series, labels, tables } }) =>
    [key, pane === "price", scaleId, series.map((item) => item.key), labels?.map((item) => item.key), tables?.length]), [
    ["i", false, "right", ["own"], ["a"], 0],
    ["i#price", true, undefined, ["forced"], ["b"], 1],
  ]);
  assert.equal(indicatorDrawnParts([{ cfg, result }], scales)[1].result, parts[1].result, "the same result is split once");

  // On the price chart already, or without such outputs: one part, as it came.
  const overlay = { ...cfg, separatePane: false };
  assert.equal(indicatorDrawnParts([{ cfg: overlay, result }], new Map())[0].result, result);
  const plain = { ...result, series: [own], labels: undefined, tables: undefined };
  assert.equal(indicatorDrawnParts([{ cfg, result: plain }], scales)[0].result, plain);
});
