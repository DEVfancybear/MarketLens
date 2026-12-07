import type { Candle, Timeframe } from "@/types";
export type GoToSelection = { time: number };
export type GoToSelectionDraft = {
  singleDate: string;
  singleTime: string;
};

export function canSelectGoToTime(
  timeframe: Timeframe,
  specificTimeTimeframes: readonly string[],
): boolean {
  return specificTimeTimeframes.includes(timeframe);
}
export type ElementAnchor = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};
export type ChartTimeZoneId = "exchange" | string;
export type ChartTimeZoneOption = {
  id: ChartTimeZoneId;
  label: string;
  timeZone?: string;
};

export const EXCHANGE_TIME_ZONE_ID = "exchange";
export const CHART_TIME_ZONE_STORAGE_KEY = "chartTimeZone";
export const CHART_TIME_ZONE_OPTIONS: ChartTimeZoneOption[] = [
  { id: "UTC", label: "UTC", timeZone: "UTC" },
  { id: EXCHANGE_TIME_ZONE_ID, label: "Exchange" },
  { id: "Pacific/Honolulu", label: "Honolulu", timeZone: "Pacific/Honolulu" },
  { id: "America/Anchorage", label: "Anchorage", timeZone: "America/Anchorage" },
  { id: "America/Juneau", label: "Juneau", timeZone: "America/Juneau" },
  { id: "America/Los_Angeles", label: "Los Angeles", timeZone: "America/Los_Angeles" },
  { id: "America/Phoenix", label: "Phoenix", timeZone: "America/Phoenix" },
  { id: "America/Vancouver", label: "Vancouver", timeZone: "America/Vancouver" },
  { id: "America/Denver", label: "Denver", timeZone: "America/Denver" },
  { id: "America/Mexico_City", label: "Mexico City", timeZone: "America/Mexico_City" },
  { id: "America/El_Salvador", label: "San Salvador", timeZone: "America/El_Salvador" },
  { id: "America/Bogota", label: "Bogota", timeZone: "America/Bogota" },
  { id: "America/Chicago", label: "Chicago", timeZone: "America/Chicago" },
  { id: "America/Lima", label: "Lima", timeZone: "America/Lima" },
  { id: "America/Caracas", label: "Caracas", timeZone: "America/Caracas" },
  { id: "America/New_York", label: "New York", timeZone: "America/New_York" },
  { id: "America/Santiago", label: "Santiago", timeZone: "America/Santiago" },
  { id: "America/Toronto", label: "Toronto", timeZone: "America/Toronto" },
  { id: "America/Argentina/Buenos_Aires", label: "Buenos Aires", timeZone: "America/Argentina/Buenos_Aires" },
  { id: "America/Halifax", label: "Halifax", timeZone: "America/Halifax" },
  { id: "America/Sao_Paulo", label: "Sao Paulo", timeZone: "America/Sao_Paulo" },
  { id: "Atlantic/Azores", label: "Azores", timeZone: "Atlantic/Azores" },
  { id: "Atlantic/Reykjavik", label: "Reykjavik", timeZone: "Atlantic/Reykjavik" },
  { id: "Africa/Casablanca", label: "Casablanca", timeZone: "Africa/Casablanca" },
  { id: "Europe/London", label: "London", timeZone: "Europe/London" },
  { id: "Europe/Paris", label: "Paris", timeZone: "Europe/Paris" },
  { id: "Europe/Berlin", label: "Berlin", timeZone: "Europe/Berlin" },
  { id: "Europe/Athens", label: "Athens", timeZone: "Europe/Athens" },
  { id: "Asia/Dubai", label: "Dubai", timeZone: "Asia/Dubai" },
  { id: "Asia/Kolkata", label: "Mumbai", timeZone: "Asia/Kolkata" },
  { id: "Asia/Bangkok", label: "Bangkok", timeZone: "Asia/Bangkok" },
  { id: "Asia/Ho_Chi_Minh", label: "Ho Chi Minh", timeZone: "Asia/Ho_Chi_Minh" },
  { id: "Asia/Singapore", label: "Singapore", timeZone: "Asia/Singapore" },
  { id: "Asia/Hong_Kong", label: "Hong Kong", timeZone: "Asia/Hong_Kong" },
  { id: "Asia/Shanghai", label: "Shanghai", timeZone: "Asia/Shanghai" },
  { id: "Asia/Tokyo", label: "Tokyo", timeZone: "Asia/Tokyo" },
  { id: "Asia/Seoul", label: "Seoul", timeZone: "Asia/Seoul" },
  { id: "Australia/Sydney", label: "Sydney", timeZone: "Australia/Sydney" },
  { id: "Pacific/Auckland", label: "Auckland", timeZone: "Pacific/Auckland" },
];

