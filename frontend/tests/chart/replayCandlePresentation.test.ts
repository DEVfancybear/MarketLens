import assert from "node:assert/strict";
import test from "node:test";
import type { ReplayBar } from "../../src/services/api/resources/replayApi";
import {
  createReplayCandleProjector,
  interpolateReplayCandle,
  replayAppendedCandles,
  replayCandleAnimationDuration,
  replayCandleAnimationStart,
  replayPendingCandles,
  replaySeriesOrLive,
  shouldFreezeReplayCandleAnimation,
} from "../../src/components/chart/replayCandlePresentation";

function bar(overrides: Partial<ReplayBar> = {}): ReplayBar {
  return {
    time: "2026-05-01T10:00:00Z",
    open: 100,
    high: 108,
    low: 97,
    close: 105,
    volume: 20,
    complete: true,
    ...overrides,
  };
}

test("replay projection preserves unchanged candle identities", () => {
  const project = createReplayCandleProjector();
  const first = bar();
  const projected = project(first);
  assert.equal(project(first), projected);
  assert.notEqual(project(bar()), projected);
});

test("Replay keeps the live frame visible until its first bars arrive", () => {
  const live = [{
    time: 1_700_000_000,
    open: 100,
    high: 102,
    low: 99,
    close: 101,
    volume: 10,
  }];
  const project = createReplayCandleProjector();
  assert.equal(replaySeriesOrLive(live, undefined, project), live);
  assert.equal(replaySeriesOrLive(live, [], project), live);
  assert.notEqual(replaySeriesOrLive(live, [bar()], project), live);
});

test("a newly appended replay candle grows from its open", () => {
  const target = createReplayCandleProjector()(bar());
  const start = replayCandleAnimationStart(null, target);
  assert.deepEqual(start, {
    time: target.time,
    open: 100,
    high: 100,
    low: 100,
    close: 100,
    volume: 0,
  });
  assert.deepEqual(interpolateReplayCandle(start, target, 1), target);
});

test("replay candle interpolation always keeps valid OHLC bounds", () => {
  const target = createReplayCandleProjector()(bar({ close: 95, low: 92 }));
  const start = replayCandleAnimationStart(null, target);
  const middle = interpolateReplayCandle(start, target, 0.5);
  assert.ok(middle.high >= Math.max(middle.open, middle.close));
  assert.ok(middle.low <= Math.min(middle.open, middle.close));
});

test("3x replay animation fits inside one backend clock period", () => {
  const duration = replayCandleAnimationDuration(3);
  assert.ok(duration >= 250);
  assert.ok(duration < 1000 / 3);
});

test("pausing freezes only the animation for the same Replay session and candle batch", () => {
  const candles = [createReplayCandleProjector()(bar())];
  const base = {
    replayActive: true,
    replayPlaying: false,
    animationWasRunning: true,
    activeSessionId: "replay-a",
    renderedSessionId: "replay-a",
    candles,
    renderedCandles: candles,
  };

  assert.equal(shouldFreezeReplayCandleAnimation(base), true);
  assert.equal(
    shouldFreezeReplayCandleAnimation({
      ...base,
      activeSessionId: "replay-b",
    }),
    false,
  );
  assert.equal(
    shouldFreezeReplayCandleAnimation({
      ...base,
      renderedCandles: [...candles],
    }),
    false,
  );
});

test("high-speed replay recognizes an authoritative appended batch", () => {
  const project = createReplayCandleProjector();
  const previous = [project(bar())];
  const next = [
    previous[0],
    project(bar({ time: "2026-05-01T10:15:00Z" })),
    project(bar({ time: "2026-05-01T10:30:00Z" })),
  ];
  assert.deepEqual(replayAppendedCandles(previous, next), next.slice(1));
  assert.equal(
    replayAppendedCandles(
      [project(bar({ time: "2026-05-01T09:45:00Z" }))],
      next,
    ),
    null,
  );
});

test("high-speed replay accepts a finalized forming candle before appended bars", () => {
  const project = createReplayCandleProjector();
  const stable = project(bar({ time: "2026-05-01T09:45:00Z" }));
  const forming = project(bar({ complete: false }));
  const finalized = project(bar({ close: 106, complete: true }));
  const appended = [
    project(bar({ time: "2026-05-01T10:15:00Z" })),
    project(bar({ time: "2026-05-01T10:30:00Z", complete: false })),
  ];

  assert.deepEqual(
    replayAppendedCandles([stable, forming], [stable, finalized, ...appended]),
    appended,
  );
});

test("normal-speed replay recognizes one appended candle after finalization", () => {
  const project = createReplayCandleProjector();
  const forming = project(bar({ complete: false }));
  const finalized = project(bar({ close: 106, complete: true }));
  const appended = project(bar({ time: "2026-05-01T10:15:00Z", complete: false }));

  assert.deepEqual(
    replayAppendedCandles([forming], [finalized, appended]),
    [appended],
  );
});

test("an interrupted 10x burst resumes where it stopped instead of skipping bars", () => {
  const project = createReplayCandleProjector();
  const times = Array.from({ length: 12 }, (_, index) =>
    new Date(Date.parse("2026-05-01T10:00:00Z") + index * 900_000).toISOString());
  const candles = times.map((time) => project(bar({ time })));
  // The burst drew bars 0..2 (bar 2 mid-animation), then the effect ran again
  // with the same bars (a new array, same objects): bars 3..11 still pending.
  assert.deepEqual(replayPendingCandles(candles, [...candles], 3), {
    base: 3,
    candles: candles.slice(3),
  });
  // Same array identity counts too, and a fully drawn chart has nothing left.
  assert.deepEqual(replayPendingCandles(candles, candles, 11)?.base, 11);
  assert.equal(replayPendingCandles(candles, candles, 12), null);
  assert.equal(replayPendingCandles(candles, candles, 0), null);
});

test("new Replay bars still start their burst after the previous bars", () => {
  const project = createReplayCandleProjector();
  const previous = [
    project(bar({ time: "2026-05-01T09:45:00Z" })),
    project(bar({ complete: false })),
  ];
  const appended = [project(bar({ time: "2026-05-01T10:15:00Z" }))];
  const next = [previous[0]!, project(bar({ close: 106, complete: true })), ...appended];
  // renderedCount below previous.length: the burst path catches those bars up first.
  assert.deepEqual(replayPendingCandles(previous, next, 1), { base: 2, candles: appended });
  // A different series (other symbol or reset) is not a pending burst.
  const other = [project(bar({ time: "2026-05-02T09:45:00Z" })), project(bar({ time: "2026-05-02T10:00:00Z" }))];
  assert.equal(replayPendingCandles(previous, other, 1), null);
});
