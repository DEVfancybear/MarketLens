import assert from "node:assert/strict";
import test from "node:test";
import type { Timeframe } from "../../src/types";
import {
  nextBarCloseTime,
  secondsUntilBarClose,
} from "../../src/components/chart/countdownModel";
import { formatCountdown } from "../../src/components/chart/countdownPresentation";
import {
  NEW_YORK_FX_SESSION,
  NEW_YORK_STOCK_SESSION,
  tradingSessionFor,
} from "../../src/services/market-data/dailyChange";

const utc = (
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
) => Date.UTC(year, month - 1, day, hour, minute, second) / 1000;

test("countdown formats intraday bars like TradingView", () => {
  assert.equal(formatCountdown(59), "00:59");
  assert.equal(formatCountdown(754), "12:34");
  assert.equal(formatCountdown(3600), "01:00:00");
  assert.equal(formatCountdown(14_706), "04:05:06");
  assert.equal(formatCountdown(86_399), "23:59:59");
});

test("from a day on the countdown is days and hours, rounded up", () => {
  // Read off tradingview.com on 2026-12-22 at 13:15:27 UTC.
  assert.equal(formatCountdown(86_400 + 3 * 3600 + 29 * 60), "1d 4h");
  assert.equal(formatCountdown(86_400 + 23 * 3600 + 29 * 60), "2d 0h");
  assert.equal(formatCountdown(86_400), "1d 0h");
  assert.equal(formatCountdown(321_006), "3d 18h");
});

test("bars of a day and longer end with the last session they hold", () => {
  const left = (timeframe: Timeframe, now: number, open: number, session = NEW_YORK_STOCK_SESSION) => {
    const end = nextBarCloseTime(timeframe, now, open, session);
    return end === null ? null : formatCountdown(end - now);
  };
  // NASDAQ:AAPL on tradingview.com at that moment, before Tuesday's open.
  // Thursday closes at 13:00 New York, Friday is Christmas.
  const now = utc(2026, 12, 22, 13, 15, 27);
  assert.equal(left("1D", now, utc(2026, 12, 21)), null);
  assert.equal(left("1W", now, utc(2026, 12, 20)), "2d 5h");
  assert.equal(left("1M", now, utc(2026, 12, 1)), "9d 8h");
  // Tuesday's own bar runs to 16:00 New York, not to midnight UTC.
  assert.equal(left("1D", utc(2026, 12, 22, 15), utc(2026, 12, 22)), "06:00:00");
  assert.equal(left("1D", utc(2026, 12, 22, 21), utc(2026, 12, 22)), null);
  // Shorter bars run on through the night.
  assert.equal(left("1H", utc(2026, 12, 22, 21, 30), utc(2026, 12, 22, 21)), "30:00");

  // A forex week ends on Friday at 17:00 New York; its days end with the bar.
  assert.equal(left("1W", now, utc(2026, 12, 20), NEW_YORK_FX_SESSION), "3d 9h");
  assert.equal(left("1D", now, utc(2026, 12, 22), NEW_YORK_FX_SESSION), "10:44:33");
  assert.equal(left("1W", utc(2026, 7, 15), utc(2026, 7, 12), NEW_YORK_FX_SESSION), "2d 21h");
  assert.equal(left("1D", utc(2026, 7, 17, 12), utc(2026, 7, 17), NEW_YORK_FX_SESSION), "09:00:00");
  // Sunday evening is a new week.
  assert.equal(left("1D", utc(2026, 7, 19, 22), utc(2026, 7, 19), NEW_YORK_FX_SESSION), "02:00:00");

  // FX:EURUSD on tradingview.com, 2026-12-22 15:02 UTC: FXCM's forex is closed on Friday,
  // Christmas; its other markets and OANDA's are not.
  const at = utc(2026, 12, 22, 15, 2);
  const week = utc(2026, 12, 20, 22);
  const fxcm = (assetClass: "forex" | "index") => tradingSessionFor({ provider: "fxcm", assetClass, quote: "USD" })!;
  assert.equal(left("1W", at, week, fxcm("forex")), "2d 7h");
  assert.equal(left("1W", at, week, fxcm("index")), "3d 7h");
  assert.equal(left("1W", utc(2022, 12, 20, 22), utc(2022, 12, 18, 22), fxcm("forex")), "3d 0h");
});

