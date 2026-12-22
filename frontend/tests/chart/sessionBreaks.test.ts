import assert from "node:assert/strict";
import test from "node:test";
import {
  NEW_YORK_FX_SESSION,
  NEW_YORK_STOCK_SESSION,
  tradingDayBounds,
  tradingSessionFor,
} from "../../src/services/market-data/dailyChange";
import {
  DEFAULT_SESSION_BREAKS_STYLE,
  normalizeSessionBreaksStyle,
  sessionBreakDash,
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

test("a US stock's day starts at 20:00 New York (NASDAQ:AAPL 4H, 24 hours)", () => {
  const stock = sessionBreakSessionFor({ provider: "mt5", assetClass: "stock", quote: "USD" });
  // Friday's post-market, then Sunday evening until Monday evening.
  const candles = [
    ...bars("2026-12-18T21:00:00", "2026-12-18T23:00:00", 3600),
    ...bars("2026-12-21T02:00:00", "2026-12-22T03:00:00", 3600),
  ];
  assert.deepEqual(sessionBreakTimes(candles, stock), [utc("2026-12-21T02:00:00"), utc("2026-12-22T01:00:00")]);
});

test("the trading day of a US stock is its New York date", () => {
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
  assert.equal(tradingSessionFor({ provider: "mt5", assetClass: "stock", quote: "USD" }), NEW_YORK_STOCK_SESSION);
  assert.equal(tradingSessionFor({ provider: "oanda", assetClass: "metal", quote: "USD" }), NEW_YORK_FX_SESSION);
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

test("session break dash patterns match tradingview.com per width", () => {
  // Measured 2026-12-21 on FX:USDJPY 4H: dashed w1 5/6, w4 20/24; dotted
  // w1 1/3, w2 2/6, w4 4/12; solid has no gaps.
  const dash = (width: 1 | 2 | 3 | 4, style: "solid" | "dashed" | "dotted") =>
    sessionBreakDash({ color: "#4985e7", width, style });
  assert.deepEqual(dash(1, "dashed"), [5, 6]);
  assert.deepEqual(dash(4, "dashed"), [20, 24]);
  assert.deepEqual(dash(1, "dotted"), [1, 3]);
  assert.deepEqual(dash(2, "dotted"), [2, 6]);
  assert.deepEqual(dash(4, "dotted"), [4, 12]);
  assert.deepEqual(dash(3, "solid"), []);
});

test("stored session break style keeps valid fields and defaults the rest", () => {
  assert.deepEqual(DEFAULT_SESSION_BREAKS_STYLE, { color: "#4985e7", width: 1, style: "dashed" });
  assert.deepEqual(
    normalizeSessionBreaksStyle({ color: "#FF000080", width: 3, style: "dotted" }),
    { color: "#ff000080", width: 3, style: "dotted" },
  );
  assert.deepEqual(
    normalizeSessionBreaksStyle({ color: "red", width: 7, style: "wavy" }),
    DEFAULT_SESSION_BREAKS_STYLE,
  );
  assert.equal(normalizeSessionBreaksStyle(null), DEFAULT_SESSION_BREAKS_STYLE);
  assert.equal(normalizeSessionBreaksStyle([1]), DEFAULT_SESSION_BREAKS_STYLE);
});
