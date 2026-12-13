import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import test from "node:test";
import type { Candle, IndicatorConfig, IndicatorResult } from "../../src/types";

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
  answer: () => void;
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
  computeIndicatorRuntimeBatch: (configs: readonly IndicatorConfig[]) =>
    new Promise((resolve) => {
      calls.push({
        configs,
        answer: () => resolve(configs.map((config) => ({ status: 200, result: resultFor(config), errors: [] }))),
      });
    }),
  computeIndicatorRuntime: (config: IndicatorConfig) =>
    new Promise((resolve) => {
      calls.push({ configs: [config], answer: () => resolve({ result: resultFor(config), errors: [] }) });
    }),
};
require.cache[apiPath] = stub;

const {
  getCachedIndicatorRuntimeResult,
  prepareCatalogIndicator,
  prepareIndicatorRuntimeResults,
  invalidateIndicatorHistoryContext,
} = require(
  "../../src/services/indicatorRuntimeCache",
) as typeof import("../../src/services/indicatorRuntimeCache");
const { liveIndicatorRuntimeContext } = require(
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
