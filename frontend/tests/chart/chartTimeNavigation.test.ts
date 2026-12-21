import assert from "node:assert/strict";
import { test } from "node:test";
import type { UTCTimestamp } from "lightweight-charts";

import type { Candle } from "../../src/types/market";
import {
  makeTickMarkFormatter,
  makeTimeFormatter,
} from "../../src/components/chart/chartTheme";
import {
  barIndexAtTime,
  calendarCells,
  canSelectGoToTime,
  barLookupTime,
  chartTimeZoneToIntlTimeZone,
  centeredLogicalRange,
  customRangeLogicalRange,
  dateRangeLogicalRange,
  EXCHANGE_TIME_ZONE_ID,
  firstCandleIndexAtOrAfter,
  formatDateInput,
  formatGoToMarkerLabel,
  formatTimeInput,
  formatUtcOffset,
  GO_TO_TIME_OPTIONS,
  goToSelectionDraft,
  goToYearBlockStart,
  isValidDateDraft,
  isSupportedChartTimeZone,
  isValidTimeDraft,
  lastCandleIndexAtOrBefore,
  nearestCandleIndex,
  parseLocalDateTime,
} from "../../src/components/chart/chartTimeNavigation";

function candles(count: number, start = 1000, step = 60): Candle[] {
  return Array.from({ length: count }, (_, index) => {
    const value = 10 + index;
    return {
      time: start + index * step,
      open: value,
      high: value + 1,
      low: value - 1,
      close: value,
      volume: 100,
    };
  });
}

test("nearest candle search clamps and chooses the closest candle", () => {
  const data = candles(4, 1000, 60);

  assert.equal(nearestCandleIndex(data, 1000), 0);
  assert.equal(nearestCandleIndex(data, 1070), 1);
  assert.equal(nearestCandleIndex(data, 500), 0);
  assert.equal(nearestCandleIndex(data, 9999), 3);
});

test("go-to date selects the first candle at or after the requested time", () => {
  const data = candles(4, 1000, 60);

  assert.equal(firstCandleIndexAtOrAfter(data, 1000), 0);
  assert.equal(firstCandleIndexAtOrAfter(data, 1001), 1);
  assert.equal(firstCandleIndexAtOrAfter(data, 1120), 2);
  assert.equal(firstCandleIndexAtOrAfter(data, 9999), null);
  assert.equal(firstCandleIndexAtOrAfter([], 1000), null);
});

// TradingView lands Go to on the bar containing the time: 09:15 on 1H is the
// 09:00 bar (measured 2026-12-04), including inside the newest bar.
test("go-to lands on the bar that contains the requested time", () => {
  const hourly = candles(4, 0, 3600);
  assert.equal(barIndexAtTime(hourly, 3600 + 900, 3600), 1);
  assert.equal(barIndexAtTime(hourly, 3 * 3600 + 1800, 3600), 3);
  assert.equal(barIndexAtTime(hourly, 9 * 3600, 3600), null);
});

test("daily bars are found by the calendar date of the target", () => {
  // Jan 1 00:00 in UTC+7 is Dec 31 17:00 UTC; MT5 stamps the Jan 1 bar 00:00 UTC.
  const target = Date.UTC(2025, 11, 31, 17, 0, 0) / 1000;
  assert.equal(
    barLookupTime(target, 86_400, "Asia/Ho_Chi_Minh"),
    Date.UTC(2026, 0, 1) / 1000,
  );
  // Intraday targets keep the instant.
  assert.equal(barLookupTime(target, 3600, "Asia/Ho_Chi_Minh"), target);
  // New York: Jan 1 00:00 there is 05:00 UTC, still the Jan 1 bar.
  assert.equal(
    barLookupTime(Date.UTC(2026, 0, 1, 5, 0, 0) / 1000, 604_800, "America/New_York"),
    Date.UTC(2026, 0, 1) / 1000,
  );
});

test("go-to logical range preserves current zoom span", () => {
  assert.deepEqual(centeredLogicalRange(50, { from: 10, to: 30 }, 100), {
    from: 40,
    to: 60,
  });
  assert.deepEqual(centeredLogicalRange(5, null, 20), {
    from: -5,
    to: 15,
  });
});

