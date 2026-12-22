import assert from "node:assert/strict";
import test from "node:test";
import {
  displaySymbol,
  replaceMarketSymbols,
  twelveDataSymbol,
  twelveDataSymbolMap,
} from "../../src/services/market-data/symbols";
import { preferredStreamSymbol } from "../../src/services/market-data/symbolAliases";
import type { MarketSymbol } from "../../src/types";

function symbol(id: string, providerSymbol = id): MarketSymbol {
  return {
    id,
    name: id,
    provider: "mt5",
    assetClass: "forex",
    exchange: "MT5",
    base: id.slice(0, 3),
    quote: id.slice(3, 6),
    pricePrecision: 5,
    tickSize: 0.00001,
    providerSymbol,
    streamable: true,
  };
}

test("MT5-first compatibility helper returns the raw symbol before catalog hydration", () => {
  replaceMarketSymbols([]);

  assert.equal(twelveDataSymbol("EURUSD"), "EURUSD");
  assert.equal(twelveDataSymbol("XAUUSD"), "XAUUSD");
  assert.deepEqual(twelveDataSymbolMap(), {});
});

test("MT5-first compatibility helper uses backend catalog provider symbols", () => {
  replaceMarketSymbols([
    symbol("EURUSD", "EURUSD.raw"),
    symbol("XAUUSD", "XAUUSD.raw"),
  ]);

  assert.equal(twelveDataSymbol("EURUSD"), "EURUSD.raw");
  assert.equal(twelveDataSymbol("XAUUSD"), "XAUUSD.raw");
  assert.equal(twelveDataSymbolMap().EURUSD, "EURUSD.raw");
  assert.equal(twelveDataSymbolMap().XAUUSD, "XAUUSD.raw");

  replaceMarketSymbols([]);
});

test("displaySymbol shows the broker's exact case for case-normalized ids", () => {
  replaceMarketSymbols([
    symbol("XAUUSDM", "XAUUSDm"),
    symbol("EURUSD", "EURUSD.raw"),
  ]);

  assert.equal(displaySymbol("XAUUSDM"), "XAUUSDm");
  assert.equal(displaySymbol("xauusdm"), "XAUUSDm");
  // A different provider name (suffix/alias) is not a case variant: keep the id.
  assert.equal(displaySymbol("EURUSD"), "EURUSD");
  assert.equal(displaySymbol("UNKNOWN"), "UNKNOWN");
});

test("a new profile opens EURUSD under the broker's name, not the first live symbol", () => {
  const catalog = ["AAPLM", "EURUSDM", "GBPUSDM", "XAUUSDM"].map((id) => ({
    id,
    base: id.slice(0, 3),
    quote: id.slice(3, 6),
  }));
  assert.equal(preferredStreamSymbol(["AAPLM", "XAUUSDM", "EURUSDM"], catalog), "EURUSDM");
  assert.equal(preferredStreamSymbol(["AAPLM", "XAUUSDM", "GBPUSDM"], catalog), "GBPUSDM");
  assert.equal(preferredStreamSymbol(["AAPLM"], catalog), "AAPLM");
  assert.equal(preferredStreamSymbol([], catalog), undefined);
});
