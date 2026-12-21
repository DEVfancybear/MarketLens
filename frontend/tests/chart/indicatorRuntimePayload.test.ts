import assert from "node:assert/strict";
import { test } from "node:test";
import { closedBars, withFormingBar } from "../../src/services/formingBar";
import { projectIndicatorPoints, shareIndicatorPrefix } from "../../src/services/indicatorSeriesProjection";
import {
  encodeIndicatorRequest,
  restoreIndicatorColumns,
  restoreHistoryColumns,
  yieldForIndicatorHistory,
  indicatorRuntimeCandlesJSON,
  indicatorRuntimeRequestBlob,
  indicatorRuntimeRequestBody,
} from "../../src/services/indicatorRuntimePayload";

const candles = [
  { time: 60, open: 1.1, high: 1.3, low: 1, close: 1.2, volume: 7 },
  { time: 120, open: 1.2, high: 1.4, low: 1.15, close: 1.35, volume: 3, closed: false },
];

test("batch deltas preserve gaps, negative prices, fractional volume and a new forming close", async () => {
  const base = [candles[0], { ...candles[1], time: 300, low: -0.00000001, volume: 0.5 }];
  const read = async (data: typeof base, enabled = true) =>
    JSON.parse(await indicatorRuntimeRequestBlob({ symbol: "A" }, data, enabled).text());
  const prefix = [60, 110000000, 130000000, 100000000, 120000000, 7];
  assert.deepEqual(await read(base), {
    symbol: "A", candleDeltas: [...prefix, 240, 0, 20000000, -120000001, 15000000, 0.5],
  });
  const live = withFormingBar(base, { ...base[1], close: 1.20000001 });
  assert.deepEqual((await read(live)).candleDeltas, [...prefix, 240, 0, 20000000, -120000001, 1, 0.5]);
  assert.equal((await read(base, false)).candles[1].close, 1.35);
  const precise = [{ ...base[0], high: 1.300000001 }, base[1]];
  assert.deepEqual((await read(precise)).candleDeltas, [
    -60, 1.1, 1.300000001, 1, 1.2, 7, 240, 120000000, 140000000, -1, 135000000, 0.5,
  ]);
  const unusual = [base[0], { ...base[1], close: Math.PI }];
  assert.deepEqual((await read(unusual)).candleDeltas, [...prefix, -240, 1.2, 1.4, -0.00000001, Math.PI, 0.5]);
  assert.deepEqual(await read(base.slice().reverse()), await read(base.slice().reverse(), false));
});

test("recomputed plots share only a verified closed prefix and keep the last authoritative value", () => {
  const original = Array.from({ length: 900 }, (_, time) => ({ time, value: time + 1, color: "red", base: 0 }));
  const incoming = original.map(p => ({ ...p }));
  assert.equal(shareIndicatorPrefix(original, incoming), original);
  incoming[899].value = 1200;
  const updated = shareIndicatorPrefix(original, incoming);
  assert.equal(closedBars(updated), original);
  assert.equal(updated.at(-1)?.value, 1200);
  assert.equal(original.at(-1)?.value, 900);
  assert.equal(closedBars(projectIndicatorPoints(updated)), projectIndicatorPoints(original));
  assert.equal(shareIndicatorPrefix(updated, incoming), updated);
  for (const correction of [{ color: "green" }, { time: 42 }, { value: 0 }, { base: 1 }]) {
    const changed = incoming.slice();
    changed[720] = { ...changed[720], ...correction };
    assert.equal(shareIndicatorPrefix(updated, changed), changed);
  }
});

test("runtime request body parses to the fields plus the candles the backend reads", () => {
  const fields = {
    indicatorType: "bench",
    indicatorId: "a",
    sourceCode: undefined,
    timeframe: "1m",
    replayCutoff: 120,
    config: { id: "a", type: "bench", params: { length: 20 } },
  };
  const body = indicatorRuntimeRequestBody(fields, candles);
  assert.deepEqual(JSON.parse(body), {
    ...JSON.parse(JSON.stringify(fields)),
    candles: candles.map(({ time, open, high, low, close, volume }) => ({
      time, open, high, low, close, volume,
    })),
  });
  assert.deepEqual(JSON.parse(indicatorRuntimeRequestBody({}, [])), { candles: [] });
});

test("the Blob body carries the same JSON as the string body", async () => {
  const fields = { indicatorType: "bench", config: { id: "a", type: "bench" } };
  const blob = indicatorRuntimeRequestBlob(fields, candles);
  assert.equal(blob.type, "application/json");
  assert.equal(await blob.text(), indicatorRuntimeRequestBody(fields, candles));
  assert.deepEqual(JSON.parse(await indicatorRuntimeRequestBlob({}, []).text()), { candles: [] });
});

