import assert from "node:assert/strict";
import { test } from "node:test";
import type { Drawing } from "../../src/types/drawing";
import { applyDrawingTemplateStyle, drawingDefaultStylePatch, getDrawingSettingsSchema, pickDrawingTemplateStyle } from "../../src/components/chart/drawing/settings/drawingSettingsSchema";
import { buildDrawingSettingsCommit, buildDrawingSettingsRevert } from "../../src/components/chart/drawing/settings/drawingSettingsTransaction";
import { resolveDrawingCreationDefaults } from "../../src/components/chart/drawing/settings/drawingToolPreferences";

test("settings schema derives family tabs and fields from manifest capabilities", () => {
  assert.deepEqual(getDrawingSettingsSchema("trendline").tabs, ["style", "text", "coordinates", "visibility"]);
  assert.equal(getDrawingSettingsSchema("rectangle").hasField("fillColor"), true);
  assert.equal(getDrawingSettingsSchema("rectangle").hasField("showMiddleLine"), true);
  assert.equal(getDrawingSettingsSchema("circle").hasField("showMiddleLine"), false);
  assert.equal(getDrawingSettingsSchema("fibRetracement").hasFeature("fib-levels"), true);
  // tradingview.com 2026-12-04: the Text dialog has Text and Visibility tabs only.
  assert.deepEqual(getDrawingSettingsSchema("text").tabs, ["text", "visibility"]);
  // tradingview.com 2026-12-04: the Image dialog has Style (picture, Transparency) and Visibility.
  assert.deepEqual(getDrawingSettingsSchema("image").tabs, ["style", "visibility"]);
  assert.equal(getDrawingSettingsSchema("image").hasField("opacity"), true);
  // tradingview.com 2026-12-03: Long/Short dialogs have no Coordinates tab.
  assert.deepEqual(getDrawingSettingsSchema("long").tabs, ["inputs", "style", "visibility"]);
  assert.equal(getDrawingSettingsSchema("short").hasField("riskValue"), true);
  assert.equal(getDrawingSettingsSchema("trendline").hasField("intervalVisibility"), true);
  assert.equal(getDrawingSettingsSchema("trendline").hasField("lineEnd"), true);
  assert.equal(getDrawingSettingsSchema("trendline").hasField("lineStats"), true);
  assert.equal(getDrawingSettingsSchema("trendline").hasField("lineStatsPosition"), true);
  assert.equal(getDrawingSettingsSchema("trendline").hasField("alwaysShowLineStats"), true);
  assert.equal(getDrawingSettingsSchema("channel").hasField("channelLevels"), true);
  assert.equal(getDrawingSettingsSchema("channel").hasField("channelBackground"), true);
  assert.deepEqual(getDrawingSettingsSchema("regressionTrend").tabs, [
    "inputs",
    "style",
    "coordinates",
    "visibility",
  ]);
  assert.equal(getDrawingSettingsSchema("regressionTrend").coordinatePriceEditable, false);
  assert.equal(getDrawingSettingsSchema("trendline").coordinatePriceEditable, true);
  // TradingView 2026-12-22: the profiles have Coordinates, Anchored VWAP does not.
  for (const [tool, study, tabs] of [
    ["fixedVolumeProfile", "fixed-profile", ["inputs", "style", "coordinates", "visibility"]],
    ["anchoredVolumeProfile", "anchored-profile", ["inputs", "style", "coordinates", "visibility"]],
    ["anchoredVWAP", "anchored-vwap", ["inputs", "style", "visibility"]],
  ] as const) {
    const schema = getDrawingSettingsSchema(tool);
    assert.deepEqual(schema.tabs, tabs, tool);
    assert.equal(schema.study, study);
    assert.equal(schema.hasField("study"), true, tool);
    assert.equal(schema.hasField("fillColor"), false, tool);
  }
  for (const field of [
    "regressionUpperDeviation",
    "regressionLowerDeviation",
    "regressionUseUpperDeviation",
    "regressionUseLowerDeviation",
    "regressionSource",
    "regressionShowBaseLine",
    "regressionShowUpperLine",
    "regressionShowLowerLine",
    "regressionExtendLines",
    "regressionShowPearsonR",
  ] as const) {
    assert.equal(getDrawingSettingsSchema("regressionTrend").hasField(field), true, field);
  }
  // No Coordinates tab on the TradingView Text dialog (2026-12-04).
  assert.equal(getDrawingSettingsSchema("text").hasField("points"), false);
  assert.equal(getDrawingSettingsSchema("trendline").hasField("points"), true);
  assert.deepEqual(getDrawingSettingsSchema("long").coordinateLabels, ["Entry", "Target", "Stop"]);
});

