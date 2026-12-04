import assert from "node:assert/strict";
import test from "node:test";
import { createStore } from "jotai/vanilla";
import {
  replaceMarketSymbols,
  resolveMarketSymbolId,
} from "../../src/services/market-data/symbols";
import {
  chartPanesAtom,
  createInitialChartPanes,
  normalizeChartPanes,
  resolveChartPaneSymbolsAtom,
} from "../../src/store/replayLayoutStore";
import type { MarketSymbol } from "../../src/types/marketData";

function mt5Symbol(id: string, base?: string, quote?: string): MarketSymbol {
  return {
    id,
    name: id,
    provider: "mt5",
    assetClass: "forex",
    exchange: "MT5",
    base,
    quote,
    pricePrecision: 5,
    tickSize: 0.00001,
    providerSymbol: id,
    streamable: true,
  };
}

// Exness-style catalog: every symbol carries the `m` suffix.
const EXNESS = [
  mt5Symbol("AUDJPYM", "AUD", "JPY"),
  mt5Symbol("EURUSDM", "EUR", "USD"),
  mt5Symbol("XAUUSDM", "XAU", "USD"),
];

test("an empty catalog leaves saved symbols untouched (cold start)", () => {
  replaceMarketSymbols([]);
  assert.equal(resolveMarketSymbolId(" EURUSD "), "EURUSD");
  assert.equal(resolveMarketSymbolId(""), "");
});

test("a saved symbol maps to the broker's only matching spelling", () => {
  replaceMarketSymbols(EXNESS);
  assert.equal(resolveMarketSymbolId("EURUSD"), "EURUSDM");
  assert.equal(resolveMarketSymbolId("eurusd"), "EURUSDM");
  assert.equal(resolveMarketSymbolId("EURUSDm"), "EURUSDm", "known ids keep their spelling");
  assert.equal(resolveMarketSymbolId("GBPUSD"), "GBPUSD", "no match stays as is (invalid)");
});

test("ambiguous broker variants are never guessed", () => {
  replaceMarketSymbols([
    mt5Symbol("EURUSDM", "EUR", "USD"),
    mt5Symbol("EURUSD.RAW", "EUR", "USD"),
  ]);
  assert.equal(resolveMarketSymbolId("EURUSD"), "EURUSD");
});

test("restoring a saved layout opens broker symbols in every pane", () => {
  replaceMarketSymbols(EXNESS);
  const panes = normalizeChartPanes(
    [
      { slot: 0, symbol: "AUDJPYM", timeframe: "1m", initialized: true },
      { slot: 1, symbol: "EURUSD", timeframe: "15m", initialized: true },
    ],
    { symbol: "AUDJPYM", timeframe: "1m" },
  );
  assert.deepEqual(
    panes.slice(0, 2).map(({ symbol, timeframe }) => ({ symbol, timeframe })),
    [
      { symbol: "AUDJPYM", timeframe: "1m" },
      { symbol: "EURUSDM", timeframe: "15m" },
    ],
  );
});

test("panes restored before the catalog are resolved when it loads", () => {
  replaceMarketSymbols([]);
  const store = createStore();
  const restored = normalizeChartPanes(
    [
      { slot: 0, symbol: "AUDJPYM", timeframe: "1m", initialized: true },
      { slot: 1, symbol: "EURUSD", timeframe: "15m", initialized: true },
      { slot: 2, symbol: "GBPUSD", timeframe: "1H", initialized: true },
    ],
    { symbol: "AUDJPYM", timeframe: "1m" },
  );
  assert.equal(restored[1]!.symbol, "EURUSD");
  store.set(chartPanesAtom, restored);

  replaceMarketSymbols(EXNESS);
  store.set(resolveChartPaneSymbolsAtom);
  const resolved = store.get(chartPanesAtom);
  assert.equal(resolved[0], restored[0], "known panes keep their identity");
  assert.equal(resolved[1]!.symbol, "EURUSDM");
  assert.equal(resolved[1]!.id, restored[1]!.id);
  assert.equal(resolved[2]!.symbol, "GBPUSD", "unknown symbols are shown as invalid, not swapped");

  const before = store.get(chartPanesAtom);
  store.set(resolveChartPaneSymbolsAtom);
  assert.equal(store.get(chartPanesAtom), before, "no-op when nothing changes");
});

test("empty panes stay empty", () => {
  replaceMarketSymbols(EXNESS);
  const store = createStore();
  const initial = createInitialChartPanes();
  store.set(chartPanesAtom, initial);
  store.set(resolveChartPaneSymbolsAtom);
  assert.equal(store.get(chartPanesAtom), initial);
});
