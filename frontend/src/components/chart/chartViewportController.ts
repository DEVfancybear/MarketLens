import type {
  IChartApi,
  IRange,
  LogicalRange,
  Time,
} from "lightweight-charts";
import { resetPriceScalePan } from "./chartPriceScalePan";

export type ChartViewportCause =
  | "user"
  | "initial-fit"
  | "market-change"
  | "history-prepend"
  | "replay-realign"
  | "replay-advance"
  | "time-navigation"
  | "reset"
  | "benchmark";

export interface ChartViewportSnapshot {
  revision: number;
  programmaticWrites: number;
  cause: ChartViewportCause;
  logicalRange: LogicalRange | null;
}

export interface ChartViewportDefaults {
  rightOffset: number;
  barSpacing: number;
  minBarSpacing: number;
}

export interface LogicalRangeInput {
  from: number;
  to: number;
}

type Listener = (snapshot: ChartViewportSnapshot) => void;
type UserIntentListener = () => void;

const controllers = new WeakMap<IChartApi, ChartViewportController>();
/** How long after pointer/wheel/touch input a range change counts as the user's. */
const USER_INPUT_RANGE_WINDOW_MS = 400;
/** Lightweight Charts `scrollToRealTime()` animation length (DefaultAnimationDuration, 5.2-5.3). */
const SCROLL_ANIMATION_MS = 400;
/** A couple of frames after the animation, so its last frame has run. */
const SCROLL_LANDING_MARGIN_MS = 50;

function cloneRange(range: LogicalRange | null): LogicalRange | null {
  return range ? { from: range.from, to: range.to } : null;
}

function rangesEqual(a: LogicalRange | null, b: LogicalRange | null): boolean {
  if (!a || !b) return a === b;
  return Math.abs(Number(a.from) - Number(b.from)) < 0.0001 &&
    Math.abs(Number(a.to) - Number(b.to)) < 0.0001;
}

/**
 * Single programmatic writer for the main trading-chart viewport.
 *
 * User gestures still belong to Lightweight Charts. Every application-driven
 * fit, jump, restore, replay alignment, reset, and benchmark mutation must go
 * through this controller so delayed work can be attributed and inspected.
 */
export class ChartViewportController {
  private readonly listeners = new Set<Listener>();
  private readonly userIntentListeners = new Set<UserIntentListener>();
  private applying = false;
  /**
   * Advances only on real input and programmatic writes. Passive range
   * notifications (e.g. Lightweight Charts re-indexing after a data swap) do
   * not count, so they cannot invalidate a deferred restore or reset.
   */
  private mutationRevision = 0;
  private settlingCause: ChartViewportCause | null = null;
  private lastInputAt = Number.NEGATIVE_INFINITY;
  private settlingUntil = 0;
  private snapshotValue: ChartViewportSnapshot;
  private realtimeLanding: ReturnType<typeof setTimeout> | null = null;
  private glideFrame: number | null = null;
  private glideTarget: number | null = null;

  private readonly handleUserRange = (range: LogicalRange | null) => {
    if (this.applying || rangesEqual(range, this.snapshotValue.logicalRange)) return;
    if (this.settlingCause && Date.now() <= this.settlingUntil) {
      this.publish(this.settlingCause, false, range);
      return;
    }
    this.settlingCause = null;
    // A range change shortly after real input is the user moving the chart; a
    // plain click (no range change) or a live bar shifting the range is not.
    if (Date.now() - this.lastInputAt <= USER_INPUT_RANGE_WINDOW_MS) {
      this.notifyUserIntent();
    }
    this.publish("user", false, range);
  };

