import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing } from "../../src/types/drawing";
import {
  anchorHits,
  boundsFromPoints,
  curveBodyHits,
  ellipseDistance,
  quadControlThroughPoint,
  sampleQuadratic,
  sampleCubic,
  segmentBodyHits,
  strokeHitTolerance,
  type XY,
} from "../../src/components/chart/drawing/tools/plugins/shapeGeometry";

const drawing: Drawing = {
  id: "shape-test",
  tool: "triangle",
  color: "#2962ff",
  lineWidth: 1.5,
  points: [],
};

test("anchor hits preserve explicit anchor index for middle vertices", () => {
  const projected: XY[] = [
    { x: 0, y: 0 },
    { x: 100, y: 100 },
    { x: 200, y: 0 },
  ];

  const hits = anchorHits(drawing, projected, 100, 100);
  const middle = hits.find((hit) => hit.anchorIndex === 1);

  assert.ok(middle);
  assert.equal(middle.target, "p0");
});

test("curve sampling adapts in CSS-pixel space and stroke tolerance scales", () => {
  const short = sampleCubic(
    { x: 0, y: 0 },
    { x: 10, y: 10 },
    { x: 20, y: 10 },
    { x: 30, y: 0 },
  );
  const long = sampleCubic(
    { x: 0, y: 0 },
    { x: 300, y: 300 },
    { x: 600, y: 300 },
    { x: 900, y: 0 },
  );
  assert.ok(long.length > short.length);
  assert.equal(strokeHitTolerance(1), 20);
  assert.equal(strokeHitTolerance(40), 26);
});

test("distance to an ellipse outline, not to its box", () => {
  assert.equal(ellipseDistance(100, 0, 100, 20), 0);
  assert.equal(ellipseDistance(0, 20, 100, 20), 0);
  assert.ok(Math.abs(ellipseDistance(103, 0, 100, 20) - 3) < 0.2);
  assert.ok(Math.abs(ellipseDistance(0, 23, 100, 20) - 3) < 0.5);
  assert.equal(ellipseDistance(0, 0, 100, 20), 20);
  assert.ok(ellipseDistance(100, 20, 100, 20) > 5, "corner of the box");
});

test("a closed path is hit on every edge", () => {
  const triangle: XY[] = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 100 }];
  assert.equal(segmentBodyHits(drawing, triangle, 50, 0, true)[0]?.distance, 0);
  assert.equal(segmentBodyHits(drawing, triangle, 25, 50, true)[0]?.distance, 0);
  assert.equal(segmentBodyHits(drawing, triangle, 25, 50).length, 0);
});

test("sampled quadratic curves hit-test and bound their visible curve body", () => {
  const start: XY = { x: 0, y: 0 };
  const end: XY = { x: 10, y: 0 };
  const peak: XY = { x: 5, y: 5 };
  const control = quadControlThroughPoint(start, end, peak);
  const samples = sampleQuadratic(start, control, end, 10);
  const bounds = boundsFromPoints(samples);

  assert.equal(samples[5].x, 5);
  assert.equal(samples[5].y, 5);
  assert.equal(curveBodyHits(drawing, samples, 5, 5).length, 1);
  assert.ok(bounds);
  assert.equal(bounds.y, 0);
  assert.equal(bounds.h, 5);
});
