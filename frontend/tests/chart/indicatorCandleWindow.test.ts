import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { Candle } from "../../src/types";
import {
  indicatorCandleLimit,
  indicatorCandleWindow,
  setIndicatorCandleLimit,
} from "../../src/services/indicatorCandleWindow";

const bars = (count: number, step = 60): Candle[] => Array.from({ length: count }, (_, index) => ({
  time: 1_700_000_040 + index * step, open: 1, high: 1, low: 1, close: 1, volume: 1,
}));

afterEach(() => setIndicatorCandleLimit(undefined));

test("a chart within the backend's limit sends all its bars", () => {
  setIndicatorCandleLimit(6_000);
  const candles = bars(6_000);
  assert.equal(indicatorCandleWindow(candles, "1m"), candles);
});

test("the window of a longer chart keeps its first bar while bars open", () => {
  setIndicatorCandleLimit(6_000);
  const all = bars(9_000);
  let moves = 0;
  let previous = indicatorCandleWindow(all.slice(0, 6_001), "1m")[0].time;
  for (let end = 6_002; end <= 9_000; end += 1) {
    const window = indicatorCandleWindow(all.slice(0, end), "1m");
    assert.ok(window.length >= 5_000 && window.length <= 6_000, `${window.length} bars`);
    assert.equal(window.at(-1), all[end - 1]);
    if (window[0].time !== previous) moves += 1;
    previous = window[0].time;
  }
  // One step per 1000 bars; the newest 5000 bars moved it 2999 times.
  assert.ok(moves <= 3, `${moves} moves`);
});

test("bars that a market with breaks lacks do not shorten the window", () => {
  setIndicatorCandleLimit(6_000);
  // Six hours a day: a step of the grid holds far fewer than 1000 bars.
  const all = bars(40_000).filter((bar) => bar.time % 86_400 < 6 * 3_600).slice(0, 7_000);
  assert.equal(all.length, 7_000);
  const window = indicatorCandleWindow(all, "1m");
  assert.ok(window.length >= 5_000 && window.length <= 6_000, `${window.length} bars`);
});

test("a backend that does not name its limit gets the newest 5000 bars", () => {
  setIndicatorCandleLimit(undefined);
  assert.equal(indicatorCandleLimit(), 5_000);
  const candles = bars(5_200);
  const window = indicatorCandleWindow(candles, "1m");
  assert.equal(window.length, 5_000);
  assert.equal(window[0], candles[200]);
  // The request body caches its JSON by the array: every indicator gets the same one.
  assert.equal(indicatorCandleWindow(candles, "1m"), window);
  setIndicatorCandleLimit(6_000);
  assert.equal(indicatorCandleWindow(candles, "1m"), candles);
});
