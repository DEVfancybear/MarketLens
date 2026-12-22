import assert from "node:assert/strict";
import test from "node:test";
import type { IndicatorSeries } from "../../src/types/indicators";
import { renderedIndicatorSeries } from "../../src/components/chart/indicatorOutputMerge";
import { withFormingBar } from "../../src/services/formingBar";

const run = (index: number, times: number[], extra: Partial<IndicatorSeries> = {}): IndicatorSeries => ({
  key: `Oversold color:${index}`,
  statusLineKey: "Oversold color",
  color: "#ff0000",
  plot: true,
  lastValueVisible: false,
  data: times.map((time) => ({ time, value: time / 10 })),
  ...extra,
});

test("linebr runs of one output become one series that breaks before each later run", () => {
  const rsi: IndicatorSeries = { key: "RSI", color: "#fff", plot: true, data: [{ time: 1, value: 50 }] };
  const input = [rsi, run(1, [10, 20]), run(2, [40]), run(3, [60, 70], { lastValueVisible: true })];
  const out = renderedIndicatorSeries(input);
  assert.equal(out.length, 2);
  assert.equal(out[0], rsi, "other outputs stay as they are, in place");
  assert.equal(out[1].key, "Oversold color");
  assert.deepEqual(out[1].data.map((point) => point.time), [10, 20, 40, 60, 70]);
  assert.deepEqual([...(out[1].runStarts ?? [])], [40, 60]);
  assert.equal(out[1].lastValueVisible, true, "the newest run keeps the plot's label setting");
  assert.equal(renderedIndicatorSeries(input), out, "same input array, same result");
  assert.deepEqual(input[1].data.map((point) => point.time), [10, 20], "inputs are not mutated");
});

test("nothing joined returns the input array itself", () => {
  const input = [run(1, [10, 20])];
  assert.equal(renderedIndicatorSeries(input), input);
});

test("runs with another style, overlapping runs and non-plot outputs stay apart", () => {
  const input = [
    run(1, [10, 20]),
    run(2, [40], { color: "#00ff00" }),
    run(3, [15]),
    { ...run(4, [80]), drawing: "line" as const },
  ];
  const out = renderedIndicatorSeries(input);
  assert.equal(out.length, 4);
});

test("runs cut away by the loaded history are joined too (no empty chart series)", () => {
  const input = [run(1, []), run(2, []), run(3, [40]), run(4, [60]), run(5, [], { lastValueVisible: undefined })];
  const out = renderedIndicatorSeries(input);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].data.map((point) => point.time), [40, 60]);
  assert.deepEqual([...(out[0].runStarts ?? [])], [60], "no break before the first drawn value");
  assert.equal(out[0].lastValueVisible, undefined, "the newest run's label setting wins");
});

test("a fill and the gradient that follows it are one band", () => {
  const band: IndicatorSeries = {
    key: "fill", type: "baselineFill", band: true, color: "#ff0000", data: [{ time: 10, value: 9, base: 1 }, { time: 20, value: 8, base: 2 }],
  };
  const gradient: IndicatorSeries = {
    key: "fill:gradient", type: "gradient", color: "#0000ff", data: [{ time: 10, value: 7, base: 3, color: "#0000ff" }, { time: 20, value: 7, base: 3, color: "#00ff00" }],
  };
  const line: IndicatorSeries = { key: "plot", color: "#fff", data: [{ time: 10, value: 5 }] };
  const [merged, plot] = renderedIndicatorSeries([band, gradient, line]);
  assert.equal(plot, line);
  assert.equal(merged.key, "fill");
  assert.deepEqual(merged.data.map((point) => [point.value, point.base, point.gradient?.value, point.gradient?.color]), [[9, 1, 7, "#0000ff"], [8, 2, 7, "#00ff00"]]);
  // The forming bar changes the last point only; the ones before it stay the same objects.
  const next = renderedIndicatorSeries([
    { ...band, data: withFormingBar(band.data, { time: 20, value: 8.5, base: 2 }) }, gradient, line,
  ])[0];
  assert.equal(next.data[0], merged.data[0]);
  assert.equal(next.data[1].value, 8.5);
});
