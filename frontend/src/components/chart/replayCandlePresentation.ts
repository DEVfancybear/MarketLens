import type { ReplayBar } from "@/services/api/resources/replayApi";
import type { Candle } from "@/types";

export type ReplayCandleProjector = (bar: ReplayBar) => Candle;

/** Preserve candle object identity so replay can use Lightweight Charts' O(1) update path. */
export function createReplayCandleProjector(): ReplayCandleProjector {
  const cache = new WeakMap<ReplayBar, Candle>();
  return (bar) => {
    const cached = cache.get(bar);
    if (cached) return cached;
    const candle = {
      time: Math.floor(Date.parse(bar.time) / 1000),
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
      volume: bar.volume,
    };
    cache.set(bar, candle);
    return candle;
  };
}

/**
 * The Replay candles, or null until the first authoritative batch lands (the
 * chart keeps the live frame meanwhile). Depends on the bars alone: rebuilding
 * it on every live tick handed the chart a new array of the same bars several
 * times a second, and each one cancelled the running candle animation.
 */
export function replayCandleSeries(
  replayBars: ReplayBar[] | undefined,
  project: ReplayCandleProjector,
): Candle[] | null {
  if (!replayBars?.length) return null;
  return replayBars.map(project);
}

/** Burst length before a batch interval is known: the backend ticks once a second at >= 1x. */
export const REPLAY_BURST_MS = 960;

/**
 * Length of one Replay burst from the measured gap between backend batches.
 * A burst a little longer than the gap is still running when the next batch
 * lands, and that batch continues it from the screen. Ending at 96% of the
 * tick left the chart still for 40 ms plus the network jitter (4-8 frames)
 * once per batch: the slight stutter of a 10x Replay (2026-12-16).
 */
export function replayBurstMs(batchIntervalMs: number | null | undefined): number {
  // Before two batches arrived, assume the 1 s tick of >= 1x playback.
  const interval = batchIntervalMs != null && Number.isFinite(batchIntervalMs) ? batchIntervalMs : 1000;
  return Math.min(1200, Math.max(REPLAY_BURST_MS, interval * 1.1));
}

/**
 * Smoothed gap between Replay batches. Gaps outside 200 ms - 3 s (a pause, a
 * hidden tab, a seek) say nothing about the playback clock and are ignored.
 */
export function nextReplayBatchInterval(previous: number | null, gapMs: number): number | null {
  if (!Number.isFinite(gapMs) || gapMs < 200 || gapMs > 3000) return previous;
  return previous == null ? gapMs : previous * 0.7 + gapMs * 0.3;
}

/**
 * Per-bar animation length when one backend clock tick reveals `barsPerTick`
 * chart bars over a burst of `burstMs`. A tick lasts one second at >= 1x
 * (longer below 1x), and its bars fill the burst, so the chart keeps moving
 * until the next tick instead of rushing through the bars and resting. The
 * count is chart bars, not speed.
 */
export function replayCandleAnimationDuration(barsPerTick: number, burstMs = REPLAY_BURST_MS): number {
  const bars = Number.isFinite(barsPerTick) && barsPerTick > 0 ? barsPerTick : 1;
  return Math.min(burstMs, Math.max(60, burstMs / bars));
}

export function replayCandleAnimationStart(
  rendered: Candle | null,
  target: Candle,
): Candle {
  if (rendered?.time === target.time) return rendered;
  return {
    ...target,
    high: target.open,
    low: target.open,
    close: target.open,
    volume: 0,
  };
}

/**
 * Whether the chart animates Replay bars. The backend completes a session in
 * the same tick that reveals its last batch, so the burst drawing that batch is
 * still running: it has to finish. Treating the end like a pause froze it, and
 * at 10x the last ~9 bars were never drawn (2026-12-22).
 */
export function replayAnimates({ playing, completed, animationWasRunning }: {
  playing: boolean;
  completed: boolean;
  animationWasRunning: boolean;
}): boolean {
  return playing || (completed && animationWasRunning);
}

/**
 * Whether a pause interrupts a running candle animation, which then has to be
 * drawn to its end at once: the backend revealed those bars before the pause,
 * and the Replay panel, Next bar and simulated fills all use them. Freezing the
 * frame left a price that never traded on screen (production, EURUSD 4H:
 * 1.09717 on the chart, close 1.09661), and at 10x the next step then showed
 * the missing bars all together.
 * True only for the exact Replay session and candle batch that started the
 * animation. A fork/seek can publish a paused replacement while the previous
 * session's animation frame is still pending; finishing that one would draw the
 * old candles on the replacement session's timeline.
 */
