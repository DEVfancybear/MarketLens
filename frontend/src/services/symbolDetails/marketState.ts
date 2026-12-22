/**
 * "Market open" / "Market closed" of the symbol details panel. The broker's
 * own session report decides when there is one; the MT5 session helper is
 * often missing ("unknown"), then a price that ticked just now proves an open
 * market and the trading calendar a closed one. Neither: no claim.
 */
import type { MarketSessionState } from "@/types";
import type { DailySession } from "../market-data/dailyChange";
import { tradingDayBounds } from "../market-data/dailyChange";
import { DAY_SECONDS, tradingDate } from "./dailyBars";

/** A tick this recent means the market trades. */
const FRESH_TICK_SECONDS = 300;

/** Whether the calendar says the symbol does not trade at `now`. */
export function calendarClosed(
  session: DailySession | null,
  now: number,
  dailyBreak: boolean,
): boolean {
  if (!session) return false;
  const date = tradingDate(session, now);
  const sinceStart = now - tradingDayBounds(session, now).start;
  if (session.tradingDay) {
    const day = new Date(date * 1000);
    const hours = session.tradingDay(
      day.getUTCFullYear(),
      day.getUTCMonth() + 1,
      day.getUTCDate(),
    );
    const minutes = sinceStart / 60;
    return !hours || minutes < hours.openMinutes || minutes >= hours.closeMinutes;
  }
  const weekday = (date / DAY_SECONDS + 4) % 7;
  if (weekday === 0 || weekday === 6) return true;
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
