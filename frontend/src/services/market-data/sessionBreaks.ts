/**
 * TradingView's "Session breaks" (Chart settings → Events): a vertical line in
 * front of the first bar of every trading day on intraday charts.
 *
 * Measured on tradingview.com 2026-12-21:
 *  - off by default; colour #4985E7, 1px, dashed (5 on / 6 off from the pane
 *    top), the same in every theme;
 *  - FX:USDJPY 5m and 4H: one line per day on the first bar at or after 17:00
 *    New York (22:00 UTC in winter), including the Sunday reopen; none at the
 *    UTC midnight label;
 *  - BINANCE:BTCUSDT 1h: lines at 00:00 UTC;
 *  - 1D: no lines;
 *  - the line sits half a bar spacing left of the first bar's centre, i.e.
 *    between the last bar of the old day and the first bar of the new one.
 */
import type { MarketSymbol } from "@/types";
import {
  dailySessionFor,
  NEW_YORK_FX_SESSION,
  tradingDayBounds,
  type DailySession,
} from "./dailyChange";

export const SESSION_BREAK_STYLE = {
  color: "#4985e7",
  lineWidth: 1,
  dash: [5, 6] as readonly [number, number],
} as const;

/** Asset classes whose TradingView day starts at 17:00 New York, whatever the feed. */
const NEW_YORK_DAY_CLASSES: ReadonlySet<MarketSymbol["assetClass"]> = new Set([
  "forex",
  "metal",
  "index",
  "commodity",
]);

/**
 * The trading day used to place session breaks: the one the watchlist's Chg
 * already uses for MT5 (`dailySessionFor`), the New York day for forex-like
 * classes of other feeds, else the UTC day (crypto).
 */
export function sessionBreakSessionFor(
  symbol: Pick<MarketSymbol, "provider" | "assetClass" | "quote"> | undefined,
): DailySession | null {
  const session = dailySessionFor(symbol);
  if (session) return session;
  return symbol && NEW_YORK_DAY_CLASSES.has(symbol.assetClass) ? NEW_YORK_FX_SESSION : null;
}

/**
 * Open times (sec) of the bars that start a new trading day, in order. The
 * first bar never does (its previous day is not loaded). Bars must be sorted
 * by time; the zone math runs once per day, not once per bar.
 */
export function sessionBreakTimes(
  candles: readonly { time: number }[],
  session: DailySession | null,
): number[] {
  const breaks: number[] = [];
  let start = Number.NaN;
  let next = Number.NaN;
  for (const candle of candles) {
    const time = candle.time;
    if (time >= start && time < next) continue;
    const hadDay = Number.isFinite(start);
    ({ start, next } = tradingDayBounds(session, time));
    if (!Number.isFinite(start) || !Number.isFinite(next) || next <= start) {
      // An unresolvable day: compare by the bar itself from here on.
      start = time;
      next = time + 1;
    }
    if (hadDay) breaks.push(time);
  }
  return breaks;
}

/** Session breaks are shown on intraday intervals only (TradingView: none on 1D and above). */
export function sessionBreaksApply(intervalSeconds: number): boolean {
  return Number.isFinite(intervalSeconds) && intervalSeconds < 86_400;
}
