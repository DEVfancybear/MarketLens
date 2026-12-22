import assert from "node:assert/strict";
import test from "node:test";
import {
  barColorsOf,
  changedBarColors,
  NO_BAR_COLORS,
  paintedCandle,
  paintedCandles,
} from "../../src/components/chart/barColors";
import { overlayValuesAt } from "../../src/components/chart/drawing/interaction/OhlcMagnetSnap";
import { renderedIndicatorSeries } from "../../src/components/chart/indicatorOutputMerge";
import { stripsInView } from "../../src/components/chart/timeStrips";
import { closedBars, withFormingBar } from "../../src/services/formingBar";
import {
  continuesPastItsBars,
  indicatorSeriesDataForCandles,
  projectIndicatorPoints,
} from "../../src/services/indicatorSeriesProjection";
import { resolveIndicatorSeriesWrite } from "../../src/services/indicatorSeriesWritePlan";
import { indicatorStatusLineValues } from "../../src/services/indicatorStyle";
import type { Candle, IndicatorBarPart, IndicatorSeries, IndicatorSeriesType, LinePoint } from "../../src/types";

const points = (times: number[], value: (time: number) => number, color?: (time: number) => string | undefined): LinePoint[] =>
  times.map((time) => {
    const own = color?.(time);
    return { time, value: value(time), ...(own ? { color: own } : {}) };
  });

const PARTS: [IndicatorBarPart, number][] = [["open", 1], ["high", 5], ["low", 0], ["close", 3]];

const bars = (times: number[], type: IndicatorSeriesType = "candles", name = "HA"): IndicatorSeries[] =>
  PARTS.map(([part, add], index) => ({
    key: `${name}:${index}`,
    type,
    part,
    color: `#00000${index}`,
    data: points(times, (time) => time + add, part === "high" ? (time) => (time === 20 ? "#abcdef" : undefined) : undefined),
  }));

const barColor = (data: LinePoint[], color = "#ff0000"): { result: { series: IndicatorSeries[] } } =>
  ({ result: { series: [{ key: "barcolor", type: "barcolor", color, data }] } });

const candles = (times: number[]): Candle[] =>
  times.map((time) => ({ time, open: 1, high: 2, low: 0, close: 1, volume: 1 }));

test("the four prices of plotcandle() are drawn as one series of bars", () => {
  const line: IndicatorSeries = { key: "line", color: "#fff", data: [{ time: 10, value: 1 }] };
  const input = [line, ...bars([10, 20]), ...bars([10], "bars", "B")];
  const out = renderedIndicatorSeries(input);
  assert.deepEqual(out.map(({ type }) => type), [undefined, "candles", "bars"]);
  assert.equal(out[0], line);
  assert.deepEqual([out[1].color, out[1].borderColor, out[1].wickColor], ["#000003", "#000000", "#000001"]);
  assert.deepEqual(projectIndicatorPoints(out[1].data)[1], {
    time: 20, value: 23, open: 21, high: 25, low: 20, close: 23,
    color: "#000003", borderColor: "#000000", wickColor: "#abcdef",
  });
  assert.equal(renderedIndicatorSeries(input), out);
});

test("prices that do not belong together are not drawn", () => {
  const four = bars([10, 20]);
  assert.deepEqual(renderedIndicatorSeries(four.slice(0, 3)), []);
  assert.deepEqual(renderedIndicatorSeries(four.map((item, index) => (index === 1 ? { ...item, data: [] } : item))), []);
});

test("a live tick writes one bar of plotcandle() and keeps the closed ones", () => {
  const four = bars([10, 20, 30]);
  const before = renderedIndicatorSeries(four)[0].data;
  const ticked = four.map((item) => ({ ...item, data: withFormingBar(item.data, { time: 30, value: 99 }) }));
  const after = renderedIndicatorSeries(ticked)[0].data;
  assert.equal(closedBars(after), before);
  assert.equal(after[2].value, 99);
  const write = resolveIndicatorSeriesWrite(projectIndicatorPoints(before), projectIndicatorPoints(after));
  assert.deepEqual(write, { plan: "update-latest", from: 2 });
});

test("a changed high, border or wick is written, an equal bar is not", () => {
  const written = (change: (item: IndicatorSeries) => IndicatorSeries) => resolveIndicatorSeriesWrite(
    projectIndicatorPoints(renderedIndicatorSeries(bars([10, 20]))[0].data),
    projectIndicatorPoints(renderedIndicatorSeries(bars([10, 20]).map(change))[0].data),
  ).plan;
  assert.equal(written((item) => item), "none");
  for (const part of ["open", "high", "low", "close"]) {
    assert.equal(written((item) => (item.part === part
      ? { ...item, data: [item.data[0], { ...item.data[1], value: 7 }] } : item)), "update-latest", part);
    if (part === "low") continue;
    assert.equal(written((item) => (item.part === part
      ? { ...item, data: [item.data[0], { ...item.data[1], color: "#123456" }] } : item)), "update-latest", `${part} colour`);
  }
});

