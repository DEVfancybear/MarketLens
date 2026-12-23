import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing } from "../../src/types/drawing";
import {
  constrainPointTo45Degrees,
  extendSegment,
  finiteSegmentBodyHits,
  horizontalRayBodyHits,
  twoPointAnchorHits,
  type Segment,
} from "../../src/components/chart/drawing/tools/plugins/lineGeometry";

const drawing: Drawing = {
  id: "line-test",
  tool: "ray",
  color: "#2962ff",
  lineWidth: 1.5,
  points: [],
};

test("a right-extended segment follows the first-to-second anchor direction", () => {
  const leftRay: Segment = {
    a: { x: 100, y: 100 },
    b: { x: 50, y: 100 },
  };
  const ray = extendSegment(leftRay, "right");

  assert.equal(finiteSegmentBodyHits(drawing, ray, 20, 100).length, 1);
  assert.equal(finiteSegmentBodyHits(drawing, ray, 150, 100).length, 0);
});

test("a both-ways extended segment is hit on both sides of the anchors", () => {
  const segment: Segment = {
    a: { x: 80, y: 100 },
    b: { x: 120, y: 100 },
  };
  const line = extendSegment(segment, "both");

  assert.equal(finiteSegmentBodyHits(drawing, line, 20, 100).length, 1);
  assert.equal(finiteSegmentBodyHits(drawing, line, 180, 100).length, 1);
  assert.deepEqual(extendSegment(segment, "none"), segment);
});

test("horizontal ray only selects from its start point to the right", () => {
  const start = { x: 50, y: 40 };

  assert.equal(horizontalRayBodyHits(drawing, start, 80, 40).length, 1);
  assert.equal(horizontalRayBodyHits(drawing, start, 10, 40).length, 0);
});

test("line anchor hits preserve explicit endpoint anchor indices", () => {
  const segment: Segment = {
    a: { x: 10, y: 10 },
    b: { x: 100, y: 10 },
  };

  const first = twoPointAnchorHits(drawing, segment, 10, 10);
  const second = twoPointAnchorHits(drawing, segment, 100, 10);

  assert.equal(first[0].anchorIndex, 0);
  assert.equal(first[0].target, "p1");
  assert.equal(second[0].anchorIndex, 1);
  assert.equal(second[0].target, "p2");
});

test("Shift constraint snaps trendline endpoints to visual 45-degree increments", () => {
  const anchor = { time: 0, price: 0 };
  // Bars are 2px apart.
  const projection = {
    toX: (time: number) => time,
    toY: (price: number) => price,
    fromXY: (x: number, y: number) => ({ time: Math.round(x / 2) * 2, price: y }),
    paneTop: 0,
  };
  // A diagonal keeps the distance (12.2 -> 8.6 both ways), then sits on a bar.
  assert.deepEqual(constrainPointTo45Degrees(anchor, { time: 10, price: 7 }, projection), { time: 8, price: 8 });
  assert.deepEqual(constrainPointTo45Degrees(anchor, { time: -10, price: 7 }, projection), { time: -8, price: 8 });
  // Along an axis it stays level with the pointer (tradingview.com 2026-12-23).
  assert.deepEqual(constrainPointTo45Degrees(anchor, { time: 1, price: 10 }, projection), { time: 0, price: 10 });
  assert.deepEqual(constrainPointTo45Degrees(anchor, { time: 10, price: 1 }, projection), { time: 10, price: 0 });
});
