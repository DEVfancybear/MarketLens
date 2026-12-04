import assert from "node:assert/strict";
import { test } from "node:test";

import {
  mt5TickBarUpdate,
  nextMt5BarTime,
} from "../../src/services/market-data/mt5FormingBar";
import { mergeHistoryWithLiveCandles } from "../../src/services/market-data/candleSeries";
import type { MarketCandle } from "../../src/types/marketData";

const T0 = 1_796_370_300; // 2026-12-04 07:45 UTC, a 15m bar open

function bar(time: number, close: number, extra: Partial<MarketCandle> = {}): MarketCandle {
  return {
    time,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    volume: 10,
    closed: true,
    ...extra,
  };
}

test("a live tick inside the forming bar moves close and widens high/low", () => {
  const series = [bar(T0 - 900, 100), bar(T0, 200)];
  const moved = mt5TickBarUpdate(series, "15m", { bid: 205, timeSec: T0 + 120 });
  assert.deepEqual(moved, { ...series[1], close: 205, high: 205, volume: 11 });

  const inside = mt5TickBarUpdate(series, "15m", { bid: 200.5, timeSec: T0 + 899 });
  assert.equal(inside?.close, 200.5);
  assert.equal(inside?.high, 201);
  assert.equal(inside?.low, 199);
  // `closed` stays as rates set it, so the next rates read can overwrite it.
  assert.equal(inside?.closed, true);
});

test("a tick crossing the boundary opens only the adjacent intraday bar", () => {
  const series = [bar(T0, 200)];
  assert.deepEqual(mt5TickBarUpdate(series, "15m", { bid: 201, timeSec: T0 + 900 }), {
    time: T0 + 900,
    open: 201,
    high: 201,
    low: 201,
    close: 201,
    volume: 1,
    closed: true,
  });
  // Two bars later (session break, frozen history): wait for rates.
  assert.equal(mt5TickBarUpdate(series, "15m", { bid: 201, timeSec: T0 + 1800 }), null);
});

test("ticks never touch older bars, snapshot-old ticks or long timeframes' next bar", () => {
  const series = [bar(T0, 200)];
  assert.equal(mt5TickBarUpdate(series, "15m", { bid: 150, timeSec: T0 - 1 }), null);
  assert.equal(mt5TickBarUpdate([], "15m", { bid: 150, timeSec: T0 }), null);
  assert.equal(mt5TickBarUpdate(series, "15m", { bid: Number.NaN, timeSec: T0 + 1 }), null);
  assert.equal(mt5TickBarUpdate(series, "15m", { bid: 0, timeSec: T0 + 1 }), null);

  const day = Date.UTC(2026, 11, 4) / 1000;
  const daily = [bar(day, 200)];
  assert.equal(mt5TickBarUpdate(daily, "1D", { bid: 210, timeSec: day + 3600 })?.close, 210);
  assert.equal(mt5TickBarUpdate(daily, "1D", { bid: 210, timeSec: day + 86_400 }), null);
});

test("monthly bars end at the next calendar month, not after 30 days", () => {
  const feb = Date.UTC(2026, 1, 1) / 1000;
  assert.equal(nextMt5BarTime(feb, "1M"), Date.UTC(2026, 2, 1) / 1000);
  const dec = Date.UTC(2026, 11, 1) / 1000;
  assert.equal(nextMt5BarTime(dec, "1M"), Date.UTC(2027, 0, 1) / 1000);
  // Dec 31 is still inside the December bar (TF_SECONDS["1M"] is only 30 days).
  const monthly = [bar(dec, 200)];
  assert.equal(
    mt5TickBarUpdate(monthly, "1M", { bid: 190, timeSec: Date.UTC(2026, 11, 31, 12) / 1000 })?.low,
    190,
  );
});

test("a re-applied tick does not count volume twice and unchanged ticks are no-ops", () => {
  const series = [bar(T0, 200)];
  assert.equal(mt5TickBarUpdate(series, "15m", { bid: 200, timeSec: T0 + 5 }, false), null);
  assert.equal(mt5TickBarUpdate(series, "15m", { bid: 200.2, timeSec: T0 + 5 }, false)?.volume, 10);
});

test("the next rates read overwrites tick-moved bars and keeps a newer tick-opened bar", () => {
  const ticked = [bar(T0, 200, { close: 205, high: 205 }), bar(T0 + 900, 206)];
  const rates = [bar(T0, 204)];
  const merged = mergeHistoryWithLiveCandles(rates, ticked);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].close, 204, "rates win for the bar they contain");
  assert.equal(merged[1].time, T0 + 900, "a bar rates do not have yet is kept");
});
