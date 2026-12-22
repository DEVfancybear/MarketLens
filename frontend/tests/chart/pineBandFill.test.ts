import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PineBandFillPrimitive, pineBandFillPriceRange, pineBandFillShapes, usesPineBandFillRenderer,
} from "../../src/components/chart/pineBandFillPrimitive";
import { resolveIndicatorSeriesWrite } from "../../src/services/indicatorSeriesWritePlan";

const RED = "#ff0000";
const BLUE = "#0000ff";

describe("Pine fill(plot1, plot2) band", () => {
  it("paints the segment from bar i-1 to bar i in the colour of bar i (tradingview.com, 2026-12-11)", () => {
    const shapes = pineBandFillShapes(
      [
        { x: 0, top: 10, bottom: 50, color: BLUE },
        { x: 20, top: 30, bottom: 50, color: RED },
        { x: 40, top: 10, bottom: 50, color: BLUE },
      ],
      20,
    );
    assert.deepEqual(shapes, [
      { color: RED, polygons: [[[0, 10], [20, 30], [20, 50], [0, 50]]] },
      { color: BLUE, polygons: [[[20, 30], [40, 10], [40, 50], [20, 50]]] },
    ]);
  });

  it("merges same-coloured segments into one polygon and skips na colours", () => {
    const shapes = pineBandFillShapes(
      [
        { x: 0, top: 10, bottom: 50, color: RED },
        { x: 20, top: 20, bottom: 50, color: RED },
        { x: 40, top: 30, bottom: 50, color: RED },
        { x: 60, top: 30, bottom: 50, color: "rgba(0, 0, 0, 0)" },
      ],
      20,
    );
    assert.deepEqual(shapes, [{ color: RED, polygons: [[[0, 10], [20, 20], [40, 30], [40, 50], [20, 50], [0, 50]]] }]);
  });

  it("ends a run stopped by an na bar with a column in that bar's colour, if it is another one (2026-12-22)", () => {
    const column = [[100, 10], [105, 10], [105, 50], [95, 50], [95, 10]].map(([x, y]) => [x, y] as const);
    const alone = { x: 100, top: 10, bottom: 50, color: RED };
    assert.deepEqual(pineBandFillShapes([alone], 20, { color: BLUE }), [{ color: BLUE, polygons: [column] }]);
    assert.deepEqual(pineBandFillShapes([alone], 20), []);
    const run = [{ ...alone, x: 80 }, alone];
    const area = [[80, 10], [100, 10], [100, 50], [80, 50]].map(([x, y]) => [x, y] as const);
    assert.deepEqual(pineBandFillShapes(run, 20, { color: RED }), [{ color: RED, polygons: [area] }]);
    assert.deepEqual(pineBandFillShapes(run, 20, { color: BLUE }), [{ color: RED, polygons: [area] }, { color: BLUE, polygons: [column] }]);
    assert.deepEqual(pineBandFillShapes(run, 20, { color: "rgba(0, 0, 0, 0)" }).length, 1);
  });

  it("joins the bars of each edge over a gap (fillgaps = true)", () => {
    const item = (x: number, top: number | null, bottom: number | null, color = RED) => ({ x, top, bottom, color });
    assert.deepEqual(pineBandFillShapes([item(0, 10, 50), item(20, null, 60), item(60, 30, null), item(80, 20, 70)], 20), [
      { color: RED, polygons: [[[0, 10], [60, 30], [80, 20], [80, 70], [20, 60], [0, 50]]] },
    ]);
    // Another colour from bar 2 on, whose only bar on the second edge is the last.
    assert.deepEqual(pineBandFillShapes([item(0, 10, 50), item(20, 10, 50), item(60, 30, null, BLUE), item(80, 20, 70, BLUE)], 20), [
      { color: RED, polygons: [[[0, 10], [20, 10], [20, 50], [0, 50]]] },
      { color: BLUE, polygons: [[[20, 10], [60, 30], [80, 20], [80, 70], [20, 50]]] },
    ]);
    assert.deepEqual(pineBandFillShapes([item(0, 10, null), item(20, 10, null), item(40, 10, null)], 20), [], "one edge has no bar");
  });

  it("fills all areas of a colour together, in device pixels", () => {
    const item = (x: number, color: string) => ({ x, top: 10, bottom: 50, color });
    const shapes = pineBandFillShapes([item(0, RED), item(20, RED), item(40, BLUE), item(60.4, RED)], 20, undefined,
      { horizontalPixelRatio: 1.5, verticalPixelRatio: 2 });
    assert.deepEqual(shapes.map(({ color, polygons }) => [color, polygons.length]), [[RED, 2], [BLUE, 1]]);
    assert.deepEqual(shapes[0].polygons[1], [[60, 20], [91, 20], [91, 100], [60, 100]]);
  });

  it("looks for both edges beyond the bars in view", () => {
    const primitive = new PineBandFillPrimitive();
    const x: number[] = [];
    primitive.attached({
      chart: { timeScale: () => ({
        timeToCoordinate: (time: number) => time, logicalToCoordinate: (index: number) => index, getVisibleRange: () => ({ from: 5, to: 6 }),
      }) },
      series: { priceToCoordinate: (price: number) => price },
      requestUpdate() {},
    } as never);
    const points = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((time) => ({ time: time as never, value: time, ...(time === 2 || time === 8 ? { base: 3 } : {}) }));
    primitive.update(points, RED, null, [7]);
    const context = {
      save() {}, restore() {}, beginPath() {}, closePath() {}, fill() {},
      moveTo: (at: number) => x.push(at), lineTo: (at: number) => x.push(at),
    };
    primitive.paneViews()[0].renderer()!.draw({ useBitmapCoordinateSpace: (draw: (scope: object) => void) =>
      draw({ context, horizontalPixelRatio: 1, verticalPixelRatio: 1 }) } as never);
    assert.deepEqual([Math.min(...x), Math.max(...x)], [2, 8], "bar 7 is on the second edge only");
  });

  it("puts both edges of the visible bars in the autoscale", () => {
    const points = [
      { time: 10 as never, value: 70, base: 5 },
      { time: 11 as never, value: 60, base: 20 },
      { time: 12 as never, value: 90, base: 25 },
      { time: 13 as never, value: 50, base: 1 },
    ];
    const indexOf = (time: unknown) => Number(time) - 10;
    assert.deepEqual(pineBandFillPriceRange(points, indexOf, 1, 2), { minValue: 20, maxValue: 90 });
    assert.deepEqual(pineBandFillPriceRange(points, indexOf, 0, 3), { minValue: 1, maxValue: 90 });
    assert.equal(pineBandFillPriceRange(points, indexOf, 5, 9), null);
  });

  it("is used for band fills only", () => {
    assert.equal(usesPineBandFillRenderer({ type: "baselineFill", band: true }), true);
    assert.equal(usesPineBandFillRenderer({ type: "baselineFill" }), false);
    assert.equal(usesPineBandFillRenderer({ type: "line", band: true }), false);
  });

  it("runs a gradient between the bar's two prices, whatever its edges are", () => {
    const gradient = { from: 0, to: 100, color: BLUE };
    const NA = "rgba(0, 0, 0, 0)";
    const shapes = pineBandFillShapes(
      [
        { x: 0, top: 10, bottom: 50, color: RED, gradient },
        { x: 20, top: 20, bottom: 50, color: RED, gradient: { ...gradient } },
        { x: 40, top: 30, bottom: 50, color: RED, gradient: { ...gradient, to: 90 } },
        { x: 60, top: 30, bottom: 50, color: NA, gradient },
        { x: 80, top: 30, bottom: 50, color: NA, gradient: { ...gradient, color: NA } },
      ],
      20,
    );
    assert.deepEqual(shapes.map(({ color, gradient: paint, polygons }) => [color, paint?.to, paint?.color, polygons[0][0][0]]), [
      [RED, 100, BLUE, 0], [RED, 90, BLUE, 20], [NA, 100, BLUE, 40],
    ]);
  });

  it("rewrites the newest point when only its gradient changed", () => {
    const point = (color: string) => [{ time: 1, value: 70, base: 30, color: RED, gradient: { time: 1, value: 80, base: 20, color } }];
    assert.equal(resolveIndicatorSeriesWrite(point(BLUE), point(BLUE)).plan, "none");
    assert.notEqual(resolveIndicatorSeriesWrite(point(BLUE), point(RED)).plan, "none");
  });

  it("rewrites the newest point when only its second edge moved", () => {
    const previous = [{ time: 1, value: 70, base: 30 }, { time: 2, value: 70, base: 30 }];
    const next = [{ time: 1, value: 70, base: 30 }, { time: 2, value: 70, base: 35 }];
    assert.notEqual(resolveIndicatorSeriesWrite(previous, next).plan, "none");
  });
});
