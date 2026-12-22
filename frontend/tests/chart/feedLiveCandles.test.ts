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

const { getMarketDataState, marketDataTickAtom } = require("../../src/store/marketDataStore") as typeof import(
  "../../src/store/marketDataStore"
);
const { MarketDataService } = require("../../src/services/market-data/MarketDataService") as typeof import(
  "../../src/services/market-data/MarketDataService"
);
const { marketSymbolFromBinance, marketSymbolFromMt5, replaceMarketSymbols } = require(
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

  const jotai = require("jotai") as typeof import("jotai");
  const closes: (number | undefined)[] = [];
  const stop = jotai.getDefaultStore().sub(marketDataTickAtom, () =>
    closes.push(store.getCandles(SYMBOL, "15m").at(-1)?.close));
  handle(tickEvent(203, BAR + 60, true));
  stop();
  assert.deepEqual(closes, [203], "one notification after both quote and candle commit");
  let last = getMarketDataState().getCandles(SYMBOL, "15m").at(-1)!;
  assert.deepEqual([last.close, last.high, last.volume], [203, 203, 11]);

  // The read below starts before this tick, however slow the computer is.
  const readStartedAt = Date.now() - 1;
  handle(tickEvent(204, BAR + 900, true));
  const series = getMarketDataState().getCandles(SYMBOL, "15m");
  assert.equal(series.length, 3, "first tick of the next bar opens it");
  assert.deepEqual([series[2].time, series[2].open], [BAR + 900, 204]);

  // A rates read that does not contain the newest tick is corrected afterwards.
  store.setCandles(SYMBOL, "15m", [bar(BAR + 900, 202)]);
  assert.equal(getMarketDataState().getCandles(SYMBOL, "15m").at(-1)?.close, 202);
  service.reapplyLatestTick(SYMBOL, "15m", readStartedAt);
  last = getMarketDataState().getCandles(SYMBOL, "15m").at(-1)!;
  assert.deepEqual([last.close, last.volume], [204, 10], "re-applied without counting volume");

  service.reapplyLatestTick(SYMBOL, "15m", Date.now() + 60_000);
  service.unsubscribe(SYMBOL, "15m");
});

test("the feed dispatches one tick only to active intervals and catches up a detached window", () => {
  replaceMarketSymbols([marketSymbolFromMt5({ name: "XAUUSDm", currency_base: "XAU", currency_profit: "USD", digits: 3, point: 0.001 } as never)]);
  const service = new MarketDataService();
  const store = getMarketDataState();
  for (const timeframe of ["1m", "5m"] as const) {
    service.subscribe({ symbol: SYMBOL, timeframe, channels: ["kline"] });
    store.replaceCandles(SYMBOL, timeframe, [bar(BAR, 200)]);
  }
  service["handleEvent"](tickEvent(201, BAR + 5, true));
  const last = (tf: "1m" | "5m") => store.getCandles(SYMBOL, tf).at(-1)!;
  assert.deepEqual([last("1m").close, last("5m").close], [201, 201]);
  service.unsubscribe(SYMBOL, "1m");
  service["handleEvent"](tickEvent(202, BAR + 7, true));
  assert.deepEqual([last("1m").close, last("5m").close], [201, 202]);
  service.catchUpCachedSeries(SYMBOL, "1m");
  service.catchUpCachedSeries(SYMBOL, "1m");
  assert.deepEqual([last("1m").close, last("1m").volume, last("5m").volume], [202, 11, 12]);
  service.unsubscribe(SYMBOL, "5m");
});

// Production 2026-12-11: a cold BTCUSDm window from the API cache closed at
// 46,222 while the stream was at 46,437; the chart jumped on its first refresh.
test("a cold window takes the streamed price even when the tick arrived before its read", () => {
  replaceMarketSymbols([marketSymbolFromMt5({ name: "XAUUSDm", currency_base: "XAU", currency_profit: "USD", digits: 3, point: 0.001 } as never)]);
  const service = new MarketDataService();
  service.subscribe({ symbol: SYMBOL, channels: ["ticker"] });
  const handle = (event: MarketDataEvent) => service["handleEvent"](event);
  handle(tickEvent(310, BAR + 120, true));
  const store = getMarketDataState();

  const readStartedAt = Date.now() + 1;
  store.setCandles(SYMBOL, "5m", [bar(BAR - 300, 290), bar(BAR, 300)]);
  service.reapplyLatestTick(SYMBOL, "5m", readStartedAt);
  assert.equal(store.getCandles(SYMBOL, "5m").at(-1)?.close, 300, "only ticks after the read");
  service.applyStreamedPrice(SYMBOL, "5m");
  const last = store.getCandles(SYMBOL, "5m").at(-1)!;
  assert.deepEqual([last.close, last.high, last.volume], [310, 310, 10], "streamed price, volume kept");

  // A tick of an older bar never touches a newer window.
  store.setCandles(SYMBOL, "4H", [bar(BAR + 14_400, 320)]);
  service.applyStreamedPrice(SYMBOL, "4H");
  assert.equal(store.getCandles(SYMBOL, "4H").at(-1)?.close, 320);
  service.unsubscribe(SYMBOL);
});

