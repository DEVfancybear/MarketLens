import assert from "node:assert/strict";
import { test } from "node:test";

import { IndicatorRuntimeBatcher } from "../../src/services/indicatorRuntimeBatcher";
import { ApiError } from "../../src/services/api/errors";
import type { Candle, IndicatorConfig } from "../../src/types";
import type {
  IndicatorRuntimeBatchResult,
  IndicatorRuntimeResponse,
} from "../../src/services/api/resources/indicatorRuntimeApi";
import type { IndicatorRuntimeContext } from "../../src/services/indicatorRuntimePolicy";

const candles: Candle[] = [
  { time: 60, open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 },
  { time: 120, open: 1.5, high: 2.5, low: 1, close: 2, volume: 12 },
];
const context: IndicatorRuntimeContext = { symbol: "XAUUSD", timeframe: "1m" };

function config(id: string): IndicatorConfig {
  return { id, type: `type-${id}`, visible: true, params: {} } as unknown as IndicatorConfig;
}

function response(id: string): IndicatorRuntimeResponse {
  return { result: { id, series: [] }, errors: [], warnings: [] };
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

interface BatchCall {
  ids: string[];
  candles: readonly Candle[];
  context?: IndicatorRuntimeContext;
  signal: AbortSignal;
  respond: (results: IndicatorRuntimeBatchResult[]) => void;
  fail: (error: unknown) => void;
}

interface SingleCall {
  id: string;
  respond: () => void;
  fail: (error: unknown) => void;
}

function harness(options: { maxConcurrentRequests?: number; maxItemsPerBatch?: number } = {}) {
  const batches: BatchCall[] = [];
  const singles: SingleCall[] = [];
  let flush: (() => void) | null = null;
  const batcher = new IndicatorRuntimeBatcher({
    maxConcurrentRequests: options.maxConcurrentRequests ?? 4,
    maxItemsPerBatch: options.maxItemsPerBatch ?? 32,
    schedule: (next) => {
      flush = next;
    },
    postBatch: (configs, batchCandles, batchContext, signal) =>
      new Promise((resolve, reject) => {
        batches.push({
          ids: configs.map((item) => item.id),
          candles: batchCandles,
          context: batchContext,
          signal,
          respond: resolve,
          fail: reject,
        });
      }),
    postSingle: (item) =>
      new Promise((resolve, reject) => {
        singles.push({ id: item.id, respond: () => resolve(response(item.id)), fail: reject });
      }),
    isBatchUnsupported: (error) => error instanceof ApiError && error.status === 404,
  });
  return {
    batcher,
    batches,
    singles,
    async flush() {
      const next = flush;
      flush = null;
      next?.();
      await flushMicrotasks();
    },
  };
}

function ok(id: string): IndicatorRuntimeBatchResult {
  return { status: 200, ...response(id) };
}

test("calls with one candle array and context share one batch, in call order", async () => {
  const h = harness();
  const a = h.batcher.compute(config("a"), candles, context);
  const b = h.batcher.compute(config("b"), candles, { ...context });
  const c = h.batcher.compute(config("c"), candles, context);
  await h.flush();

  assert.equal(h.batches.length, 1);
  assert.equal(h.singles.length, 0);
  assert.deepEqual(h.batches[0].ids, ["a", "b", "c"]);
  assert.equal(h.batches[0].candles, candles);

  h.batches[0].respond([
    ok("a"),
    { status: 503, result: { id: "b", series: [] }, errors: [{ message: "runtime job queue is full" }], warnings: [] },
    { status: 200, result: { id: "c", series: [] }, errors: [{ message: "unsupported" }], warnings: [] },
  ]);
  assert.deepEqual(await a, response("a"));
  await assert.rejects(b, (error: unknown) =>
    error instanceof ApiError && error.status === 503 && error.message === "runtime job queue is full");
  // A 200 with calculator errors is a response, exactly as /compute returns it.
  assert.deepEqual((await c).errors, [{ message: "unsupported" }]);
});

test("a lone call, other candles or another context do not share a batch", async () => {
  const h = harness();
  const other = [...candles];
  const lone = h.batcher.compute(config("lone"), other, context);
  const a = h.batcher.compute(config("a"), candles, context);
  const b = h.batcher.compute(config("b"), candles, context);
  const replay = h.batcher.compute(config("r"), candles, { ...context, replayCutoff: 60 });
  await h.flush();

  assert.deepEqual(h.batches.map((call) => call.ids), [["a", "b"]]);
  assert.deepEqual(h.singles.map((call) => call.id), ["lone", "r"]);
  h.batches[0].respond([ok("a"), ok("b")]);
  for (const call of h.singles) call.respond();
  assert.deepEqual(await Promise.all([lone, a, b, replay]).then((all) => all.map((item) => item.result.id)), ["lone", "a", "b", "r"]);
});

test("an older backend without the batch route falls back to /compute for good", async () => {
  const h = harness();
  const a = h.batcher.compute(config("a"), candles, context);
  const b = h.batcher.compute(config("b"), candles, context);
  await h.flush();
  assert.equal(h.batcher.batchesSupported, true);
  h.batches[0].fail(new ApiError(404, "http_error", "Cannot POST"));
  await flushMicrotasks();

  assert.equal(h.batcher.batchesSupported, false);
  assert.deepEqual(h.singles.map((call) => call.id), ["a", "b"]);
  for (const call of h.singles.splice(0)) call.respond();
  assert.equal((await a).result.id, "a");
  assert.equal((await b).result.id, "b");

  const next = [h.batcher.compute(config("c"), candles, context), h.batcher.compute(config("d"), candles, context)];
  await h.flush();
  assert.equal(h.batches.length, 1);
  assert.deepEqual(h.singles.map((call) => call.id), ["c", "d"]);
  for (const call of h.singles) call.respond();
  await Promise.all(next);
});

test("other batch failures reject every caller without disabling batches", async () => {
  const h = harness();
  const calls = [h.batcher.compute(config("a"), candles, context), h.batcher.compute(config("b"), candles, context)];
  await h.flush();
  h.batches[0].fail(new ApiError(500, "http_error", "boom"));
  for (const call of calls) {
    await assert.rejects(call, (error: unknown) => error instanceof ApiError && error.status === 500);
  }
  assert.equal(h.batcher.batchesSupported, true);
});

test("each caller keeps its own abort; the request is aborted when all have aborted", async () => {
  const h = harness();
  const first = new AbortController();
  const second = new AbortController();
  const a = h.batcher.compute(config("a"), candles, context, first.signal);
  const b = h.batcher.compute(config("b"), candles, context, second.signal);
  await h.flush();

  const aAborted = assert.rejects(a, (error: unknown) => (error as Error).name === "AbortError");
  const bAborted = assert.rejects(b, (error: unknown) => (error as Error).name === "AbortError");
  first.abort();
  await aAborted;
  assert.equal(h.batches[0].signal.aborted, false);
  second.abort();
  await bAborted;
  assert.equal(h.batches[0].signal.aborted, true);

  // A call aborted before its flush is never sent.
  const late = new AbortController();
  const c = h.batcher.compute(config("c"), candles, context, late.signal);
  const d = h.batcher.compute(config("d"), candles, context);
  const cAborted = assert.rejects(c, (error: unknown) => (error as Error).name === "AbortError");
  late.abort();
  await h.flush();
  await cAborted;
  assert.deepEqual(h.singles.map((call) => call.id), ["d"]);
  h.singles[0].respond();
  await d;
});

test("batches are split at the item limit and requests wait for a free slot", async () => {
  const h = harness({ maxConcurrentRequests: 1, maxItemsPerBatch: 2 });
  const calls = ["a", "b", "c", "d", "e"].map((id) => h.batcher.compute(config(id), candles, context));
  await h.flush();

  assert.deepEqual(h.batches.map((call) => call.ids), [["a", "b"]]);
  h.batches[0].respond([ok("a"), ok("b")]);
  await flushMicrotasks();
  assert.deepEqual(h.batches.map((call) => call.ids), [["a", "b"], ["c", "d"]]);
  h.batches[1].respond([ok("c"), ok("d")]);
  await flushMicrotasks();
  // The last chunk holds one indicator: it goes to /compute.
  assert.deepEqual(h.singles.map((call) => call.id), ["e"]);
  h.singles[0].respond();
  assert.deepEqual((await Promise.all(calls)).map((item) => item.result.id), ["a", "b", "c", "d", "e"]);
});
