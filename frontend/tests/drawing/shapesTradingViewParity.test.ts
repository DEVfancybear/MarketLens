import assert from "node:assert/strict";
import { test } from "node:test";

import { getDrawingToolManifestEntry } from "../../src/types/drawingToolManifest";
import { getDrawingSettingsSchema } from "../../src/components/chart/drawing/settings/drawingSettingsSchema";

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
  assert.equal(markSchema.strokeLabel, "Arrow");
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

