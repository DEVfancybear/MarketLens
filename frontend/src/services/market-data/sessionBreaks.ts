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
import type { LineStyle } from "@/types/drawing";
import {
  dailySessionFor,
  NEW_YORK_FX_SESSION,
  tradingDayBounds,
  type DailySession,
} from "./dailyChange";

/** Colour (hex, alpha in #rrggbbaa), thickness and line style of the breaks. */
export interface SessionBreaksStyle {
  color: string;
  width: 1 | 2 | 3 | 4;
  style: LineStyle;
}

/** TradingView's default: #4985E7 at 100%, 1 px, dashed. */
export const DEFAULT_SESSION_BREAKS_STYLE: SessionBreaksStyle = {
  color: "#4985e7",
  width: 1,
  style: "dashed",
};

const HEX_COLOR = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i;
const LINE_STYLES: ReadonlySet<string> = new Set(["solid", "dashed", "dotted"]);

/** A stored style with unknown or missing fields replaced by the default. */
export function normalizeSessionBreaksStyle(
  value: unknown,
  fallback: SessionBreaksStyle = DEFAULT_SESSION_BREAKS_STYLE,
): SessionBreaksStyle {
  if (!value || typeof value !== "object" || Array.isArray(value)) return fallback;
  const record = value as Record<string, unknown>;
  const color = typeof record.color === "string" && HEX_COLOR.test(record.color)
    ? record.color.toLowerCase()
    : fallback.color;
  const width = record.width === 1 || record.width === 2 || record.width === 3 || record.width === 4
    ? record.width
    : fallback.width;
  const style = typeof record.style === "string" && LINE_STYLES.has(record.style)
    ? (record.style as LineStyle)
    : fallback.style;
  return { color, width, style };
}

/**
 * Dash pattern in CSS pixels, starting with a dash at the pane top. Measured
 * on tradingview.com: dashed 5w on / 6w off (1 px: 5/6); dotted see
 * SESSION_BREAK_DOTTED.
 */
export function sessionBreakDash(style: SessionBreaksStyle): readonly number[] {
  const w = style.width;
  if (style.style === "dashed") return [5 * w, 6 * w];
  if (style.style === "dotted") return [SESSION_BREAK_DOTTED.on * w, SESSION_BREAK_DOTTED.off * w];
  return [];
}

/** TradingView's dotted session break, in multiples of the width. */
export const SESSION_BREAK_DOTTED = { on: 1, off: 3 } as const;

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
