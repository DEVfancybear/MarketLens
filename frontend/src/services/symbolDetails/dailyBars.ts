/**
 * Daily bars of the symbol details panel (TradingView's widget under the
 * watchlist), built from the feed's own 1D and 1H history.
 *
 * TradingView's forex/CFD day closes at 17:00 New York (`tradingDayBounds`), a
 * US stock's daily bar holds the regular session only. FXCM's D1 bars match the
 * first; Exness ones open at 00:00 UTC, which moved gold's 1 month performance
 * by 1.7 points. So an MT5 symbol's days are summed from intraday bars
 * (`sessionDayBars`). The current day always is, which also rolls it over at
 * the right moment.
 */
import type { MarketCandle } from "@/types";
import { tradingDayBounds, tradingHours, type DailySession } from "../market-data/dailyChange";

export const DAY_SECONDS = 86_400;

/** `time` is 00:00 UTC of the bar's trading date. */
export type DetailBar = Pick<
  MarketCandle,
  "time" | "open" | "high" | "low" | "close" | "volume"
>;

const dateOf = (seconds: number) => Math.floor(seconds / DAY_SECONDS) * DAY_SECONDS;
/** A bar opening from 20:00 UTC on (17:00 New York, both DST states) is the next date's. */
const barDate = (openTime: number) => dateOf(openTime + 4 * 3_600);
/** 0 = Sunday (1970-01-01 was a Thursday). */
const weekday = (date: number) => (date / DAY_SECONDS + 4) % 7;

function joinBars(first: DetailBar, second: DetailBar): DetailBar {
  return {
    time: second.time,
    open: first.open,
    high: Math.max(first.high, second.high),
    low: Math.min(first.low, second.low),
    close: second.close,
    volume: first.volume + second.volume,
  };
}

/**
 * The feed's 1D bars as trading days. Only the 17:00 New York classes have a
 * Sunday evening that belongs to Monday; a symbol that trades on Saturday
 * (Exness `XAUUSD247`) keeps its weekend days. FXCM also sends a bar that opens
 * on Saturday evening, a few ticks of a closed market: TradingView has none.
 */
export function tradingDayBars(
  candles: readonly MarketCandle[],
  session: DailySession | null,
): DetailBar[] {
  const bars = candles.map(({ time, open, high, low, close, volume }) => ({
    time: barDate(time),
    open,
    high,
    low,
    close,
    volume,
  }));
  const sundayIsMonday =
    session !== null && !session.tradingDay && !bars.some((bar) => weekday(bar.time) === 6);
  if (!sundayIsMonday) return bars;
  const days: DetailBar[] = [];
  let sunday: DetailBar | null = null;
  for (const [i, bar] of bars.entries()) {
    if (weekday(bar.time) === 0) {
      if (weekday(dateOf(candles[i].time)) === 6) continue;
      sunday = { ...bar, time: bar.time + DAY_SECONDS };
      continue;
    }
    if (sunday && sunday.time !== bar.time) days.push(sunday);
    days.push(sunday && sunday.time === bar.time ? joinBars(sunday, bar) : bar);
    sunday = null;
  }
  if (sunday) days.push(sunday);
  return days;
}

/** 00:00 UTC of the trading date a quote at `seconds` belongs to. */
export function tradingDate(session: DailySession | null, seconds: number): number {
  const { start, next } = tradingDayBounds(session, seconds);
  // The 17:00 New York day is named after the date it closes on.
  return dateOf(session && !session.tradingDay ? next : start);
}

/**
 * Trading days summed from sorted intraday bars. The bars must not cross the
 * day's hours: 4H bars from the API start at 17:00 New York, stocks need 30m.
 */
export function sessionDayBars(
  bars: readonly MarketCandle[],
  session: DailySession | null,
): DetailBar[] {
  const days: DetailBar[] = [];
  let next = Number.NEGATIVE_INFINITY;
  let time = 0;
  let hours: { open: number; close: number } | null = null;
  for (const bar of bars) {
    if (bar.time >= next) {
      ({ next } = tradingDayBounds(session, bar.time));
      time = tradingDate(session, bar.time);
      hours = tradingHours(session, bar.time);
    }
    if (!hours || bar.time < hours.open || bar.time >= hours.close) continue;
    const last = days[days.length - 1];
    if (last?.time === time) {
      days[days.length - 1] = { ...joinBars(last, bar), time };
    } else {
      const { open, high, low, close, volume } = bar;
      days.push({ time, open, high, low, close, volume });
    }
  }
  return days;
}

/** `older` continued by `newer`, which wins from its first day on. */
export function joinDays(
  older: readonly DetailBar[],
  newer: readonly DetailBar[],
): readonly DetailBar[] {
  if (!newer.length) return older;
  return [...older.filter((bar) => bar.time < newer[0].time), ...newer];
}

/** The trading day containing `seconds`, summed from intraday bars; null without any. */
export function currentDayBar(
  bars: readonly MarketCandle[],
  session: DailySession | null,
  seconds: number,
): DetailBar | null {
  const { start, next } = tradingDayBounds(session, seconds);
  return sessionDayBars(bars.filter((bar) => bar.time >= start && bar.time < next), session)[0] ?? null;
}

/** `days` ending in the current day, whose close is the live `price` when there is one. */
export function withCurrentDay(
  days: readonly DetailBar[],
  current: DetailBar | null,
  price: number | undefined,
): DetailBar[] {
  const finished = current ? days.filter((bar) => bar.time < current.time) : days.slice(0, -1);
  const last = current ?? days[days.length - 1];
  if (!last) return [];
  if (price === undefined || !Number.isFinite(price)) return [...finished, last];
  return [
    ...finished,
    {
      ...last,
      close: price,
      high: Math.max(last.high, price),
      low: Math.min(last.low, price),
    },
  ];
}

/** TradingView's "Avg. volume (30D)": the last 30 daily bars, today's included. */
export function averageVolume(days: readonly DetailBar[], length = 30): number {
  if (days.length < length) return Number.NaN;
  return days.slice(-length).reduce((sum, bar) => sum + bar.volume, 0) / length;
}

/** Highest high and lowest low of the last 365 calendar days; null while those are still being read. */
export function yearRange(
  days: readonly DetailBar[],
  complete: boolean,
): { low: number; high: number } | null {
  const last = days[days.length - 1];
  if (!last) return null;
  const from = last.time - 365 * DAY_SECONDS;
  if (!complete && days[0].time > from) return null;
  let { low, high } = last;
  for (const bar of days) {
    if (bar.time < from) continue;
    low = Math.min(low, bar.low);
    high = Math.max(high, bar.high);
  }
  return { low, high };
}

const VOLUME_UNITS = [
  [1e12, "T"],
  [1e9, "B"],
  [1e6, "M"],
  [1e3, "K"],
] as const;

/** "91.11 K" with TradingView's narrow no-break space. */
export function formatVolume(value: number): string {
  if (!Number.isFinite(value)) return "—";
  for (const [size, unit] of VOLUME_UNITS) {
    // 999,995 already rounds to "1.00 M".
    if (value >= size * 0.999995) return `${(value / size).toFixed(2)}\u202f${unit}`;
  }
  return String(Math.round(value * 100) / 100);
}
