/**
 * TradingView's "Seasonals" chart: the last three calendar years on one
 * January-December axis, each as percent from the close of its first daily bar
 * (checked on 2026-12-22, BINANCE:BTCUSDT 2025 -7.34%, 2026 -48.85%).
 */
import { DAY_SECONDS, type DetailBar } from "./dailyBars";

export const SEASONAL_YEARS = 3;
/** Last day index of the axis: every year is laid on a leap calendar. */
export const LAST_DAY = 365;

export interface SeasonalPoint {
  /** 0 = Jan 1, 59 = Feb 29, 365 = Dec 31. */
  day: number;
  percent: number;
}

export interface SeasonalYear {
  year: number;
  points: SeasonalPoint[];
}

/** Day index of a month (0-11) and date in the leap calendar. */
export function leapDay(month: number, date: number): number {
  return (Date.UTC(2024, month, date) - Date.UTC(2024, 0, 1)) / 1000 / DAY_SECONDS;
}

/** "23 Jun" for day 174. */
export function leapDayLabel(day: number): string {
  const date = new Date(Date.UTC(2024, 0, 1 + day));
  const month = date.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  return `${date.getUTCDate()} ${month}`;
}

/**
 * Newest year first. `complete` = the history is not still being filled: until
 * then a year that does not start in January has no known base and is left out.
 */
export function seasonalYears(days: readonly DetailBar[], complete: boolean): SeasonalYear[] {
  const years = new Map<number, { base: number; points: SeasonalPoint[] }>();
  for (const bar of days) {
    const date = new Date(bar.time * 1000);
    const year = date.getUTCFullYear();
    let entry = years.get(year);
    if (!entry) {
      if (!complete && date.getUTCMonth() > 0) continue;
      entry = { base: bar.close, points: [] };
      years.set(year, entry);
    }
    if (!(entry.base > 0)) continue;
    entry.points.push({
      day: leapDay(date.getUTCMonth(), date.getUTCDate()),
      percent: (bar.close / entry.base - 1) * 100,
    });
  }
  return [...years]
    .map(([year, { points }]) => ({ year, points }))
    .sort((a, b) => b.year - a.year)
    .slice(0, SEASONAL_YEARS);
}

/** The year's value on `day`: its newest point at or before it, none past its end. */
export function seasonalPointAt(year: SeasonalYear, day: number): SeasonalPoint | undefined {
  const { points } = year;
  if (!points.length || day > points[points.length - 1].day + 3) return undefined;
  return points.findLast((point) => point.day <= day);
}
