import assert from "node:assert/strict";
import test from "node:test";
import { assignIndicatorSeries, seriesOrderMoves } from "../../src/components/chart/indicatorSeriesReuse";

const entries = (kinds: string[], prefix = "s") => kinds.map((kind, index) => ({ kind, item: `${prefix}${index}` }));

test("renamed outputs of the same kinds keep every series in place", () => {
  // ADR after an interval switch: bxHigh_35/bxLow_35 became bxHigh_58/bxLow_58.
  const result = assignIndicatorSeries(entries(["baseline", "baseline", "line"]), [], ["baseline", "baseline", "line"]);
  assert.deepEqual(result.items, ["s0", "s1", "s2"]);
  assert.deepEqual(result.samePosition, [true, true, true]);
  assert.deepEqual(result.surplus, []);
});

test("fewer outputs leave the rest as surplus; more take spares before creating", () => {
  const shrink = assignIndicatorSeries(entries(["line", "histogram", "line"]), [], ["line"]);
  assert.deepEqual(shrink.items, ["s0"]);
  assert.deepEqual(shrink.surplus.map((entry) => entry.item), ["s1", "s2"]);

  const grow = assignIndicatorSeries(entries(["line"]), shrink.surplus, ["line", "histogram", "line", "line"]);
  assert.deepEqual(grow.items, ["s0", "s1", "s2", null]);
  assert.deepEqual(grow.samePosition, [true, false, false, false]);
  assert.deepEqual(grow.surplus, []);
});

test("an empty result while the next interval computes keeps every series as a spare", () => {
  const pending = assignIndicatorSeries(entries(["line", "band"]), [], []);
  assert.deepEqual(pending.items, []);
  assert.equal(pending.surplus.length, 2);
  const back = assignIndicatorSeries([], pending.surplus, ["line", "band"]);
  assert.deepEqual(back.items, ["s0", "s1"]);
  assert.deepEqual(back.samePosition, [false, false]);
});

test("a series of another kind at the same index is not reused there", () => {
  const result = assignIndicatorSeries(entries(["line", "histogram"]), [], ["histogram", "line"]);
  assert.deepEqual(result.items, ["s1", "s0"]);
  assert.deepEqual(result.samePosition, [false, false]);
});

test("reserve later matches before consuming current and spare queues in order", () => {
  const current = entries(["band", "line", "line", "band", "line"]);
  const spares = entries(["line", "histogram", "line"], "p");
  const next = assignIndicatorSeries(current, spares, ["line", "band", "line", "band", "band", "line", "line"]);
  assert.deepEqual(next.items, ["s1", "s0", "s2", "s3", null, "s4", "p0"]);
  assert.deepEqual(next.surplus.map(s => s.item), ["p1", "p2"]);
  assert.deepEqual(seriesOrderMoves(["x", "a"], ["a", "b"]), []);
});

test("a reversal walks the pane once and emits only the required moves", () => {
  const pane = Array.from({ length: 2000 }, (_, index) => index);
  const moves = seriesOrderMoves(pane, [...pane].reverse());
  assert.equal(moves.length, pane.length - 1);
  moves.forEach(({ item, order }, index) => {
    assert.equal(item, pane.length - 1 - index);
    assert.equal(order, index);
  });
});

test("series order moves restore output order in the slots the indicator holds", () => {
  // Pane list with another indicator's series ("x") between ours.
  const apply = (pane: string[], moves: Array<{ item: string; order: number }>) => {
    const list = [...pane];
    for (const move of moves) {
      list.splice(list.indexOf(move.item), 1);
      list.splice(move.order, 0, move.item);
    }
    return list;
  };
  const pane = ["candles", "b", "x1", "c", "a", "x2"];
  const moves = seriesOrderMoves(pane, ["a", "b", "c"]);
  assert.deepEqual(apply(pane, moves), ["candles", "a", "x1", "b", "c", "x2"]);
  assert.deepEqual(seriesOrderMoves(["candles", "a", "b"], ["a", "b"]), []);

  // Every permutation of four outputs among others ends in output order.
  const outputs = ["o0", "o1", "o2", "o3"];
  const permute = (items: string[]): string[][] =>
    items.length <= 1 ? [items] : items.flatMap((item, index) =>
      permute([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [item, ...rest]));
  for (const order of permute(outputs)) {
    const list = ["p", order[0], "q", order[1], order[2], "r", order[3]];
    const result = apply(list, seriesOrderMoves(list, outputs));
    assert.deepEqual(result.filter((item) => item.startsWith("o")), outputs);
    assert.deepEqual(result.filter((item) => !item.startsWith("o")), ["p", "q", "r"]);
    assert.deepEqual(result.map((item) => item.startsWith("o")), list.map((item) => item.startsWith("o")));
  }
});
