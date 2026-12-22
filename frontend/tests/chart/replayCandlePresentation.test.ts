import assert from "node:assert/strict";
import test from "node:test";
import type { ReplayBar } from "../../src/services/api/resources/replayApi";
import {
  createReplayCandleProjector,
  interpolateReplayCandle,
  replayAnimates,
  replayAppendedCandles,
  nextReplayBatchInterval,
  replayBurstClock,
  replayBurstMs,
  replayBurstStepWeights,
  replayFollowPosition,
  replayFollowStart,
  replayIndicatorCutoff,
  replayCandleAnimationDuration,
  replayCandleAnimationStart,
  replayPendingCandles,
  replayCandleSeries,
  snapReplayEdge,
  shouldFinishReplayCandleAnimation,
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

test("Replay has no series (chart keeps the live frame) until its first bars arrive", () => {
  const project = createReplayCandleProjector();
  assert.equal(replayCandleSeries(undefined, project), null);
  assert.equal(replayCandleSeries([], project), null);
  const bars = [bar()];
  const series = replayCandleSeries(bars, project);
  assert.equal(series?.length, 1);
  // Same bars => same candle objects, so the chart takes the O(1) update path.
  assert.equal(replayCandleSeries(bars, project)?.[0], series?.[0]);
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

test("replay candle body moves linearly with the burst clock, not ahead of the scroll", () => {
  const target = createReplayCandleProjector()(bar({ open: 100, close: 110, high: 111, low: 99 }));
  const start = replayCandleAnimationStart(null, target);
  // Half a bar in, half of the move is done (an ease-out had 75 % here).
  assert.ok(Math.abs(interpolateReplayCandle(start, target, 0.5).close - (start.close + (target.close - start.close) * 0.5)) < 1e-9);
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

test("a 10x tick on a 5m chart spreads its two bars over the whole second", () => {
  // 10 one-minute rows per tick = 2 five-minute bars: each gets ~480 ms, not
  // the 96 ms a 1m chart needs (that rushed both bars and then stood still).
  assert.equal(replayCandleAnimationDuration(2), 480);
  assert.equal(replayCandleAnimationDuration(10), 96);
  assert.equal(replayCandleAnimationDuration(1), 960);
  assert.equal(replayCandleAnimationDuration(500), 60);
});

test("pausing finishes only the animation for the same Replay session and candle batch", () => {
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

  assert.equal(shouldFinishReplayCandleAnimation(base), true);
  assert.equal(
    shouldFinishReplayCandleAnimation({
      ...base,
      activeSessionId: "replay-b",
    }),
    false,
  );
  assert.equal(
    shouldFinishReplayCandleAnimation({
      ...base,
      renderedCandles: [...candles],
    }),
    false,
  );
});

test("the last batch keeps animating when Replay completes, but not on a pause", () => {
  const animates = (status: string, animationWasRunning: boolean) => replayAnimates({
    playing: status === "playing",
    completed: status === "completed",
    animationWasRunning,
  });
  assert.equal(animates("playing", false), true);
  assert.equal(animates("completed", true), true);
  // Next onto the last bar: nothing was moving, so the bar is simply shown.
  assert.equal(animates("completed", false), false);
  assert.equal(animates("paused", true), false);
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

test("a Replay burst runs on one clock, so ten steps end on time", () => {
  // 96 ms steps: frame rounding must not stretch the burst past the 1 s tick.
  assert.deepEqual(replayBurstClock(0, 96, 10), { index: 0, progress: 0, done: false });
  const mid = replayBurstClock(500, 96, 10);
  assert.equal(mid.index, 5);
  assert.ok(Math.abs(mid.progress - (500 / 96 - 5)) < 1e-9);
  assert.equal(replayBurstClock(960, 96, 10).done, true);
  assert.deepEqual(replayBurstClock(5000, 96, 10), { index: 9, progress: 1, done: true });
  assert.equal(replayBurstClock(0, 96, 0).done, true);
  // A pause draws the burst at its end, whatever the length of its steps.
  assert.deepEqual(replayBurstClock(Number.POSITIVE_INFINITY, 96, 10), { index: 9, progress: 1, done: true });
  assert.deepEqual(replayBurstClock(Number.POSITIVE_INFINITY, 96, 2, [0.4, 1]), { index: 1, progress: 1, done: true });
});

test("a Replay burst outlasts the batch gap, so the next batch lands while it still moves", () => {
  // 1 s tick at >= 1x: ending at 960 ms left the chart still until the next batch.
  assert.equal(replayBurstMs(null), 1100);
  assert.equal(replayBurstMs(1000), 1100);
  assert.equal(replayBurstMs(700), 960);
  assert.equal(replayBurstMs(4000), 1200);
  assert.equal(replayCandleAnimationDuration(10, replayBurstMs(1000)), 110);
  assert.equal(replayCandleAnimationDuration(1), 960);
});

test("the Replay batch gap is smoothed and ignores pauses and seeks", () => {
  assert.equal(nextReplayBatchInterval(null, 1000), 1000);
  assert.equal(nextReplayBatchInterval(1000, 1100), 1030);
  assert.equal(nextReplayBatchInterval(1000, 50), 1000);
  assert.equal(nextReplayBatchInterval(1000, 9000), 1000);
  assert.equal(nextReplayBatchInterval(null, Number.NaN), null);
});

test("a followed Replay step lasts the distance its edge travels", () => {
  const weights = replayBurstStepWeights([
    { edgeFrom: 9.6, edgeTo: 10 },
    { edgeFrom: 10, edgeTo: 11 },
    { edgeFrom: 11, edgeTo: 12 },
  ]);
  assert.ok(Math.abs(weights[0]! - 0.4) < 1e-9);
  assert.deepEqual(weights.slice(1), [1, 1]);
  assert.deepEqual(replayBurstStepWeights([{ edgeFrom: 10, edgeTo: 10 }]), [0.15]);
  // 0.4 + 1 + 1 bars at 100 ms per bar: the short step ends at 40 ms.
  const early = replayBurstClock(20, 100, 3, weights);
  assert.equal(early.index, 0);
  assert.ok(Math.abs(early.progress - 0.5) < 1e-9);
  const next = replayBurstClock(90, 100, 3, weights);
  assert.equal(next.index, 1);
  assert.ok(Math.abs(next.progress - 0.5) < 1e-9);
  assert.deepEqual(replayBurstClock(250, 100, 3, weights), { index: 2, progress: 1, done: true });
});

test("Replay scrolls one bar per bar on the burst clock, with no lag to snap", () => {
  // A new bar starts one bar left of rest and reaches rest when its step ends,
  // so the next append (which Lightweight Charts would shift by one bar) starts
  // exactly where the view is.
  assert.equal(replayFollowPosition(9, 10, 0), 9);
  assert.equal(replayFollowPosition(9, 10, 0.25), 9.25);
  assert.equal(replayFollowPosition(9, 10, 1), 10);
  assert.equal(replayFollowPosition(9, 10, 3), 10);
  // Finishing a half-drawn bar continues from the screen, never more than a bar.
  assert.equal(replayFollowStart(9.4, 10), 9.4);
  assert.equal(replayFollowStart(4, 10), 9);
  assert.equal(replayFollowStart(12, 10), 10);
  assert.equal(replayFollowStart(Number.NaN, 10), 10);
});

test("a followed Replay edge moves every bar by the same whole pixels", () => {
  // Bar x as Lightweight Charts paints it: rounded per bar, in device pixels.
  const painted = (edge: number, span: number, width: number, ratio: number) => {
    const spacing = width / (span + 1);
    const canvasRatio = Math.round(width * ratio) / width;
    return Array.from({ length: 100 }, (_, bar) =>
      Math.round((width - (edge - (4_900 + bar) + 0.5) * spacing - 1) * canvasRatio));
  };
  const uneven = (width: number, span: number, ratio: number, snap: boolean) => {
    let frames = 0;
    let previous: number[] | null = null;
    for (let frame = 0; frame <= 130; frame += 1) {
      const edge = 5_000 + frame / 66;
      const xs = painted(snap ? snapReplayEdge(edge, span, Math.round(width * ratio)) : edge, span, width, ratio);
      const last = previous;
      if (last && new Set(xs.map((x, index) => x - last[index]!)).size > 1) frames += 1;
      previous = xs;
    }
    return frames;
  };
  assert.ok(uneven(958, 120, 1, false) > 100);
  for (const [width, span] of [[958, 120], [1_175, 160], [700, 99], [750, 99], [391, 60]] as const) {
    for (const ratio of [1, 1.25, 1.5, 2, 3]) {
      assert.equal(uneven(width, span, ratio, true), 0, `${width}px / ${span} bars at ${ratio}x`);
    }
  }
  // Never more than a pixel away from the smooth edge, and safe without a size.
  assert.ok(Math.abs(snapReplayEdge(5_000.4, 120, 958) - 5_000.4) < 121 / 958);
  assert.equal(snapReplayEdge(5_000.4, 120, 0), 5_000.4);
});

test("indicators stop at the newest candle a Replay burst has drawn", () => {
  assert.equal(replayIndicatorCutoff(1_000, null), 1_000);
  assert.equal(replayIndicatorCutoff(1_000, 400), 400);
  assert.equal(replayIndicatorCutoff(1_000, 2_000), 1_000);
  assert.equal(replayIndicatorCutoff(undefined, 400), 400);
  assert.equal(replayIndicatorCutoff(undefined, null), undefined);
});
