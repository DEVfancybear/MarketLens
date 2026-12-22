import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pineBandFillPriceRange, pineBandFillShapes, usesPineBandFillRenderer } from "../../src/components/chart/pineBandFillPrimitive";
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
      { color: RED, points: [[0, 10], [20, 30], [20, 50], [0, 50]] },
      { color: BLUE, points: [[20, 30], [40, 10], [40, 50], [20, 50]] },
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
    assert.deepEqual(shapes, [{ color: RED, points: [[0, 10], [20, 20], [40, 30], [40, 50], [20, 50], [0, 50]] }]);
  });

  it("ends a run stopped by an na bar with a quarter-bar stub in that bar's colour", () => {
    const shapes = pineBandFillShapes([{ x: 100, top: 10, bottom: 50, color: RED }], 20, BLUE);
    assert.deepEqual(shapes, [{ color: BLUE, points: [[100, 10], [105, 10], [105, 50], [100, 50]] }]);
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
    assert.deepEqual(shapes.map(({ color, gradient: paint, points }) => [color, paint?.to, paint?.color, points[0][0]]), [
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
