import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import test from "node:test";
import { withFormingBar } from "../../src/services/formingBar";
import type { Candle, IndicatorConfig, IndicatorResult, Timeframe } from "../../src/types";

type ResolveFilename = (
  request: string,
  parent: unknown,
  isMain: boolean,
  options?: unknown,
) => string;

// Map the app's `@/` imports to the compiled sources and replace the runtime
// API with a stub, so the real cache, scheduler and batcher run without HTTP.
const moduleLoader = Module as unknown as { _resolveFilename: ResolveFilename };
const originalResolveFilename = moduleLoader._resolveFilename.bind(Module);
moduleLoader._resolveFilename = (request, parent, isMain, options) =>
  originalResolveFilename(
    request.startsWith("@/") ? path.resolve(__dirname, "../../src", request.slice(2)) : request,
    parent,
    isMain,
    options,
  );

interface PendingCall {
  configs: readonly IndicatorConfig[];
  signal: AbortSignal;
  answer: (result?: IndicatorResult) => void;
  fail: (error: { message: string; line?: number } | Error) => void;
}
const calls: PendingCall[] = [];
const resultFor = (config: IndicatorConfig): IndicatorResult => ({
  id: config.id,
  series: [{ key: "value", data: [{ time: 1, value: 1 }] }],
} as IndicatorResult);
const apiPath = path.resolve(__dirname, "../../src/services/api/resources/indicatorRuntimeApi.js");
const stub = new Module(apiPath);
stub.filename = apiPath;
stub.loaded = true;
stub.exports = {
  computeIndicatorRuntimeBatch: (configs: readonly IndicatorConfig[], _bars: unknown, _ctx: unknown, signal: AbortSignal) =>
    new Promise((resolve, reject) => {
      calls.push({
        configs,
        signal,
        answer: () => resolve(configs.map((config) => ({ status: 200, result: resultFor(config), errors: [] }))),
        fail: reject,
      });
    }),
  computeIndicatorRuntime: (config: IndicatorConfig, _bars: unknown, _ctx: unknown, signal: AbortSignal) =>
    new Promise((resolve, reject) => {
      calls.push({
        configs: [config],
        signal,
        answer: (result = resultFor(config)) => resolve({ result, errors: [] }),
        fail: (error) => error instanceof Error
          ? reject(error) : resolve({ result: { id: config.id, series: [] }, errors: [error] }),
      });
    }),
};
require.cache[apiPath] = stub;

const {
  getCachedIndicatorRuntimeResult,
  getIndicatorRuntimeError,
  prepareCatalogIndicator,
  prepareIndicatorRuntimeResults,
  invalidateIndicatorHistoryContext,
  retainIndicatorRuntimeScopes,
  ensureIndicatorRuntimeResult,
} = require(
  "../../src/services/indicatorRuntimeCache",
) as typeof import("../../src/services/indicatorRuntimeCache");
const { liveIndicatorRuntimeContext, indicatorRuntimeScopeKey } = require(
  "../../src/services/indicatorRuntimePolicy",
) as typeof import("../../src/services/indicatorRuntimePolicy");

function candles(symbolSeed: number): Candle[] {
  return Array.from({ length: 30 }, (_, index) => {
    const close = symbolSeed + index;
    return { time: 1_700_000_000 + index * 60, open: close, high: close + 1, low: close - 1, close, volume: 1 };
  });
}
const indicator = (id: string, type: string, separatePane: boolean): IndicatorConfig =>
  ({ id, type, name: type, visible: true, separatePane }) as IndicatorConfig;
const settled = (promise: Promise<void>) =>
  Promise.race([promise.then(() => true), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 20))]);

test("a server continuation covers ticks of one live bar and expires on history correction", async () => {
  const base = candles(70);
  const bar = base.at(-1)!;
  const cfg = indicator("continuation", "EMA", false);
  const context = liveIndicatorRuntimeContext("AUDJPY", "1m");
  ensureIndicatorRuntimeResult(cfg, base, context);
  await new Promise<void>(resolve => setImmediate(resolve));
  const seed = resultFor(cfg);
  seed.forming = { time: bar.time, close: bar.close, closeWeights: [0.25] };
  seed.series[0].data = [{ time: bar.time, value: 70 }];
  calls.shift()!.answer(seed);
  await new Promise<void>(resolve => setImmediate(resolve));
  for (let i = 1; i <= 100; i++) {
    const current = withFormingBar(base, { ...bar, close: bar.close + i / 100 });
    const result = getCachedIndicatorRuntimeResult(cfg, current, context)!;
    assert.ok(Math.abs(result.series[0].data[0].value - (70 + i / 400)) < 1e-12);
    ensureIndicatorRuntimeResult(cfg, current, context);
  }
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(calls.length, 0);
  assert.equal(seed.series[0].data[0].value, 70);
  const corrected = base.slice();
  corrected[2] = { ...base[2], close: 18 };
  ensureIndicatorRuntimeResult(cfg, corrected, context);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(calls.length, 1);
  calls.shift()!.answer();
  await new Promise<void>(resolve => setImmediate(resolve));
});

