import assert from "node:assert/strict";
import test from "node:test";
import { noteServerTime, onServerClockSet, serverNow } from "../../src/services/market-data/serverClock";

const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 40, `${actual - expected} ms off`);

test("live ticks set the clock a slow computer shows", () => {
  near(serverNow(), Date.now());
  let set = 0;
  const stop = onServerClockSet(() => { set += 1; });

  noteServerTime(undefined);
  noteServerTime(Number.NaN);
  noteServerTime(0);
  near(serverNow(), Date.now());

  // The API's clock is 50 s ahead; ticks take 80 to 300 ms to arrive.
  noteServerTime(Date.now() + 50_000 - 300);
  near(serverNow(), Date.now() + 49_700);
  noteServerTime(Date.now() + 50_000 - 80);
  noteServerTime(Date.now() + 50_000 - 250);
  near(serverNow(), Date.now() + 49_920);
  assert.equal(set, 1, "a correction below a second is not announced");
  stop();
});

test("the clock follows the servers within two windows", (t) => {
  let elapsed = performance.now();
  t.mock.method(performance, "now", () => elapsed);
  const start = serverNow() - elapsed;
  for (let minute = 1; minute <= 11; minute += 1) {
    elapsed += 60_000;
    noteServerTime(start + elapsed - 2_000);
  }
  near(serverNow(), start + elapsed - 2_000);
});
