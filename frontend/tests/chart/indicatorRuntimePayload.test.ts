import assert from "node:assert/strict";
import { test } from "node:test";
import {
  encodeIndicatorRequest,
  indicatorRuntimeCandlesJSON,
  indicatorRuntimeRequestBlob,
  indicatorRuntimeRequestBody,
} from "../../src/services/indicatorRuntimePayload";

const candles = [
  { time: 60, open: 1.1, high: 1.3, low: 1, close: 1.2, volume: 7 },
  { time: 120, open: 1.2, high: 1.4, low: 1.15, close: 1.35, volume: 3, closed: false },
];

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

test("candle JSON is built once per candle array", () => {
  const first = indicatorRuntimeCandlesJSON(candles);
  assert.equal(indicatorRuntimeCandlesJSON(candles), first);
  const next = [...candles.slice(0, 1), { ...candles[1], close: 1.4 }];
  assert.notEqual(indicatorRuntimeCandlesJSON(next), first);
  assert.match(indicatorRuntimeCandlesJSON(next), /"close":1\.4/);
});
