import assert from "node:assert/strict";
import test from "node:test";

import {
  canPublishHistoryPage,
  isAuthoritativeHistorySnapshot,
  historyFreshnessError,
} from "../../src/services/market-data/historyFreshness";
import { SUPPORTED_TIMEFRAMES } from "../../src/types/marketData";

test("freshness metadata is classified consistently for every timeframe", () => {
  for (const timeframe of SUPPORTED_TIMEFRAMES) {
    assert.equal(
      isAuthoritativeHistorySnapshot({
        freshnessKnown: true,
        lastBarTime: 2_000,
        minimumFreshBarTime: 2_000,
      }),
      true,
      `${timeframe} fresh response`,
    );
    assert.equal(
      isAuthoritativeHistorySnapshot({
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
  assert.equal(isAuthoritativeHistorySnapshot({ stale: true }), false);
  assert.equal(isAuthoritativeHistorySnapshot({ refreshPending: true }), false);
  assert.equal(isAuthoritativeHistorySnapshot({ refreshExhausted: true }), false);
  assert.equal(isAuthoritativeHistorySnapshot({ lastError: "bridge unavailable" }), false);
});

test("omitted legacy evidence stays compatible but explicit unknown evidence is rejected", () => {
  assert.equal(isAuthoritativeHistorySnapshot({}), true);
  assert.equal(isAuthoritativeHistorySnapshot({ freshnessKnown: false }), false);
});

test("a current seed is not published while the backend still fills the window", () => {
  const seed = {
    freshnessKnown: true,
    lastBarTime: 2_000,
    minimumFreshBarTime: 1_900,
    refreshPending: true,
  };
  // A cold 1M read answers a current 24-bar seed while the backend fills 60;
  // painting it made the chart load in two steps and an EMA flicker.
  assert.equal(canPublishHistoryPage(seed), false);
  assert.equal(canPublishHistoryPage({ ...seed, refreshPending: false }), true);
});

test("a window without a verified current bar is never published", () => {
  assert.equal(canPublishHistoryPage({ stale: true, refreshPending: true }), false);
  assert.equal(canPublishHistoryPage({ lastError: "MT5 timeout" }), false);
  assert.equal(canPublishHistoryPage({ refreshExhausted: true }), false);
  assert.equal(canPublishHistoryPage({ freshnessKnown: false }), false);
  assert.equal(
    canPublishHistoryPage({
      freshnessKnown: true,
      lastBarTime: 1_999,
      minimumFreshBarTime: 2_000,
    }),
    false,
  );
  // A legacy backend without evidence: only its pending flag marks doubt.
  assert.equal(canPublishHistoryPage({}), true);
  assert.equal(canPublishHistoryPage({ refreshPending: true }), false);
});

test("freshness errors retain a useful timeframe-specific reason", () => {
  assert.match(
    historyFreshnessError({ refreshExhausted: true }, "USDCHF", "1W"),
    /USDCHF 1W/,
  );
  assert.equal(
    historyFreshnessError({ lastError: "MT5 timeout" }, "USDCHF", "1M"),
    "MT5 timeout",
  );
});
