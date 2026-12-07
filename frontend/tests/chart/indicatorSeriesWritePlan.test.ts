import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_INDICATOR_TAIL_WRITES,
  candleTimesUnchanged,
  resolveIndicatorSeriesWrite,
  reuseIndicatorResultEntries,
  shouldInitializeIndicatorPaneAutoScale,
} from "../../src/services/indicatorSeriesWritePlan";

const point = (time: number, value = time, color?: string) => ({ time, value, color });
const series = (count: number) => Array.from({ length: count }, (_, index) => point(index + 1));

test("indicator write plan skips value-equal projections", () => {
  assert.deepEqual(
    resolveIndicatorSeriesWrite([point(1), point(2)], [point(1), point(2)]),
    { plan: "none", from: 0 },
  );
  const same = [point(1)];
  assert.equal(resolveIndicatorSeriesWrite(same, same).plan, "none");
  assert.equal(resolveIndicatorSeriesWrite([], []).plan, "none");
});

test("indicator write plan updates only a changed latest point", () => {
  assert.deepEqual(
    resolveIndicatorSeriesWrite([point(1), point(2)], [point(1), point(2, 20)]),
    { plan: "update-latest", from: 1 },
  );
  assert.deepEqual(
    resolveIndicatorSeriesWrite(
      [point(1), point(2, 2, "red")],
      [point(1), point(2, 2, "green")],
    ),
    { plan: "update-latest", from: 1 },
  );
});

test("indicator write plan appends new points when the prefix is stable", () => {
  assert.deepEqual(
    resolveIndicatorSeriesWrite([point(1), point(2)], [point(1), point(2), point(3)]),
    { plan: "append", from: 2 },
  );
  // A runtime result that lands three bars late appends all three bars.
  assert.deepEqual(
    resolveIndicatorSeriesWrite(series(10), series(13)),
    { plan: "append", from: 10 },
  );
  // The previous latest bar closed with a new value and two bars followed.
  assert.deepEqual(
    resolveIndicatorSeriesWrite(
      [point(1), point(2)],
      [point(1), point(2, 22), point(3), point(4)],
    ),
    { plan: "append", from: 1 },
  );
});

test("indicator write plan replaces historical corrections, window changes and long tails", () => {
  assert.equal(
    resolveIndicatorSeriesWrite([point(1), point(2)], [point(1, 10), point(2)]).plan,
    "replace",
  );
  assert.equal(
    resolveIndicatorSeriesWrite([point(1), point(2)], [point(2), point(3)]).plan,
    "replace",
  );
  assert.equal(resolveIndicatorSeriesWrite(series(3), series(2)).plan, "replace");
  assert.equal(
    resolveIndicatorSeriesWrite(series(2), series(2 + MAX_INDICATOR_TAIL_WRITES + 1)).plan,
    "replace",
  );
  assert.equal(resolveIndicatorSeriesWrite([], series(1)).plan, "replace");
});

test("candle times are unchanged when only the forming bar's prices move", () => {
  const candles = [{ time: 1 }, { time: 2 }, { time: 3 }];
  assert.equal(candleTimesUnchanged(candles, candles), true);
  assert.equal(candleTimesUnchanged(candles, [...candles.slice(0, 2), { time: 3 }]), true);
  assert.equal(candleTimesUnchanged(candles, [...candles, { time: 4 }]), false);
  assert.equal(candleTimesUnchanged(candles, [{ time: 0 }, ...candles.slice(1)]), false);
});

test("indicator result entries keep the previous array when nothing changed", () => {
  const cfg = { id: "a" };
  const result = { id: "a", series: [] };
  const previous = [{ cfg, result }];
  assert.equal(reuseIndicatorResultEntries(previous, [{ cfg, result }]), previous);
  const changed = [{ cfg, result: { id: "a", series: [] } }];
  assert.equal(reuseIndicatorResultEntries(previous, changed), changed);
  assert.deepEqual(reuseIndicatorResultEntries(previous, []), []);
});

test("indicator pane initializes autoscale exactly on its first non-empty write", () => {
  const points = [{ time: 100, value: 62.3 }];
  assert.equal(shouldInitializeIndicatorPaneAutoScale([], points), true);
  assert.equal(shouldInitializeIndicatorPaneAutoScale(points, points), false);
  assert.equal(shouldInitializeIndicatorPaneAutoScale([], []), false);
});
