import assert from "node:assert/strict";
import test from "node:test";
import {
  NEW_YORK_FX_SESSION,
  NEW_YORK_STOCK_SESSION,
  tradingDayBounds,
} from "../../src/services/market-data/dailyChange";
import {
  sessionBreakSessionFor,
  sessionBreaksApply,
  sessionBreakTimes,
} from "../../src/services/market-data/sessionBreaks";

const utc = (iso: string) => Date.parse(`${iso}Z`) / 1000;

function bars(fromIso: string, toIso: string, stepSeconds: number) {
  const out: { time: number }[] = [];
  for (let time = utc(fromIso); time <= utc(toIso); time += stepSeconds) out.push({ time });
  return out;
}

test("forex day starts at 17:00 New York, not at UTC midnight", () => {
  // Winter: 17:00 New York = 22:00 UTC.
  const candles = bars("2026-12-16T20:00:00", "2026-12-17T23:00:00", 300);
  assert.deepEqual(sessionBreakTimes(candles, NEW_YORK_FX_SESSION), [utc("2026-12-16T22:00:00"), utc("2026-12-17T22:00:00")]);
});

test("forex day follows New York DST (21:00 UTC in summer)", () => {
  const candles = bars("2026-07-07T19:00:00", "2026-07-07T23:00:00", 3600);
  assert.deepEqual(sessionBreakTimes(candles, NEW_YORK_FX_SESSION), [utc("2026-07-07T21:00:00")]);
});

test("the weekend reopen starts a new day (Exness USDJPYm 5m, 2026-12-18/21)", () => {
  // Backend rows: Friday's last bar 21:55 UTC, Sunday's first bar 22:05 UTC.
  const candles = [
    ...bars("2026-12-18T21:45:00", "2026-12-18T21:55:00", 300),
    ...bars("2026-12-20T22:05:00", "2026-12-20T22:20:00", 300),
  ];
  assert.deepEqual(sessionBreakTimes(candles, NEW_YORK_FX_SESSION), [utc("2026-12-20T22:05:00")]);
});

test("crypto uses the UTC day", () => {
  const candles = bars("2026-12-19T22:00:00", "2026-12-20T02:00:00", 3600);
  assert.deepEqual(sessionBreakTimes(candles, null), [utc("2026-12-20T00:00:00")]);
});

test("US stocks start a day on the New York calendar date", () => {
  // Regular session 14:30-21:00 UTC in winter on two consecutive days.
  const candles = [
    ...bars("2026-12-16T14:30:00", "2026-12-16T20:30:00", 1800),
    ...bars("2026-12-17T14:30:00", "2026-12-17T16:00:00", 1800),
  ];
  assert.deepEqual(sessionBreakTimes(candles, NEW_YORK_STOCK_SESSION), [utc("2026-12-17T14:30:00")]);
  const day = tradingDayBounds(NEW_YORK_STOCK_SESSION, utc("2026-12-17T14:30:00"));
  assert.equal(day.start, utc("2026-12-17T05:00:00"));
  assert.equal(day.next, utc("2026-12-18T05:00:00"));
});

test("the first loaded bar and empty input give no break", () => {
  assert.deepEqual(sessionBreakTimes([], NEW_YORK_FX_SESSION), []);
  assert.deepEqual(sessionBreakTimes([{ time: utc("2026-12-16T22:00:00") }], NEW_YORK_FX_SESSION), []);
});

test("session per symbol: forex-like classes use New York on every feed, crypto UTC", () => {
  assert.equal(sessionBreakSessionFor({ provider: "mt5", assetClass: "forex", quote: "JPY" }), NEW_YORK_FX_SESSION);
  assert.equal(sessionBreakSessionFor({ provider: "oanda", assetClass: "metal", quote: "USD" }), NEW_YORK_FX_SESSION);
  assert.equal(sessionBreakSessionFor({ provider: "mt5", assetClass: "stock", quote: "USD" }), NEW_YORK_STOCK_SESSION);
  assert.equal(sessionBreakSessionFor({ provider: "binance", assetClass: "crypto", quote: "USDT" }), null);
  assert.equal(sessionBreakSessionFor({ provider: "mt5", assetClass: "crypto", quote: "USD" }), null);
  assert.equal(sessionBreakSessionFor(undefined), null);
});

test("session breaks show on intraday intervals only", () => {
  assert.equal(sessionBreaksApply(300), true);
  assert.equal(sessionBreaksApply(4 * 3600), true);
  assert.equal(sessionBreaksApply(86_400), false);
  assert.equal(sessionBreaksApply(7 * 86_400), false);
});
