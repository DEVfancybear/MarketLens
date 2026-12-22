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
import type { MarketCandle, MarketQuote, MarketSymbol, RegularSessionQuote } from "@/types";
import { usTradingDay, type UsTradingDay } from "./usMarketCalendar";

const DAY_SECONDS = 86_400;

export interface DailyChangeReference {
  /** Close of the previous finished daily bar. */
  prevClose: number;
  /** Open time (sec) of the bar `prevClose` belongs to. */
  barTime: number;
  /** Quote time (sec) from which a newer finished bar exists and the reference must be reloaded. */
  validUntil: number;
  /** US stocks: when the regular session the quote belongs to closes (sec). */
  closesAt?: number;
  /** That session once it closed and a later bar proves its last price. */
  regular?: RegularSessionQuote;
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
   * Regular session of a local calendar date, or null when the market is
   * closed (weekend, holiday). When set, Chg keeps measuring the last
   * finished session against the one before it until the next open, like
   * TradingView's stock Chg: before 09:30 New York, and all day on a holiday,
   * it still shows the previous session's change. The close of each day comes
   * from here (13:00 on early-close days), not from `closeHour`.
   */
  tradingDay?: (year: number, month: number, day: number) => UsTradingDay | null;
  /** Weekdays without trading, for a session that has no `tradingDay`. */
  closedOn?: (year: number, month: number, day: number) => boolean;
}

/** TradingView's forex/CFD trading day: it ends at 17:00 America/New_York. */
export const NEW_YORK_FX_SESSION: DailySession = { timeZone: "America/New_York", closeHour: 17 };

/**
 * FXCM forex is closed at Christmas, on the Monday after a Sunday 25 December.
 * TradingView lists that one holiday for FX:EURUSD and none for OANDA's forex
 * and metals or FX:US30 (read 2026-12-22); FX:EURUSD has no bar on 2022-12-26.
 */
const FXCM_FOREX_SESSION: DailySession = {
  ...NEW_YORK_FX_SESSION,
  closedOn: (year, month, day) =>
    month === 12 && (day === 25 || (day === 26 && weekdayOf(year, month, day) === 1)),
};

/** US stocks: NYSE/Nasdaq regular session, 09:30-16:00 America/New_York, holidays skipped. */
export const NEW_YORK_STOCK_SESSION: DailySession = {
  timeZone: "America/New_York",
  closeHour: 16,
  tradingDay: usTradingDay,
};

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

/**
 * The symbol's trading day on any feed: `dailySessionFor` on MT5, the New York
 * day for the same classes elsewhere, else null (crypto: the UTC day).
 */
export function tradingSessionFor(
  symbol: Pick<MarketSymbol, "provider" | "assetClass" | "quote"> | undefined,
): DailySession | null {
  const session = dailySessionFor(symbol);
  if (session) return session;
  if (symbol?.provider === "fxcm" && symbol.assetClass === "forex") return FXCM_FOREX_SESSION;
  return symbol && NEW_YORK_CLOSE_CLASSES.has(symbol.assetClass) ? NEW_YORK_FX_SESSION : null;
}

const zoneFormatters = new Map<string, Intl.DateTimeFormat>();

