import assert from "node:assert/strict";
import test from "node:test";

import { replayCanMoveForward } from "../../src/services/replay/replayForward";
import type { ReplaySessionSnapshot } from "../../src/services/api/resources/replayApi";

// USDCADm 5m (2026-12-18): a Replay created at 09:45 UTC+7 completed at its
// last bar; at 10:45 the live chart had twelve newer bars.
const LAST = "2026-12-18T02:45:00.000Z";

function session(status: ReplaySessionSnapshot["status"], endTime?: string) {
  return {
    status,
    simulatedTime: LAST,
    endTime,
    tracks: [{
      dataset: { lastAvailableTime: LAST, baseIntervalSeconds: 300 },
    }],
  } as Pick<ReplaySessionSnapshot, "status" | "simulatedTime" | "endTime" | "tracks">;
}

test("a completed Replay can move forward once the market closed a newer bar", () => {
  const last = Date.parse(LAST);
  assert.equal(replayCanMoveForward(session("completed"), last + 4 * 60_000), false, "no newer bar yet");
  // Datasets hold closed bars only: the next bar opens at +5m and is still forming.
  assert.equal(replayCanMoveForward(session("completed"), last + 9 * 60_000), false, "next bar still forming");
  assert.equal(replayCanMoveForward(session("completed"), last + 10 * 60_000), true, "next bar closed");
  assert.equal(replayCanMoveForward(session("completed"), last + 60 * 60_000), true);
});

test("an end time or a missing session stops forward moves; other states allow them", () => {
  const later = Date.parse(LAST) + 60 * 60_000;
  assert.equal(replayCanMoveForward(session("completed", LAST), later), false);
  assert.equal(replayCanMoveForward(null, later), false);
  assert.equal(replayCanMoveForward(session("paused"), Date.parse(LAST)), true);
  assert.equal(replayCanMoveForward(session("playing"), Date.parse(LAST)), true);
});
