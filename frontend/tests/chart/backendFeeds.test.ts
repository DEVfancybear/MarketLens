import assert from "node:assert/strict";
import test from "node:test";
import {
  appSymbolId,
  backendFeedOfSymbol,
  feedSymbol,
  isBackendFeed,
  isBrokerFeed,
} from "../../src/services/market-data/backendFeeds";
import {
  displaySymbol,
  marketSymbolFromBinance,
  marketSymbolFromFeed,
  marketSymbolFromMt5,
  replaceMarketSymbols,
  resolveMarketSymbolId,
} from "../../src/services/market-data/symbols";
import { tickBarUpdate } from "../../src/services/market-data/formingBar";
import { contractTagOf } from "../../src/services/exchange";
import {
  resolveCatalogMarketSymbolId,
  symbolsShareBrokerIdentity,
} from "../../src/services/market-data/symbolAliases";
import { resolveObservedSymbol } from "../../src/services/alertSymbols";

test("Binance ids carry the exchange prefix; MT5 ids are broker names", () => {
  assert.equal(appSymbolId("binance", "btcusdt"), "BINANCE:BTCUSDT");
  assert.equal(appSymbolId("binance", "BINANCE:ETHUSDT"), "BINANCE:ETHUSDT");
  assert.equal(appSymbolId("mt5", "XAUUSDm"), "XAUUSDM");
  assert.equal(backendFeedOfSymbol("binance:btcusdt"), "binance");
  assert.equal(backendFeedOfSymbol("BTCUSDT"), "mt5");
  assert.equal(feedSymbol("BINANCE:BTCUSDT"), "BTCUSDT");
  assert.equal(feedSymbol("EURUSDm"), "EURUSDm");
  assert.equal(isBackendFeed("binance"), true);
  assert.equal(isBackendFeed("twelvedata"), false);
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

test("Binance perpetual ids carry the .P suffix and route to the futures feed", () => {
  assert.equal(appSymbolId("binance-futures", "btcusdt"), "BINANCE:BTCUSDT.P");
  assert.equal(appSymbolId("binance-futures", "BINANCE:BTCUSDT.P"), "BINANCE:BTCUSDT.P");
  assert.equal(appSymbolId("binance-futures", "BINANCE:BTCUSDT"), "BINANCE:BTCUSDT.P");
  assert.equal(appSymbolId("binance", "BTCUSDT"), "BINANCE:BTCUSDT");
  assert.equal(backendFeedOfSymbol("binance:btcusdt.p"), "binance-futures");
  assert.equal(backendFeedOfSymbol("BINANCE:BTCUSDT"), "binance");
  assert.equal(feedSymbol("BINANCE:BTCUSDT.P"), "BTCUSDT");
  assert.equal(isBackendFeed("binance-futures"), true);

  const perp = marketSymbolFromBinance(
    {
      name: "BTCUSDT",
      path: "Crypto\\Binance Futures\\USDT",
      description: "BTC / USDT Perpetual Contract",
      visible: true,
      digits: 1,
      point: 0.1,
      spread: 0,
      trade_mode: 4,
      currency_base: "BTC",
      currency_profit: "USDT",
    },
    true,
    "binance-futures",
  );
  assert.equal(perp.id, "BINANCE:BTCUSDT.P");
  assert.equal(perp.provider, "binance-futures");
  assert.equal(perp.exchange, "BINANCE");
  assert.equal(perp.providerSymbol, "BTCUSDT");
  assert.equal(contractTagOf(perp), "Perpetual");
  replaceMarketSymbols([perp]);
  assert.equal(displaySymbol("BINANCE:BTCUSDT.P"), "BTCUSDT.P");
  replaceMarketSymbols([]);
});

test("a Binance spot pair and its perpetual are different symbols, never broker variants", () => {
  // `.P` looks like a broker suffix (`EURUSD.r`) but names another market
  // with another price: quotes, alert ticks and saved charts must not cross.
  assert.equal(symbolsShareBrokerIdentity("BINANCE:BTCUSDT.P", "BINANCE:BTCUSDT"), false);
  assert.equal(symbolsShareBrokerIdentity("BINANCE:BTCUSDT", "BINANCE:BTCUSDT.P"), false);
  assert.equal(resolveObservedSymbol("BINANCE:BTCUSDT.P", ["BINANCE:BTCUSDT", "EURUSDM"]), undefined);
  assert.equal(
    resolveCatalogMarketSymbolId("BINANCE:BTCUSDT.P", [
      { id: "BINANCE:BTCUSDT", base: "BTC", quote: "USDT" },
      { id: "EURUSDM", base: "EUR", quote: "USD" },
    ]),
    undefined,
  );
  assert.equal(
    resolveCatalogMarketSymbolId("BINANCE:BTCUSDT", [{ id: "BINANCE:BTCUSDT.P", base: "BTC", quote: "USDT" }]),
    undefined,
  );
  // MT5 broker variants still resolve.
  assert.equal(symbolsShareBrokerIdentity("EURUSD", "EURUSD.r"), true);
  assert.equal(
    resolveCatalogMarketSymbolId("EURUSD", [{ id: "EURUSDM", base: "EUR", quote: "USD" }]),
    "EURUSDM",
  );
});

test("OANDA ids carry the OANDA: prefix and map like a broker catalog", () => {
  assert.equal(appSymbolId("oanda", "eurusd"), "OANDA:EURUSD");
  assert.equal(appSymbolId("oanda", "OANDA:XAUUSD"), "OANDA:XAUUSD");
  assert.equal(backendFeedOfSymbol("oanda:us30usd"), "oanda");
  assert.equal(backendFeedOfSymbol("FXCM:EURUSD"), "fxcm");
  assert.equal(feedSymbol("OANDA:US30USD"), "US30USD");
  assert.equal(isBackendFeed("oanda"), true);
  assert.equal(isBrokerFeed("oanda"), true);

  // Catalog entries as the OANDA sidecar builds them (bridge/oanda_stream).
  const catalog = (name: string, path: string, base: string, quote: string, digits: number) =>
    marketSymbolFromFeed("oanda", {
      name,
      path,
      description: path.split("\\").pop(),
      visible: true,
      digits,
      point: 10 ** -digits,
      spread: 0,
      trade_mode: 4,
      currency_base: base,
      currency_profit: quote,
    });
  const eurusd = catalog("EURUSD", "OANDA\\Forex\\EUR/USD", "EUR", "USD", 5);
  assert.deepEqual(
    [eurusd.id, eurusd.provider, eurusd.exchange, eurusd.assetClass, eurusd.providerSymbol],
    ["OANDA:EURUSD", "oanda", "OANDA", "forex", "EURUSD"],
  );
  assert.equal(catalog("XAUUSD", "OANDA\\Metals\\Gold", "XAU", "USD", 3).assetClass, "metal");
  assert.equal(catalog("US30USD", "OANDA\\Indices\\US Wall St 30", "USD", "USD", 1).assetClass, "index");
  assert.equal(catalog("BCOUSD", "OANDA\\Commodities\\Brent Crude Oil", "USD", "USD", 3).assetClass, "commodity");
});

test("FXCM ids carry the FXCM: prefix and map like a broker catalog", () => {
  assert.equal(appSymbolId("fxcm", "eurusd"), "FXCM:EURUSD");
  assert.equal(appSymbolId("fxcm", "FXCM:EURUSD"), "FXCM:EURUSD");
  assert.equal(backendFeedOfSymbol("fxcm:eurusd"), "fxcm");
  assert.equal(backendFeedOfSymbol("EURUSD"), "mt5");
  assert.equal(backendFeedOfSymbol("BINANCE:BTCUSDT.P"), "binance-futures");
  assert.equal(feedSymbol("FXCM:XAUUSD"), "XAUUSD");
  assert.equal(isBackendFeed("fxcm"), true);

  const catalog = (name: string, path: string, base: string, quote: string, digits: number) =>
    marketSymbolFromFeed("fxcm", {
      name,
      path,
      description: path.split("\\").pop(),
      visible: true,
      digits,
      point: 10 ** -digits,
      spread: 0,
      trade_mode: 4,
      currency_base: base,
      currency_profit: quote,
    });
  const eurusd = catalog("EURUSD", "FXCM\\Forex\\EUR/USD", "EUR", "USD", 5);
  assert.deepEqual(
    [eurusd.id, eurusd.provider, eurusd.exchange, eurusd.assetClass, eurusd.providerSymbol, eurusd.tickSize],
    ["FXCM:EURUSD", "fxcm", "FXCM", "forex", "EURUSD", 0.00001],
  );
  assert.equal(catalog("XAUUSD", "FXCM\\Metals\\XAU/USD", "XAU", "USD", 2).assetClass, "metal");
  assert.equal(catalog("US30", "FXCM\\Indices\\US30", "USD", "USD", 2).assetClass, "index");
  assert.equal(catalog("USOIL", "FXCM\\Commodities\\USOil", "USD", "USD", 3).assetClass, "commodity");
  // The full FXCM offer list (FXCM_SUBSCRIBE_ALL) adds share CFDs and bonds.
  assert.equal(catalog("GOOG.US", "FXCM\\Shares\\GOOG.us", "USD", "USD", 2).assetClass, "stock");
  assert.equal(catalog("BUND", "FXCM\\Treasury\\Bund", "EUR", "EUR", 2).assetClass, "commodity");
  assert.equal(catalog("CADJPY", "FXCM\\Forex\\CAD/JPY", "CAD", "JPY", 3).assetClass, "forex");

  // An FXCM id is exact: it never resolves to an MT5 broker variant, and an
  // MT5 EURUSD never resolves to FXCM.
  const mt5 = marketSymbolFromMt5({ name: "EURUSDm", visible: true, digits: 5, point: 0.00001, spread: 0, trade_mode: 4 });
  replaceMarketSymbols([eurusd, mt5]);
  assert.equal(displaySymbol("FXCM:EURUSD"), "EURUSD");
  assert.equal(resolveMarketSymbolId("FXCM:EURUSD"), "FXCM:EURUSD");
  assert.equal(resolveMarketSymbolId("EURUSD"), "EURUSDM");
  assert.equal(symbolsShareBrokerIdentity("FXCM:EURUSD", "EURUSDM"), false);
  replaceMarketSymbols([]);
});

test("a saved name follows the catalog that is loaded now", () => {
  const row = (name: string, base: string, quote: string) => marketSymbolFromMt5({
    name, visible: true, digits: 5, point: 0.00001, spread: 0, trade_mode: 4,
    path: "Forex\\" + name, description: name, currency_base: base, currency_profit: quote,
  });
  replaceMarketSymbols([row("EURUSDm", "EUR", "USD")]);
  assert.equal(resolveMarketSymbolId("EURUSD"), "EURUSDM");
  assert.equal(resolveMarketSymbolId("EURUSD"), "EURUSDM");
  // Another account: the registry array is reused, its answers must not be.
  replaceMarketSymbols([row("EURUSD.r", "EUR", "USD")]);
  assert.equal(resolveMarketSymbolId("EURUSD"), "EURUSD.R");
  replaceMarketSymbols([]);
  assert.equal(resolveMarketSymbolId("EURUSD"), "EURUSD");
});