test("bars and backgrounds keep to the chart's own bars and stop at the Replay boundary", () => {
  const joined = renderedIndicatorSeries(bars([5, 10, 20]))[0];
  assert.deepEqual(indicatorSeriesDataForCandles(joined, candles([10, 20])).map(({ time }) => time), [10, 20]);
  assert.deepEqual(
    (["line", "histogram", "baselineFill", "background", "candles", "bars"] as const).map((type) => continuesPastItsBars({ type })),
    [true, false, true, false, false, false],
  );
});

test("the status line shows open, high, low and close in the colour of the bar", () => {
  const values = indicatorStatusLineValues({
    id: "x",
    series: [
      ...bars([10, 20]),
      { key: "bg", type: "background", color: "#ff0000", statusLineVisible: false, data: points([10, 20], () => 0) },
    ],
  }, 20, 2);
  assert.deepEqual(values.map(({ text }) => text), ["21.00", "25.00", "20.00", "23.00"]);
  assert.deepEqual([...new Set(values.map(({ color }) => color))], ["#000003"]);
});

test("a colour is no price for the magnet", () => {
  const result = { id: "x", series: [
    { key: "bg", type: "background" as const, color: "#ff0000", data: points([10], () => 0) },
    ...barColor(points([10], () => 0)).result.series,
    { key: "line", color: "#fff", data: points([10], () => 7) },
  ] };
  assert.deepEqual(overlayValuesAt([{ result }], 10), [7]);
});

test("touching strips of one colour are one, and only those in view are read", () => {
  const times = Array.from({ length: 5000 }, (_, index) => index * 60);
  let reads = 0;
  const strips = stripsInView(
    {
      items: times.filter((time) => time !== 4000 * 60),
      from: (time) => { reads += 1; return time; },
      to: (time) => { reads += 1; return time; },
      color: (time) => (time < 4004 * 60 ? "red" : "blue"),
    },
    (time) => time / 60,
    { from: 3998, to: 4006 },
  );
  assert.deepEqual(strips, [
    { from: 3997, to: 3999, color: "red" },
    { from: 4001, to: 4003, color: "red" },
    { from: 4004, to: 4007, color: "blue" },
  ]);
  assert.ok(reads < 50, `${reads} reads`);
});

test("strips on times the chart does not have are left out", () => {
  const strips = stripsInView(
    { items: [1, 2, 3], from: (time) => time, to: (time) => time, color: () => "red" },
    (time) => (time === 2 ? null : time),
    { from: 0, to: 10 },
  );
  assert.deepEqual(strips, [{ from: 1, to: 1, color: "red" }, { from: 3, to: 3, color: "red" }]);
});

test("barcolor() colours the chart's bars and is no series of its own", () => {
  const first = barColor(points([10, 20], () => 0));
  const second = barColor(points([20], () => 0, () => "#00ff00"));
  assert.deepEqual(renderedIndicatorSeries(first.result.series), []);
  const colors = barColorsOf([first, second]);
  const rows = paintedCandles(candles([10, 20, 30]), colors);
  assert.deepEqual(rows.map((row) => (row as { wickColor?: string }).wickColor), ["#ff0000", "#00ff00", undefined]);
  assert.deepEqual(paintedCandle({ time: 10 }, colors), { time: 10, color: "#ff0000", borderColor: "#ff0000", wickColor: "#ff0000" });
});

test("without barcolor() the candles stay the same objects", () => {
  const window = candles([10, 20]);
  const none = barColorsOf([{ result: { series: bars([10]) } }]);
  assert.equal(none, NO_BAR_COLORS);
  assert.equal(paintedCandles(window, none), window);
  assert.equal(paintedCandle(window[0], none), window[0]);
});

test("unchanged results keep the same colours, so nothing is drawn again", () => {
  const data = points([10, 20], () => 0);
  const colors = barColorsOf([barColor(data)]);
  assert.equal(barColorsOf([barColor(data)], colors), colors);
  assert.notEqual(barColorsOf([barColor(data, "#00ff00")], colors), colors);
});

test("only the bars whose colour changed are written", () => {
  const data = points([10, 20, 30], () => 0, (time) => (time === 10 ? "#111111" : undefined));
  const colors = barColorsOf([barColor(data)]);
  const changed = (next: LinePoint[], color?: string) => {
    const times = changedBarColors(colors, barColorsOf([barColor(next, color)]));
    return times && [...times];
  };
  assert.deepEqual(changed([...data]), []);
  assert.deepEqual(changed(withFormingBar(data, { time: 30, value: 0, color: "#222222" })), [30]);
  assert.deepEqual(changed(data.slice(0, 2)), [30], "the forming bar lost its colour");
  assert.deepEqual(changed([...data, { time: 40, value: 0 }]), [40], "a new bar has one");
  assert.deepEqual(changed(data, "#333333"), [20, 30], "bars without a colour of their own");
  assert.deepEqual([...changedBarColors(colors, NO_BAR_COLORS)!], [10, 20, 30]);
  const long = points(Array.from({ length: 500 }, (_, index) => index), () => 0);
  assert.equal(changedBarColors(NO_BAR_COLORS, barColorsOf([barColor(long)])), null, "too many to write one by one");
});
