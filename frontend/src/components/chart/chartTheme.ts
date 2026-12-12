import type { Theme } from "@/store/uiStore";
import { TF_SECONDS, type Timeframe } from "../../types";
import type { TickMarkFormatter } from "lightweight-charts";

/** TradingView candle colours, the same in both themes (also its legend OHLC values). */
export const CANDLE_UP_COLOR = "#089981";
export const CANDLE_DOWN_COLOR = "#f23645";

/**
 * Canvas-safe mirror of the semantic CSS theme. Keep this contract in sync
 * with globals.css; Lightweight Charts cannot consume CSS variables directly.
 */
export function chartColors(theme: Theme) {
  const dark = theme === "dark";
  return {
    // Pane colours sampled from TradingView's chart canvas (2026-12-09,
    // anonymous and signed-in Supercharts): dark pane #000000, grid #303030;
    // light pane #ffffff, grid #d3d3d3. Axis labels #b8b8b8 / #000000.
    background: dark ? "#000000" : "#ffffff",
    // Axis label text
    text: dark ? "#dbdbdb" : "#0f0f0f",
    axisText: dark ? "#b8b8b8" : "#000000",
    grid: dark ? "#303030" : "#d3d3d3",
    // Pane separators (TradingView draws no price/time scale border)
    border: dark ? "#2e2e2e" : "#e0e0e0",
    // Crosshair line + label box
    crosshair: dark ? "#9598a1" : "#9598a1",
    crosshairLabelBg: dark ? "#4a4a4a" : "#131722",
    // Candles — TradingView's current palette uses the same bull/bear pair
    // in both themes (#089981 / #f23645)
    bull: CANDLE_UP_COLOR,
    bear: CANDLE_DOWN_COLOR,
    volumeBull: "rgba(8,153,129,0.5)",
    volumeBear: "rgba(242,54,69,0.5)",
  };
}

type ZonedTimeParts = {
  weekday: string;
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
};

// Building an Intl.DateTimeFormat is far slower than using one; the axis and
// crosshair format many labels per frame, so keep one per locale/time zone.
const zonedFormats = new Map<string, Intl.DateTimeFormat>();
function zonedFormat(locale: string, timeZone?: string): Intl.DateTimeFormat {
  const key = `${locale}|${timeZone ?? ""}`;
  let format = zonedFormats.get(key);
  if (!format) {
    const options: Intl.DateTimeFormatOptions = {
      weekday: "short",
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    };
    if (timeZone) options.timeZone = timeZone;
    format = new Intl.DateTimeFormat(locale, options);
    zonedFormats.set(key, format);
  }
  return format;
}

function zonedTimeParts(
  date: Date,
  timeZone?: string,
  locale = "en-US",
): ZonedTimeParts {
  const parts = zonedFormat(locale, timeZone).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return {
    weekday: get("weekday"),
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

/** TradingView-style initial candle density, shared by every timeframe. */
export const DEFAULT_BAR_SPACING = 6;

/**
 * TradingView's date text, "Thu 10 Dec '26": weekday, zero-padded day, month,
 * two-digit year (crosshair label on 1m..1M and the Go to chip, measured on
 * tradingview.com 2026-12-10).
 */
export function formatTradingViewDate(timeSec: number, timeZone?: string): string {
  const parts = zonedTimeParts(new Date(timeSec * 1000), timeZone);
  return `${parts.weekday} ${parts.day.padStart(2, "0")} ${parts.month} '${parts.year.slice(-2)}`;
}

/**
 * Crosshair time-tooltip formatter, as TradingView's floating time label:
 * "Thu 10 Dec '26  05:49" intraday, "Tue 08 Sep '26" on daily and longer bars. `timeZone` is the backend-owned
 * IANA display zone from the time-navigation catalog; the timestamp itself
 * remains the UTC Unix coordinate supplied by Lightweight Charts.
 */
export function makeTimeFormatter(tf: Timeframe, timeZone?: string) {
  return timeFormatterForBars(TF_SECONDS[tf] < 86400, timeZone);
}

export function timeFormatterForBars(intraday: boolean, timeZone?: string) {
  return (time: number) => {
    const date = formatTradingViewDate(time, timeZone);
    if (!intraday) return date;
    const parts = zonedTimeParts(new Date(time * 1000), timeZone);
    return `${date}  ${parts.hour}:${parts.minute}`;
  };
}

// Lightweight Charts formats its built-in time scale in UTC. Keep the axis in
// the same selected chart time zone as Go To and the floating crosshair label.
export function makeTickMarkFormatter(timeZone?: string): TickMarkFormatter {
  return (time, tickMarkType, locale) => {
    if (typeof time !== "number") return null;
    const parts = zonedTimeParts(new Date(time * 1000), timeZone, locale || "en-US");
    switch (tickMarkType) {
      case 0: // TickMarkType.Year
        return parts.year;
      case 1: // TickMarkType.Month
        return parts.month;
      case 2: // TickMarkType.DayOfMonth: TradingView prints the day alone ("9", "10")
        return parts.day;
      case 4: // TickMarkType.TimeWithSeconds
        return `${parts.hour}:${parts.minute}:${parts.second}`;
      case 3: // TickMarkType.Time
      default:
        return `${parts.hour}:${parts.minute}`;
    }
  };
}
