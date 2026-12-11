import assert from "node:assert/strict";
import test from "node:test";
import {
  appSymbolId,
  backendFeedOfSymbol,
  feedSymbol,
  isBackendFeed,
} from "../../src/services/market-data/backendFeeds";
import {
  displaySymbol,
  marketSymbolFromBinance,
  marketSymbolFromMt5,
  replaceMarketSymbols,
  resolveMarketSymbolId,
} from "../../src/services/market-data/symbols";
import { tickBarUpdate } from "../../src/services/market-data/formingBar";
import { contractTagOf } from "../../src/services/exchange";

test("Binance ids carry the exchange prefix; MT5 ids are broker names", () => {
  assert.equal(appSymbolId("binance", "btcusdt"), "BINANCE:BTCUSDT");
  assert.equal(appSymbolId("binance", "BINANCE:ETHUSDT"), "BINANCE:ETHUSDT");
  assert.equal(appSymbolId("mt5", "XAUUSDm"), "XAUUSDM");
  assert.equal(backendFeedOfSymbol("binance:btcusdt"), "binance");
  assert.equal(backendFeedOfSymbol("BTCUSDT"), "mt5");
  assert.equal(feedSymbol("BINANCE:BTCUSDT"), "BTCUSDT");
  assert.equal(feedSymbol("EURUSDm"), "EURUSDm");
  assert.equal(isBackendFeed("binance"), true);
  assert.equal(isBackendFeed("oanda"), false);
});

test("a Binance catalog pair becomes a crypto symbol shown as its bare ticker", () => {
  const symbol = marketSymbolFromBinance({
    name: "BTCUSDT",
    path: "Crypto\\Binance\\USDT",
    description: "BTC / USDT",
    visible: true,
    digits: 2,
    point: 0.01,
    spread: 0,
    trade_mode: 4,
    currency_base: "BTC",
    currency_profit: "USDT",
  });
  assert.deepEqual(
    [symbol.id, symbol.provider, symbol.exchange, symbol.assetClass, symbol.providerSymbol],
    ["BINANCE:BTCUSDT", "binance", "BINANCE", "crypto", "BTCUSDT"],
  );
  assert.deepEqual([symbol.base, symbol.quote, symbol.pricePrecision, symbol.tickSize], ["BTC", "USDT", 2, 0.01]);

  const mt5 = marketSymbolFromMt5({
    name: "BTCUSDm",
    visible: true,
    digits: 2,
    point: 0.01,
    spread: 0,
    trade_mode: 4,
    currency_base: "BTC",
    currency_profit: "USD",
  });
  replaceMarketSymbols([symbol, mt5]);
  assert.equal(displaySymbol("BINANCE:BTCUSDT"), "BTCUSDT");
  assert.equal(displaySymbol("BTCUSDM"), "BTCUSDm");
  // A Binance id is exact: it never resolves to an MT5 alias.
  assert.equal(resolveMarketSymbolId("BINANCE:ETHUSDT"), "BINANCE:ETHUSDT");
  // A legacy MT5 alias still resolves to the broker symbol, not to Binance.
  assert.equal(resolveMarketSymbolId("BTCUSDT"), "BTCUSDM");
});

test("a Binance tick adds its traded quantity; an MT5 tick counts one", () => {
  const last = { time: 600, open: 10, high: 11, low: 9, close: 10, volume: 2, closed: true };
  assert.equal(tickBarUpdate([last], "1m", { price: 10.5, timeSec: 630, volume: 0.75 })?.volume, 2.75);
  assert.equal(tickBarUpdate([last], "1m", { price: 10.5, timeSec: 630 })?.volume, 3);
  assert.equal(tickBarUpdate([last], "1m", { price: 10.5, timeSec: 660, volume: 4 })?.volume, 4);
});

test("Binance pairs are tagged Spot; broker crypto CFDs stay Perpetual", () => {
  assert.equal(contractTagOf({ provider: "binance", assetClass: "crypto" }), "Spot");
  assert.equal(contractTagOf({ provider: "mt5", assetClass: "crypto" }), "Perpetual");
  assert.equal(contractTagOf({ provider: "mt5", assetClass: "forex" }), "Spot");
});
