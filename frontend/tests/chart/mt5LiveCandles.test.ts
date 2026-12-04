import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import test from "node:test";
import type { MarketCandle, MarketDataEvent, MarketQuote } from "../../src/types";

type ResolveFilename = (
  request: string,
  parent: unknown,
  isMain: boolean,
  options?: unknown,
) => string;

// Map the app's `@/` imports to the compiled test sources so this test drives
// the real MarketDataService and candle store.
const moduleLoader = Module as unknown as { _resolveFilename: ResolveFilename };
const originalResolveFilename = moduleLoader._resolveFilename.bind(Module);
moduleLoader._resolveFilename = (request, parent, isMain, options) =>
  originalResolveFilename(
    request.startsWith("@/") ? path.resolve(__dirname, "../../src", request.slice(2)) : request,
    parent,
    isMain,
    options,
  );

const { getMarketDataState } = require("../../src/store/marketDataStore") as typeof import(
  "../../src/store/marketDataStore"
);
const { MarketDataService } = require("../../src/services/market-data/MarketDataService") as typeof import(
  "../../src/services/market-data/MarketDataService"
);
const { marketSymbolFromMt5, replaceMarketSymbols } = require(
  "../../src/services/market-data/symbols",
) as typeof import("../../src/services/market-data/symbols");

const SYMBOL = "XAUUSDM";
const BAR = 1_796_370_300; // 15m bar open

function bar(time: number, close: number): MarketCandle {
  return { time, open: close, high: close + 1, low: close - 1, close, volume: 10, closed: true };
}

function tickEvent(bid: number, timeSec: number, live: boolean): MarketDataEvent {
  const quote: MarketQuote = {
    symbol: SYMBOL,
    last: bid,
    bid,
    ask: bid + 0.2,
    change: Number.NaN,
    changePct: Number.NaN,
    volume: 0,
    timestamp: timeSec * 1000,
  };
  return { type: "quote", provider: "mt5", symbol: SYMBOL, quote, live };
}

test("live MT5 ticks move the subscribed chart's forming bar; snapshots do not", () => {
  replaceMarketSymbols([marketSymbolFromMt5({ name: "XAUUSDm", currency_base: "XAU", currency_profit: "USD", digits: 3, point: 0.001 } as never)]);
  const service = new MarketDataService();
  service.subscribe({ symbol: SYMBOL, channels: ["kline"], timeframe: "15m" });
  const store = getMarketDataState();
  store.setCandles(SYMBOL, "15m", [bar(BAR - 900, 100), bar(BAR, 200)]);
  const handle = (event: MarketDataEvent) => service["handleEvent"](event);

  handle(tickEvent(150, BAR + 60, false));
  assert.equal(getMarketDataState().getCandles(SYMBOL, "15m").at(-1)?.close, 200, "snapshot quote ignored");

  handle(tickEvent(203, BAR + 60, true));
  let last = getMarketDataState().getCandles(SYMBOL, "15m").at(-1)!;
  assert.deepEqual([last.close, last.high, last.volume], [203, 203, 11]);

  handle(tickEvent(204, BAR + 900, true));
  const series = getMarketDataState().getCandles(SYMBOL, "15m");
  assert.equal(series.length, 3, "first tick of the next bar opens it");
  assert.deepEqual([series[2].time, series[2].open], [BAR + 900, 204]);

  // A rates read that does not contain the newest tick is corrected afterwards.
  const readStartedAt = Date.now() - 1;
  store.setCandles(SYMBOL, "15m", [bar(BAR + 900, 202)]);
  assert.equal(getMarketDataState().getCandles(SYMBOL, "15m").at(-1)?.close, 202);
  service.reapplyLatestMt5Tick(SYMBOL, "15m", readStartedAt);
  last = getMarketDataState().getCandles(SYMBOL, "15m").at(-1)!;
  assert.deepEqual([last.close, last.volume], [204, 10], "re-applied without counting volume");

  service.reapplyLatestMt5Tick(SYMBOL, "15m", Date.now() + 60_000);
  service.unsubscribe(SYMBOL, "15m");
});
