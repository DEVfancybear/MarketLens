import test from "node:test";
import assert from "node:assert/strict";
import {
  catalogResolver,
  parseWatchlistUpload,
} from "../../src/components/watchlist/watchlistUpload";

const resolve = catalogResolver(["EURUSD", "XAUUSDM", "BTCUSD", "GBPUSD"]);

test("TradingView export: sections, exchange prefixes and broker suffixes", () => {
  const result = parseWatchlistUpload(
    "###MAJORS,OANDA:EURUSD,FX:GBPUSD,\n###METALS,OANDA:XAUUSD,BITSTAMP:BTCUSD",
    resolve,
  );
  assert.deepEqual(result.items, [
    { kind: "section", title: "MAJORS" },
    { kind: "symbol", symbol: "EURUSD" },
    { kind: "symbol", symbol: "GBPUSD" },
    { kind: "section", title: "METALS" },
    { kind: "symbol", symbol: "XAUUSDM" },
    { kind: "symbol", symbol: "BTCUSD" },
  ]);
  assert.deepEqual(result.skipped, []);
});

test("unknown symbols are reported, duplicates dropped", () => {
  const result = parseWatchlistUpload("NASDAQ:AAPL,EURUSD,FX:EURUSD", resolve);
  assert.deepEqual(result.items, [{ kind: "symbol", symbol: "EURUSD" }]);
  assert.deepEqual(result.skipped, ["NASDAQ:AAPL"]);
});

test("ambiguous broker suffix does not guess", () => {
  const ambiguous = catalogResolver(["XAUUSDM", "XAUUSDC"]);
  assert.equal(ambiguous("XAUUSD"), null);
});
