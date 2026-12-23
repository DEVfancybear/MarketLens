import assert from "node:assert/strict";
import { test } from "node:test";
import type { Candle, IndicatorSeries } from "../../src/types";
import { batchPriceDrawings, drawingsThroughCutoff } from "../../src/components/chart/indicatorDrawingBatch";
import { PineDrawingPrimitive } from "../../src/components/chart/pineDrawingPrimitive";

const candles: Candle[] = [1, 2, 3, 4].map(time =>
  ({ time, low: 1, high: 20, open: 9, close: 10, volume: 7 }));

function box(value: number, times = [1, 3]): IndicatorSeries {
  return {
    key: "box" + value, color: "#ff00ff", type: "baselineFill", baseValue: value - 2,
    drawing: "box", data: times.map(time => ({ time, value })),
  };
}

test("hundreds of price objects use two series with the same visible extrema at every bar", () => {
  const input = Array.from({ length: 200 }, (_, i) => box(i, [1, 3, 8]));
  const result = batchPriceDrawings(input, candles);
  assert.equal(result.length, 2);
  assert.equal(result, batchPriceDrawings(input, candles));
  assert.deepEqual(result[0].data, [{ time: 1, value: 0 }, { time: 3, value: 0 }]);
  assert.deepEqual(result[1].data, [{ time: 1, value: 199 }, { time: 3, value: 199 }]);
  assert.equal(result[1].drawingBatch?.length, 200);
  const changed = batchPriceDrawings(input, candles.slice(1));
  assert.deepEqual(changed[0].data, [{ time: 3, value: 0 }]);
  assert.equal(input[0].data.length, 3);
});

test("a batch keeps Pine paint order and never crosses plots or special scales", () => {
  const line: IndicatorSeries = {
    key: "line", drawing: "line", color: "#aabbcc", arrow: "both",
    data: [{ time: 2, value: 14 }, { time: 4, value: 9 }],
  };
  const unscaled = { ...box(7), autoscale: false };
  const plot = { ...line, drawing: undefined, plot: true };
  const bordered = { ...box(8), border: { color: "#123456", width: 1, style: 0 as const } };
  const inputs = [box(6), line, bordered, plot, box(5), unscaled, box(9), box(10)];
  const result = batchPriceDrawings(inputs, candles);
  assert.deepEqual(result.slice(2), inputs.slice(3));
  const shapes = result[1].drawingBatch!;
  assert.deepEqual(shapes.map(shape => shape.kind), ["box", "line", "box"]);
  assert.equal(shapes[1].kind === "line" && shapes[1].arrow, "both");
  assert.equal(shapes[2].stroke?.color, "#123456");
  assert.deepEqual(result[0].data.map(p => p.time), [1, 2, 3, 4]);
});

test("batched box fills use chart coordinates and extend into the future without new bars", () => {
  const future = { ...box(12), futureExtension: { bars: 2, value: 12 } };
  const hidden = { ...box(7), baseValue: 9 };
  const result = batchPriceDrawings([box(10), hidden, future, box(8, [2])], candles);
  const primitive = new PineDrawingPrimitive();
  primitive.attached({
    chart: { timeScale: () => ({
      timeToCoordinate: (t: number) => t * 10, timeToIndex: (t: number) => t,
      logicalToCoordinate: (t: number) => t * 10,
      options: () => ({ barSpacing: 10 }),
    }) },
    series: { priceToCoordinate: (price: number) => 100 - price },
    requestUpdate: () => {},
  } as unknown as Parameters<typeof primitive.attached>[0]);
  const fills: number[][] = [];
  const stops: [number, string][] = [];
  const context = {
    save() {}, restore() {},
    createLinearGradient: () => ({ addColorStop(stop: number, color: string) { stops.push([stop, color]); } }),
    fillRect(...args: number[]) { fills.push(args); },
  };
  let transforms = 0;
  const target = {
    useBitmapCoordinateSpace(draw: (params: object) => void) {
      transforms++;
      draw({ context, bitmapSize: { width: 300, height: 200 }, horizontalPixelRatio: 2, verticalPixelRatio: 2 });
    },
  };
  primitive.updateBatch(result[1].drawingBatch!);
  const renderer = primitive.paneViews()[0].renderer()!;
  renderer.draw(target as unknown as Parameters<typeof renderer.draw>[0]);
  assert.equal(transforms, 1, "one canvas transform for all boxes");
  assert.deepEqual(fills, [
    [20, 180, 40, 4], [20, 186, 40, -4], [20, 176, 40, 4], [60, 176, 40, 4], [30, 184, 20, 4],
  ]);
  assert.deepEqual(stops.slice(5, 7), [[0.91, "#ff00ff"], [0.91, "transparent"]]);
  assert.deepEqual(result[0].data.map(p => p.time), [1, 2, 3]);
  primitive.update(null);
  renderer.draw(target as unknown as Parameters<typeof renderer.draw>[0]);
  assert.equal(fills.length, 5);
  assert.equal(transforms, 1, "cleared batches have no canvas setup");
});

