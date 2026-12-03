import assert from "node:assert/strict";
import test from "node:test";
import {
  dailyChangeReference,
  referenceCoversQuote,
  withDailyChange,
} from "../../src/services/market-data/dailyChange";
import type { MarketQuote } from "../../src/types";

const DAY = 86_400;
// A daily bar open (00:00 UTC); the test names its weekdays Mon..Fri.
const THU = 1_764_720_000;
const bars = [
  { time: THU - 3 * DAY, close: 100 }, // Mon
  { time: THU - 2 * DAY, close: 101 }, // Tue
  { time: THU - DAY, close: 102 }, // Wed
  { time: THU, close: 104 }, // Thu (current, unfinished)
];

const quote = (last: number, timestamp: number): MarketQuote => ({
  symbol: "XAUUSDM",
  last,
  change: Number.NaN,
  changePct: Number.NaN,
  volume: 0,
  timestamp,
});

test("Chg is measured from the previous finished daily bar, not the last tick", () => {
  const reference = dailyChangeReference(bars, THU + 15 * 3600);
  assert.equal(reference?.prevClose, 102);
  const filled = withDailyChange(quote(105.06, (THU + 15 * 3600) * 1000), reference);
  assert.ok(Math.abs(filled.change - 3.06) < 1e-9);
  assert.ok(Math.abs(filled.changePct - 3) < 1e-9);
  assert.equal(filled.prevClose, 102);
});

test("a stale D1 window without today's bar still resolves yesterday's close", () => {
  const reference = dailyChangeReference(bars.slice(0, 3), THU + 3600);
  assert.equal(reference?.prevClose, 102);
});

test("a weekend quote (Friday's last tick) compares with Thursday's close", () => {
  const friday = THU + DAY;
  const withFriday = [...bars, { time: friday, close: 106 }];
  const reference = dailyChangeReference(withFriday, friday + DAY - 60);
  assert.equal(reference?.prevClose, 104);
});

test("the reference expires once a newer daily bar has finished", () => {
  const reference = dailyChangeReference(bars, THU + 3600);
  assert.ok(reference);
  assert.equal(referenceCoversQuote(reference, THU + DAY - 1), true);
  assert.equal(referenceCoversQuote(reference, THU + DAY), false);
});

test("unknown reference leaves change unknown instead of zero", () => {
  const filled = withDailyChange(quote(1, 1), null);
  assert.ok(Number.isNaN(filled.change));
  assert.ok(Number.isNaN(filled.changePct));
});
