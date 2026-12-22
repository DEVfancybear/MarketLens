/**
 * The part of the US stock day a moment lies in, as TradingView names it
 * (`current_session`, read from its details widget 2026-12-22): pre-market from
 * 04:00, the regular session, post-market until 20:00 (17:00 on early-close
 * days), and the overnight session 20:00-04:00 before a trading day.
 */
import { shiftDate, zoneParts, zoneWallClock, type DailySession } from "./dailyChange";

export type StockPhase = "pre" | "open" | "post" | "overnight" | "holiday" | "closed";

export interface StockPhaseSpan {
  phase: StockPhase;
  /** UTC seconds the phase began, at most the day before. */
  start: number;
}

const PRE_MARKET_OPEN = 4 * 60;
const POST_MARKET_CLOSE = 20 * 60;
const REGULAR_CLOSE = 16 * 60;
const EARLY_POST_MARKET_CLOSE = 17 * 60;

/** Null for a session without a trading calendar (forex, metals, crypto). */
export function stockPhase(session: DailySession | null, seconds: number): StockPhaseSpan | null {
  if (!session?.tradingDay) return null;
  const { timeZone, tradingDay } = session;
  const local = zoneParts(timeZone, seconds);
  const spans: StockPhaseSpan[] = [];
  // From yesterday: an overnight phase starts on the evening before.
  for (const offset of [-1, 0]) {
    const date = shiftDate(local, offset);
    const hours = tradingDay(...date);
    const beforeTradingDay = tradingDay(...shiftDate(local, offset + 1)) !== null;
    const night: StockPhase = beforeTradingDay ? "overnight" : "closed";
    const weekday = new Date(Date.UTC(date[0], date[1] - 1, date[2])).getUTCDay();
    const edges: [number, StockPhase][] = hours
      ? [
          [0, "overnight"],
          [PRE_MARKET_OPEN, "pre"],
          [hours.openMinutes, "open"],
          [hours.closeMinutes, "post"],
          ...(hours.closeMinutes < REGULAR_CLOSE
            ? ([[EARLY_POST_MARKET_CLOSE, "closed"]] as [number, StockPhase][])
            : []),
          [POST_MARKET_CLOSE, night],
        ]
      : [
          [0, weekday === 0 || weekday === 6 ? "closed" : "holiday"],
          ...(beforeTradingDay ? ([[POST_MARKET_CLOSE, night]] as [number, StockPhase][]) : []),
        ];
    for (const [minutes, phase] of edges) {
      const start = zoneWallClock(timeZone, ...date, minutes);
      if (start <= seconds && phase !== spans[spans.length - 1]?.phase) spans.push({ phase, start });
    }
  }
  return spans[spans.length - 1];
}
