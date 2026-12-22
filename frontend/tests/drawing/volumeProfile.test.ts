import assert from "node:assert/strict";
import { test } from "node:test";

import type { DrawingDataBar } from "../../src/types/drawing";
import { buildVolumeProfile, profileParts, type ProfileOptions } from "../../src/components/chart/drawing/data/volumeProfile";

const bar = (time: number, low: number, high: number, volume: number, up = true): DrawingDataBar =>
  ({ time, open: up ? low : high, high, low, close: up ? high : low, volume });
const build = (bars: readonly DrawingDataBar[], options: Partial<ProfileOptions> = {}) =>
  buildVolumeProfile(bars.map((item) => [item]), { rowsLayout: "rows", rowSize: 24, valueArea: 70, ...options })!;
const totals = (profile: ReturnType<typeof build>) =>
  Array.from(profile.up, (up, row) => Math.round((up + profile.down[row]) * 1e6) / 1e6);

test("a bar's volume is spread evenly over the prices it covers", () => {
  const profile = build([bar(1, 0, 4, 40), bar(2, 1, 2, 5, false)], { rowSize: 4 });
  assert.deepEqual([...profile.up], [10, 10, 10, 10]);
  assert.deepEqual([...profile.down], [0, 5, 0, 0]);
  assert.deepEqual([profile.base, profile.step, profile.poc, profile.peak], [0, 1, 1, 15]);
});

test("no volume is lost to rounding", () => {
  const bars = Array.from({ length: 200 }, (_, index) =>
    bar(index, 1.1 + Math.sin(index) * 0.01, 1.12 + Math.cos(index) * 0.01, 100 + index, index % 3 > 0));
  const volume = bars.reduce((sum, item) => sum + item.volume, 0);
  for (const options of [{}, { rowSize: 1000 }, { rowsLayout: "ticks", rowSize: 10 }] as const) {
    const sum = totals(build(bars, { ...options, tickSize: 0.00001 })).reduce((total, value) => total + value, 0);
    assert.ok(Math.abs(sum - volume) < 1e-3, JSON.stringify(options));
  }
});

// Measured on TradingView 2026-12-22.
test("Number of rows starts at the low with whole-tick rows, Ticks per row lies on their multiples", () => {
  const bars = [bar(1, 10.03, 11.0, 10)];
  const rows = build(bars, { rowSize: 24, tickSize: 0.01 });
  assert.equal(rows.base, 10.03);
  assert.ok(Math.abs(rows.step - 0.05) < 1e-12);
  assert.equal(rows.up.length, 20);
  const ticks = build(bars, { rowsLayout: "ticks", rowSize: 25, tickSize: 0.01 });
  assert.ok(Math.abs(ticks.base - 10) < 1e-9);
  assert.equal(ticks.up.length, 4);
});

test("the row count stays bounded", () => {
  assert.ok(build([bar(1, 0, 100_000, 5)], { rowsLayout: "ticks", rowSize: 1, tickSize: 0.01 }).up.length <= 6_001);
  assert.equal(build([bar(1, 5, 5, 5)]).up.length, 1);
  assert.equal(buildVolumeProfile([[bar(1, 5, 6, 0)]], { rowsLayout: "rows", rowSize: 24, valueArea: 70 }), null);
});

test("the value area grows a row at a time and stops before it holds too much", () => {
  const columns = (volumes: number[]) => volumes.map((volume, row) => bar(row, row, row + 1, volume));
  const area = (volumes: number[], valueArea: number) => {
    const profile = build(columns(volumes), { rowSize: volumes.length, valueArea });
    return [profile.valueAreaLow, profile.poc, profile.valueAreaHigh];
  };
  assert.deepEqual(area([1, 4, 10, 5, 1], 70), [2, 2, 2], "15 of 21 would be more than 70 %");
  assert.deepEqual(area([1, 4, 10, 5, 1], 75), [2, 2, 3]);
  assert.deepEqual(area([1, 4, 10, 5, 1], 100), [0, 2, 4]);
  assert.deepEqual(area([1, 4, 10, 4, 1], 71), [2, 2, 3], "equal neighbours: the upper one first");
});

test("a profile of one bar calls an unchanged bar down, a longer one up", () => {
  const flat = { ...bar(1, 5, 7, 10), open: 6, close: 6 };
  assert.equal(build([flat], { rowSize: 1 }).down[0], 10);
  assert.equal(build([flat, bar(2, 5, 7, 0)], { rowSize: 1 }).up[0], 10);
});

test("developing levels are the profile as it stood at each bar", () => {
  const { developing } = build([bar(1, 0, 1, 10), bar(2, 3, 4, 30), bar(3, 0, 1, 5)], { rowSize: 4, developing: true });
  assert.deepEqual(developing?.map(({ poc }) => poc), [0, 3, 3]);
  assert.equal(build([bar(1, 0, 1, 10)]).developing, undefined);
});

test("lower-timeframe bars replace a chart bar only when they add up to its volume", () => {
  const chart = [bar(0, 0, 10, 100), bar(300, 0, 10, 100), bar(600, 0, 10, 100)];
  const minutes = (from: number, volume: number, count = 5) =>
    Array.from({ length: count }, (_, index) => bar(from + index * 60, 1, 2, volume));
  const parts = profileParts(chart, [...minutes(0, 20), ...minutes(300, 20, 3), ...minutes(600, 20.1)], 300);
  assert.deepEqual(parts.map((part) => part.length), [5, 1, 5]);
  assert.equal(parts[1][0], chart[1]);
  assert.deepEqual(profileParts(chart, undefined).map((part) => part.length), [1, 1, 1]);
  // The last bar's detail ends with it.
  assert.equal(profileParts(chart.slice(0, 1), [...minutes(0, 20), ...minutes(300, 20)], 300)[0].length, 5);
});