test("a server continuation recolours the forming histogram column (TradingView MACD)", async () => {
  const base = candles(90);
  const bar = base.at(-1)!;
  const cfg = indicator("macd-columns", "MACD", true);
  const context = liveIndicatorRuntimeContext("USDCAD", "5m");
  ensureIndicatorRuntimeResult(cfg, base, context);
  await new Promise<void>(resolve => setImmediate(resolve));
  const seed = resultFor(cfg);
  const palette = { growAbove: "#26a69a", fallAbove: "#b2dfdb", growBelow: "#ffcdd2", fallBelow: "#ff5252" };
  seed.forming = {
    time: bar.time, close: bar.close, closeWeights: [1, 0],
    columns: [{ previous: -0.5, ...palette }, null],
  };
  seed.series = [
    { key: "Histogram", color: "#26a69a", type: "histogram", data: [{ time: bar.time, value: -1, color: "#ff5252" }] },
    { key: "Zero Line", color: "#787b86", data: [{ time: bar.time, value: 0 }] },
  ];
  calls.shift()!.answer(seed);
  await new Promise<void>(resolve => setImmediate(resolve));
  const columnAt = (close: number) => {
    const result = getCachedIndicatorRuntimeResult(cfg, withFormingBar(base, { ...bar, close }), context)!;
    return result.series[0].data.at(-1)!;
  };
  const lower = columnAt(bar.close - 0.2);
  assert.ok(Math.abs(lower.value + 1.2) < 1e-9);
  assert.equal(lower.color, "#ff5252", "below 0, below the previous column");
  assert.equal(columnAt(bar.close + 0.8).color, "#ffcdd2", "below 0, above the previous column");
  assert.equal(columnAt(bar.close + 1.5).color, "#26a69a", "crossed 0: grows above");
  assert.equal(seed.series[0].data[0].color, "#ff5252", "the server result is never mutated");
});

test("changing the indicator list preserves pending work for retained scopes only", async () => {
  const bars = candles(50);
  const context = liveIndicatorRuntimeContext("EURUSDM", "1m");
  const kept = indicator("kept", "fixture", false);
  const removed = indicator("removed", "fixture", true);
  const key = (cfg: IndicatorConfig) => indicatorRuntimeScopeKey(cfg, context);
  const release = retainIndicatorRuntimeScopes([key(kept), key(removed)]);
  // Start distinct requests so cancellation of each scope is observable.
  for (const cfg of [kept, removed]) {
    ensureIndicatorRuntimeResult(cfg, bars, context);
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  assert.equal(calls.length, 2);
  const [first, second] = calls.splice(0);
  release();
  const unmount = retainIndicatorRuntimeScopes([key(kept)]);
  await Promise.resolve();
  assert.equal(second.signal.aborted, true);
  assert.equal(first.signal.aborted, false);
  first.answer();
  second.answer();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(getCachedIndicatorRuntimeResult(kept, bars, context)?.id, kept.id);
  assert.equal(getCachedIndicatorRuntimeResult(removed, bars, context), null);
  unmount();
});

test("a switch waits until every shown indicator, overlay or pane, has a result for the new candles", async () => {
  const configs = [indicator("ind_ema", "EMA", false), indicator("ind_rsi", "RSI", true), indicator("ind_macd", "MACD", true)];
  const bars = candles(100);
  const context = liveIndicatorRuntimeContext("AUDJPYM", "1M", { assetClass: "forex", tickSize: 0.001 });

  const ready = prepareIndicatorRuntimeResults(configs, bars, context, 5_000);
  assert.ok(ready, "nothing cached yet: the switch must wait");
  // The scheduler starts the jobs, then the batcher flushes before another
  // task (such as the pane layout on click) can run.
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls.flatMap((call) => call.configs.map((config) => config.id)).sort(), ["ind_ema", "ind_macd", "ind_rsi"]);
  assert.equal(await settled(ready), false, "still waiting for the server");

  for (const call of calls.splice(0)) call.answer();
  assert.equal(await settled(ready), true);
  for (const config of configs) {
    assert.ok(getCachedIndicatorRuntimeResult(config, bars, context), `${config.id} drawable at the switch`);
  }
  assert.equal(prepareIndicatorRuntimeResults(configs, bars, context, 5_000), null, "all cached: switch at once");
});