// TradingView keeps the zoom on Go to > Date and centres the target bar
// (measured 2026-12-04); it no longer zooms in to ~34 bars.
test("go-to date keeps the zoom and centres the target bar", () => {
  assert.deepEqual(centeredLogicalRange(50, { from: 0, to: 180 }, 120), {
    from: -40,
    to: 140,
  });
});

test("zone validation reuses the formatter without accepting empty or invalid zones", () => {
  formatDateInput(0);
  assert.equal(isSupportedChartTimeZone(""), false);
  assert.equal(isSupportedChartTimeZone("unknown/invalid"), false);
  assert.equal(isSupportedChartTimeZone("exchange"), true);
  assert.equal(isSupportedChartTimeZone("Asia/Ho_Chi_Minh"), true);
  assert.equal(isSupportedChartTimeZone("Asia/Ho_Chi_Minh"), true);
});

test("range shortcuts start at the bar containing the range start", () => {
  const weekly = candles(5, 0, 604_800);
  // A start inside the second week shows that week (TradingView 5Y on 1W).
  assert.equal(barIndexAtTime(weekly, 604_800 + 86_400 * 3, 604_800), 1);
  // A start in a session gap falls through to the next bar.
  const gapped: Candle[] = [...candles(2, 1000, 60), ...candles(2, 5000, 60)];
  assert.equal(barIndexAtTime(gapped, 3000, 60), 2);
  assert.equal(barIndexAtTime(gapped, 999_999, 60), null);
  assert.equal(lastCandleIndexAtOrBefore(gapped, 3000), 1);
  assert.equal(lastCandleIndexAtOrBefore(gapped, 10), null);
});

test("range shortcuts fill to the newest bar and keep the right offset", () => {
  assert.deepEqual(dateRangeLogicalRange(100, 400, 8), { from: 99.5, to: 408 });
  assert.deepEqual(dateRangeLogicalRange(-3, 400, 8), { from: -0.5, to: 408 });
  assert.deepEqual(dateRangeLogicalRange(10, 20, Number.NaN), { from: 9.5, to: 20 });
});

test("custom range shows exactly the selected bars", () => {
  assert.deepEqual(customRangeLogicalRange(10, 40), { from: 9.5, to: 40.5 });
  assert.deepEqual(customRangeLogicalRange(40, 10), { from: 9.5, to: 40.5 });
});

test("go-to time list and calendar helpers match TradingView", () => {
  assert.equal(GO_TO_TIME_OPTIONS.length, 96);
  assert.equal(GO_TO_TIME_OPTIONS[1], "00:15");
  assert.equal(GO_TO_TIME_OPTIONS[95], "23:45");
  assert.equal(goToYearBlockStart(2026), 2020);
  assert.equal(goToYearBlockStart(2040), 2040);
  assert.equal(isValidDateDraft("2026-02-28"), true);
  assert.equal(isValidDateDraft("2026-02-31"), false);
  assert.equal(isValidDateDraft("2026-13-01"), false);
  assert.equal(isValidTimeDraft("23:59"), true);
  assert.equal(isValidTimeDraft("24:00"), false);
});

test("local date time parser rejects incomplete drafts", () => {
  assert.equal(parseLocalDateTime("2026-07-04", "08:30") != null, true);
  assert.equal(parseLocalDateTime("2026-7-4", "08:30"), null);
  assert.equal(parseLocalDateTime("2026-07-04", "8:30"), null);
});

test("date time parser supports selected chart time zones", () => {
  assert.equal(
    parseLocalDateTime("2026-07-01", "00:00", "UTC"),
    Date.UTC(2026, 6, 1, 0, 0, 0, 0) / 1000,
  );
  assert.equal(
    parseLocalDateTime("2026-07-01", "00:00", "America/New_York"),
    Date.UTC(2026, 6, 1, 4, 0, 0, 0) / 1000,
  );
});

test("date time formatting follows the selected chart time zone", () => {
  const timeMs = Date.UTC(2026, 6, 1, 4, 0, 0, 0);

  assert.equal(formatDateInput(timeMs, "America/New_York"), "2026-07-01");
  assert.equal(formatTimeInput(timeMs, "America/New_York"), "00:00");
  assert.equal(formatUtcOffset(new Date(timeMs), "America/New_York"), "UTC-4");
  assert.equal(formatUtcOffset(new Date(timeMs), "UTC"), "UTC");
});

