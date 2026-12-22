/**
 * Live ticks of a backend feed (MT5, Binance) on the forming bar.
 *
 * The feed's history (MT5 rates, Binance klines) is the source of truth for
 * every bar, and the active chart re-reads the latest bars every few seconds
 * (`historyPolicy`). Between two reads TradingView-style charts still move the
 * last candle on every tick, so a live tick:
 *
 *  - extends the forming bar (close = price, high/low widened) while the tick
 *    is inside that bar's period;
 *  - opens the immediately following bar when the tick crosses its boundary,
 *    exactly like the MT5 terminal does (open = first price).
 *
 * It never creates a bar that is not adjacent to the last history bar (weekend,
 * session break, stale history): those wait for the next history read, which
 * also overwrites every value set here. MT5 OHLC is Bid-based, as are its
 * ticks; a Binance tick is a trade price (bid = ask = price).
 */
import { TF_SECONDS, type MarketCandle, type Timeframe } from "../../types";
import { shiftDate, zoneParts, type DailySession } from "./dailyChange";

export interface BarTick {
  /** Chart price of the tick (MT5 Bid, Binance trade price). */
  price: number;
  /** Tick market time in seconds, the same clock as the feed's bar times. */
  timeSec: number;
  /**
   * Volume the tick adds to its bar: the traded quantity on Binance. Omitted
   * for MT5, whose bar volume is a tick count (one per tick).
   */
  volume?: number;
}

const DAY_SECONDS = 86_400;

/**
 * Start of the bar that follows the bar opened at `barTime`. A month opens at
 * 00:00 UTC on the 1st, or on FXCM a few hours before it (17:00 New York).
 */
export function nextBarTime(barTime: number, timeframe: Timeframe): number {
  if (timeframe !== "1M") return barTime + TF_SECONDS[timeframe];
  const inMonth = new Date((barTime + DAY_SECONDS / 2) * 1000);
  const first = (offset: number) =>
    Date.UTC(inMonth.getUTCFullYear(), inMonth.getUTCMonth() + offset, 1) / 1000;
  return first(1) - (first(0) - barTime);
}

/**
 * Bars of a day and longer are opened from a tick only where they open at 00:00
 * UTC (MT5, Binance). FXCM's open at 17:00 New York, an hour off after a clock
 * change; those appear with the next history read.
 */
function opensBarsFromTicks(timeframe: Timeframe, lastTime: number): boolean {
  return TF_SECONDS[timeframe] < DAY_SECONDS || lastTime % DAY_SECONDS === 0;
}

/** Longest run of closed days between two sessions (a weekend plus holidays). */
const MAX_CLOSED_DAYS = 14;

/** The MT5 bar (1D, 1W from Sunday, 1M) that holds a calendar date's session. */
function sessionBarTime(timeframe: Timeframe, year: number, month: number, day: number): number {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (timeframe === "1W") date.setUTCDate(day - date.getUTCDay());
  if (timeframe === "1M") date.setUTCDate(1);
  return date.getTime() / 1000;
}

/**
 * The bar of a day or longer that a regular-session price of a US stock opens:
 * the one of its date, when the series ends with the session before it. Null
 * while that bar is there, or when history is behind.
 */
export function openingSessionBar(
  series: readonly MarketCandle[],
  timeframe: Timeframe,
  tick: BarTick,
  session: DailySession,
  countVolume = true,
): MarketCandle | null {
  const last = series[series.length - 1];
  if (!last || !session.tradingDay || !Number.isFinite(tick.price) || tick.price <= 0) return null;
  const date = zoneParts(session.timeZone, tick.timeSec);
  const time = sessionBarTime(timeframe, date.year, date.month, date.day);
  if (time <= last.time) return null;
  for (let offset = -1; offset > -MAX_CLOSED_DAYS; offset -= 1) {
    const before = shiftDate(date, offset);
    if (!session.tradingDay(...before)) continue;
    return sessionBarTime(timeframe, ...before) === last.time
      ? firstPriceBar(time, tick, countVolume, last)
      : null;
  }
  return null;
}

function firstPriceBar(
  time: number,
  tick: BarTick,
  countVolume: boolean,
  last: MarketCandle,
): MarketCandle {
  const { price } = tick;
  return {
    time,
    open: price,
    high: price,
    low: price,
    close: price,
    volume: countVolume ? tickVolume(tick) : 0,
    closed: last.closed,
  };
}

/**
 * The candle to upsert for one live tick, or null when the tick must not touch
 * the series. `countVolume` adds the tick's volume to the bar; re-applying a
 * tick that history may already contain passes false.
 */
export function tickBarUpdate(
  series: readonly MarketCandle[],
  timeframe: Timeframe,
  tick: BarTick,
  countVolume = true,
): MarketCandle | null {
  const last = series[series.length - 1];
  const { price, timeSec } = tick;
  if (!last || !Number.isFinite(price) || price <= 0 || !Number.isFinite(timeSec)) {
    return null;
  }
  const added = countVolume ? tickVolume(tick) : 0;
  if (timeSec < last.time) return null;

  const nextTime = nextBarTime(last.time, timeframe);
  if (timeSec < nextTime) {
    const high = Math.max(last.high, price);
    const low = Math.min(last.low, price);
    const volume = last.volume + added;
    if (high === last.high && low === last.low && price === last.close && volume === last.volume) {
      return null;
    }
    // Keep `closed` as the history bar had it: the series merge lets a
    // `closed: false` bar win over history, which would stop the next history
    // read from correcting this tick-built value.
    return { ...last, high, low, close: price, volume };
  }

  if (!opensBarsFromTicks(timeframe, last.time)) return null;
  // Inside the following bar's period, wherever its bars are anchored: MT5
  // bars sit on UTC multiples, session-built 2H/4H bars on 17:00 New York.
  if (timeSec >= nextBarTime(nextTime, timeframe)) return null;
  return firstPriceBar(nextTime, tick, countVolume, last);
}

/** One tick for MT5 (tick volume), the traded quantity for Binance. */
function tickVolume(tick: BarTick): number {
  return tick.volume !== undefined && Number.isFinite(tick.volume) && tick.volume >= 0
    ? tick.volume
    : 1;
}
