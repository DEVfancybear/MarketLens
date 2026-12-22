import assert from "node:assert/strict";
import test from "node:test";
import { extendedHoursSpans } from "../../src/services/market-data/extendedHours";
import { NEW_YORK_FX_SESSION, NEW_YORK_STOCK_SESSION } from "../../src/services/market-data/dailyChange";

const utc = (time: string) => Date.parse(`${time}:00Z`) / 1000;
const bars = (from: string, to: string, step: number) => {
  const times: { time: number }[] = [];
  for (let time = utc(from); time < utc(to); time += step) times.push({ time });
  return times;
};
const spans = (candles: { time: number }[]) =>
  extendedHoursSpans(candles, NEW_YORK_STOCK_SESSION).map(({ phase, from, to }) =>
    [phase, from, to].map((v) => (typeof v === "number" ? new Date(v * 1000).toISOString().slice(5, 16) : v)).join(" "));

test("half-hour bars of a US stock outside 09:30-16:00 New York have a background", () => {
  // Tuesday 2026-12-22, New York is UTC-5.
  assert.deepEqual(spans(bars("2026-12-22T00:00", "2026-12-23T02:00", 1800)), [
    "post 12-22T00:00 12-22T00:30",
    "overnight 12-22T01:00 12-22T08:30",
    "pre 12-22T09:00 12-22T14:00",
    "post 12-22T21:00 12-23T00:30",
    "overnight 12-23T01:00 12-23T01:30",
  ]);
});

test("a longer bar has the session it opens in, as on tradingview.com", () => {
  // The hour from 14:00 UTC holds the 14:30 open and is still pre-market.
  assert.deepEqual(spans(bars("2026-12-22T13:00", "2026-12-22T22:00", 3600)), [
    "pre 12-22T13:00 12-22T14:00",
    "post 12-22T21:00 12-22T21:00",
  ]);
});

test("a night without bars does not join two sessions", () => {
  const days = [...bars("2026-12-21T14:30", "2026-12-21T22:00", 1800), ...bars("2026-12-22T14:30", "2026-12-22T22:00", 1800)];
  assert.deepEqual(spans(days), ["post 12-21T21:00 12-21T21:30", "post 12-22T21:00 12-22T21:30"]);
});

test("symbols without a stock session have none", () => {
  const night = bars("2026-12-22T00:00", "2026-12-22T14:00", 1800);
  assert.deepEqual(extendedHoursSpans(night, NEW_YORK_FX_SESSION), []);
  assert.deepEqual(extendedHoursSpans(night, null), []);
});
