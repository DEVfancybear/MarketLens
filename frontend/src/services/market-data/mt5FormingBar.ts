/**
 * Live MT5 bid ticks on the forming bar.
 *
 * MT5 chart history (rates) is the source of truth for every bar, and the
 * active chart re-reads the latest bars every few seconds (`historyPolicy`).
 * Between two reads TradingView-style charts still move the last candle on
 * every tick, so a live bid tick:
 *
 *  - extends the forming bar (close = bid, high/low widened) while the tick is
 *    inside that bar's period;
 *  - opens the immediately following intraday bar when the tick crosses its
 *    boundary, exactly like the MT5 terminal does (open = first bid).
 *
 * It never creates a bar that is not adjacent to the last rates bar (weekend,
 * session break, stale history): those wait for the next rates read, which also
 * overwrites every value set here. MT5 OHLC is Bid-based, as are these ticks.
 */
import { TF_SECONDS, type MarketCandle, type Timeframe } from "../../types";

export interface Mt5BarTick {
  /** Bid price (MT5 bars are Bid-based). */
  bid: number;
  /** Tick market time in seconds, the same clock as MT5 bar times. */
  timeSec: number;
}

/** Start of the bar that follows the bar opened at `barTime`. */
export function nextMt5BarTime(barTime: number, timeframe: Timeframe): number {
  if (timeframe === "1M") {
    const open = new Date(barTime * 1000);
    return Date.UTC(open.getUTCFullYear(), open.getUTCMonth() + 1, 1) / 1000;
  }
  return barTime + TF_SECONDS[timeframe];
}

/**
 * Daily and longer MT5 bars follow broker sessions and calendars (weekly bars
 * open on Sunday, monthly on the 1st), so only intraday bars are opened from a
 * tick; longer bars appear with the next rates read.
 */
function opensBarsFromTicks(timeframe: Timeframe): boolean {
  return TF_SECONDS[timeframe] < 86_400;
}

/**
 * The candle to upsert for one live tick, or null when the tick must not touch
 * the series. `countVolume` adds the tick to the bar's tick volume; re-applying
 * a tick that rates may already contain passes false.
 */
export function mt5TickBarUpdate(
  series: readonly MarketCandle[],
  timeframe: Timeframe,
  tick: Mt5BarTick,
  countVolume = true,
): MarketCandle | null {
  const last = series[series.length - 1];
  const { bid, timeSec } = tick;
  if (!last || !Number.isFinite(bid) || bid <= 0 || !Number.isFinite(timeSec)) {
    return null;
  }
  if (timeSec < last.time) return null;

  const nextTime = nextMt5BarTime(last.time, timeframe);
  if (timeSec < nextTime) {
    const high = Math.max(last.high, bid);
    const low = Math.min(last.low, bid);
    const volume = last.volume + (countVolume ? 1 : 0);
    if (high === last.high && low === last.low && bid === last.close && volume === last.volume) {
      return null;
    }
    // Keep `closed` as the rates bar had it: the series merge lets a
    // `closed: false` bar win over history, which would stop the next rates
    // read from correcting this tick-built value.
    return { ...last, high, low, close: bid, volume };
  }

  if (!opensBarsFromTicks(timeframe)) return null;
  const step = TF_SECONDS[timeframe];
  if (Math.floor(timeSec / step) * step !== nextTime) return null;
  return {
    time: nextTime,
    open: bid,
    high: bid,
    low: bid,
    close: bid,
    volume: countVolume ? 1 : 0,
    closed: last.closed,
  };
}