test("a warm pick avoids a superseded request and still prepares missing plots", async () => {
  const bars = candles(132);
  const ctx = liveIndicatorRuntimeContext("EURUSDM", "5m");
  const warm = indicator("warm-pick", "EMA", false);
  const cold = indicator("cold-pick", "RSI", true);
  const flush = () => new Promise<void>(resolve => setImmediate(resolve));
  ensureIndicatorRuntimeResult(warm, bars, ctx);
  await flush();
  calls.shift()!.answer();
  await flush();

  const changed = [...bars, { ...bars.at(-1)!, time: bars.at(-1)!.time + 300 }];
  assert.equal(prepareIndicatorRuntimeResults([warm], changed, ctx, 500, "display"), null);
  await flush();
  assert.equal(calls.length, 0);
  const ready = prepareIndicatorRuntimeResults([warm, cold], changed, ctx, 500, "display");
  assert.ok(ready);
  await flush();
  assert.deepEqual(calls.map(call => call.configs.map(c => c.id)), [[cold.id]]);
  calls.shift()!.answer();
  await ready;

  // The mounted chart still refreshes the fallback on its published snapshot.
  ensureIndicatorRuntimeResult(warm, changed, ctx);
  await flush();
  const refresh = calls.shift()!;
  assert.equal(refresh.configs[0].id, warm.id);
  refresh.answer();
  await flush();
});

test("returning to an exact range keeps its plots through a tail refresh under cache pressure", async () => {
  const bars = candles(141);
  const active = liveIndicatorRuntimeContext("AUDJPYM", "1m");
  const configs = Array.from({ length: 8 }, (_, i) => indicator("pressure-" + i, "EMA", false));
  const fill = async (timeframe: Timeframe) => {
    const ctx = liveIndicatorRuntimeContext("AUDJPYM", timeframe);
    const pending = prepareIndicatorRuntimeResults(configs, bars, ctx, 5_000);
    await new Promise<void>(resolve => setImmediate(resolve));
    for (const call of calls.splice(0)) call.answer();
    await pending;
  };
  for (const tf of ["1m", "5m", "30m", "1H", "2H", "1D", "1W", "1M"] as const) await fill(tf);
  // The chart returns to 1D exactly as another window finishes warming.
  assert.equal(prepareIndicatorRuntimeResults(configs, bars, active, 500, "display"), null);
  await fill("15m");
  const tick = withFormingBar(bars, { ...bars.at(-1)!, close: 171 });
  for (const config of configs) {
    assert.equal(getCachedIndicatorRuntimeResult(config, bars, active)?.id, config.id);
    assert.equal(getCachedIndicatorRuntimeResult(config, tick, active)?.id, config.id);
  }
  invalidateIndicatorHistoryContext("AUDJPYM", "1m");
  assert.equal(getCachedIndicatorRuntimeResult(configs[0], tick, active), null);
});

test("aborting a range releases its wait without cancelling a shared calculation", async () => {
  const ctx = liveIndicatorRuntimeContext("EURUSDM", "1H");
  const bars = candles(101);
  const cfg = indicator("shared", "EMA", false);
  const cancel = new AbortController();
  const first = prepareIndicatorRuntimeResults([cfg], bars, ctx, 5000, "display", cancel.signal);
  const second = prepareIndicatorRuntimeResults([cfg], bars, ctx, 5000, "display");
  assert.ok(first && second);
  await new Promise<void>(resolve => setImmediate(resolve));
  cancel.abort();
  assert.equal(await settled(first), true);
  assert.equal(await settled(second), false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].signal.aborted, false);
  calls.shift()!.answer();
  await second;
  assert.equal(getCachedIndicatorRuntimeResult(cfg, bars, ctx)?.id, cfg.id);
});

test("a slow server never holds a switch longer than its budget, and hidden indicators are not waited for", async () => {
  const context = liveIndicatorRuntimeContext("EURUSDM", "1M");
  const hidden = { ...indicator("ind_hidden", "VSA", true), visible: false } as IndicatorConfig;
  assert.equal(prepareIndicatorRuntimeResults([hidden], candles(200), context, 5_000), null);
  assert.equal(calls.length, 0);

  const started = Date.now();
  const ready = prepareIndicatorRuntimeResults([indicator("ind_rsi2", "RSI", true)], candles(200), context, 60);
  assert.ok(ready);
  await ready;
  assert.ok(Date.now() - started >= 55, "resolved by the budget, not the server");
  for (const call of calls.splice(0)) call.answer();
});

