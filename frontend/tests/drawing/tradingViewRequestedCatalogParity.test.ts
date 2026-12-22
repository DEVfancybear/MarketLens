import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing } from "../../src/types/drawing";
import { fibSpiralSamples } from "../../src/components/chart/drawing/tools/plugins/FibSpiralTool";
import { getTool } from "../../src/components/chart/drawing/tools/ToolRegistry";
import "../../src/components/chart/drawing/tools/adapters";
import {
  DRAWING_TOOL_MANIFEST,
  getDrawingToolManifestEntry,
} from "../../src/types/drawingToolManifest";

// tradingview.com Cursors menu, 2026-12-11: Horizontal / Vertical cursor
// follow Cross; Eraser sits under a divider.
const CURSORS = [
  "crosshair",
  "horizontalCursor",
  "verticalCursor",
  "dotCursor",
  "cursor",
  "demonstrationCursor",
  "magicCursor",
  "eraser",
] as const;

// The Gann tools are hidden until users ask for them (2026-12-03); their
// adapters stay registered for saved drawings.
const HIDDEN_FIBONACCI_GROUP_TOOLS = ["gannFan", "gannSquare", "gannBox"] as const;

// tradingview.com FIBONACCI flyout order (2026-12-14): Fib channel is third.
const FIBONACCI_AND_GANN = [
  "fibRetracement",
  "fibExtension",
  "fibChannel",
  "fibTimeZone",
  "fibSpeedFan",
  "trendFibTime",
  "fibCircles",
  "fibSpiral",
  "fibSpeedArcs",
  "fibWedge",
  "pitchfan",
] as const;

// tradingview.com Geometric shapes flyout (2026-12-16): Arrow marker opens
// the ARROWS section, before Arrow.
const GEOMETRIC_SHAPES = [
  "brush",
  "highlighter",
  "arrowMarker",
  "arrow",
  "arrowMarkUp",
  "arrowMarkDown",
  "rectangle",
  "rotatedRect",
  "path",
  "circle",
  "ellipse",
  "polyline",
  "triangle",
  "arc",
  "curve",
  "doubleCurve",
] as const;

// The annotations menu offers only Text and Image (user request 2026-12-04);
// the other annotation tools stay registered so saved drawings still load.
const ANNOTATIONS = ["text", "image"] as const;
const HIDDEN_ANNOTATIONS = [
  "note",
  "priceNote",
  "pin",
  "table",
  "callout",
  "comment",
  "priceLabel",
  "signpost",
  "flag",
  "socialEmbed",
] as const;

// tradingview.com "Forecasting and measurement tools", 2026-12-11: Long and
// Short position open the Forecasting section of the same menu.
const FORECASTING_AND_MEASUREMENT = [
  "long",
  "short",
  "forecast",
  "barsPattern",
  "ghostFeed",
  "sector",
  "anchoredVWAP",
  "fixedVolumeProfile",
  "anchoredVolumeProfile",
  "priceRange",
  "dateRange",
  "datePriceRange",
] as const;

function creatableIds(group: "cursor" | "fibonacci" | "shapes" | "annotations" | "measurements") {
  return DRAWING_TOOL_MANIFEST
    .filter((entry) =>
      entry.group === group
      && (group === "cursor" || entry.preferredForCreation),
    )
    .map((entry) => entry.id);
}

test("requested TradingView groups expose every researched tool in official order", () => {
  assert.deepEqual(creatableIds("cursor"), [...CURSORS]);
  assert.deepEqual(creatableIds("fibonacci"), [...FIBONACCI_AND_GANN]);
  assert.deepEqual(creatableIds("shapes"), [...GEOMETRIC_SHAPES]);
  assert.deepEqual(creatableIds("annotations"), [...ANNOTATIONS]);
  assert.deepEqual(creatableIds("measurements"), [...FORECASTING_AND_MEASUREMENT]);
  assert.deepEqual(
    FORECASTING_AND_MEASUREMENT.map((id) => getDrawingToolManifestEntry(id).section),
    [
      "FORECASTING", "FORECASTING", "FORECASTING", "FORECASTING", "FORECASTING", "FORECASTING",
      "VOLUME-BASED", "VOLUME-BASED", "VOLUME-BASED",
      "MEASURERS", "MEASURERS", "MEASURERS",
    ],
  );
  assert.deepEqual(
    CURSORS.filter((id) => getDrawingToolManifestEntry(id).menuDividerBefore),
    ["eraser"],
  );
});

test("every requested persistent tool has its own registered production adapter", () => {
  for (const tool of [
    ...FIBONACCI_AND_GANN,
    ...HIDDEN_FIBONACCI_GROUP_TOOLS,
    ...GEOMETRIC_SHAPES,
    ...ANNOTATIONS,
    ...HIDDEN_ANNOTATIONS,
  ]) {
    const definition = getDrawingToolManifestEntry(tool);
    assert.equal(definition.persistent, true, `${tool}: persistent`);
    assert.equal(getTool(tool)?.tool, tool, `${tool}: adapter`);
  }
});