export function zoneParts(timeZone: string, seconds: number) {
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
export function zoneWallClock(timeZone: string, year: number, month: number, day: number, minutes: number): number {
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

/** Local calendar date `offset` days from `local`, as [year, month, day]. */
export function shiftDate(local: { year: number; month: number; day: number }, offset: number) {
  const date = new Date(Date.UTC(local.year, local.month - 1, local.day + offset));
  return [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()] as const;
}

/** Day of week (0 = Sunday) of a calendar date. */
function weekdayOf(year: number, month: number, day: number): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** Whether the trading day named after a calendar date trades: 17:00 New York classes and US stocks. */
export function tradesOn(session: DailySession, year: number, month: number, day: number): boolean {
  if (session.tradingDay) return session.tradingDay(year, month, day) !== null;
  const weekday = weekdayOf(year, month, day);
  return weekday !== 0 && weekday !== 6 && !session.closedOn?.(year, month, day);
}

/** Longest run of closed days the search spans (a weekend plus holidays). */
const MAX_CLOSED_DAYS = 14;

/**
 * The session close a quote at `seconds` is measured from, and the time from
 * which a newer one applies. Without `tradingDay`: the newest `closeHour`
 * at or before the quote. With it: the close of the trading day before the
 * newest open at or before the quote, valid until the next open; `regular`
 * is the session of that open.
 */
export function sessionCloseBounds(
  session: DailySession,
  seconds: number,
): { close: number; next: number; regular?: { open: number; close: number } } {
  const { timeZone, tradingDay } = session;
  const local = zoneParts(timeZone, seconds);
  if (!tradingDay) {
    const closeAt = (offset: number) =>
      zoneWallClock(timeZone, ...shiftDate(local, offset), session.closeHour * 60);
    const today = closeAt(0);
    return today <= seconds ? { close: today, next: closeAt(1) } : { close: closeAt(-1), next: today };
  }
  const sessionAt = (offset: number) => {
    const date = shiftDate(local, offset);
    const day = tradingDay(...date);
    return day
      ? {
          open: zoneWallClock(timeZone, ...date, day.openMinutes),
          close: zoneWallClock(timeZone, ...date, day.closeMinutes),
        }
      : null;
  };
  let anchor = 0;
  let regular: ReturnType<typeof sessionAt> = null;
  for (; anchor > -MAX_CLOSED_DAYS; anchor -= 1) {
    const day = sessionAt(anchor);
    if (day && day.open <= seconds) {
      regular = day;
      break;
    }
  }
  let close = Number.NaN;
  for (let offset = anchor - 1; offset > anchor - MAX_CLOSED_DAYS; offset -= 1) {
    const day = sessionAt(offset);
    if (day) {
      close = day.close;
      break;
    }
  }
  let next = Number.NaN;
  for (let offset = anchor + 1; offset < anchor + MAX_CLOSED_DAYS; offset += 1) {
    const day = sessionAt(offset);
    if (day) {
      next = day.open;
      break;
    }
  }
  return { close, next, ...(regular && { regular }) };
}

/**
 * The trading day containing `seconds`, as `[start, next)` UTC seconds:
 *  - no session (crypto, Binance): the UTC calendar day, like TradingView's
 *    crypto day;
 *  - a session with a `tradingDay` calendar (US stocks): the New York calendar
 *    day, so pre-market bars start the day they trade on;
 *  - any other session (forex, metals, indices, commodities): from one
 *    `closeHour` to the next (17:00 New York, DST-aware), where TradingView
 *    starts the forex day. Measured on tradingview.com 2026-12-21 (FX:USDJPY
 *    5m/4H): its session breaks sit on the first bar at or after 22:00 UTC.
 */
export function tradingDayBounds(
  session: DailySession | null,
  seconds: number,
): { start: number; next: number } {
  if (!session) {
    const start = Math.floor(seconds / DAY_SECONDS) * DAY_SECONDS;
    return { start, next: start + DAY_SECONDS };
  }
  if (session.tradingDay) {
    const local = zoneParts(session.timeZone, seconds);
    return {
      start: zoneWallClock(session.timeZone, local.year, local.month, local.day, 0),
      next: zoneWallClock(session.timeZone, ...shiftDate(local, 1), 0),
    };
  }
  const { close, next } = sessionCloseBounds(session, seconds);
  return { start: close, next };
}

/**
 * The hours of that trading day whose bars make up TradingView's daily bar, as
 * `[open, close)` UTC seconds: the whole day, for US stocks only the regular
 * session. Null on a date the stock market is closed.
 */
export function tradingHours(
  session: DailySession | null,
  seconds: number,
): { open: number; close: number } | null {
  if (!session?.tradingDay) {
    const { start, next } = tradingDayBounds(session, seconds);
    return { open: start, close: next };
  }
  const { year, month, day } = zoneParts(session.timeZone, seconds);
  const hours = session.tradingDay(year, month, day);
  return (
    hours && {
      open: zoneWallClock(session.timeZone, year, month, day, hours.openMinutes),
      close: zoneWallClock(session.timeZone, year, month, day, hours.closeMinutes),
    }
  );
}

/**
 * Whether a price at `seconds` belongs in the symbol's daily bar: always, but
 * for US stocks only during the regular session. Weeks and months are made of
 * the same days.
 */
export function inTradingHours(session: DailySession | null, seconds: number): boolean {
  if (!session?.tradingDay) return true;
  const hours = tradingHours(session, seconds);
  return !!hours && seconds >= hours.open && seconds < hours.close;
}

/**
 * The newest moment up to `end` at which the market traded: the last regular
 * close of a US stock, the last close before a forex weekend or holiday, else
 * `end` itself.
 */
export function lastMarketClose(session: DailySession | null, end: number): number {
  if (!session) return end;
  const { timeZone, tradingDay, closeHour } = session;
  const local = zoneParts(timeZone, end);
  if (tradingDay) {
    for (let offset = 0; offset > -MAX_CLOSED_DAYS; offset -= 1) {
      const date = shiftDate(local, offset);
      const hours = tradingDay(...date);
      const close = hours && zoneWallClock(timeZone, ...date, hours.closeMinutes);
      if (close && close <= end) return close;
    }
    return end;
  }
  // The day that is running at `end`, or that closes right then.
  const closeOn = (offset: number) =>
    zoneWallClock(timeZone, ...shiftDate(local, offset), closeHour * 60);
  const running = closeOn(0) >= end ? 0 : 1;
  if (tradesOn(session, ...shiftDate(local, running))) return end;
  for (let offset = running - 1; offset > running - MAX_CLOSED_DAYS; offset -= 1) {
    if (tradesOn(session, ...shiftDate(local, offset))) return closeOn(offset);
  }
  return end;
}

/**
 * The bars a symbol's Chg is read from: five days of them. US stocks need half
 * hours, no longer bar starts at the 09:30 open. The symbol details read the
 * same windows, so the server's cache is shared.
 */
export function sessionReferenceWindow(session: Pick<DailySession, "tradingDay">) {
  return session.tradingDay
    ? ({ timeframe: "30m", limit: 240, barSeconds: 1_800 } as const)
    : ({ timeframe: "1H", limit: 120, barSeconds: 3_600 } as const);
}

type ReferenceBar = Pick<MarketCandle, "time" | "open" | "close">;

/** The finished session's prices; null until a bar after its close shows that they are final. */
function finishedSession(
  bars: readonly ReferenceBar[],
  hours: { open: number; close: number },
  prevClose: number,
): RegularSessionQuote | null {
  if (!bars.some((bar) => bar.time >= hours.close)) return null;
  const traded = bars.filter(({ time, close }) => time >= hours.open && time < hours.close && close > 0);
  if (!traded.length) return null;
  const last = traded[traded.length - 1].close;
  const change = last - prevClose;
  return { open: traded[0].open, last, change, changePct: (change / prevClose) * 100 };
}

/**
 * Previous-session close from intraday bars (`sessionReferenceWindow`) for a
 * symbol whose trading day ends at a wall-clock hour: the close of the newest
 * bar that finished by the last session close at or before the quote. A weekend quote (Friday's last
 * tick) resolves to Thursday's close; the first Sunday tick to Friday's.
 * Returns null when the window cannot prove that close yet (no bar ends at the
 * boundary and none opened after it), so the caller retries instead of
 * caching an older hour's price for a whole day.
 */
export function sessionChangeReference(
  bars: readonly ReferenceBar[],
  quoteTime: number,
  session: DailySession,
): DailyChangeReference | null {
  const { close: boundary, next, regular: hours } = sessionCloseBounds(session, quoteTime);
  if (!Number.isFinite(boundary) || !Number.isFinite(next)) return null;
  const { barSeconds } = sessionReferenceWindow(session);
  let best: ReferenceBar | null = null;
  let seenAfter = false;
  for (const bar of bars) {
    if (!Number.isFinite(bar.close) || bar.close <= 0) continue;
    if (bar.time >= boundary) {
      seenAfter = true;
      continue;
    }
    if (bar.time + barSeconds > boundary) continue;
    if (!best || bar.time > best.time) best = bar;
  }
  if (!best) return null;
  if (best.time + barSeconds < boundary && !seenAfter) return null;
  const reference = { prevClose: best.close, barTime: best.time, validUntil: next };
  if (!hours) return reference;
  const regular = quoteTime >= hours.close ? finishedSession(bars, hours, best.close) : null;
  return { ...reference, closesAt: hours.close, ...(regular && { regular }) };
}

export function referenceCoversQuote(
  reference: DailyChangeReference,
  quoteTime: number,
): boolean {
  return quoteTime < reference.validUntil;
}

/** The stock's session closed, but the reference was read before that. */
export function referenceMissesClose(reference: DailyChangeReference, quoteTime: number): boolean {
  return reference.closesAt !== undefined && quoteTime >= reference.closesAt && !reference.regular;
}

/** The quote as TradingView lists it: outside its regular session a US stock keeps that session's close and change. */
export function listedQuote<Quote extends MarketQuote | undefined>(quote: Quote): Quote {
  if (!quote?.regular) return quote;
  const { last, change, changePct } = quote.regular;
  return { ...quote, last, change, changePct };
}

/** Fill `change` / `changePct` from the reference; unknown change stays NaN ("—" in the UI). */
export function withDailyChange(
  quote: MarketQuote,
  reference: DailyChangeReference | null | undefined,
): MarketQuote {
  if (!reference || !Number.isFinite(quote.last)) {
    return {
      ...quote,
      change: Number.NaN,
      changePct: Number.NaN,
      prevClose: undefined,
      regular: undefined,
    };
  }
  const change = quote.last - reference.prevClose;
  const closed = reference.closesAt !== undefined && quoteTimeSeconds(quote) >= reference.closesAt;
  return {
    ...quote,
    change,
    changePct: (change / reference.prevClose) * 100,
    prevClose: reference.prevClose,
    regular: closed ? reference.regular : undefined,
  };
}