test("go-to selection draft restores the last applied date and time", () => {
  const selected = parseLocalDateTime(
    "2026-07-02",
    "00:00",
    "Asia/Ho_Chi_Minh",
  );
  assert.notEqual(selected, null);
  assert.deepEqual(
    goToSelectionDraft(
      { time: selected! },
      "Asia/Ho_Chi_Minh",
    ),
    { singleDate: "2026-07-02", singleTime: "00:00" },
  );
});

test("specific Go-to time follows backend timeframe capabilities", () => {
  const allowed = ["1m", "5m", "1H", "2H"];
  assert.equal(canSelectGoToTime("1m", allowed), true);
  assert.equal(canSelectGoToTime("2H", allowed), true);
  assert.equal(canSelectGoToTime("4H", allowed), false);
  assert.equal(canSelectGoToTime("1D", allowed), false);
});

test("calendar grid always returns six weeks", () => {
  const cells = calendarCells(2026, 6);

  assert.equal(cells.length, 42);
  assert.equal(cells.some((cell) => cell.date === "2026-07-04"), true);
});

test("go-to marker label matches TradingView-style date chip", () => {
  const time = new Date(2026, 6, 1, 0, 0, 0, 0).getTime() / 1000;

  assert.equal(formatGoToMarkerLabel(time), "Wed 01 Jul '26\n00:00");
  // Daily and longer bars: the chip shows the date only.
  assert.equal(formatGoToMarkerLabel(time, undefined, false), "Wed 01 Jul '26");
});

test("go-to marker label can render in selected time zone", () => {
  const time = Date.UTC(2026, 6, 1, 4, 0, 0, 0) / 1000;

  assert.equal(
    formatGoToMarkerLabel(time, "America/New_York"),
    "Wed 01 Jul '26\n00:00",
  );
});

test("an existing go-to marker epoch reformats when the selected time zone changes", () => {
  const time = Date.UTC(2026, 6, 24, 20, 45, 0, 0) / 1000;

  assert.equal(
    formatGoToMarkerLabel(time, "UTC"),
    "Fri 24 Jul '26\n20:45",
  );
  assert.equal(
    formatGoToMarkerLabel(time, "Asia/Ho_Chi_Minh"),
    "Sat 25 Jul '26\n03:45",
  );
});

test("chart crosshair and time-axis labels follow the Go-to time zone", () => {
  const time = Date.UTC(2026, 5, 30, 17, 15, 0, 0) / 1000;
  const backendExchangeTimeZone = "Asia/Ho_Chi_Minh";
  const timeZone = chartTimeZoneToIntlTimeZone(
    EXCHANGE_TIME_ZONE_ID,
    backendExchangeTimeZone,
  );
  assert.equal(timeZone, backendExchangeTimeZone);
  const tickFormatter = makeTickMarkFormatter(timeZone);

  assert.equal(parseLocalDateTime("2026-07-01", "00:15", timeZone), time);
  assert.equal(
    formatGoToMarkerLabel(time, timeZone),
    "Wed 01 Jul '26\n00:15",
  );
  // TradingView crosshair label (measured 2026-12-10 on 1m, 15m, 4h, 1D, 1W, 1M):
  // weekday, zero-padded day, month, 'yy, then two spaces and HH:mm intraday.
  assert.equal(makeTimeFormatter("15m", timeZone)(time), "Wed 01 Jul '26  00:15");
  assert.equal(makeTimeFormatter("15m", "UTC")(time), "Tue 30 Jun '26  17:15");
  assert.equal(makeTimeFormatter("1D", "UTC")(time), "Tue 30 Jun '26");
  // The day mark on the time axis is the day alone ("9", "10"), like TradingView.
  assert.equal(
    tickFormatter(
      time as UTCTimestamp,
      2 as Parameters<typeof tickFormatter>[1],
      "en-US",
    ),
    "1",
  );
  assert.equal(
    tickFormatter(
      time as UTCTimestamp,
      3 as Parameters<typeof tickFormatter>[1],
      "en-US",
    ),
    "00:15",
  );
});

test("explicit timezone selection overrides the backend Exchange timezone", () => {
  assert.equal(
    chartTimeZoneToIntlTimeZone("UTC", "Asia/Ho_Chi_Minh"),
    "UTC",
  );
  assert.equal(
    chartTimeZoneToIntlTimeZone(EXCHANGE_TIME_ZONE_ID, "not/a-zone"),
    undefined,
  );
});
