import assert from "node:assert/strict";
import test from "node:test";

import {
  MT5_PENDING_FILL_POLL_DELAYS_MS,
  mt5PendingFillPollDelayMs,
} from "../../src/services/market-data/historyPolicy";

test("a pending MT5 fill is polled quickly first, then backs off to 750 ms", () => {
  // Measured on production 2026-12-04: after the pending seed the backend had
  // the full window 100-180 ms later (M1 on disk). A flat 750 ms wait cost
  // ~600 ms per interval switch; a cold M1 download takes seconds, so later
  // polls back off.
  assert.ok(mt5PendingFillPollDelayMs(1) <= 150, "first poll after the seed");
  assert.ok(
    mt5PendingFillPollDelayMs(1) + mt5PendingFillPollDelayMs(2) <= 300,
    "two fast polls cover the measured fill time",
  );
  for (let polls = 2; polls <= 8; polls++) {
    assert.ok(mt5PendingFillPollDelayMs(polls) >= mt5PendingFillPollDelayMs(polls - 1));
  }
  assert.equal(mt5PendingFillPollDelayMs(50), 750);
  assert.equal(mt5PendingFillPollDelayMs(0), MT5_PENDING_FILL_POLL_DELAYS_MS[0]);
});
