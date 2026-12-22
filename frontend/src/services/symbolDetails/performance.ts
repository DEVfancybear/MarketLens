/**
 * TradingView's "Performance" tiles. Checked on 2026-12-22 against its own
 * daily bars (BINANCE:BTCUSDT, OANDA:XAUUSD, NASDAQ:AAPL), equal to 0.00%:
 * the base is the OPEN of the newest daily bar dated N calendar days or more
 * before the last bar; YTD starts at the open of the year's first bar.
 */
import { DAY_SECONDS, type DetailBar } from "./dailyBars";

export type PerformancePeriod = "1W" | "1M" | "3M" | "6M" | "YTD" | "1Y";

const PERIODS: readonly (readonly [PerformancePeriod, number | null])[] = [
  ["1W", 7],
  ["1M", 30],
  ["3M", 90],
  ["6M", 180],
  ["YTD", null],
  ["1Y", 365],
];

export interface PerformanceTile {
  period: PerformancePeriod;
  /** Percent; NaN when the history does not reach back that far. */
  percent: number;
  /** Tile shade: under 5%, under 10%, 10% and more. */
  strength: 1 | 2 | 3;
}

/** `complete` = the days are not still being read, so the first one may start the year. */
export function performanceTiles(days: readonly DetailBar[], complete: boolean): PerformanceTile[] {
  const last = days[days.length - 1];
  return PERIODS.map(([period, length]) => {
    let base: DetailBar | undefined;
    if (last) {
      const newYear = Date.UTC(new Date(last.time * 1000).getUTCFullYear(), 0, 1) / 1000;
      if (length === null) {
        const first = days.findIndex((bar) => bar.time >= newYear);
        if (complete || first > 0) base = days[first];
      } else {
        base = days.findLast((bar) => bar.time <= last.time - length * DAY_SECONDS);
      }
    }
    const percent = last && base && base.open > 0 ? (last.close / base.open - 1) * 100 : Number.NaN;
    const size = Math.abs(percent);
    return { period, percent, strength: size >= 10 ? 3 : size >= 5 ? 2 : 1 };
  });
}
