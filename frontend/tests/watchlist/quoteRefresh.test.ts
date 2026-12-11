import assert from "node:assert/strict";
import test from "node:test";
import {
  quoteRefreshDelay,
  ROW_REFRESH_MS,
  showsQuoteAtOnce,
} from "../../src/components/watchlist/quoteRefresh";
import type { MarketQuote } from "../../src/types";

const quote = (last: number, change = Number.NaN, symbol = "EURAUDm"): MarketQuote => ({
  symbol,
  last,
  change,
  changePct: Number.isFinite(change) ? change * 100 : Number.NaN,
  volume: 0,
  timestamp: 1,
});

test("the first price after a reload shows at once, even right after the row mounted empty", () => {
  // Before 2026-12-11 the empty mount opened the 1 s window, so the stream
  // snapshot (~100 ms later) waited ~900 ms on every F5.
  assert.equal(quoteRefreshDelay(undefined, quote(1.6588), null, 1_000), 0);
  assert.equal(quoteRefreshDelay(undefined, quote(1.6588), 900, 1_000), 0);
});

test("the daily change filling in shows at once", () => {
  assert.equal(showsQuoteAtOnce(quote(1.6588), quote(1.6588, 0.004)), true);
  assert.equal(quoteRefreshDelay(quote(1.6588), quote(1.6589, 0.004), 1_000, 1_100), 0);
});

test("ticks of a shown price keep the TradingView once-a-second pace", () => {
  assert.equal(showsQuoteAtOnce(quote(1.6588, 0.004), quote(1.6589, 0.0041)), false);
  assert.equal(
    quoteRefreshDelay(quote(1.6588, 0.004), quote(1.6589, 0.0041), 1_000, 1_100),
    ROW_REFRESH_MS - 100,
  );
  assert.equal(quoteRefreshDelay(quote(1.6588, 0.004), quote(1.6589, 0.0041), 1_000, 2_500), 0);
  // Still no daily reference: a tick is a tick.
  assert.equal(quoteRefreshDelay(quote(1.6588), quote(1.6589), 1_000, 1_100), ROW_REFRESH_MS - 100);
});

test("a cleared quote or another symbol shows at once", () => {
  assert.equal(showsQuoteAtOnce(quote(1.6588, 0.004), undefined), true);
  assert.equal(showsQuoteAtOnce(quote(1.6588, 0.004), quote(105.2, 0.1, "AUDJPYm")), true);
});
