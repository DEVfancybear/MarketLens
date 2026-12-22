import assert from "node:assert/strict";
import { test } from "node:test";

import {
  STARTER_WATCHLIST_SYMBOLS,
  starterWatchlistSymbols,
} from "../../src/store/watchlistDefaults";

const empty = { symbols: [], sections: [] };

// User 2026-12-22: "watchlist rỗng thì bạn hiển thị các mã như ảnh 2".
test("an empty list starts with the starter symbols in the user's order", () => {
  assert.deepEqual(starterWatchlistSymbols(empty, new Set()), [
    "NZDUSDM", "EURAUDM", "CHFJPYM", "XAUUSDM", "USDCADM",
    "USDJPYM", "EURUSDM", "AUDUSDM", "AUDJPYM", "BINANCE:BTCUSDT.P",
  ]);
  assert.equal(STARTER_WATCHLIST_SYMBOLS.length, 10);
});

test("symbols the loaded catalog does not offer are left out", () => {
  const catalog = new Set(["EURUSDM", "XAUUSDM"]);
  assert.deepEqual(starterWatchlistSymbols(empty, catalog), ["XAUUSDM", "EURUSDM"]);
  assert.equal(starterWatchlistSymbols(empty, new Set(["GBPUSD"])), null);
});

test("a list that has symbols or sections is never refilled", () => {
  assert.equal(starterWatchlistSymbols({ symbols: ["EURUSDM"], sections: [] }, new Set()), null);
  assert.equal(starterWatchlistSymbols({ symbols: [], sections: [{ id: "s" }] }, new Set()), null);
});
