import assert from "node:assert/strict";
import { test } from "node:test";

import { DrawingLoadGuard } from "../../src/components/chart/drawing/persistence/DrawingLoadGuard";

test("only a newer load of the same symbol, or a reset, invalidates a response", () => {
  const guard = new DrawingLoadGuard();
  const first = guard.begin("EURUSD");
  const second = guard.begin("EURUSD");
  const other = guard.begin("BTCUSDT");
  assert.equal(guard.isCurrent(first), false);
  assert.equal(guard.isCurrent(second), true);
  assert.equal(guard.isCurrent(other), true);
  guard.cancel();
  assert.equal(guard.isCurrent(second), false);
  assert.equal(guard.isCurrent(other), false);
});
