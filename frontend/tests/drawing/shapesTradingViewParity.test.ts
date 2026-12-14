import assert from "node:assert/strict";
import { test } from "node:test";

import { getDrawingToolManifestEntry } from "../../src/types/drawingToolManifest";
import { getDrawingSettingsSchema } from "../../src/components/chart/drawing/settings/drawingSettingsSchema";
import {
  ARROW_MARK_GLYPH,
  arrowMarkGeometry,
  arrowMarkerGeometry,
  arrowMarkerSize,
} from "../../src/components/chart/drawing/tools/plugins/ArrowTools";

// tradingview.com floating toolbars, 2026-12-14: the Style (line style) button
// is shown for Arrow, Curve, Double curve, Path, Polyline and Rectangle only.
test("Geometric shapes offer a line style only where TradingView does", () => {
  const withStyle = ["arrow", "curve", "doubleCurve", "path", "polyline", "rectangle"] as const;
  const withoutStyle = [
    "brush", "highlighter", "arrowMarker", "arrowMarkUp", "arrowMarkDown",
    "rotatedRect", "circle", "ellipse", "triangle", "arc",
  ] as const;
  for (const tool of withStyle) {
    assert.equal(getDrawingSettingsSchema(tool).toolbarStyle, true, tool);
  }
  for (const tool of withoutStyle) {
    assert.equal(getDrawingSettingsSchema(tool).toolbarStyle, false, tool);
  }
});

test("Arrow is a Trendline with an arrow right end", () => {
  const arrow = getDrawingToolManifestEntry("arrow");
  const trendline = getDrawingToolManifestEntry("trendline");
  assert.deepEqual(arrow.settingsFeatures, trendline.settingsFeatures);
  assert.equal(arrow.defaultProperties.lineEnd, "arrow");
  assert.equal(arrow.defaultProperties.color, "#2962ff");
  assert.equal(arrow.dynamicAlertProjection, "dynamic-line", "toolbar Add Alert");
  const schema = getDrawingSettingsSchema("arrow");
  assert.deepEqual(schema.tabs, ["style", "text", "coordinates", "visibility"]);
  assert.equal(schema.textAlignment, true);
});

test("Arrow marks and marker carry TradingView's colours, fonts and toolbars", () => {
  const up = getDrawingToolManifestEntry("arrowMarkUp").defaultProperties;
  const down = getDrawingToolManifestEntry("arrowMarkDown").defaultProperties;
  const marker = getDrawingToolManifestEntry("arrowMarker").defaultProperties;
  assert.equal(up.color, "#089981");
  assert.equal(up.textColor, "#089981");
  assert.equal(up.fontSize, 14);
  assert.equal(down.color, "#cc2f3c");
  assert.equal(marker.color, "#1e53e5");
  assert.equal(marker.fontSize, 16);
  assert.equal(marker.bold, true);

  const markSchema = getDrawingSettingsSchema("arrowMarkUp");
  assert.equal(markSchema.strokeLabel, "Arrow color");
  assert.equal(markSchema.strokeWidthEditable, false);
  assert.equal(markSchema.toolbarWidth, false);
  assert.equal(markSchema.textAlignment, false);
  assert.deepEqual(markSchema.tabs, ["style", "text", "coordinates", "visibility"]);
  assert.deepEqual(markSchema.toolbarColors?.map((item) => item.label), [
    "Line tool colors",
    "Line tool text colors",
  ]);
  const markerSchema = getDrawingSettingsSchema("arrowMarker");
  assert.equal(markerSchema.strokeLabel, "Color");
  assert.deepEqual(markerSchema.toolbarColors?.map((item) => item.label), [
    "Line tool backgrounds",
    "Line tool text colors",
  ]);
});

// Pixels of tradingview.com's client screenshot, 2026-12-14: the up mark is
// 19 px wide and 21 px long, its tip 1.5 px below the anchor.
test("Arrow mark glyph matches TradingView's pixels", () => {
  const { polygon, tail } = arrowMarkGeometry({ x: 100, y: 100 }, { x: 0, y: -1 });
  const xs = polygon.map((p) => p.x);
  const ys = polygon.map((p) => p.y);
  assert.equal(Math.max(...xs) - Math.min(...xs), 19);
  assert.equal(Math.min(...ys), 100 + ARROW_MARK_GLYPH.gap, "tip points up at the anchor");
  assert.equal(Math.max(...ys) - Math.min(...ys), 21);
  assert.deepEqual(tail, { x: 100, y: 122.5 });
});

// tradingview.com pixels, markers 6 ... 380 px long (2026-12-14): a fixed head
// (19 px long, 23 px wide, 11 px shaft) up to 90 px, proportional from 96 px.
test("Arrow marker wedge: fixed head when short, scaled with length when long", () => {
  const long = arrowMarkerGeometry({ x: 0, y: 0 }, { x: 300, y: 0 });
  assert.ok(long);
  const [tip, headLeft, shaftLeft, tailLeft] = long;
  assert.deepEqual(tip, { x: 300, y: 0 });
  assert.equal(headLeft.x, 300 - 0.26 * 300);
  assert.equal(headLeft.y, 0.155 * 300);
  assert.equal(shaftLeft.y, 0.075 * 300);
  assert.equal(tailLeft.x, 0);

  const short = arrowMarkerGeometry({ x: 0, y: 0 }, { x: 60, y: 0 });
  assert.ok(short);
  assert.equal(short[1].x, 60 - 19, "head 19 px long");
  assert.equal(short[1].y * 2, 23, "head 23 px wide");
  assert.equal(short[2].y * 2, 11, "shaft 11 px at the head");
  assert.deepEqual(arrowMarkerSize(90), arrowMarkerSize(20), "fixed up to 90 px");
  assert.equal(arrowMarkerSize(96).headLength, 0.26 * 96);

  const tiny = arrowMarkerGeometry({ x: 0, y: 0 }, { x: 6, y: 0 });
  assert.equal(tiny?.length, 3, "shorter than the head: the head alone");
  assert.equal(tiny?.[1].x, 6 - 19);
  assert.equal(arrowMarkerGeometry({ x: 0, y: 0 }, { x: 0.5, y: 0 }), null);
});