test("researched point counts and special interactions remain explicit", () => {
  const expectedPoints = {
    fibRetracement: 2,
    fibExtension: 3,
    fibTimeZone: 2,
    fibChannel: 3,
    fibSpeedFan: 2,
    trendFibTime: 3,
    fibCircles: 2,
    fibSpiral: 2,
    fibSpeedArcs: 2,
    // TradingView's Fib Wedge takes three clicks: centre, first edge, second edge.
    fibWedge: 3,
    pitchfan: 3,
    gannFan: 2,
    gannSquare: 2,
    gannBox: 2,
    rotatedRect: 3,
    triangle: 3,
    arc: 3,
    doubleCurve: 4,
    priceNote: 2,
    pin: 1,
  } as const;

  for (const [tool, points] of Object.entries(expectedPoints)) {
    const definition = getDrawingToolManifestEntry(
      tool as keyof typeof expectedPoints,
    );
    assert.equal(
      definition.maxPoints ?? definition.minPoints,
      points,
      `${tool}: anchor count`,
    );
  }

  assert.equal(getDrawingToolManifestEntry("polyline").freeformCloseOnFirstPoint, true);
  assert.equal(getDrawingToolManifestEntry("demonstrationCursor").modeInteraction, "demonstration");
  assert.equal(getDrawingToolManifestEntry("priceNote").angleConstraint, "45-degree");
  assert.equal(getDrawingToolManifestEntry("fibWedge").creationMode, "fixed-multi-point");
});

test("compatibility-only tools stay loadable but out of the current official menus", () => {
  for (const tool of ["fib", "arrowMarkLeft", "arrowMarkRight", ...HIDDEN_FIBONACCI_GROUP_TOOLS] as const) {
    assert.equal(getDrawingToolManifestEntry(tool).preferredForCreation, false);
    assert.ok(getTool(tool), `${tool}: legacy documents remain renderable`);
  }
  assert.equal(getDrawingToolManifestEntry("emoji").group, "icons");
  for (const tool of [
    "pitchfork",
    "insidePitchfork",
    "schiffPitchfork",
    "modifiedSchiffPitchfork",
  ] as const) {
    assert.equal(getDrawingToolManifestEntry(tool).group, "lines");
  }
});

test("Fib Spiral is a golden spiral through B that grows clockwise; Counterclockwise mirrors it", () => {
  // TradingView (2026-12-03): pole on A, r = |AB| * phi^(angle / 90deg), winding
  // outward clockwise on screen from a sub-pixel radius past the pane.
  const center = { x: 100, y: 100 };
  const edge = { x: 200, y: 100 };
  const normal = fibSpiralSamples(center, edge, false, 1000);
  const reversed = fibSpiralSamples(center, edge, true, 1000);
  const phi = (1 + Math.sqrt(5)) / 2;
  const radius = (point: { x: number; y: number }) => Math.hypot(point.x - center.x, point.y - center.y);

  assert.ok(normal.some((point) => point.x === edge.x && point.y === edge.y), "passes through B");
  assert.ok(radius(normal[0]) < 1, "starts at the pole");
  assert.ok(radius(normal.at(-1)!) >= 1000, "reaches past the requested radius");
  // A quarter turn clockwise on screen (y down) from B: straight below A, radius |AB|*phi.
  const below = normal.filter((point) => Math.abs(point.x - center.x) < 1e-6 && point.y > center.y);
  assert.ok(below.some((point) => Math.abs(radius(point) - 100 * phi) < 1e-6), "a quarter turn clockwise from B");
  assert.ok(!below.some((point) => Math.abs(radius(point) - 100 / phi) < 1e-6), "not counterclockwise");
  assert.equal(normal.length, reversed.length);
  normal.forEach((point, index) => {
    assert.ok(Math.abs(point.x - reversed[index].x) < 1e-9);
    assert.ok(Math.abs(point.y + reversed[index].y - center.y * 2) < 1e-9);
  });
});

test("closed Polyline and filled Arc are hit on their lines, not inside (TradingView 2026-12-22)", () => {
  const base = {
    id: "requested-shape",
    color: "#2962ff",
    lineWidth: 2,
    fillColor: "#2962ff",
    opacity: 0.2,
  } satisfies Partial<Drawing>;
  const identity = (value: number) => value;
  const polyline: Drawing = {
    ...base,
    id: "requested-polyline",
    tool: "polyline",
    points: [
      { time: 0, price: 0 },
      { time: 100, price: 0 },
      { time: 100, price: 100 },
      { time: 0, price: 100 },
      { time: 0, price: 0 },
    ],
  } as Drawing;
  const arc: Drawing = {
    ...base,
    id: "requested-arc",
    tool: "arc",
    points: [
      { time: 0, price: 100 },
      { time: 100, price: 100 },
      { time: 50, price: 0 },
    ],
  } as Drawing;

  assert.equal(getTool("polyline")!.hitTest(polyline, 50, 50, identity, identity).length, 0);
  assert.ok(getTool("polyline")!.hitTest(polyline, 50, 100, identity, identity).length > 0);
  assert.equal(getTool("arc")!.hitTest(arc, 50, 75, identity, identity).length, 0);
  assert.ok(getTool("arc")!.hitTest(arc, 50, 0, identity, identity).length > 0);
});