test("settings schemas cover every current family and transactions preserve snapshots", () => {
  const families = ["trendline", "rectangle", "text", "fibRetracement", "long"] as const;
  assert.deepEqual(families.map((tool) => getDrawingSettingsSchema(tool).profile), [
    "line", "shape", "text", "fib", "position",
  ]);

  const snapshot: Drawing = { id: "t", tool: "text", color: "white", lineWidth: 1, text: "before", points: [{ time: 1, price: 2 }] };
  const preview: Drawing = { ...snapshot, text: "after", bold: true };
  const change = buildDrawingSettingsCommit(preview, snapshot);
  assert.deepEqual(change?.before, { text: "before", bold: undefined });
  assert.deepEqual(change?.after, { text: "after", bold: true });
  assert.deepEqual({ ...preview, ...buildDrawingSettingsRevert(preview, snapshot) }, { ...snapshot, bold: undefined });
});

test("template pick/apply is capability scoped and never carries geometry", () => {
  const rectangle: Drawing = { id: "r", tool: "rectangle", color: "#fff", lineWidth: 2, fillColor: "#000", points: [{ time: 1, price: 2 }, { time: 3, price: 4 }], fibLevels: [{ value: 1, enabled: true, color: "red" }] };
  const picked = pickDrawingTemplateStyle(rectangle);
  assert.equal(picked.fillColor, "#000");
  assert.equal(picked.points, undefined);
  assert.equal(picked.intervalVisibility, undefined);
  assert.equal(picked.fibLevels, undefined);
  const linePatch = applyDrawingTemplateStyle("trendline", picked);
  assert.equal(linePatch.fillColor, undefined);
  assert.equal(linePatch.color, "#fff");

  const regression: Drawing = {
    id: "regression",
    tool: "regressionTrend",
    color: "#fff",
    lineWidth: 2,
    points: [{ time: 1, price: 2 }, { time: 3, price: 4 }],
    regressionSource: "hlc3",
    regressionUpperDeviation: 1.5,
    regressionShowPearsonR: false,
  };
  const regressionTemplate = pickDrawingTemplateStyle(regression);
  assert.equal(regressionTemplate.regressionSource, "hlc3");
  assert.equal(regressionTemplate.regressionUpperDeviation, 1.5);
  assert.equal(regressionTemplate.regressionShowPearsonR, false);
  assert.equal(
    applyDrawingTemplateStyle("regressionTrend", regressionTemplate).regressionSource,
    "hlc3",
  );

  const profile: Drawing = {
    id: "profile",
    tool: "fixedVolumeProfile",
    color: "#2962ff",
    lineWidth: 1,
    points: [{ time: 1, price: 2 }, { time: 3, price: 4 }],
    study: { rowSize: 64, volume: "delta", extendRight: true },
  };
  const profileTemplate = pickDrawingTemplateStyle(profile);
  assert.deepEqual(profileTemplate.study, { rowSize: 64, volume: "delta", extendRight: true });
  assert.equal(applyDrawingTemplateStyle("anchoredVolumeProfile", profileTemplate).study?.volume, "delta");
  assert.equal(applyDrawingTemplateStyle("trendline", profileTemplate).study, undefined);
  // A template without changed values puts the defaults back.
  const plain = applyDrawingTemplateStyle("fixedVolumeProfile", pickDrawingTemplateStyle({ ...profile, study: undefined }));
  assert.ok("study" in plain);
  assert.equal(plain.study, undefined);
});