test("large compute requests use lossless gzip only when the server opts in", async () => {
  const tiny = indicatorRuntimeRequestBlob({}, candles);
  assert.equal(await encodeIndicatorRequest(tiny, true), tiny);
  const window = Array.from({ length: 900 }, (_, i) => ({ ...candles[0], time: (i + 1) * 60 }));
  const body = indicatorRuntimeRequestBlob({ replayCutoff: 54000, indicators: [{ indicatorId: "a" }] }, window);
  assert.equal(await encodeIndicatorRequest(body, false), body);
  const encoded = await encodeIndicatorRequest(body, true);
  assert.ok(encoded.size < body.size);
  const decoded = encoded.stream().pipeThrough(new DecompressionStream("gzip"));
  assert.equal(await new Response(decoded).text(), await body.text());
});

test("only large paginated compact batches yield before hydration", async () => {
  let calls = 0;
  const scheduler = { async yield() { calls++; } };
  const column = { result: 0, series: 0, start: 0, values: Array<number>(900).fill(1) };
  const columns = Array.from({ length: 10 }, (_, series) => ({ ...column, series }));
  assert.equal(yieldForIndicatorHistory(columns, 900, scheduler), undefined);
  assert.equal(yieldForIndicatorHistory([column], 5000, scheduler), undefined);
  assert.equal(calls, 0);
  await yieldForIndicatorHistory(columns, 5000, scheduler);
  assert.equal(calls, 1);
});

test("switching markets during a hydration slice stops remaining columns", async () => {
  const controller = new AbortController();
  const scheduler = { async yield() { controller.abort(); } };
  const plots = ["a", "b"].map(key => ({ key, color: "red", data: [] }));
  const results = [{ result: { id: "a", series: plots } }];
  const columns = plots.map((_, series) => ({ result: 0, series, start: 0, values: [3, 4] }));
  let clock = 0;
  await assert.rejects(restoreHistoryColumns(
    results, columns, candles, controller.signal, scheduler, () => clock += 4,
  ), { name: "AbortError" });
  assert.equal(plots[0].data.length, 2);
  assert.equal(plots[1].data.length, 0);
});

test("packed indicator byte planes retain exact prices and reject malformed columns", () => {
  const plot = { key: "band", color: "red", data: [] };
  const results = [{ result: { id: "a", series: [plot] } }];
  const raw = new DataView(new ArrayBuffer(16));
  raw.setFloat64(0, -1.23456789012345, true);
  raw.setFloat64(8, 1e-12, true);
  const bytes = Array.from({ length: 16 }, (_, i) => raw.getUint8((i % 2) * 8 + (i >> 1)));
  const float64Planes = btoa(String.fromCharCode(...bytes));
  const column = { result: 0, series: 0, start: 0, float64Planes };
  assert.throws(() => restoreIndicatorColumns(results, [{ ...column, float64Planes: "AA==" }], candles));
  assert.throws(() => restoreIndicatorColumns(results, [{ ...column, values: [1, 2] }], candles));
  restoreIndicatorColumns(results, [column], candles);
  assert.deepEqual(plot.data, [{ time: 60, value: -1.23456789012345 }, { time: 120, value: 1e-12 }]);
});

test("compact plots restore timestamp gaps, zero bases and point colors without shifting the warm-up", () => {
  const window = [{ ...candles[0], time: 1 }, candles[0], { ...candles[1], time: 900 }];
  const plot = { key: "band", color: "red", data: [] };
  const results = [{ result: { id: "a", series: [plot] } }];
  const column = { result: 0, series: 0, start: 1, values: [5, 7], colors: [null, "green"], bases: [0, null] };
  assert.throws(() => restoreIndicatorColumns(results, [{ ...column, start: 0 }], window));
  restoreIndicatorColumns(results, [column], window);
  assert.deepEqual(plot.data, [{ time: 60, value: 5, base: 0 }, { time: 900, value: 7, color: "green" }]);
  assert.throws(() => restoreIndicatorColumns(results, [column], window));
});

test("candle JSON is built once per candle array", () => {
  const first = indicatorRuntimeCandlesJSON(candles);
  assert.equal(indicatorRuntimeCandlesJSON(candles), first);
  const next = [...candles.slice(0, 1), { ...candles[1], close: 1.4 }];
  assert.notEqual(indicatorRuntimeCandlesJSON(next), first);
  assert.match(indicatorRuntimeCandlesJSON(next), /"close":1\.4/);
});