test("a catalog click joins the preview once and re-adds from exact results with independent IDs", async () => {
  const bars = candles(300);
  const context = liveIndicatorRuntimeContext("EURUSDM", "15m");
  const config = indicator("preview", "fixture-preview", true);
  const preview = prepareCatalogIndicator(config, bars, context, "preview");
  const added = prepareCatalogIndicator({ ...config, id: "click" }, [...bars], context, "add");
  assert.equal(added.id, preview.id);
  const ready = prepareIndicatorRuntimeResults([added], bars, context, 5_000);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(calls.flatMap((call) => call.configs.map((item) => item.id)), [added.id]);
  for (const call of calls.splice(0)) call.answer();
  await ready;

  const duplicate = prepareCatalogIndicator({ ...config, id: "second" }, bars, context, "add");
  assert.equal(duplicate.id, "second");
  assert.equal(getCachedIndicatorRuntimeResult(duplicate, bars, context)?.id, duplicate.id);
  assert.equal(getCachedIndicatorRuntimeResult(added, bars, context)?.id, added.id);
  assert.equal(prepareIndicatorRuntimeResults([duplicate], bars, context, 5_000), null);
  for (const replay of [{ replaySessionId: "session" }, { replayCutoff: bars[6].time }]) {
    const projection = prepareCatalogIndicator({ ...config, id: "replay" }, bars, { ...context, ...replay }, "preview");
    assert.equal(getCachedIndicatorRuntimeResult(projection, bars, { ...context, ...replay }), null);
  }
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(calls.length, 0);
});

test("a catalog preview cannot cross live data, settings or chart changes", async () => {
  const bars = candles(400);
  const context = liveIndicatorRuntimeContext("EURUSDM", "5m");
  const config = indicator("initial", "fixture-changes", false);
  const cases = [
    { bars: candles(401) },
    { context: liveIndicatorRuntimeContext("USDJPYM", "5m") },
    { context: liveIndicatorRuntimeContext("EURUSDM", "15m") },
    { config: { inputValues: { length: 20 } } },
    { config: { chartScope: { layoutId: "layout", chartId: "chart" } } },
    { refresh: true },
  ];
  for (const [index, change] of cases.entries()) {
    const preview = prepareCatalogIndicator({ ...config, id: `preview-${index}` }, bars, context, "preview");
    const ready = prepareIndicatorRuntimeResults([preview], bars, context, 5_000);
    await new Promise((resolve) => setTimeout(resolve, 5));
    for (const call of calls.splice(0)) call.answer();
    await ready;
    if (change.refresh) invalidateIndicatorHistoryContext("EURUSDM", "5m");
    const nextBars = change.bars ?? bars;
    const nextContext = change.context ?? context;
    const added = prepareCatalogIndicator({ ...config, ...change.config, id: `add-${index}` }, nextBars, nextContext, "add");
    assert.notEqual(added.id, preview.id);
    assert.equal(getCachedIndicatorRuntimeResult(added, nextBars, nextContext), null);
    await new Promise((resolve) => setTimeout(resolve, 5));
    for (const call of calls.splice(0)) call.answer();
  }
});

test("a script's error stays readable until a run succeeds; a lost connection is not one", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_700_000_000_000 });
  const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
  const { ApiError } = require("../../src/services/api/errors") as typeof import("../../src/services/api/errors");
  const bars = candles(90);
  const cfg = indicator("failing", "RSI", true);
  const context = liveIndicatorRuntimeContext("GBPJPY", "1m");
  const run = async () => {
    ensureIndicatorRuntimeResult(cfg, bars, context);
    await flush();
    return calls.shift()!;
  };
  (await run()).fail(new ApiError(503, "http_error", "indicator runtime queue is full"));
  await flush();
  assert.equal(getIndicatorRuntimeError(cfg, context), undefined);

  t.mock.timers.tick(15_000);
  (await run()).fail({ message: "RSI needs a length", line: 7 });
  await flush();
  assert.equal(getIndicatorRuntimeError(cfg, context), "line 7: RSI needs a length");

  // The retry runs, and is lost on the way: the sign must not blink meanwhile.
  t.mock.timers.tick(15_000);
  const retry = await run();
  assert.equal(getIndicatorRuntimeError(cfg, context), "line 7: RSI needs a length");
  retry.fail(new ApiError(408, "http_error", "context deadline exceeded"));
  await flush();
  assert.equal(getIndicatorRuntimeError(cfg, context), "The script took too long to run");

  t.mock.timers.tick(15_000);
  (await run()).answer();
  await flush();
  assert.equal(getIndicatorRuntimeError(cfg, context), undefined);
});
