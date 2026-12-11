import assert from "node:assert/strict";
import test from "node:test";
import type { IndicatorSeries } from "../../src/types/indicators";
import { renderedIndicatorSeries } from "../../src/components/chart/indicatorOutputMerge";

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
