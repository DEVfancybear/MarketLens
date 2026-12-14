interface CandleWindowPoint {
  time: number;
}

export interface CandleDataWindowResetInput {
  previous: readonly CandleWindowPoint[];
  next: readonly CandleWindowPoint[];
  structuralDataWindowChange: boolean;
  marketSeriesChanged: boolean;
}

function candleWindowsOverlap(
  previous: readonly CandleWindowPoint[],
  next: readonly CandleWindowPoint[],
): boolean {
  const previousFirst = previous[0]?.time;
  const previousLast = previous.at(-1)?.time;
  const nextFirst = next[0]?.time;
  const nextLast = next.at(-1)?.time;
  if (
    previousFirst == null ||
    previousLast == null ||
    nextFirst == null ||
    nextLast == null
  ) {
    return false;
  }
  return previousFirst <= nextLast && nextFirst <= previousLast;
}

/**
 * A symbol/timeframe identity change is always a fresh data window.
 *
 * Timestamp overlap alone cannot identify a history prepend: FX symbols share
 * the same trading calendar, so two unrelated series usually overlap exactly.
 */
export function isCandleDataWindowReset({
  previous,
  next,
  structuralDataWindowChange,
  marketSeriesChanged,
}: CandleDataWindowResetInput): boolean {
  return marketSeriesChanged ||
    (structuralDataWindowChange && !candleWindowsOverlap(previous, next));
}

export interface DataReplacementViewportInput {
  /** Visible logical range just before the replacement. */
  range: { from: number; to: number } | null;
  /** Right offset (`timeScale().scrollPosition()`) just before it. */
  scrollPosition: number | null;
  previous: readonly CandleWindowPoint[];
  next: readonly CandleWindowPoint[];
}

export type DataReplacementViewport =
  | { kind: "right-offset"; position: number }
  | { kind: "logical-range"; range: { from: number; to: number } }
  | null;

/**
 * Where the view goes after the same market's bars are replaced by `setData`
 * (a latest-bars refresh, a history page), the way Lightweight Charts treats
 * an appended bar:
 *
 * - newest bar on screen: keep the right offset, so the view follows a bar
 *   added on the right (TradingView does this). Restoring the old logical
 *   range instead pulled the chart back one bar a frame after Lightweight
 *   Charts had painted it shifted (the 1m "jolt" after a switch, 2026-12-14).
 * - a pure history prepend (same newest bar): keep the right offset too.
 * - otherwise (scrolled back): keep the same bars, shifted by the bars that
 *   were inserted before the old first one.
 */
export function viewportAfterDataReplacement({
  range,
  scrollPosition,
  previous,
  next,
}: DataReplacementViewportInput): DataReplacementViewport {
  if (!range || previous.length === 0 || next.length === 0) return null;
  const newestIndex = previous.length - 1;
  const newestVisible = range.from <= newestIndex && newestIndex <= range.to;
  const purePrepend = previous.at(-1)?.time === next.at(-1)?.time && previous.length < next.length;
  if (scrollPosition != null && (newestVisible || purePrepend)) {
    return { kind: "right-offset", position: scrollPosition };
  }
  const previousFirstTime = previous[0]!.time;
  const shift = next.findIndex((candle) => candle.time === previousFirstTime);
  if (shift < 0) return null;
  return { kind: "logical-range", range: { from: range.from + shift, to: range.to + shift } };
}
