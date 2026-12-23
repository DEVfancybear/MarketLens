/**
 * What every handle of the channels and of Fib wedge does to the other points,
 * as measured by dragging them on TradingView (2026-12-23).
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing, DrawingTool, Point } from "../../src/types/drawing";
import type { DrawingTransformProjection } from "../../src/components/chart/drawing/tools/ToolRegistry";
import { getTool } from "../../src/components/chart/drawing/tools/ToolRegistry";
import "../../src/components/chart/drawing/tools/adapters";
import { transformPointerProjection } from "../../src/components/chart/drawing/interaction/pointerProjection";
import { getDrawingToolManifestEntry } from "../../src/types/drawingToolManifest";

/** One price unit is one pixel, upwards; a second is a pixel, but the bars from 300 on are twice as far apart. */
const toX = (time: number) => (time <= 300 ? time : 300 + (time - 300) * 2);
const projection: DrawingTransformProjection = {
  toX,
  toY: (price) => -price,
  fromXY: (x, y) => ({ time: x <= 300 ? x : 300 + (x - 300) / 2, price: -y }),
  paneTop: 0,
};
const at = (time: number, price: number): Point => ({ time, price });
const drag = (tool: DrawingTool, points: Point[], index: number, pointer: Point) =>
  getTool(tool)!.moveAnchor(points, index, pointer, { projection });
const rounded = (points: Point[]) => points.map(({ time, price }) => at(Math.round(time * 10) / 10, Math.round(price * 10) / 10 + 0));

test("a parallel channel keeps its width from its four corners", () => {
  const points = [at(100, 100), at(200, 150), at(100, 160)];
  assert.deepEqual(drag("channel", points, 0, at(120, 80)), [at(120, 80), at(200, 150), at(120, 140)]);
  assert.deepEqual(drag("channel", points, 1, at(220, 190)), [at(100, 100), at(220, 190), at(100, 160)]);
  // The corners of the second line do the same for the end below them.
  assert.deepEqual(drag("channel", points, 2, at(120, 140)), [at(120, 80), at(200, 150), at(120, 140)]);
  assert.deepEqual(drag("channel", points, 3, at(220, 250)), [at(100, 100), at(220, 190), at(100, 160)]);
});

test("the middle handles of a parallel channel move one line and leave the other", () => {
  const points = [at(100, 100), at(200, 150), at(100, 160)];
  // Over the first line's price at the pointer's place: 100 + 50 * 0.8 = 140.
  assert.deepEqual(drag("channel", points, 4, at(180, 240)), [at(100, 100), at(200, 150), at(100, 200)]);
  assert.deepEqual(drag("channel", points, 5, at(180, 170)), [at(100, 130), at(200, 180), at(100, 160)]);
  // They go up and down, so the pointer's place between two bars counts.
  const definition = getDrawingToolManifestEntry("channel");
  assert.equal(transformPointerProjection(definition, 4).subBarTime, true);
  assert.equal(transformPointerProjection(definition, 5).subBarTime, true);
  assert.equal(transformPointerProjection(definition, 3).subBarTime, false);
});

test("the second line of a new parallel channel goes through the click, over a gap too", () => {
  // On screen the click is halfway (x 300 between 200 and 400); in time it is two thirds of the way.
  const placed = getTool("channel")!.placePoints!([at(200, 100), at(350, 200), at(300, 180)], projection);
  assert.deepEqual(rounded(placed), [at(200, 100), at(350, 200), at(200, 130)]);
  const two = [at(200, 100), at(350, 200)];
  assert.deepEqual(getTool("channel")!.placePoints!(two, projection), two);
});

test("flat top/bottom and disjoint channel share their left and right bars", () => {
  const points = [at(100, 100), at(200, 150), at(230, 60)];
  assert.deepEqual(drag("flatTopBottom", points, 1, at(220, 170)), [at(100, 100), at(220, 170), at(230, 60)]);
  assert.deepEqual(drag("flatTopBottom", points, 2, at(220, 50)), [at(100, 100), at(220, 150), at(220, 50)]);
  assert.deepEqual(drag("flatTopBottom", points, 3, at(120, 50)), [at(120, 100), at(200, 150), at(230, 50)]);
  // Mirrored: the left end of the second line (60 + 50 = 110) stays when the first line turns.
  assert.deepEqual(drag("disjointChannel", points, 1, at(220, 170)), [at(100, 100), at(220, 170), at(230, 40)]);
  assert.deepEqual(drag("disjointChannel", points, 2, at(220, 50)), [at(100, 100), at(200, 150), at(200, 50)]);
  assert.deepEqual(drag("disjointChannel", points, 3, at(120, 130)), [at(120, 80), at(200, 150), at(230, 60)]);
});

test("both sides of a Fib wedge stay as long as each other", () => {
  const wedge = getTool("fibWedge")!;
  // The third click only gives a direction.
  assert.deepEqual(rounded(wedge.placePoints!([at(100, 0), at(200, 0), at(130, 40)], projection)), [
    at(100, 0), at(200, 0), at(160, 80),
  ]);
  const points = [at(100, 0), at(200, 0), at(160, 80)];
  assert.deepEqual(rounded(drag("fibWedge", points, 1, at(250, 0))), [at(100, 0), at(250, 0), at(190, 120)]);
  assert.deepEqual(rounded(drag("fibWedge", points, 2, at(100, 50))), [at(100, 0), at(150, 0), at(100, 50)]);
  // An older drawing whose third point is off the arc shows its handle on it.
  const old: Drawing = { id: "w", tool: "fibWedge", color: "#fff", lineWidth: 1, points: [at(100, 0), at(200, 0), at(130, 40)] };
  const handles = wedge.getAnchors(old, projection.toX, projection.toY);
  assert.deepEqual([Math.round(handles[2].x!), Math.round(handles[2].y!)], [160, -80]);
});
