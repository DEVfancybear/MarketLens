import assert from "node:assert/strict";
import test from "node:test";

import { readAheadDelay } from "../../src/services/readAheadDelay";

test("only the symbol the page opens on is read ahead without a rest", () => {
  assert.equal(readAheadDelay("EURUSD", 4_000), 0);
  // Walking through a watchlist must not read every range of every row.
  assert.equal(readAheadDelay("GBPUSD", 4_000), 4_000);
  assert.equal(readAheadDelay("USDJPY", 1_200), 1_200);
  assert.equal(readAheadDelay("EURUSD", 1_200), 0);
});
