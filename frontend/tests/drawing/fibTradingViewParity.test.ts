import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing } from "../../src/types/drawing";
import { DEFAULT_PITCHFAN_LEVELS } from "../../src/types/fibLevels";
import { getDrawingToolManifestEntry } from "../../src/types/drawingToolManifest";
import { getDrawingSettingsSchema } from "../../src/components/chart/drawing/settings/drawingSettingsSchema";
import {
  effectiveFibLevels,
  fibAllLinesColor,
  fibAllLinesColorPatch,
  fibAllLinesWidthPatch,
  fibLabelText,
  resolvedFibLevels,
} from "../../src/components/chart/drawing/tools/plugins/fibGeometry";
import { formatAxisPrice } from "../../src/components/chart/drawing/tools/plugins/axisLabels";
import { pitchfanGeometry } from "../../src/components/chart/drawing/tools/plugins/PitchfanTool";

function fib(tool: Drawing["tool"], extra: Partial<Drawing> = {}): Drawing {
  return {
    id: `fib-${tool}`,
    tool,
    color: "#2962ff",
    lineWidth: 2,
    points: [{ time: 100, price: 120 }, { time: 200, price: 80 }, { time: 140, price: 60 }],
    ...extra,
  };
}

// tradingview.com 2026-12-14: "Use one color" and the toolbar colour button
// write the colour into every level (enabled or not) and the trend line.
test("Use one color recolours every retracement level and the trend line", () => {
  const drawing = fib("fibRetracement");
  assert.equal(fibAllLinesColor(drawing), undefined, "factory levels differ: mixed swatch");
  const patch = fibAllLinesColorPatch(drawing, "#000000");
  const next = { ...drawing, ...patch };
  assert.ok(resolvedFibLevels(next).every((level) => level.color === "#000000"));
  assert.equal(next.fibTrendLineColor, "#000000");
  assert.equal(fibAllLinesColor(next), "#000000");
  assert.equal(next.fibUseOneColor, false);
});

test("Use one color follows each tool's guide lines", () => {
  const timeZone = { ...fib("fibTimeZone"), ...fibAllLinesColorPatch(fib("fibTimeZone"), "#111111") };
  assert.equal(timeZone.fibTrendLineColor, undefined, "time zone keeps its hidden A-B guide");
  const fan = { ...fib("fibSpeedFan"), ...fibAllLinesColorPatch(fib("fibSpeedFan"), "#111111") };
  assert.equal(fan.fibGridColor, "#111111");
  assert.ok(resolvedFibLevels(fan, "fibTimeLevels").every((level) => level.color === "#111111"));
  const pitchfan = { ...fib("pitchfan"), ...fibAllLinesColorPatch(fib("pitchfan"), "#111111") };
  assert.equal(pitchfan.color, "#111111", "pitchfan median");
});

test("drawings saved with the old one-colour flag keep their painted colour", () => {
  const legacy = fib("fibRetracement", { fibUseOneColor: true, fibLevelLineColor: "#ff0000" });
  assert.ok(effectiveFibLevels(legacy).every((level) => level.color === "#ff0000"));
  assert.equal(fib("fibRetracement").fibUseOneColor, undefined);
});

// Fib retracement toolbar width 4px: levelsStyle.linewidth and trendline.linewidth both 4.
test("toolbar width sets the levels and the trend line", () => {
  assert.deepEqual(fibAllLinesWidthPatch(fib("fibRetracement"), 4), { fibLevelLineWidth: 4, fibTrendLineWidth: 4 });
  const timeZone = fibAllLinesWidthPatch(fib("fibTimeZone"), 3);
  assert.ok(timeZone.fibLevels?.every((level) => level.lineWidth === 3));
  assert.equal(fibAllLinesWidthPatch(fib("pitchfan"), 3).lineWidth, 3);
});

test("fib floating toolbars match tradingview.com's buttons", () => {
  const buttons = (tool: Drawing["tool"]) => {
    const schema = getDrawingSettingsSchema(tool);
    return { width: schema.toolbarWidth, style: schema.toolbarStyle, fill: schema.toolbarFill };
  };
  assert.deepEqual(buttons("fibRetracement"), { width: true, style: false, fill: false });
  assert.deepEqual(buttons("fibExtension"), { width: true, style: false, fill: false });
  assert.deepEqual(buttons("fibChannel"), { width: false, style: false, fill: false });
  assert.deepEqual(buttons("fibTimeZone"), { width: true, style: true, fill: false });
  assert.deepEqual(buttons("fibSpeedFan"), { width: true, style: true, fill: false });
  for (const tool of ["trendFibTime", "fibCircles", "fibSpiral", "fibSpeedArcs", "fibWedge", "pitchfan"] as const) {
    assert.deepEqual(buttons(tool), { width: true, style: false, fill: false }, tool);
  }
  assert.equal(getDrawingSettingsSchema("trendline").toolbarStyle, true);
});

test("fib tools use tradingview.com's sentence-case names", () => {
  assert.equal(getDrawingToolManifestEntry("fibRetracement").displayName, "Fib retracement");
  assert.equal(getDrawingToolManifestEntry("fibExtension").displayName, "Trend-based fib extension");
  assert.equal(getDrawingToolManifestEntry("fibSpeedArcs").displayName, "Fib speed resistance arcs");
  assert.ok(getDrawingToolManifestEntry("fibRetracement").shortcuts.some((key) => key.key === "f" && key.altKey));
});

test("level text follows the Text checkbox", () => {
  const level = { value: 0.5, enabled: true, color: "#00bcd4", text: "half" };
  assert.match(fibLabelText(fib("fibRetracement"), level, 100), /half/);
  assert.doesNotMatch(fibLabelText(fib("fibRetracement", { fibShowText: false }), level, 100), /half/);
});

test("drawing prices are grouped like tradingview.com", () => {
  const market = { symbol: "BTCUSDT.P", candles: [], pricePrecision: 1 };
  assert.equal(formatAxisPrice(47382.8, { market }), "47,382.8");
  assert.equal(formatAxisPrice(1.08412, { market: { ...market, pricePrecision: 5 } }), "1.08412");
});

test("pitchfan rays pass through M ± v·(C − B)/2 with level 1 through B and C", () => {
  assert.deepEqual(
    DEFAULT_PITCHFAN_LEVELS.filter((level) => level.enabled).map((level) => level.value),
    [0.5, 1],
  );
  const drawing = fib("pitchfan");
  const a = { x: 0, y: 0 };
  const b = { x: 100, y: -50 };
  const c = { x: 100, y: 50 };
  const shape = pitchfanGeometry(drawing, a, b, c);
  assert.deepEqual(shape.middle, { x: 100, y: 0 });
  assert.ok(shape.median && Math.abs(shape.median.y) < 1e-6, "median runs along A-M");
  const slope = (point: { x: number; y: number }) => point.y / point.x;
  assert.deepEqual(shape.toB.map((ray) => ray.level.value), [0.5, 1]);
  assert.ok(Math.abs(slope(shape.toB[1].far) - -0.5) < 1e-9, "level 1 passes through B");
  assert.ok(Math.abs(slope(shape.toC[1].far) - 0.5) < 1e-9, "level 1 passes through C");
  assert.ok(Math.abs(slope(shape.toC[0].far) - 0.25) < 1e-9, "level 0.5 halfway from M to C");
});