export function shouldFinishReplayCandleAnimation({
  replayActive,
  replayPlaying,
  animationWasRunning,
  activeSessionId,
  renderedSessionId,
  candles,
  renderedCandles,
}: {
  replayActive: boolean;
  replayPlaying: boolean;
  animationWasRunning: boolean;
  activeSessionId: string | null;
  renderedSessionId: string | null;
  candles: readonly Candle[];
  renderedCandles: readonly Candle[];
}): boolean {
  return replayActive &&
    !replayPlaying &&
    animationWasRunning &&
    activeSessionId !== null &&
    activeSessionId === renderedSessionId &&
    candles === renderedCandles;
}

export function interpolateReplayCandle(
  start: Candle,
  target: Candle,
  progress: number,
): Candle {
  // Linear, on the same burst clock as the scroll. An ease-out finished the
  // candle's body in the first half of a bar and then held it still while the
  // view kept sliding: at 1x and 3x one bar lasts ~1 s, so that read as a
  // jerky candle. At 10x a bar is ~110 ms and the easing was invisible.
  const eased = Math.min(1, Math.max(0, progress));
  const close = lerp(start.close, target.close, eased);
  return {
    time: target.time,
    open: target.open,
    high: Math.max(target.open, close, lerp(start.high, target.high, eased)),
    low: Math.min(target.open, close, lerp(start.low, target.low, eased)),
    close,
    volume: lerp(start.volume, target.volume, eased),
  };
}

export function replayCandlesEqual(left: Candle, right: Candle): boolean {
  return left.time === right.time &&
    left.open === right.open &&
    left.high === right.high &&
    left.low === right.low &&
    left.close === right.close &&
    left.volume === right.volume;
}

export function replayAppendedCandles(
  previous: readonly Candle[],
  next: readonly Candle[],
): Candle[] | null {
  if (previous.length === 0 || next.length <= previous.length) return null;
  // A replay batch finalizes the previously-forming last candle before it
  // appends the newly revealed candles. That last object therefore changes;
  // only the stable prefix must retain identity for this to be an append.
  for (let index = 0; index < previous.length - 1; index += 1) {
    if (previous[index] !== next[index]) return null;
  }
  if (previous.at(-1)?.time !== next[previous.length - 1]?.time) return null;
  return next.slice(previous.length);
}

/**
 * Where a Replay burst is on its shared clock: the step running at `elapsedMs`
 * and how far it is. Steps are laid out back to back from one start time, so
 * frame rounding never adds up: per-step clocks restarted on the frame after
 * each step ended, and ten 96 ms bars took ~1.1 s, longer than the 1 s tick.
 */
export function replayBurstClock(
  elapsedMs: number,
  stepMs: number,
  steps: number,
  weights?: readonly number[],
): { index: number; progress: number; done: boolean } {
  if (steps <= 0) return { index: 0, progress: 1, done: true };
  if (weights && weights.length === steps) {
    // Step i lasts `stepMs * weights[i]`: a step that only finishes the last
    // part of a bar takes that part of the time, so the view keeps one speed.
    let position = Math.max(0, elapsedMs) / Math.max(1, stepMs);
    for (let index = 0; index < steps; index += 1) {
      const weight = Math.max(0, weights[index]!);
      if (position < weight) return { index, progress: weight > 0 ? position / weight : 1, done: false };
      position -= weight;
    }
    return { index: steps - 1, progress: 1, done: true };
  }
  const position = Math.max(0, elapsedMs) / Math.max(1, stepMs);
  if (position >= steps) return { index: steps - 1, progress: 1, done: true };
  const index = Math.floor(position);
  return { index, progress: position - index, done: false };
}

/**
 * How long each step of a followed burst takes relative to a whole bar: the
 * distance its right edge travels (a finishing step travels what was left).
 * Kept above 0.15 so a candle still has frames to reach its final shape.
 */
export function replayBurstStepWeights(steps: readonly { edgeFrom: number; edgeTo: number }[]): number[] {
  return steps.map((step) => {
    const distance = step.edgeTo - step.edgeFrom;
    return Number.isFinite(distance) ? Math.min(1, Math.max(0.15, distance)) : 1;
  });
}

/**
 * Right-edge logical index while a Replay step runs: linear from `from` to
 * `target` on the burst clock. A new bar starts where the edge was before it
 * was appended and ends one bar further, so the chart scrolls one bar per bar.
 */