export function nearestCandleIndex(candles: Candle[], timeSec: number): number | null {
  if (candles.length === 0) return null;
  let lo = 0;
  let hi = candles.length - 1;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const t = candles[mid].time;
    if (t === timeSec) return mid;
    if (t < timeSec) lo = mid + 1;
    else hi = mid - 1;
  }
  if (lo <= 0) return 0;
  if (lo >= candles.length) return candles.length - 1;
  const before = candles[lo - 1];
  const after = candles[lo];
  return Math.abs(before.time - timeSec) <= Math.abs(after.time - timeSec)
    ? lo - 1
    : lo;
}

export function firstCandleIndexAtOrAfter(
  candles: Candle[],
  timeSec: number,
): number | null {
  if (candles.length === 0) return null;
  let lo = 0;
  let hi = candles.length - 1;
  let result = candles.length;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (candles[mid].time >= timeSec) {
      result = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  return result < candles.length ? result : null;
}

export function centeredLogicalRange(
  targetIndex: number,
  currentRange: { from: number; to: number } | null,
  fallbackSpan: number,
): { from: number; to: number } {
  const currentSpan =
    currentRange &&
    Number.isFinite(currentRange.from) &&
    Number.isFinite(currentRange.to) &&
    currentRange.to > currentRange.from
      ? currentRange.to - currentRange.from
      : fallbackSpan;
  const span = Math.max(10, currentSpan);
  return {
    from: targetIndex - span / 2,
    to: targetIndex + span / 2,
  };
}

/**
 * Time used to find the bar of a navigation target. Intraday bars are found by
 * the instant. Daily and longer bars are stamped at midnight of their date in
 * the data time zone (MT5: UTC) while targets are dates in the chart or
 * exchange zone, so the target's calendar date is mapped to that midnight:
 * YTD in UTC+7 then starts on the Jan bar, not the Dec 31 bar (TradingView
 * shows the first bar of the year, measured 2026-12-04).
 */
export function barLookupTime(
  timeSec: number,
  intervalSec: number,
  targetTimeZone?: string,
  dataTimeZone = "UTC",
): number {
  if (intervalSec < 86_400) return timeSec;
  const date = formatDateInput(timeSec * 1000, targetTimeZone);
  return parseLocalDateTime(date, "00:00", dataTimeZone) ?? timeSec;
}

/**
 * Index of the bar that contains `timeSec` (a bar covers [time, time + interval)),
 * otherwise the first bar after it. Range shortcuts start on a trading-day
 * boundary, which on weekly bars falls inside the week bar (TradingView shows
 * that week) and on intraday bars may fall in a session gap (next bar).
 */
export function barIndexAtTime(
  candles: Candle[],
  timeSec: number,
  intervalSec: number,
): number | null {
  if (candles.length === 0) return null;
  const before = lastCandleIndexAtOrBefore(candles, timeSec);
  if (before != null && candles[before].time + intervalSec > timeSec) return before;
  return firstCandleIndexAtOrAfter(candles, timeSec);
}

export function lastCandleIndexAtOrBefore(
  candles: Candle[],
  timeSec: number,
): number | null {
  let lo = 0;
  let hi = candles.length - 1;
  let result = -1;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (candles[mid].time <= timeSec) {
      result = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return result >= 0 ? result : null;
}

/**
 * Viewport for a date-range shortcut (1D ... All). TradingView fills the chart
 * from the first bar of the range to the newest bar and keeps the chart's
 * right offset (measured: rightOffset stays 10 after every shortcut).
 */
export function dateRangeLogicalRange(
  fromIndex: number,
  lastIndex: number,
  rightOffset: number,
): { from: number; to: number } {
  const first = Math.max(0, Math.min(fromIndex, lastIndex));
  return {
    from: first - 0.5,
    to: lastIndex + Math.max(0, Number.isFinite(rightOffset) ? rightOffset : 0),
  };
}

/** Go to > Custom range: exactly the selected bars, no right offset. */
export function customRangeLogicalRange(
  startIndex: number,
  endIndex: number,
): { from: number; to: number } {
  const from = Math.min(startIndex, endIndex);
  const to = Math.max(startIndex, endIndex);
  return { from: from - 0.5, to: to + 0.5 };
}

/** TradingView's Go to time list: every 15 minutes of the day. */
export const GO_TO_TIME_OPTIONS: readonly string[] = Array.from(
  { length: 96 },
  (_, index) =>
    `${String(Math.floor(index / 4)).padStart(2, "0")}:${String((index % 4) * 15).padStart(2, "0")}`,
);

/** First year of the 20-year block the Go to year picker shows (2020 - 2039). */
export function goToYearBlockStart(year: number): number {
  return Math.floor(year / 20) * 20;
}

export function isValidDateDraft(date: string): boolean {
  return parseDateDraft(date, "00:00") != null;
}

export function isValidTimeDraft(time: string): boolean {
  return parseDateDraft("2000-01-01", time) != null;
}

type DateTimeParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function parseDateDraft(date: string, time: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  if (!/^\d{2}:\d{2}$/.test(time)) return null;
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(time);
  if (!dateMatch || !timeMatch) return null;
  const parts = {
    year: Number(dateMatch[1]),
    month: Number(dateMatch[2]),
    day: Number(dateMatch[3]),
    hour: Number(timeMatch[1]),
    minute: Number(timeMatch[2]),
  };
  if (parts.month < 1 || parts.month > 12) return null;
  if (parts.day < 1 || parts.day > daysInMonth(parts.year, parts.month)) return null;
  if (parts.hour > 23 || parts.minute > 59) return null;
  return parts;
}

/** One formatter per time zone: the toolbar's UTC offset is resolved every render. */
const zonedPartFormats = new Map<string, Intl.DateTimeFormat>();

function zonedPartFormat(timeZone?: string): Intl.DateTimeFormat {
  const key = timeZone ?? "";
  let format = zonedPartFormats.get(key);
  if (!format) {
    const options: Intl.DateTimeFormatOptions = {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    };
    if (timeZone) options.timeZone = timeZone;
    format = new Intl.DateTimeFormat("en-US", options);
    zonedPartFormats.set(key, format);
  }
  return format;
}

function zonedParts(date: Date, timeZone?: string): DateTimeParts {
  const parts = zonedPartFormat(timeZone).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

export function chartTimeZoneToIntlTimeZone(
  timeZoneId: ChartTimeZoneId = EXCHANGE_TIME_ZONE_ID,
  exchangeTimeZone?: string,
): string | undefined {
  if (timeZoneId !== EXCHANGE_TIME_ZONE_ID) return timeZoneId;
  // "Exchange" is resolved by the backend time-navigation contract. Keep a
  // browser-local fallback while the catalog is loading or if an older
  // backend does not provide the optional field.
  return exchangeTimeZone && isSupportedChartTimeZone(exchangeTimeZone)
    ? exchangeTimeZone
    : undefined;
}

export function isSupportedChartTimeZone(value: string): boolean {
  if (value === EXCHANGE_TIME_ZONE_ID) return true;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function timeZoneOffsetMinutes(date: Date, timeZone?: string): number {
  if (!timeZone) return -date.getTimezoneOffset();
  const parts = zonedParts(date, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return Math.round((asUtc - date.getTime()) / 60000);
}

export function parseLocalDateTime(
  date: string,
  time: string,
  timeZone?: string,
): number | null {
  const parts = parseDateDraft(date, time);
  if (!parts) return null;
  if (!timeZone) {
    const parsed = new Date(`${date}T${time}:00`);
    const value = parsed.getTime();
    return Number.isFinite(value) ? Math.floor(value / 1000) : null;
  }

  const wallTimeAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    0,
    0,
  );
  let utcMs = wallTimeAsUtc;
  for (let i = 0; i < 4; i++) {
    const offset = timeZoneOffsetMinutes(new Date(utcMs), timeZone);
    const nextUtcMs = wallTimeAsUtc - offset * 60 * 1000;
    if (Math.abs(nextUtcMs - utcMs) < 1000) {
      utcMs = nextUtcMs;
      break;
    }
    utcMs = nextUtcMs;
  }
  return Number.isFinite(utcMs) ? Math.floor(utcMs / 1000) : null;
}

export function formatDateInput(timeMs: number, timeZone?: string): string {
  const parts = zonedParts(new Date(timeMs), timeZone);
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(
    parts.day,
  ).padStart(2, "0")}`;
}

export function formatTimeInput(timeMs: number, timeZone?: string): string {
  const parts = zonedParts(new Date(timeMs), timeZone);
  return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(
    2,
    "0",
  )}`;
}

export function goToSelectionDraft(
  selection: GoToSelection,
  timeZone?: string,
): GoToSelectionDraft {
  const timeMs = selection.time * 1000;
  return {
    singleDate: formatDateInput(timeMs, timeZone),
    singleTime: formatTimeInput(timeMs, timeZone),
  };
}

export function formatGoToMarkerLabel(
  timeSec: number,
  timeZone?: string,
  withTime = true,
): string {
  const date = new Date(timeSec * 1000);
  const options = timeZone ? { timeZone } : undefined;
  const weekday = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    ...options,
  }).format(date);
  const month = new Intl.DateTimeFormat("en-US", {
    month: "short",
    ...options,
  }).format(date);
  const parts = zonedParts(date, timeZone);
  const day = String(parts.day).padStart(2, "0");
  const year = String(parts.year).slice(-2);
  const dateLine = `${weekday} ${day} ${month} '${year}`;
  return withTime
    ? `${dateLine}\n${formatTimeInput(date.getTime(), timeZone)}`
    : dateLine;
}

export function formatUtcOffset(date = new Date(), timeZone?: string): string {
  const offsetMinutes = timeZoneOffsetMinutes(date, timeZone);
  if (offsetMinutes === 0) return "UTC";
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  const hours = Math.floor(abs / 60);
  const minutes = abs % 60;
  return minutes === 0
    ? `UTC${sign}${hours}`
    : `UTC${sign}${hours}:${String(minutes).padStart(2, "0")}`;
}

export type CalendarCell = {
  key: string;
  date: string;
  day: number;
  inMonth: boolean;
  timeMs: number;
};

export function calendarCells(year: number, monthIndex: number): CalendarCell[] {
  const first = new Date(year, monthIndex, 1);
  const start = new Date(first);
  const mondayBasedOffset = (first.getDay() + 6) % 7;
  start.setDate(first.getDate() - mondayBasedOffset);
  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i++) {
    const date = new Date(start);
    date.setDate(start.getDate() + i);
    const timeMs = date.getTime();
    cells.push({
      key: `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`,
      date: formatDateInput(timeMs),
      day: date.getDate(),
      inMonth: date.getMonth() === monthIndex,
      timeMs,
    });
  }
  return cells;
}
