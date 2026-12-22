/**
 * The current time by the servers' clock, like TradingView's countdown and
 * chart clock. A computer's own clock can be off by a minute (measured
 * 2026-12-22: 50 s behind), which moved the market's open, the countdown and
 * the chart clock by as much.
 *
 * Every live tick carries the time the API received it. The one that travelled
 * fastest gives the best estimate, so the largest server time of the last
 * minutes wins. It is kept against `performance.now()`, which a correction of
 * the computer's clock does not move.
 */

/** The estimate comes from this window and the one before it, so a drifting clock is followed. */
const WINDOW_MS = 5 * 60_000;
/** A correction at least this large is announced to `onServerClockSet`. */
const ANNOUNCED_MS = 1_000;

const NONE = Number.NEGATIVE_INFINITY;
/** Server time at `performance.now() === 0`: best of the running window and of the last one. */
let current = NONE;
let previous = NONE;
let windowEnd = 0;
let announced = NONE;
const listeners = new Set<() => void>();

const bestOffset = () => Math.max(current, previous);

/** The current time in ms by the servers' clock; the browser's until a live tick arrived. */
export function serverNow(): number {
  const offset = bestOffset();
  return offset === NONE ? Date.now() : Math.round(performance.now() + offset);
}

/** Takes the time (ms) the API stamped on something that arrives right now. */
export function noteServerTime(serverMs: number | undefined): void {
  if (serverMs === undefined || !Number.isFinite(serverMs) || serverMs <= 0) return;
  const now = performance.now();
  if (now >= windowEnd) {
    previous = now >= windowEnd + WINDOW_MS ? NONE : current;
    current = NONE;
    windowEnd = now + WINDOW_MS;
  }
  current = Math.max(current, serverMs - now);
  const offset = bestOffset();
  const shown = announced === NONE ? Date.now() - now : announced;
  if (Math.abs(offset - shown) < ANNOUNCED_MS) return;
  announced = offset;
  for (const listener of listeners) listener();
}

/** Calls back when the clock is corrected by a second or more. */
export function onServerClockSet(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
