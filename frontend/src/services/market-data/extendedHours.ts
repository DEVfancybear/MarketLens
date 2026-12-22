/**
 * TradingView's background behind the bars of a US stock outside its regular
 * session. Measured on tradingview.com 2026-12-22 (NASDAQ:AAPL, "24 hours"
 * session, 15m, 30m, 1h and 4h, both themes): pre-market #FF9800, post-market
 * #2962FF and overnight #D500F9, all at 8% opacity, in every pane and under
 * the grid. A bar has the session it opens in (the 09:00 bar of 1h is
 * pre-market), the colour runs from half a bar before the first bar to half a
 * bar after the last one, and charts of a day and longer have none.
 */
import type { DailySession } from "./dailyChange";
import { stockPhase, type ExtendedPhase, type StockPhase } from "./stockPhase";

export const EXTENDED_HOURS_FILL: Readonly<Record<ExtendedPhase, string>> = {
  pre: "rgba(255, 152, 0, 0.08)",
  post: "rgba(41, 98, 255, 0.08)",
  overnight: "rgba(213, 0, 249, 0.08)",
};

/** Consecutive bars of one session: the open times of its first and last bar. */
export interface ExtendedHoursSpan {
  phase: ExtendedPhase;
  from: number;
  to: number;
}

export function isExtendedPhase(phase: StockPhase | undefined): phase is ExtendedPhase {
  return phase === "pre" || phase === "post" || phase === "overnight";
}

/** Bars must be sorted by time. None for a symbol without a stock session. */
export function extendedHoursSpans(
  candles: readonly { time: number }[],
  session: DailySession | null,
): ExtendedHoursSpan[] {
  const spans: ExtendedHoursSpan[] = [];
  if (!session?.tradingDay) return spans;
  let extended = false;
  for (const { time } of candles) {
    const phase = stockPhase(session, time)?.phase;
    const last = spans[spans.length - 1];
    if (!isExtendedPhase(phase)) {
      extended = false;
    } else if (extended && last.phase === phase) {
      last.to = time;
    } else {
      extended = true;
      spans.push({ phase, from: time, to: time });
    }
  }
  return spans;
}
