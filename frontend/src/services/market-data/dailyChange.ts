/**
 * Daily change for backend feed quotes (MT5, Binance), the way TradingView's
 * watchlist computes "Chg" and "Chg%": last price minus the close of the
 * previous daily session (Binance: the previous UTC day).
 *
 * Feed ticks carry only bid/ask (or a trade price), so the reference close
 * comes from the feed's D1 history (the same source the chart uses). The reference is the close of the
 * newest D1 bar that had already finished when the quote was printed:
 *  - weekday: yesterday's bar,
 *  - weekend (last tick is Friday): Thursday's bar, like TradingView,
 *  - a stale D1 window that misses today's bar still resolves to yesterday.
 * Bar and tick times share the sidecar's time base, so no server-offset math.
 *
 * MT5 forex, metals, indices and commodities instead use TradingView's trading
 * day, which closes at 17:00 New York, and US stocks the regular 16:00 New
 * York close, not the broker's D1 boundary (`dailySessionFor`,
 * `sessionChangeReference`).
 * That math reads MT5 times as UTC, which holds for Exness (server time GMT+0).
 */
import type { MarketCandle, MarketQuote, MarketSymbol } from "@/types";

const DAY_SECONDS = 86_400;

export interface DailyChangeReference {
  /** Close of the previous finished daily bar. */
  prevClose: number;
  /** Open time (sec) of the bar `prevClose` belongs to. */
  barTime: number;
  /** Quote time (sec) from which a newer finished bar exists and the reference must be reloaded. */
  validUntil: number;
}

export function quoteTimeSeconds(quote: Pick<MarketQuote, "timestamp">): number {
  return quote.timestamp >= 100_000_000_000 ? quote.timestamp / 1000 : quote.timestamp;
}

/** Resolve the previous-session close for a quote printed at `quoteTime` (sec). */
export function dailyChangeReference(
  dailyBars: readonly Pick<MarketCandle, "time" | "close">[],
  quoteTime: number,
): DailyChangeReference | null {
  let best: Pick<MarketCandle, "time" | "close"> | null = null;
  for (const bar of dailyBars) {
    if (!Number.isFinite(bar.close) || bar.close <= 0) continue;
    if (bar.time + DAY_SECONDS > quoteTime) continue;
    if (!best || bar.time > best.time) best = bar;
  }
  if (!best) return null;
  return {
    prevClose: best.close,
    barTime: best.time,
    validUntil: best.time + 2 * DAY_SECONDS,
  };
}

/**
 * A trading day that closes at a wall-clock time in a time zone, the way
 * TradingView's forex and CFD symbols do (17:00 New York, DST-aware).
 */
export interface DailySession {
  timeZone: string;
  closeHour: number;
  /**
   * Local minutes after midnight at which a weekday's regular session opens.
   * When set, Chg keeps measuring the last finished session against the one
   * before it until the next open, like TradingView's stock Chg: before
   * 09:30 New York it still shows the previous day's change. Weekends skip.
   */
  openMinutes?: number;
}

/** TradingView's forex/CFD trading day: it ends at 17:00 America/New_York. */
export const NEW_YORK_FX_SESSION: DailySession = { timeZone: "America/New_York", closeHour: 17 };

/** US stocks: regular session 09:30-16:00 America/New_York. */
export const NEW_YORK_STOCK_SESSION: DailySession = {
  timeZone: "America/New_York",
  closeHour: 16,
  openMinutes: 9 * 60 + 30,
};

const HOUR_SECONDS = 3_600;

/**
 * MT5 asset classes whose TradingView day ends at 17:00 New York. Measured on
 * 2026-12-11 against TradingView's own Chg: OANDA forex, XAUUSD, US30USD,
 * Pepperstone NAS100 and TVC:USOIL all close their day there, and Exness
 * pauses every index, energy and metal CFD 17:00-18:00 New York, so its last
 * price before the pause is that close.
 * Crypto is left out: TradingView's crypto day is the UTC day, like the Exness
 * D1 bar.
 */
const NEW_YORK_CLOSE_CLASSES: ReadonlySet<MarketSymbol["assetClass"]> = new Set([
  "forex",
  "metal",
  "index",
  "commodity",
]);

/**
 * The trading day a symbol's Chg is measured over, or null when the broker's
 * own D1 bar already matches TradingView (crypto: 00:00 UTC on both).
 * Exness D1 bars close at 00:00 server time (UTC), but TradingView closes the
 * forex, metal, index and commodity day at 17:00 New York, which moved
 * EURAUD's previous close by ~27 pips (+0.11% vs TradingView's +0.27%).
 * US stocks (every Exness stock CFD is a USD listing) use the regular
 * 16:00 New York close: Exness extended hours put its D1 close at 19:00 New
 * York, and TradingView's Chg ignores pre- and post-market prices.
 */