test("countdown handles an unavailable boundary safely", () => {
  assert.equal(formatCountdown(0), "00:00");
  assert.equal(formatCountdown(Number.NaN), "00:00");
});

test("countdown aligns every supported timeframe to the current candle open", () => {
  const now = utc(2026, 7, 15, 6, 50);
  const cases: Array<{
    timeframe: Timeframe;
    barOpen: number;
    expected: number;
  }> = [
    { timeframe: "1m", barOpen: utc(2026, 7, 15, 6, 50), expected: 60 },
    { timeframe: "3m", barOpen: utc(2026, 7, 15, 6, 48), expected: 60 },
    { timeframe: "5m", barOpen: utc(2026, 7, 15, 6, 50), expected: 300 },
    { timeframe: "15m", barOpen: utc(2026, 7, 15, 6, 45), expected: 600 },
    { timeframe: "30m", barOpen: utc(2026, 7, 15, 6, 30), expected: 600 },
    { timeframe: "1H", barOpen: utc(2026, 7, 15, 6), expected: 600 },
    { timeframe: "2H", barOpen: utc(2026, 7, 15, 6), expected: 4_200 },
    { timeframe: "4H", barOpen: utc(2026, 7, 15, 4), expected: 4_200 },
    { timeframe: "1D", barOpen: utc(2026, 7, 15), expected: 61_800 },
    { timeframe: "1W", barOpen: utc(2026, 7, 12), expected: 321_000 },
    { timeframe: "1M", barOpen: utc(2026, 7, 1), expected: 1_444_200 },
  ];

  for (const { timeframe, barOpen, expected } of cases) {
    assert.equal(
      secondsUntilBarClose(timeframe, now, barOpen),
      expected,
      timeframe,
    );
  }
});

test("weekly countdown follows the broker candle instead of the Unix Thursday", () => {
  const barOpen = utc(2026, 7, 12);
  const now = utc(2026, 7, 15, 6, 50);

  assert.equal(nextBarCloseTime("1W", now, barOpen), utc(2026, 7, 19));
  assert.equal(formatCountdown(secondsUntilBarClose("1W", now, barOpen)), "3d 18h");
});

test("monthly countdown uses real UTC calendar month lengths", () => {
  const leapMonthOpen = utc(2028, 2, 1);
  const regularMonthOpen = utc(2027, 2, 1);

  assert.equal(
    nextBarCloseTime("1M", utc(2028, 2, 28, 12), leapMonthOpen),
    utc(2028, 3, 1),
  );
  assert.equal(
    secondsUntilBarClose("1M", utc(2028, 2, 28, 12), leapMonthOpen),
    129_600,
  );
  assert.equal(
    secondsUntilBarClose("1M", utc(2027, 2, 28, 12), regularMonthOpen),
    43_200,
  );
});

test("a stale candle anchor does not invent countdowns through a closed session", () => {
  const staleOpen = utc(2026, 7, 15, 6, 47);
  const now = utc(2026, 7, 15, 6, 50, 30);

  assert.equal(nextBarCloseTime("1m", now, staleOpen), null);
  assert.equal(secondsUntilBarClose("1m", now, staleOpen), 0);
  assert.equal(secondsUntilBarClose("1m", Number.NaN, staleOpen), 0);
});

test("the last candle keeps its countdown only until its own close", () => {
  const barOpen = utc(2026, 7, 17, 20, 55);

  assert.equal(
    secondsUntilBarClose("5m", utc(2026, 7, 17, 20, 59, 34), barOpen),
    26,
  );
  assert.equal(nextBarCloseTime("5m", utc(2026, 7, 18, 12), barOpen), null);
});