test("a line or shape template carries its label text, an annotation's does not", () => {
  const line: Drawing = { id: "l", tool: "trendline", color: "#ff9800", lineWidth: 2, text: "34324242", points: [{ time: 1, price: 2 }, { time: 3, price: 4 }] };
  const template = pickDrawingTemplateStyle(line);
  assert.equal(template.text, "34324242");
  assert.equal(applyDrawingTemplateStyle("trendline", template).text, "34324242");
  assert.equal(applyDrawingTemplateStyle("horizontal", template).text, "34324242");
  assert.equal("text" in applyDrawingTemplateStyle("text", template), false);
  // No label saved: applying the template leaves the drawing's own label.
  const unlabelled = pickDrawingTemplateStyle({ ...line, text: "" });
  assert.equal("text" in applyDrawingTemplateStyle("trendline", unlabelled), false);

  const note: Drawing = { ...line, tool: "note", text: "my note" };
  assert.equal(pickDrawingTemplateStyle(note).text, undefined);
  assert.equal("text" in drawingDefaultStylePatch("trendline", {}), false);
});

// TradingView BRUSHES section, measured 2026-12-03 on tradingview.com.
test("brushes expose TradingView's stroke controls from manifest data", () => {
  const brush = getDrawingSettingsSchema("brush");
  assert.deepEqual(brush.tabs, ["style", "visibility"]);
  assert.equal(brush.hasFeature("line-ends"), true);
  assert.equal(brush.hasFeature("extend"), false);
  assert.equal(brush.lineStyleEditable, false);
  assert.deepEqual(brush.lineWidths, [1, 2, 3, 4]);
  assert.equal(brush.toolbarFill, false);
  assert.equal(brush.hasField("channelBackground"), true);

  const highlighter = getDrawingSettingsSchema("highlighter");
  assert.deepEqual(highlighter.tabs, ["style", "visibility"]);
  assert.equal(highlighter.presetLineWidths, true);
  assert.deepEqual(highlighter.lineWidths, [8, 12, 20, 32, 48, 64, 80, 96]);
  assert.equal(highlighter.strokeOpacity, true);
  assert.equal(highlighter.hasField("opacity"), true);
  assert.equal(highlighter.lineStyleEditable, false);

  // Line tools keep Extend after it became its own feature.
  assert.equal(getDrawingSettingsSchema("trendline").hasFeature("extend"), true);
  assert.equal(getDrawingSettingsSchema("trendline").hasField("extend"), true);
  assert.equal(getDrawingSettingsSchema("trendline").lineStyleEditable, true);
  assert.equal(getDrawingSettingsSchema("rectangle").toolbarFill, true);
});

// TradingView's Template > "Apply Defaults" (charting library, 2026-12-03): a
// green 4 px Rectangle went back to #9c27b0, 2 px.
test("Apply Defaults resets every style field to the tool defaults, never geometry", () => {
  const defaults = resolveDrawingCreationDefaults("rectangle", undefined, "#2962ff");
  const patch = drawingDefaultStylePatch("rectangle", defaults);
  assert.equal(patch.color, "#9c27b0");
  assert.equal(patch.lineWidth, 2);
  assert.ok("lineStyle" in patch);
  assert.equal(patch.lineStyle, undefined);
  assert.equal("points" in patch, false);
  assert.equal("text" in patch, false);
  const saved = drawingDefaultStylePatch("rectangle", resolveDrawingCreationDefaults("rectangle", { color: "#00ff00" }, "#2962ff"));
  assert.equal(saved.color, "#00ff00");
});
