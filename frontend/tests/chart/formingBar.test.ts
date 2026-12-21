import assert from "node:assert/strict";
import { test } from "node:test";

import {
  tickBarUpdate,
  nextBarTime,
} from "../../src/services/market-data/formingBar";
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
  const moved = tickBarUpdate(series, "15m", { price: 205, timeSec: T0 + 120 });
  assert.deepEqual(moved, { ...series[1], close: 205, high: 205, volume: 11 });

  const inside = tickBarUpdate(series, "15m", { price: 200.5, timeSec: T0 + 899 });
  assert.equal(inside?.close, 200.5);
  assert.equal(inside?.high, 201);
  assert.equal(inside?.low, 199);
  // `closed` stays as rates set it, so the next rates read can overwrite it.
  assert.equal(inside?.closed, true);
});

test("a tick crossing the boundary opens only the adjacent intraday bar", () => {
  const series = [bar(T0, 200)];
  assert.deepEqual(tickBarUpdate(series, "15m", { price: 201, timeSec: T0 + 900 }), {
    time: T0 + 900,
    open: 201,
    high: 201,
    low: 201,
    close: 201,
    volume: 1,
    closed: true,
  });
  // Two bars later (session break, frozen history): wait for rates.
  assert.equal(tickBarUpdate(series, "15m", { price: 201, timeSec: T0 + 1800 }), null);
});

test("ticks never touch older bars, snapshot-old ticks or long timeframes' next bar", () => {
  const series = [bar(T0, 200)];
  assert.equal(tickBarUpdate(series, "15m", { price: 150, timeSec: T0 - 1 }), null);
  assert.equal(tickBarUpdate([], "15m", { price: 150, timeSec: T0 }), null);
  assert.equal(tickBarUpdate(series, "15m", { price: Number.NaN, timeSec: T0 + 1 }), null);
  assert.equal(tickBarUpdate(series, "15m", { price: 0, timeSec: T0 + 1 }), null);

  const day = Date.UTC(2026, 11, 4) / 1000;
  const daily = [bar(day, 200)];
  assert.equal(tickBarUpdate(daily, "1D", { price: 210, timeSec: day + 3600 })?.close, 210);
  assert.equal(tickBarUpdate(daily, "1D", { price: 210, timeSec: day + 86_400 }), null);
});

test("monthly bars end at the next calendar month, not after 30 days", () => {
  const feb = Date.UTC(2026, 1, 1) / 1000;
  assert.equal(nextBarTime(feb, "1M"), Date.UTC(2026, 2, 1) / 1000);
  const dec = Date.UTC(2026, 11, 1) / 1000;
  assert.equal(nextBarTime(dec, "1M"), Date.UTC(2027, 0, 1) / 1000);
  // Dec 31 is still inside the December bar (TF_SECONDS["1M"] is only 30 days).
  const monthly = [bar(dec, 200)];
  assert.equal(
    tickBarUpdate(monthly, "1M", { price: 190, timeSec: Date.UTC(2026, 11, 31, 12) / 1000 })?.low,
    190,
  );
});

test("a re-applied tick does not count volume twice and unchanged ticks are no-ops", () => {
  const series = [bar(T0, 200)];
  assert.equal(tickBarUpdate(series, "15m", { price: 200, timeSec: T0 + 5 }, false), null);
  assert.equal(tickBarUpdate(series, "15m", { price: 200.2, timeSec: T0 + 5 }, false)?.volume, 10);
});

test("the next rates read overwrites tick-moved bars and keeps a newer tick-opened bar", () => {
  const ticked = [bar(T0, 200, { close: 205, high: 205 }), bar(T0 + 900, 206)];
  const rates = [bar(T0, 204)];
  const merged = mergeHistoryWithLiveCandles(rates, ticked);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].close, 204, "rates win for the bar they contain");
  assert.equal(merged[1].time, T0 + 900, "a bar rates do not have yet is kept");
});

test("a session-built 4H bar (22:00 UTC) opens its successor at 02:00 from a tick", () => {
  // The backend builds forex 4H from the 17:00 New York day (TradingView):
  // bars open 22/02/06/... UTC, not on UTC multiples of four hours.
  const open22 = Date.UTC(2026, 11, 17, 22) / 1000;
  const series = [bar(open22, 161.5)];
  const next = tickBarUpdate(series, "4H", { price: 161.7, timeSec: open22 + 4 * 3600 + 60 });
  assert.equal(next?.time, open22 + 4 * 3600);
  assert.equal(next?.open, 161.7);
  // A tick one bar further on is not adjacent: it waits for history.
  assert.equal(tickBarUpdate(series, "4H", { price: 161.7, timeSec: open22 + 8 * 3600 + 60 }), null);
});
