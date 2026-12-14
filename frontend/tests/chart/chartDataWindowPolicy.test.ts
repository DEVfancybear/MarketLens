import assert from "node:assert/strict";
import test from "node:test";
import {
  isCandleDataWindowReset,
  viewportAfterDataReplacement,
} from "../../src/components/chart/chartDataWindowPolicy";

const windowAt = (...times: number[]) => times.map((time) => ({ time }));

test("treats a market-series change as a reset even when candle timestamps overlap", () => {
  assert.equal(
    isCandleDataWindowReset({
      previous: windowAt(100, 200, 300),
      next: windowAt(100, 200, 300),
      structuralDataWindowChange: true,
      marketSeriesChanged: true,
    }),
    true,
  );
});

test("keeps an overlapping same-market history replacement in the current window", () => {
  assert.equal(
    isCandleDataWindowReset({
      previous: windowAt(200, 300),
      next: windowAt(100, 200, 300),
      structuralDataWindowChange: true,
      marketSeriesChanged: false,
    }),
    false,
  );
});

test("resets a disjoint replacement within the same market series", () => {
  assert.equal(
    isCandleDataWindowReset({
      previous: windowAt(100, 200),
      next: windowAt(400, 500),
      structuralDataWindowChange: true,
      marketSeriesChanged: false,
    }),
    true,
  );
});

const bars = (first: number, count: number) =>
  Array.from({ length: count }, (_, index) => ({ time: (first + index) * 60 }));

test("a replacement that adds a bar at the live edge keeps the right offset", () => {
  // 1m refresh after a switch: the forming bar closed and a new one opened.
  // Lightweight Charts paints 758..910; restoring 757..909 pulled it back.
  assert.deepEqual(
    viewportAfterDataReplacement({
      range: { from: 757, to: 909 },
      scrollPosition: 10,
      previous: bars(0, 900),
      next: bars(0, 901),
    }),
    { kind: "right-offset", position: 10 },
  );
});

test("a sliding live window keeps the right offset", () => {
  assert.deepEqual(
    viewportAfterDataReplacement({
      range: { from: 757, to: 909 },
      scrollPosition: 10,
      previous: bars(0, 900),
      next: bars(1, 900),
    }),
    { kind: "right-offset", position: 10 },
  );
});

test("a pure history prepend keeps the right offset even when scrolled back", () => {
  assert.deepEqual(
    viewportAfterDataReplacement({
      range: { from: 10, to: 100 },
      scrollPosition: -799,
      previous: bars(100, 900),
      next: bars(0, 1000),
    }),
    { kind: "right-offset", position: -799 },
  );
});

test("scrolled back, a replacement keeps the same bars shifted by inserted ones", () => {
  assert.deepEqual(
    viewportAfterDataReplacement({
      range: { from: 10, to: 100 },
      scrollPosition: -799,
      previous: bars(100, 900),
      next: bars(50, 951),
    }),
    { kind: "logical-range", range: { from: 60, to: 150 } },
  );
  assert.equal(
    viewportAfterDataReplacement({
      range: { from: 10, to: 100 },
      scrollPosition: -799,
      previous: bars(100, 900),
      next: bars(200, 900),
    }),
    null,
  );
});
