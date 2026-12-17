import assert from "node:assert/strict";
import test from "node:test";
import type { SeriesAttachedParameter, Time } from "lightweight-charts";
import { optionsContain, plainDataEqual } from "../../src/components/chart/plainDataEqual";
import { createChartValueStore } from "../../src/components/chart/chartValueStore";
import { PinePlotLinePrimitive } from "../../src/components/chart/pinePlotLinePrimitive";
import { PineDrawingPrimitive } from "../../src/components/chart/pineDrawingPrimitive";
import { ReferenceExtensionPrimitive } from "../../src/components/chart/referenceExtensionPrimitive";
import { samePaneButtonState, paneButtonState } from "../../src/components/chart/indicators/indicatorPaneLayout";
import { candlePriceCorrections, shareUnchangedCandles } from "../../src/services/market-data/candleSeries";
import type { MarketCandle } from "../../src/types";

test("rates refresh only patches changed prices on the same timeline", () => {
  const bars = Array.from({ length: 900 }, (_, time) =>
    ({ time, open: 5, high: 6, low: 4, close: 5, volume: 1 }));
  const next = bars.map(bar => ({ ...bar, volume: 10 }));
  assert.deepEqual(candlePriceCorrections(bars, next), []);
  next[895].high++;
  next[899].close++;
  assert.deepEqual(candlePriceCorrections(bars, next), [next[895], next[899]]);
  assert.equal(candlePriceCorrections(bars, next.slice(1)), null);
  assert.equal(candlePriceCorrections(bars, next.map(bar => ({ ...bar, time: bar.time + 1 }))), null);
  assert.equal(candlePriceCorrections(bars, next.map(bar => ({ ...bar, low: 3 }))), null);
});

test("plain data equality and option subsets", () => {
  assert.ok(plainDataEqual({ a: [1, { b: "x" }] }, { a: [1, { b: "x" }] }));
  assert.ok(!plainDataEqual({ a: [1, 2] }, { a: [1, 3] }));
  assert.ok(!plainDataEqual({ a: 1 }, { a: 1, b: undefined }));
  const fn = () => 1;
  assert.ok(plainDataEqual({ f: fn }, { f: fn }));
  assert.ok(!plainDataEqual({ f: fn }, { f: () => 1 }));
  const current = { scaleMargins: { top: 0.1, bottom: 0.1 }, visible: true, borderColor: "#333" };
  assert.ok(optionsContain(current, { scaleMargins: { top: 0.1, bottom: 0.1 } }));
  assert.ok(optionsContain(current, { visible: true, width: undefined }));
  assert.ok(!optionsContain(current, { scaleMargins: { top: 0.2 } }));
  assert.ok(!optionsContain(current, { textColor: "#fff" }));
});

test("a value store notifies only on a changed value", () => {
  const store = createChartValueStore<{ y: number } | null>(null, (a, b) => a?.y === b?.y);
  let calls = 0;
  const unsubscribe = store.subscribe(() => {
    calls += 1;
  });
  store.set({ y: 1 });
  store.set({ y: 1 });
  store.set({ y: 2 });
  unsubscribe();
  store.set({ y: 3 });
  assert.equal(calls, 2);
  assert.deepEqual(store.get(), { y: 3 });
});

function attach<T extends { attached(param: SeriesAttachedParameter<Time>): void }>(primitive: T) {
  let requests = 0;
  primitive.attached({ requestUpdate: () => { requests += 1; } } as unknown as SeriesAttachedParameter<Time>);
  return () => requests;
}

test("series primitives request a (full) chart update only when their picture changes", () => {
  const plot = new PinePlotLinePrimitive();
  const plotRequests = attach(plot);
  const style = { color: "#fff", lineWidth: 1, lineStyle: 0 };
  plot.update([{ time: 1 as Time, value: 1 }], style);
  plot.update([{ time: 1 as Time, value: 2 }], { ...style });
  assert.equal(plotRequests(), 1, "new points alone ride on the host series write");
  plot.update([{ time: 1 as Time, value: 2 }], { ...style, color: "#000" });
  plot.update([], { ...style, color: "#000" });
  assert.equal(plotRequests(), 3, "a restyle or a cleared line repaints");

  const drawing = new PineDrawingPrimitive();
  const drawingRequests = attach(drawing);
  const shape = () => ({
    kind: "line" as const,
    points: [{ time: 1 as Time, value: 1 }, { time: 2 as Time, value: 2 }],
    future: undefined,
    stroke: { color: "#fff", width: 1, style: 0 },
    extendLeft: false,
    arrow: undefined,
  });
  drawing.update(shape());
  drawing.update(shape());
  assert.equal(drawingRequests(), 1);

  const reference = new ReferenceExtensionPrimitive();
  const referenceRequests = attach(reference);
  reference.update(null, null);
  assert.equal(referenceRequests(), 0);
});

test("pane button states compare by value", () => {
  const order = ["price", "a", "b"];
  assert.ok(samePaneButtonState(paneButtonState(order, "a"), paneButtonState(order, "a")));
  assert.ok(!samePaneButtonState(paneButtonState(order, "a"), paneButtonState(order, "b")));
});

test("a history refresh keeps the objects of unchanged candles", () => {
  const bar = (time: number, close: number): MarketCandle => ({ time, open: 1, high: 2, low: 0.5, close, volume: 3 });
  const previous = [bar(1, 1), bar(2, 1), bar(3, 1)];
  const next = shareUnchangedCandles(previous, [bar(1, 1), bar(2, 1.5), bar(3, 1), bar(4, 1)]);
  assert.equal(next[0], previous[0]);
  assert.notEqual(next[1], previous[1], "a changed bar keeps its new object");
  assert.equal(next[2], previous[2]);
  assert.equal(next[3].time, 4);
});