test("a polyline is batched even alone, and its place does not move the price scale", () => {
  const polyline: IndicatorSeries = {
    key: "p", type: "line", drawing: "polyline", color: "#ff0000", lastValueVisible: false,
    path: { bars: [-2, 5], prices: [400, 900] }, data: [{ time: 4, value: 900 }],
  };
  const [low, high] = batchPriceDrawings([polyline], candles);
  assert.deepEqual([low.data, high.data], [[{ time: 4, value: 10 }], [{ time: 4, value: 10 }]], "the close of its bar");
  assert.equal(high.drawingBatch![0].kind, "polyline");
  const plot: IndicatorSeries = { key: "plot", color: "#0000ff", plot: true, data: [{ time: 1, value: 3 }] };
  assert.deepEqual(batchPriceDrawings([plot, polyline], candles).map(({ key }) => key), ["plot", "drawing-batch-1-low", "drawing-batch-1-high"]);
  assert.equal(batchPriceDrawings([plot, { ...polyline, autoscale: false }], candles).length, 2);
});

test("a polyline follows the last bar drawn while a Replay step is drawn bar by bar", () => {
  const bars: Candle[] = [10, 20, 30, 40, 50, 60].map(time => ({ ...candles[0], time }));
  const polyline = (anchor: number, path: number[]): IndicatorSeries => ({
    key: "p", type: "line", drawing: "polyline", color: "#ff0000", data: [{ time: anchor, value: 1 }],
    path: { bars: path, prices: path.map((_, index) => index), curved: true },
  });
  const shown = (series: IndicatorSeries, cutoff: number) => {
    const [{ data, path }] = drawingsThroughCutoff([series], bars, cutoff);
    return [data[0].time, path!.bars];
  };
  // It runs from the first bar over the fourth and the last one to three bars after that.
  const live = polyline(60, [-5, -2, 0, 3]);
  assert.deepEqual(shown(live, 30), [30, [-2, 0, 0, 3]]);
  assert.deepEqual(shown(live, 50), [50, [-4, -1, 0, 3]]);
  assert.deepEqual(shown(live, 60), [60, [-5, -2, 0, 3]]);
  // One that ends on a bar drawn stays, one of later bars only waits for the first of them.
  const [past, later] = [polyline(30, [-2, 0]), polyline(60, [-1, 0])];
  assert.equal(drawingsThroughCutoff([past, later], bars, 40)[0], past);
  assert.equal(drawingsThroughCutoff([past, later], bars, 40)[1], later);
  assert.deepEqual(shown(later, 50), [50, [0, 0]]);
  // Nothing to place: the same outputs again.
  for (const [series, cutoff] of [[[live], 60], [[live], 5], [[box(3)], 30]] as const) {
    assert.equal(drawingsThroughCutoff(series, bars, cutoff), series);
  }
});
