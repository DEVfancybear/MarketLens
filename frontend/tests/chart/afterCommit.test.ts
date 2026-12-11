import assert from "node:assert/strict";
import { test } from "node:test";

import { cancelAfterCommit, scheduleAfterCommit } from "../../src/components/chart/afterCommit";

// The market-change reset must run after every layout effect of the commit
// (indicator series reconciled) but before the next paint: a microtask, not a
// requestAnimationFrame, which let lightweight-charts paint one stale frame.
test("after-commit work runs after the current synchronous work, before any timer", async () => {
  const order: string[] = [];
  const timer = new Promise<void>((resolve) => setTimeout(() => {
    order.push("timer");
    resolve();
  }, 0));
  scheduleAfterCommit(() => order.push("after-commit"));
  order.push("sync layout effects");
  await timer;
  assert.deepEqual(order, ["sync layout effects", "after-commit", "timer"]);
});

test("a cancelled after-commit task never runs; others still do", async () => {
  const ran: number[] = [];
  const first = scheduleAfterCommit(() => ran.push(1));
  scheduleAfterCommit(() => ran.push(2));
  cancelAfterCommit(first);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(ran, [2]);
});
