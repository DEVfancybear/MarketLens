import test from "node:test";
import assert from "node:assert/strict";
import { marketSymbolFromMt5 } from "../../src/services/market-data/symbols";

// Exness reports its 24/7 gold with base USD under a Forex path (2026-12-03).
test("a metal code prefix wins over a mislabelled broker base currency", () => {
  const symbol = marketSymbolFromMt5({
    name: "XAUUSD247m",
    currency_base: "USD",
    currency_margin: "USD",
    currency_profit: "USD",
    description: "Gold vs US Dollar 24/7",
    digits: 3,
    path: "Standard\\Forex\\XAUUSD247m",
    point: 0.001,
    spread: 0,
    trade_mode: 4,
    visible: true,
  });
  assert.equal(symbol.base, "XAU");
  assert.equal(symbol.quote, "USD");
  assert.equal(symbol.assetClass, "metal");
});

test("forex pairs keep the broker's currencies", () => {
  const symbol = marketSymbolFromMt5({
    name: "EURUSDm",
    currency_base: "EUR",
    currency_margin: "EUR",
    currency_profit: "USD",
    description: "Euro vs US Dollar",
    digits: 5,
    path: "Standard\\Forex\\EURUSDm",
    point: 0.00001,
    spread: 0,
    trade_mode: 4,
    visible: true,
  });
  assert.equal(symbol.base, "EUR");
  assert.equal(symbol.assetClass, "forex");
});
