import { TF_SECONDS, type Timeframe } from "../../types";

/** Collapses Strict Mode probes and rapid selection changes before REST starts. */
export const HISTORY_SELECTION_DEBOUNCE_MS = 75;
export const INTERVAL_REVALIDATION_QUIET_MS = HISTORY_SELECTION_DEBOUNCE_MS * 2;

export interface HistorySelection {
  symbol: string;
  timeframe: Timeframe;
  at: number;
}

/** Leave the initial paint of a cached interval free of REST setup. */
export function latestBarsInitialDelayMs(
  previous: HistorySelection | null, next: HistorySelection, fromCache = false,
): number {
  if (!previous || previous.symbol !== next.symbol || previous.timeframe === next.timeframe) return 0;
  if (next.at - previous.at < INTERVAL_REVALIDATION_QUIET_MS) return INTERVAL_REVALIDATION_QUIET_MS;
  return fromCache ? HISTORY_SELECTION_DEBOUNCE_MS : 0;
}

/**
 * Keep the first paint small and load older bars only when the user pans left.
 * Large MT5 requests are disproportionately expensive on a cold timeframe.
 */
const INITIAL_BARS: Record<Timeframe, number> = {
  "1m": 900,
  "3m": 900,
  "5m": 900,
  "15m": 900,
  "30m": 720,
  "1H": 600,
  "2H": 500,
  "4H": 400,
  "1D": 300,
  "1W": 100,
  "1M": 60,
};

const PAGE_BARS: Record<Timeframe, number> = {
  "1m": 1000,
  "3m": 1000,
  "5m": 1000,
  "15m": 1000,
  "30m": 720,
  "1H": 600,
  "2H": 500,
  "4H": 400,
  "1D": 300,
  "1W": 260,
  "1M": 60,
};

/** Bars an indicator runs on in total; the server adds the ones before the chart's. */
const INDICATOR_BARS: Record<Timeframe, number> = {
  "1m": 5_000,
  "3m": 5_000,
  "5m": 5_000,
  "15m": 3_000,
  "30m": 2_000,
  "1H": 1_200,
  "2H": 1_200,
  "4H": 1_200,
  "1D": 600,
  "1W": 260,
  "1M": 120,
};

const LATEST_REFRESH_MS: Record<Timeframe, number> = {
  "1m": 3_000,
  "3m": 3_000,
  "5m": 3_000,
  "15m": 5_000,
  "30m": 5_000,
  "1H": 15_000,
  "2H": 15_000,
  "4H": 30_000,
  "1D": 60_000,
  "1W": 300_000,
  "1M": 300_000,
};

/**
 * Delays between polls of a pending fill; the last value repeats. Measured on
 * production 2026-12-04: after a pending seed (e.g. 200 of 720 bars) the full
 * window was in the Go cache 100-180 ms later for every symbol with its M1
 * history on disk, so a flat 750 ms wait cost ~600 ms on each interval switch.
 * Polls are cheap cache reads: the backend fill is single-flight.
 */
export const PENDING_FILL_POLL_DELAYS_MS = [100, 150, 250, 500, 750] as const;

/** Delay before the next poll after `pendingPolls` pending answers in a row (from 1). */
export function pendingFillPollDelayMs(pendingPolls: number): number {
  const index =
    Math.min(Math.max(pendingPolls, 1), PENDING_FILL_POLL_DELAYS_MS.length) - 1;
  return PENDING_FILL_POLL_DELAYS_MS[index];
}

export function initialHistoryBars(timeframe: Timeframe): number {
  return INITIAL_BARS[timeframe];
}

export function historyPageBars(timeframe: Timeframe): number {
  return PAGE_BARS[timeframe];
}

/** Size the first backwards read for the entire missing span. Weekends and
 * exchange closures mean fewer bars than the continuous-market upper bound. */
export function rangePageBars(timeframe: Timeframe, first: number, target: number | null, room: number) {
  if (room <= 0 || (target != null && first <= target)) return 0;
  const missing = target == null ? 360 : Math.ceil((first - target) / TF_SECONDS[timeframe]);
  return Math.min(room, Math.max(missing, historyPageBars(timeframe)));
}

export function indicatorHistoryBars(timeframe: Timeframe): number {
  return INDICATOR_BARS[timeframe];
}

/**
 * The page of older bars a range needs besides the latest window, sized before
 * that window is known so both can load at once. It ends halfway back into the
 * window: the two overlap whatever the exact first bar of the window is. Null
 * when the window alone most likely reaches `target` (null = all history);
 * a market that closes at weekends still has a short bar on Sunday, so its
 * window reaches 7/6 of its bars back.
 */
export function pageBesideLatestWindow(
  timeframe: Timeframe, target: number | null, now: number, maxBars: number,
  { alwaysOpen = false, minimumBars = 0 } = {},
): { before: number; limit: number } | null {
  const bars = INITIAL_BARS[timeframe];
  const span = bars * TF_SECONDS[timeframe];
  if (target != null && target >= now - span * (alwaysOpen ? 1 : 7 / 6)) return null;
  const before = Math.floor(now - span / 2);
  const room = maxBars - bars;
  return {
    before,
    limit: Math.min(room, Math.max(rangePageBars(timeframe, before, target, room), minimumBars - Math.floor(bars / 2))),
  };
}

/**
 * Bars to request for the next older page of a series that already holds
 * `loadedBars` and keeps at most `maxBars` (the store drops the oldest bars
 * past that). 0 = the series is full: do not download a page it would discard.
 */
export function olderHistoryPageBars(
  timeframe: Timeframe,
  loadedBars: number,
  maxBars: number,
): number {
  return Math.max(0, Math.min(PAGE_BARS[timeframe], maxBars - loadedBars));
}

export function latestBarsRefreshMs(timeframe: Timeframe): number {
  return LATEST_REFRESH_MS[timeframe];
}

/** Resume a missed rates poll once, even if background timers were suspended. */
export function scheduleVisibleHistoryRefresh(refresh: () => void, intervalMs: number): () => void {
  let due = Date.now() + intervalMs;
  let timer: number | undefined;
  const schedule = () => {
    window.clearTimeout(timer);
    if (document.hidden) return;
    const now = Date.now();
    if (now >= due) {
      due = now + intervalMs;
      refresh();
    }
    timer = window.setTimeout(schedule, due - now);
  };
  document.addEventListener("visibilitychange", schedule);
  schedule();
  return () => {
    document.removeEventListener("visibilitychange", schedule);
    window.clearTimeout(timer);
  };
}

/** Latest-bars refresh size; stale first paints escalate to the initial window. */
export function latestRefreshBars(timeframe: Timeframe, fullWindow = false): number {
  if (fullWindow) return initialHistoryBars(timeframe);
  if (timeframe === "1D" || timeframe === "1W" || timeframe === "1M") return 5;
  if (timeframe === "1H" || timeframe === "2H" || timeframe === "4H") return 10;
  return 20;
}

/** Maximum bar-open distance still considered adjacent for latest-bars tail repair. */
export function tailContinuitySeconds(timeframe: Timeframe): number {
  // Calendar months vary and broker/DST alignment can move the UTC open. Keep
  // this separate from TF_SECONDS so fixed-duration consumers remain unchanged.
  return timeframe === "1M" ? 32 * 86400 : TF_SECONDS[timeframe];
}