export function dailySessionFor(
  symbol: Pick<MarketSymbol, "provider" | "assetClass" | "quote"> | undefined,
): DailySession | null {
  if (!symbol || symbol.provider !== "mt5") return null;
  if (NEW_YORK_CLOSE_CLASSES.has(symbol.assetClass)) return NEW_YORK_FX_SESSION;
  if (symbol.assetClass === "stock" && symbol.quote === "USD") return NEW_YORK_STOCK_SESSION;
  return null;
}

const zoneFormatters = new Map<string, Intl.DateTimeFormat>();

function zoneParts(timeZone: string, seconds: number) {
  let formatter = zoneFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    zoneFormatters.set(timeZone, formatter);
  }
  const parts: Record<string, number> = {};
  for (const part of formatter.formatToParts(seconds * 1000)) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  return parts as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

/** UTC seconds of local `minutes` after midnight on the zone's calendar day `year-month-day`. */
function zoneWallClock(timeZone: string, year: number, month: number, day: number, minutes: number): number {
  const naive = Date.UTC(year, month - 1, day, 0, minutes) / 1000;
  let utc = naive;
  // Two passes settle the zone offset across a DST change.
  for (let i = 0; i < 2; i += 1) {
    const p = zoneParts(timeZone, utc);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000;
    utc = naive - (asUtc - utc);
  }
  return utc;
}

/**
 * Newest local wall-clock `minutes` at or before `seconds`, and the one
 * after it; `weekdays` skips Saturdays and Sundays.
 */
function wallClockBounds(
  timeZone: string,
  minutes: number,
  seconds: number,
  weekdays = false,
): { at: number; next: number } {
  const local = zoneParts(timeZone, seconds);
  const day = (offset: number) => {
    const date = new Date(Date.UTC(local.year, local.month - 1, local.day + offset));
    const weekday = date.getUTCDay();
    if (weekdays && (weekday === 0 || weekday === 6)) return null;
    return zoneWallClock(timeZone, date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), minutes);
  };
  let at = Number.NaN;
  let offset = 0;
  for (; offset > -8; offset -= 1) {
    const candidate = day(offset);
    if (candidate !== null && candidate <= seconds) {
      at = candidate;
      break;
    }
  }
  let next = Number.NaN;
  for (let ahead = offset + 1; ahead < offset + 9; ahead += 1) {
    const candidate = day(ahead);
    if (candidate !== null && candidate > at) {
      next = candidate;
      break;
    }
  }
  return { at, next };
}

/**
 * The session close a quote at `seconds` is measured from, and the time from
 * which a newer one applies: the newest close at or before the quote or, for
 * a session with `openMinutes`, the newest close before the last weekday open.
 */
export function sessionCloseBounds(
  session: DailySession,
  seconds: number,
): { close: number; next: number } {
  const closeMinutes = session.closeHour * 60;
  if (session.openMinutes === undefined) {
    const { at, next } = wallClockBounds(session.timeZone, closeMinutes, seconds);
    return { close: at, next };
  }
  const open = wallClockBounds(session.timeZone, session.openMinutes, seconds, true);
  return { close: wallClockBounds(session.timeZone, closeMinutes, open.at).at, next: open.next };
}

/**
 * Previous-session close from H1 bars for a symbol whose trading day ends at
 * a wall-clock hour: the close of the newest hour bar that finished by the
 * last session close at or before the quote. A weekend quote (Friday's last
 * tick) resolves to Thursday's close; the first Sunday tick to Friday's.
 * Returns null when the window cannot prove that close yet (no bar ends at the
 * boundary and none opened after it), so the caller retries instead of
 * caching an older hour's price for a whole day.
 */
export function sessionChangeReference(
  hourBars: readonly Pick<MarketCandle, "time" | "close">[],
  quoteTime: number,
  session: DailySession,
): DailyChangeReference | null {
  const { close: boundary, next } = sessionCloseBounds(session, quoteTime);
  let best: Pick<MarketCandle, "time" | "close"> | null = null;
  let seenAfter = false;
  for (const bar of hourBars) {
    if (!Number.isFinite(bar.close) || bar.close <= 0) continue;
    if (bar.time >= boundary) {
      seenAfter = true;
      continue;
    }
    if (bar.time + HOUR_SECONDS > boundary) continue;
    if (!best || bar.time > best.time) best = bar;
  }
  if (!best) return null;
  if (best.time + HOUR_SECONDS < boundary && !seenAfter) return null;
  return { prevClose: best.close, barTime: best.time, validUntil: next };
}

export function referenceCoversQuote(
  reference: DailyChangeReference,
  quoteTime: number,
): boolean {
  return quoteTime < reference.validUntil;
}

/** Fill `change` / `changePct` from the reference; unknown change stays NaN ("—" in the UI). */
export function withDailyChange(
  quote: MarketQuote,
  reference: DailyChangeReference | null | undefined,
): MarketQuote {
  if (!reference || !Number.isFinite(quote.last)) {
    return { ...quote, change: Number.NaN, changePct: Number.NaN, prevClose: undefined };
  }
  const change = quote.last - reference.prevClose;
  return {
    ...quote,
    change,
    changePct: (change / reference.prevClose) * 100,
    prevClose: reference.prevClose,
  };
}