test("live Binance trades move the forming bar by traded quantity under the prefixed id", () => {
  const id = "BINANCE:BTCUSDT";
  replaceMarketSymbols([
    marketSymbolFromBinance({
      name: "BTCUSDT",
      description: "BTC / USDT",
      visible: true,
      digits: 2,
      point: 0.01,
      spread: 0,
      trade_mode: 4,
      currency_base: "BTC",
      currency_profit: "USDT",
    }),
  ]);
  const service = new MarketDataService();
  service.subscribe({ symbol: id, channels: ["kline"], timeframe: "1m" });
  const store = getMarketDataState();
  const open = 1_796_370_300;
  store.setCandles(id, "1m", [bar(open - 60, 100_000), bar(open, 100_010)]);
  const trade = (price: number, timeSec: number, quantity: number): MarketDataEvent => ({
    type: "quote",
    provider: "binance",
    symbol: id,
    quote: {
      symbol: id,
      last: price,
      bid: price,
      ask: price,
      change: Number.NaN,
      changePct: Number.NaN,
      volume: 0,
      timestamp: timeSec * 1000,
    },
    live: true,
    tickVolume: quantity,
  });

  service["handleEvent"](trade(100_020.5, open + 30, 0.25));
  const last = store.getCandles(id, "1m").at(-1)!;
  assert.deepEqual([last.close, last.high, last.volume], [100_020.5, 100_020.5, 10.25]);

  service["handleEvent"](trade(100_001, open + 60, 1.5));
  const next = store.getCandles(id, "1m").at(-1)!;
  assert.deepEqual([next.time, next.open, next.volume], [open + 60, 100_001, 1.5]);
  service.unsubscribe(id, "1m");
});

test("prices outside the regular session leave a US stock's daily bar alone", () => {
  replaceMarketSymbols([marketSymbolFromMt5({ name: "AAPLm", path: "Stocks\\AAPLm", description: "Apple Inc.", currency_base: "USD", currency_profit: "USD", digits: 2, point: 0.01 } as never)]);
  const service = new MarketDataService();
  const symbol = "AAPLM";
  const day = Date.UTC(2026, 11, 22) / 1000;
  const store = getMarketDataState();
  for (const timeframe of ["1D", "1H"] as const) {
    service.subscribe({ symbol, channels: ["kline"], timeframe });
  }
  store.setCandles(symbol, "1D", [bar(day - 86_400, 340)]);
  store.setCandles(symbol, "1H", [bar(day + 13 * 3600, 343)]);
  const tick = (last: number, time: number) => service["handleEvent"]({
    type: "quote", provider: "mt5", symbol, live: true,
    quote: { symbol, last, bid: last, ask: last, change: Number.NaN, changePct: Number.NaN, volume: 0, timestamp: time * 1000 },
  });
  const daily = () => store.getCandles(symbol, "1D").map(({ time, close }) => [(time - day) / 86_400, close]);

  tick(344, day + 13.5 * 3600);
  assert.deepEqual(daily(), [[-1, 340]], "pre-market opens no daily bar");
  assert.equal(store.getCandles(symbol, "1H").at(-1)?.close, 344, "the hour takes it");

  tick(342, day + 14.5 * 3600);
  assert.deepEqual(daily(), [[-1, 340], [0, 342]], "the first price of the session opens the day");
  tick(345, day + 15 * 3600);
  assert.deepEqual(daily(), [[-1, 340], [0, 345]]);
  tick(350, day + 21 * 3600);
  assert.deepEqual(daily(), [[-1, 340], [0, 345]], "post-market leaves the close");
  for (const timeframe of ["1D", "1H"] as const) service.unsubscribe(symbol, timeframe);
});