  constructor(private readonly chart: IChartApi) {
    this.snapshotValue = {
      revision: 0,
      programmaticWrites: 0,
      cause: "user",
      logicalRange: cloneRange(chart.timeScale().getVisibleLogicalRange()),
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(this.handleUserRange);
    controllers.set(chart, this);
  }

  snapshot(): ChartViewportSnapshot {
    return {
      ...this.snapshotValue,
      logicalRange: cloneRange(this.snapshotValue.logicalRange),
    };
  }

  /** Token for the *IfRevision methods: changes on input or programmatic writes. */
  mutationToken(): number {
    return this.mutationRevision;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Fires when the user moves the viewport themselves: a pan/zoom/wheel gesture
   * on the chart, or zoom/scroll hotkeys and on-chart navigation buttons.
   * Programmatic writes (fits, restores, time navigation) and passive range
   * notifications (a new live bar) do not fire it. TradingView drops the
   * highlight of the active date-range button on exactly these events.
   */
  subscribeUserIntent(listener: UserIntentListener): () => void {
    this.userIntentListeners.add(listener);
    return () => this.userIntentListeners.delete(listener);
  }

  /** Called only from real DOM input, never from range notifications. */
  beginUserInteraction(): void {
    this.lastInputAt = Date.now();
    this.mutationRevision += 1;
    this.settlingCause = null;
    this.settlingUntil = 0;
    // Pointer-down can happen before Lightweight Charts emits its first range
    // notification. Advance the revision immediately so a reset/restore queued
    // by the previous market cannot overwrite the newly started gesture.
    this.snapshotValue = {
      ...this.snapshotValue,
      revision: this.snapshotValue.revision + 1,
      cause: "user",
      logicalRange: cloneRange(
        this.chart.timeScale().getVisibleLogicalRange(),
      ),
    };
  }

  setLogicalRange(range: LogicalRangeInput, cause: ChartViewportCause): boolean {
    const current = this.chart.timeScale().getVisibleLogicalRange();
    const logicalRange = range as LogicalRange;
    if (rangesEqual(current, logicalRange)) {
      this.resetPriceScaleForTimeNavigation(cause);
      this.publish(cause, false, current);
      this.startSettling(cause);
      return false;
    }
    return this.write(cause, () => this.chart.timeScale().setVisibleLogicalRange(logicalRange));
  }

  /**
   * Apply a deferred range only when no newer viewport mutation has happened.
   *
   * Data replacement schedules a next-frame range restore so prepending older
   * candles does not move a user's current view. A Go-to jump (or a real user
   * gesture) can happen before that frame runs; in that case the restore is
   * stale and must not overwrite the newer viewport decision.
   */
  setLogicalRangeIfRevision(
    range: LogicalRangeInput,
    cause: ChartViewportCause,
    expectedRevision: number,
  ): boolean {
    if (this.mutationRevision !== expectedRevision) return false;
    return this.setLogicalRange(range, cause);
  }

  /**
   * Restore a right offset (bars between the newest bar and the right edge)
   * when no newer viewport mutation has happened. Unlike a logical range this
   * does not depend on when the time scale applies a new newest-bar index, so
   * it is the safe way to keep the view still across a history prepend.
   */
  scrollToPositionIfRevision(
    position: number,
    cause: ChartViewportCause,
    expectedRevision: number,
  ): boolean {
    if (this.mutationRevision !== expectedRevision) return false;
    const timeScale = this.chart.timeScale();
    if (Math.abs(timeScale.scrollPosition() - position) < 1e-6) {
      const current = timeScale.getVisibleLogicalRange();
      this.resetPriceScaleForTimeNavigation(cause);
      this.publish(cause, false, current);
      this.startSettling(cause);
      return false;
    }
    return this.write(cause, () => timeScale.scrollToPosition(position, false));
  }

  /**
   * Replay: keep the view still after Lightweight Charts shifted it for newly
   * appended bars, then slide to `target` (a right offset) at constant speed.
   * A whole-bar jump per update reads as stutter. Any other viewport write or
   * real input (pointer, wheel, keyboard) advances the revision and ends the
   * glide where it is.
   */
  glideToPosition(
    from: number,
    target: number,
    durationMs: number,
    cause: ChartViewportCause = "replay-advance",
  ): boolean {
    this.cancelGlide();
    if (!Number.isFinite(from) || !Number.isFinite(target)) return false;
    const timeScale = this.chart.timeScale();
    const instant = !(durationMs > 0) || Math.abs(target - from) < 1e-6;
    this.write(cause, () => timeScale.scrollToPosition(instant ? target : from, false));
    if (instant) return true;
    this.glideTarget = target;
    let token = this.mutationRevision;
    let startedAt: number | null = null;
    const step = (now: number) => {
      this.glideFrame = null;
      if (this.mutationRevision !== token) {
        this.glideTarget = null;
        return;
      }
      startedAt ??= now;
      const progress = Math.min(1, (now - startedAt) / durationMs);
      this.write(cause, () =>
        timeScale.scrollToPosition(from + (target - from) * progress, false),
      );
      token = this.mutationRevision;
      if (progress < 1) {
        this.glideFrame = requestAnimationFrame(step);
      } else {
        this.glideTarget = null;
      }
    };
    this.glideFrame = requestAnimationFrame(step);
    return true;
  }

  /** Right offset an active Replay glide is heading to, or null when idle. */
  activeGlideTarget(): number | null {
    return this.glideTarget;
  }

  cancelGlide(): void {
    if (this.glideFrame !== null) cancelAnimationFrame(this.glideFrame);
    this.glideFrame = null;
    this.glideTarget = null;
  }

  setTimeRange(range: IRange<Time>, cause: ChartViewportCause): boolean {
    return this.write(cause, () => this.chart.timeScale().setVisibleRange(range));
  }

  fitContent(cause: ChartViewportCause): boolean {
    return this.write(cause, () => this.chart.timeScale().fitContent());
  }

  /**
   * "reset" (TradingView Reset chart view) restores the default zoom. A
   * "market-change" (symbol or interval switch) keeps the user's bar spacing,
   * like TradingView, and only returns to the latest bar with autoscale on.
   *
   * Both land on the default right offset in one frame, like TradingView.
   * `resetTimeScale()` already restores spacing and offset; an extra
   * `scrollToRealTime()` would queue an animation from the stale offset (an
   * extra animated frame; 5.2 even ended it short, see scrollToRealTime).
   */
  reset(
    defaults: ChartViewportDefaults,
    cause: "reset" | "market-change" = "reset",
  ): boolean {
    return this.write(cause, () => {
      const timeScale = this.chart.timeScale();
      const current = timeScale.options().barSpacing;
      const keepZoom = cause === "market-change" && Number.isFinite(current) && current > 0;
      timeScale.applyOptions(keepZoom ? { ...defaults, barSpacing: current } : defaults);
      timeScale.resetTimeScale();
      resetPriceScalePan(this.chart);
    });
  }

  /** Zoom the time scale; the right edge stays anchored (TradingView zoom). */
  zoomBy(factor: number): boolean {
    const timeScale = this.chart.timeScale();
    const barSpacing = timeScale.options().barSpacing * factor;
    if (!Number.isFinite(barSpacing) || barSpacing <= 0) return false;
    return this.write("user", () => timeScale.applyOptions({ barSpacing }));
  }

  /** Scroll by whole bars: negative moves toward older history. */
  scrollByBars(bars: number): boolean {
    const timeScale = this.chart.timeScale();
    return this.write("user", () =>
      timeScale.scrollToPosition(timeScale.scrollPosition() + bars, false),
    );
  }

  /**
   * TradingView "Scroll to the most recent bar": animate to the default right
   * offset and land exactly on it. Lightweight Charts 5.2 dropped the final
   * frame of its scroll animation, so the view stopped a few bars short; 5.3
   * fixed that upstream. The end position is still set once the animation is
   * over (a no-op when it landed), unless the user moved the chart meanwhile.
   */
  scrollToRealTime(): boolean {
    const timeScale = this.chart.timeScale();
    const target = timeScale.options().rightOffset;
    this.clearRealtimeLanding();
    const written = this.write("user", () => timeScale.scrollToRealTime());
    const token = this.mutationRevision;
    this.realtimeLanding = setTimeout(() => {
      this.realtimeLanding = null;
      this.scrollToPositionIfRevision(target, "user", token);
    }, SCROLL_ANIMATION_MS + SCROLL_LANDING_MARGIN_MS);
    return written;
  }

  /** Apply a deferred reset only while the scheduling viewport is still current. */
  resetIfRevision(
    defaults: ChartViewportDefaults,
    cause: "reset" | "market-change",
    expectedRevision: number,
  ): boolean {
    if (this.mutationRevision !== expectedRevision) return false;
    return this.reset(defaults, cause);
  }

  destroy(): void {
    this.clearRealtimeLanding();
    this.cancelGlide();
    this.chart.timeScale().unsubscribeVisibleLogicalRangeChange(this.handleUserRange);
    this.listeners.clear();
    this.userIntentListeners.clear();
    controllers.delete(this.chart);
  }

  private clearRealtimeLanding() {
    if (this.realtimeLanding === null) return;
    clearTimeout(this.realtimeLanding);
    this.realtimeLanding = null;
  }

  private notifyUserIntent() {
    this.userIntentListeners.forEach((listener) => listener());
  }

  private write(cause: ChartViewportCause, mutation: () => void): boolean {
    if (cause === "user") this.notifyUserIntent();
    this.mutationRevision += 1;
    this.applying = true;
    try {
      mutation();
      this.resetPriceScaleForTimeNavigation(cause);
    } finally {
      this.applying = false;
    }
    this.publish(cause, true, this.chart.timeScale().getVisibleLogicalRange());
    this.startSettling(cause);
    return true;
  }

  private resetPriceScaleForTimeNavigation(cause: ChartViewportCause) {
    if (cause === "time-navigation") {
      resetPriceScalePan(this.chart);
    }
  }

  private startSettling(cause: ChartViewportCause) {
    this.settlingCause = cause;
    this.settlingUntil = Date.now() + 1_000;
  }

  private publish(
    cause: ChartViewportCause,
    programmatic: boolean,
    range: LogicalRange | null,
  ) {
    this.snapshotValue = {
      revision: this.snapshotValue.revision + 1,
      programmaticWrites:
        this.snapshotValue.programmaticWrites + (programmatic ? 1 : 0),
      cause,
      logicalRange: cloneRange(range),
    };
    const snapshot = this.snapshot();
    this.listeners.forEach((listener) => listener(snapshot));
  }
}

export function installChartViewportController(chart: IChartApi) {
  return controllers.get(chart) ?? new ChartViewportController(chart);
}

export function getChartViewportController(chart: IChartApi | null | undefined) {
  return chart ? controllers.get(chart) ?? null : null;
}
