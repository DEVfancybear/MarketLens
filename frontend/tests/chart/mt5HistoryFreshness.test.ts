import assert from "node:assert/strict";
import test from "node:test";

import {
  canPublishMt5HistoryPage,
  isAuthoritativeMt5HistorySnapshot,
  isCompleteMt5HistoryPage,
  mt5HistoryFreshnessError,
} from "../../src/services/market-data/mt5HistoryFreshness";
import { SUPPORTED_TIMEFRAMES } from "../../src/types/marketData";

test("freshness metadata is classified consistently for every timeframe", () => {
  for (const timeframe of SUPPORTED_TIMEFRAMES) {
    assert.equal(
      isAuthoritativeMt5HistorySnapshot({
        freshnessKnown: true,
        lastBarTime: 2_000,
        minimumFreshBarTime: 2_000,
      }),
      true,
      `${timeframe} fresh response`,
    );
    assert.equal(
      isAuthoritativeMt5HistorySnapshot({
        freshnessKnown: true,
        lastBarTime: 1_999,
        minimumFreshBarTime: 2_000,
      }),
      false,
      `${timeframe} stale timestamp evidence`,
    );
  }
});

test("explicit stale, pending, exhausted and errored responses are non-authoritative", () => {
  assert.equal(isAuthoritativeMt5HistorySnapshot({ stale: true }), false);
  assert.equal(isAuthoritativeMt5HistorySnapshot({ refreshPending: true }), false);
  assert.equal(isAuthoritativeMt5HistorySnapshot({ refreshExhausted: true }), false);
  assert.equal(isAuthoritativeMt5HistorySnapshot({ lastError: "bridge unavailable" }), false);
});

test("omitted legacy evidence stays compatible but explicit unknown evidence is rejected", () => {
  assert.equal(isAuthoritativeMt5HistorySnapshot({}), true);
  assert.equal(isAuthoritativeMt5HistorySnapshot({ freshnessKnown: false }), false);
});

test("a window with the current bar is published even while its fill is pending", () => {
  const seed = {
    freshnessKnown: true,
    lastBarTime: 2_000,
    minimumFreshBarTime: 1_900,
    refreshPending: true,
  };
  // A cold 1M read answers a current 24-bar seed while the backend fills 60.
  assert.equal(canPublishMt5HistoryPage(seed), true);
  assert.equal(isCompleteMt5HistoryPage(seed), false);
  assert.equal(isCompleteMt5HistoryPage({ ...seed, refreshPending: false }), true);
});

test("a window without a verified current bar is never published", () => {
  assert.equal(canPublishMt5HistoryPage({ stale: true, refreshPending: true }), false);
  assert.equal(canPublishMt5HistoryPage({ lastError: "MT5 timeout" }), false);
  assert.equal(canPublishMt5HistoryPage({ refreshExhausted: true }), false);
  assert.equal(canPublishMt5HistoryPage({ freshnessKnown: false }), false);
  assert.equal(
    canPublishMt5HistoryPage({
      freshnessKnown: true,
      lastBarTime: 1_999,
      minimumFreshBarTime: 2_000,
    }),
    false,
  );
  // A legacy backend without evidence: only its pending flag marks doubt.
  assert.equal(canPublishMt5HistoryPage({}), true);
  assert.equal(canPublishMt5HistoryPage({ refreshPending: true }), false);
});

test("freshness errors retain a useful timeframe-specific reason", () => {
  assert.match(
    mt5HistoryFreshnessError({ refreshExhausted: true }, "USDCHF", "1W"),
    /USDCHF 1W/,
  );
  assert.equal(
    mt5HistoryFreshnessError({ lastError: "MT5 timeout" }, "USDCHF", "1M"),
    "MT5 timeout",
  );
});
