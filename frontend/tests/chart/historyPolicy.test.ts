import assert from "node:assert/strict";
import { test } from "node:test";

import {
  HISTORY_SELECTION_DEBOUNCE_MS,
  historyPageBars,
  initialHistoryBars,
  latestBarsInitialDelayMs,
  latestBarsRefreshMs,
  latestRefreshBars,
  tailContinuitySeconds,
  olderHistoryPageBars,
  rangePageBars,
} from "../../src/services/market-data/historyPolicy";
import { SUPPORTED_TIMEFRAMES } from "../../src/types/marketData";

test("cached and rapid interval picks defer only same-symbol revalidation", () => {
  const first = { symbol: "EURUSDm", timeframe: "5m", at: 1000 } as const;
  const next = { ...first, timeframe: "1m", at: 1070 } as const;
  assert.equal(latestBarsInitialDelayMs(null, first), 0);
  const delay = latestBarsInitialDelayMs(first, next);
  assert.ok(delay > 70 && delay < 200);
  assert.equal(latestBarsInitialDelayMs(next, { ...first, at: next.at + delay }), 0);
  assert.equal(latestBarsInitialDelayMs(next, { ...first, at: next.at + delay }, true), HISTORY_SELECTION_DEBOUNCE_MS);
  assert.equal(latestBarsInitialDelayMs(null, first, true), 0);
  assert.equal(latestBarsInitialDelayMs(first, { ...next, symbol: "AUDJPYm" }, true), 0);
  assert.equal(latestBarsInitialDelayMs(first, { ...next, symbol: "AUDJPYm" }), 0);
  assert.equal(latestBarsInitialDelayMs(first, { ...next, timeframe: "5m" }), 0);
});

test("prepare missing range history in one bounded backwards read", () => {
  assert.equal(rangePageBars("1H", 1500 * 3600, 0, 4400), 1500);
  assert.equal(rangePageBars("1M", 100, null, 4940), 360);
  assert.equal(rangePageBars("1m", 100, 200, 4100), 0);
  assert.equal(rangePageBars("1W", 100, 90, 12), 12);
});

test("every supported timeframe has a bounded progressive history policy", () => {
  assert.equal(HISTORY_SELECTION_DEBOUNCE_MS > 0, true);
  assert.equal(HISTORY_SELECTION_DEBOUNCE_MS < 200, true);
  for (const timeframe of SUPPORTED_TIMEFRAMES) {
    assert.equal(initialHistoryBars(timeframe) > 0, true);
    assert.equal(initialHistoryBars(timeframe) <= 1_000, true);
    assert.equal(historyPageBars(timeframe) > 0, true);
    assert.equal(historyPageBars(timeframe) <= 1_000, true);
    assert.equal(latestBarsRefreshMs(timeframe) >= 3_000, true);
    assert.equal(tailContinuitySeconds(timeframe) > 0, true);
  }
});

test("slow timeframes use small first paint windows and slower refreshes", () => {
  assert.equal(initialHistoryBars("4H"), 400);
  assert.equal(initialHistoryBars("1D"), 300);
  assert.equal(initialHistoryBars("1W"), 100);
  assert.equal(initialHistoryBars("1M"), 60);
  assert.equal(latestBarsRefreshMs("4H"), 30_000);
  assert.equal(latestBarsRefreshMs("1D"), 60_000);
  assert.equal(latestBarsRefreshMs("1W"), 300_000);
});

test("monthly MT5 tail continuity allows every calendar month length", () => {
  assert.equal(tailContinuitySeconds("15m"), 15 * 60);
  assert.equal(tailContinuitySeconds("1M"), 32 * 86400);
});

test("stale MT5 first paints escalate to the same full window for every timeframe", () => {
  for (const timeframe of SUPPORTED_TIMEFRAMES) {
    const expectedTail = timeframe === "1D" || timeframe === "1W" || timeframe === "1M"
      ? 5
      : timeframe === "1H" || timeframe === "2H" || timeframe === "4H"
        ? 10
        : 20;
    assert.equal(latestRefreshBars(timeframe), expectedTail);
    assert.equal(latestRefreshBars(timeframe, true), initialHistoryBars(timeframe));
  }
});


test("older history pages never ask for bars the bounded series would drop", () => {
  // Measured on production 2026-12-09 (BTCUSDm 15m): at 4900 of 5000 bars a
  // 1000-bar page kept 100 bars, then a second 1000-bar page kept none.
  assert.equal(olderHistoryPageBars("15m", 900, 5_000), 1_000);
  assert.equal(olderHistoryPageBars("15m", 4_900, 5_000), 100);
  assert.equal(olderHistoryPageBars("15m", 5_000, 5_000), 0);
  assert.equal(olderHistoryPageBars("1H", 5_200, 5_000), 0);
  assert.equal(olderHistoryPageBars("1D", 100, 5_000), historyPageBars("1D"));
});
