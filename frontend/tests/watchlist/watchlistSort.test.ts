import assert from "node:assert/strict";
import test from "node:test";
import {
  sortByQuoteSortOrder,
  sortWatchlistSymbols,
  watchlistQuoteSortOrder,
} from "../../src/store/watchlistSort";
import type { MarketQuote } from "../../src/types";

const entries = ["AAA", "BBB", "CCC"].map((ticker, index) => ({ ticker, index }));
const quotes: Record<string, MarketQuote> = {
  AAA: { symbol: "AAA", last: 2, change: 1, changePct: 5, volume: 20, timestamp: 1 },
  CCC: { symbol: "CCC", last: 1, change: -1, changePct: -5, volume: 10, timestamp: 1 },
};

test("manual sorting preserves the persisted backend order", () => {
  const customEntries = [entries[2], entries[0], entries[1]];
  assert.deepEqual(
    sortWatchlistSymbols(customEntries, "manual", "desc", quotes).map(
      (entry) => entry.ticker,
    ),
    ["CCC", "AAA", "BBB"],
  );
});

test("shared watchlist sorting keeps missing quotes last in both directions", () => {
  assert.deepEqual(
    sortWatchlistSymbols(entries, "price", "asc", quotes).map((entry) => entry.ticker),
    ["CCC", "AAA", "BBB"],
  );
  assert.deepEqual(
    sortWatchlistSymbols(entries, "price", "desc", quotes).map((entry) => entry.ticker),
    ["AAA", "CCC", "BBB"],
  );
});

test("shared watchlist sorting preserves source order for equal values", () => {
  const equalQuotes = {
    ...quotes,
    BBB: { symbol: "BBB", last: 2, change: 1, changePct: 5, volume: 20, timestamp: 1 },
  };
  assert.deepEqual(
    sortWatchlistSymbols(entries, "change", "desc", equalQuotes).map((entry) => entry.ticker),
    ["AAA", "BBB", "CCC"],
  );
});

test("a section sorted by the live list order matches sorting it alone", () => {
  const tickers = ["AAA", "BBB", "CCC", "DDD", "EEE", "FFF"];
  const live: Record<string, MarketQuote> = {
    AAA: { symbol: "AAA", last: 5, change: 1, changePct: 1, volume: 1, timestamp: 1 },
    BBB: { symbol: "BBB", last: 3, change: 1, changePct: 1, volume: 1, timestamp: 1 },
    DDD: { symbol: "DDD", last: 3, change: 1, changePct: 1, volume: 1, timestamp: 1 },
    EEE: { symbol: "EEE", last: 9, change: 1, changePct: 1, volume: 1, timestamp: 1 },
  };
  const all = tickers.map((ticker, index) => ({ ticker, index }));
  for (const dir of ["asc", "desc"] as const) {
    const order = watchlistQuoteSortOrder(tickers, "price", dir, live);
    for (const part of [all, all.slice(1, 4), [all[5], all[2], all[0]]]) {
      assert.deepEqual(
        sortByQuoteSortOrder(part, order).map((entry) => entry.ticker),
        sortWatchlistSymbols(part, "price", dir, live).map((entry) => entry.ticker),
        dir,
      );
    }
  }
});

test("the live order key changes only when the order does", () => {
  const tickers = ["AAA", "BBB"];
  const at = (a: number, b: number) => watchlistQuoteSortOrder(tickers, "price", "desc", {
    AAA: { symbol: "AAA", last: a, change: 0, changePct: 0, volume: 0, timestamp: 1 },
    BBB: { symbol: "BBB", last: b, change: 0, changePct: 0, volume: 0, timestamp: 1 },
  });
  assert.equal(at(2, 1), at(3, 1));
  assert.notEqual(at(2, 1), at(1, 2));
  assert.equal(watchlistQuoteSortOrder(tickers, "symbol", "asc", {}), "");
});
