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
 *  - opens the immediately following intraday bar when the tick crosses its
 *    boundary, exactly like the MT5 terminal does (open = first price).
 *
 * It never creates a bar that is not adjacent to the last history bar (weekend,
 * session break, stale history): those wait for the next history read, which
 * also overwrites every value set here. MT5 OHLC is Bid-based, as are its
 * ticks; a Binance tick is a trade price (bid = ask = price).
 */
import { TF_SECONDS, type MarketCandle, type Timeframe } from "../../types";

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

/** Start of the bar that follows the bar opened at `barTime`. */
export function nextBarTime(barTime: number, timeframe: Timeframe): number {
  if (timeframe === "1M") {
    const open = new Date(barTime * 1000);
    return Date.UTC(open.getUTCFullYear(), open.getUTCMonth() + 1, 1) / 1000;
  }
  return barTime + TF_SECONDS[timeframe];
}

/**
 * Daily and longer bars follow sessions and calendars (MT5 weekly bars open on
 * Sunday, Binance on Monday; monthly on the 1st), so only intraday bars are
 * opened from a tick; longer bars appear with the next history read.
 */
function opensBarsFromTicks(timeframe: Timeframe): boolean {
  return TF_SECONDS[timeframe] < 86_400;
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

  if (!opensBarsFromTicks(timeframe)) return null;
  // Inside the following bar's period, wherever its bars are anchored: MT5
  // bars sit on UTC multiples, session-built 2H/4H bars on 17:00 New York.
  if (timeSec >= nextTime + TF_SECONDS[timeframe]) return null;
  return {
    time: nextTime,
    open: price,
    high: price,
    low: price,
    close: price,
    volume: added,
    closed: last.closed,
  };
}

/** One tick for MT5 (tick volume), the traded quantity for Binance. */
function tickVolume(tick: BarTick): number {
  return tick.volume !== undefined && Number.isFinite(tick.volume) && tick.volume >= 0
    ? tick.volume
    : 1;
}
