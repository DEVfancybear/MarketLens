/**
 * "Market open" / "Market closed" of the symbol details panel. The broker's
 * own session report decides when there is one; the MT5 session helper is
 * often missing ("unknown"), then a price that ticked just now proves an open
 * market and the trading calendar a closed one. Neither: no claim. US stocks are
 * asked here only during their regular session (`stockPhase` names the rest).
 */
import type { MarketSessionState } from "@/types";
import type { DailySession } from "../market-data/dailyChange";
import { tradesOn, tradingDayBounds } from "../market-data/dailyChange";
import { tradingDate } from "./dailyBars";

/** A tick this recent means the market trades. */
const FRESH_TICK_SECONDS = 300;

/** Whether the calendar says the symbol does not trade at `now`. */
export function calendarClosed(
  session: DailySession | null,
  now: number,
  dailyBreak: boolean,
): boolean {
  if (!session) return false;
  const sinceStart = now - tradingDayBounds(session, now).start;
  const date = new Date(tradingDate(session, now) * 1000);
  if (!tradesOn(session, date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())) return true;
  // Metals, indices and energies pause 17:00-18:00 New York.
  return dailyBreak && sinceStart < 3_600;
}

export function marketState({
  reported,
  quoteTime,
  now,
  session,
  dailyBreak,
}: {
  reported: MarketSessionState | undefined;
  /** Time of the last tick, seconds. */
  quoteTime: number | undefined;
  now: number;
  session: DailySession | null;
  dailyBreak: boolean;
}): MarketSessionState {
  if (reported === "open" || reported === "closed") return reported;
  if (quoteTime === undefined) return "unknown";
  if (now - quoteTime < FRESH_TICK_SECONDS) return "open";
  return calendarClosed(session, now, dailyBreak) ? "closed" : "unknown";
}
