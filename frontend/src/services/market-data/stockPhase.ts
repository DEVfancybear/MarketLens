/**
 * The part of the US stock day a moment lies in, as TradingView names it
 * (`current_session`, read from its details widget 2026-12-22): pre-market from
 * 04:00, the regular session, post-market until 20:00 (17:00 on early-close
 * days), and the overnight session 20:00-04:00 before a trading day.
 */
import { shiftDate, zoneParts, zoneWallClock, type DailySession } from "./dailyChange";
import type { UsTradingDay } from "./usMarketCalendar";

/** Sessions outside the regular one in which a stock trades. */
export type ExtendedPhase = "pre" | "post" | "overnight";
export type StockPhase = ExtendedPhase | "open" | "holiday" | "closed";

export interface StockPhaseSpan {
  phase: StockPhase;
  /** UTC seconds the phase began, at most the day before. */
  start: number;
}

const PRE_MARKET_OPEN = 4 * 60;
const POST_MARKET_CLOSE = 20 * 60;
const REGULAR_CLOSE = 16 * 60;
const EARLY_POST_MARKET_CLOSE = 17 * 60;

const DAY_SECONDS = 86_400;

/** The phases of each calendar date, by session and date: a chart asks for every one of its bars. */
const datePhases = new WeakMap<DailySession, Map<number, StockPhaseSpan[]>>();

/** Null for a session without a trading calendar (forex, metals, crypto). */
export function stockPhase(session: DailySession | null, seconds: number): StockPhaseSpan | null {
  if (!session?.tradingDay) return null;
  // New York is behind UTC, so the moment lies on this date or the one before.
  const date = Math.floor(seconds / DAY_SECONDS);
  for (const day of [date, date - 1]) {
    const spans = phasesOf(session, day);
    for (let i = spans.length - 1; i >= 0; i -= 1) {
      if (spans[i].start <= seconds) return spans[i];
    }
  }
  return null;
}

/** Longest run of closed days (a weekend plus holidays). */
const MAX_CLOSED_DAYS = 14;

/** When the newest post-market that is over ended, UTC seconds. */
export function postMarketEnd(session: DailySession, seconds: number): number | null {
  const { timeZone, tradingDay } = session;
  const local = zoneParts(timeZone, seconds);
  for (let offset = 0; offset > -MAX_CLOSED_DAYS; offset -= 1) {
    const date = shiftDate(local, offset);
    const hours = tradingDay?.(...date);
    if (!hours) continue;
    const end = zoneWallClock(timeZone, ...date, postMarketClose(hours));
    if (end <= seconds) return end;
  }
  return null;
}

const postMarketClose = ({ closeMinutes }: UsTradingDay) =>
  closeMinutes < REGULAR_CLOSE ? EARLY_POST_MARKET_CLOSE : POST_MARKET_CLOSE;

/** The phases that begin on a calendar date (`day` days after 1970-01-01), in order. */
function phasesOf(session: DailySession, day: number): StockPhaseSpan[] {
  let byDate = datePhases.get(session);
  if (!byDate) datePhases.set(session, (byDate = new Map()));
  let spans = byDate.get(day);
  if (!spans) {
    // The night before goes on after midnight; the phase still began then.
    const evening = phaseEdges(session, day - 1).pop()!;
    const [midnight, ...later] = phaseEdges(session, day);
    spans = [evening.phase === midnight.phase ? evening : midnight, ...later];
    byDate.set(day, spans);
  }
  return spans;
}

function phaseEdges({ timeZone, tradingDay }: DailySession, day: number): StockPhaseSpan[] {
  const utc = new Date(day * DAY_SECONDS * 1000);
  const local = { year: utc.getUTCFullYear(), month: utc.getUTCMonth() + 1, day: utc.getUTCDate() };
  const date = shiftDate(local, 0);
  const hours = tradingDay!(...date);
  const beforeTradingDay = tradingDay!(...shiftDate(local, 1)) !== null;
  const night: StockPhase = beforeTradingDay ? "overnight" : "closed";
  const weekday = utc.getUTCDay();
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
  return edges
    .filter(([, phase], i) => phase !== edges[i - 1]?.[1])
    .map(([minutes, phase]) => ({ phase, start: zoneWallClock(timeZone, ...date, minutes) }));
}