export function replayFollowPosition(from: number, target: number, progress: number): number {
  const t = Math.min(1, Math.max(0, progress));
  return from + (target - from) * t;
}

/**
 * Keeps a followed right edge on whole device pixels, so every bar moves in the
 * same frame. Lightweight Charts rounds each bar to a device pixel by itself:
 * with a fractional bar spacing (7.92 px) a slow scroll moved some bars and not
 * others in every frame, and the candles rippled. At 1x (8 px per second) that
 * is what the eye sees; at 10x the scroll hides it.
 *
 * `span` is `to - from`: `span + 1` bars cover the `pixelWidth` device pixels
 * of the plot canvas (`plotPixelWidth`).
 */
export function snapReplayEdge(edge: number, span: number, pixelWidth: number): number {
  const pixelsPerBar = pixelWidth / (span + 1);
  if (!Number.isFinite(edge) || !Number.isFinite(pixelsPerBar) || pixelsPerBar <= 0) return edge;
  // Off the half pixel, where float noise would round equal bars differently.
  return (Math.round((edge + 0.5) * pixelsPerBar) + REPLAY_PIXEL_PHASE) / pixelsPerBar - 0.5;
}

const REPLAY_PIXEL_PHASE = 0.13;

/**
 * Where a step that finishes an on-screen bar starts scrolling: the current
 * right edge, kept within the one bar a step may travel so a stray value
 * cannot throw the view.
 */
export function replayFollowStart(current: number, target: number): number {
  if (!Number.isFinite(current)) return target;
  return Math.min(target, Math.max(target - 1, current));
}

/**
 * Last time indicators may draw: the revealed batch end, or the newest candle a
 * running burst has drawn when that is earlier. Indicators are computed from the
 * whole batch; without this their lines ran up to a tick of bars ahead of the
 * candles still growing into it.
 */
export function replayIndicatorCutoff(
  batchCutoff: number | undefined,
  presentedThrough: number | null,
): number | undefined {
  if (presentedThrough == null || !Number.isFinite(presentedThrough)) return batchCutoff;
  if (batchCutoff == null || !Number.isFinite(batchCutoff)) return presentedThrough;
  return Math.min(batchCutoff, presentedThrough);
}

/**
 * Bars a playing Replay chart still has to present, starting at `base`.
 * New bars after `previous` form the burst. When no bar is new but an
 * interrupted burst left the chart behind (`renderedCount` < `next.length`),
 * the bars it never reached continue as a burst: a plain latest-bar update
 * would jump the series straight to the newest bar, leave the interrupted bar
 * flat and drop every bar in between.
 */
/**
 * The candles the chart series holds right now. A Replay burst draws its bars
 * one by one, so the series can hold fewer bars than the batch (and a
 * half-drawn last bar). Writing the whole batch while the burst still runs
 * made its next `update()` older than the series' last bar, which
 * lightweight-charts rejects with "Cannot update oldest data" (page crash when
 * a playing Replay pane stopped being the active pane).
 */
export function presentedReplayCandles(
  candles: readonly Candle[],
  renderedCount: number,
  renderedLatest: Candle | null,
): readonly Candle[] {
  const count = Math.min(Math.max(0, renderedCount), candles.length);
  if (count === 0) return candles;
  const latest = candles[count - 1]!;
  const halfDrawn = renderedLatest !== null &&
    renderedLatest !== latest &&
    renderedLatest.time === latest.time;
  if (count === candles.length && !halfDrawn) return candles;
  const shown = candles.slice(0, count);
  if (halfDrawn) shown[count - 1] = renderedLatest;
  return shown;
}

export function replayPendingCandles(
  previous: readonly Candle[],
  next: readonly Candle[],
  renderedCount: number,
): { base: number; candles: Candle[] } | null {
  const appended = replayAppendedCandles(previous, next);
  if (appended) return { base: previous.length, candles: appended };
  if (renderedCount < 1 || renderedCount >= next.length || previous.length !== next.length) {
    return null;
  }
  if (previous.at(-1)?.time !== next.at(-1)?.time) return null;
  for (let index = 0; index < next.length - 1; index += 1) {
    if (previous[index] !== next[index]) return null;
  }
  return { base: renderedCount, candles: next.slice(renderedCount) };
}

function lerp(start: number, end: number, progress: number): number {
  return start + (end - start) * progress;
}
