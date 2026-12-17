import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing } from "../../src/types/drawing";
import {
  DRAWING_TOOL_MANIFEST,
  drawingSpansPanes,
  drawingToolMenuHotkey,
  getDrawingToolManifestEntry,
  resolveDrawingProperty,
} from "../../src/types/drawingToolManifest";
import { getDrawingSettingsSchema } from "../../src/components/chart/drawing/settings/drawingSettingsSchema";
import { drawingAlertTargets } from "../../src/components/chart/drawing/alerts/drawingAlertCapabilities";
import { twoLineChannelDataLines } from "../../src/components/chart/drawing/tools/plugins/channelDataGeometry";
import {
  evaluateTechnicalAlert,
  findTechnicalAlertTrigger,
  sanitizeTechnicalAlertTarget,
  targetAt,
} from "../../src/services/dynamicAlertTargets";
import { alertConditionLabel } from "../../src/services/notifications/alertMessage";

// Measured on tradingview.com (signed in, BINANCE:BTCUSDT.P 1h, 2026-12-16):
// the Trend tools flyout, every tool's floating toolbar, settings dialog and
// factory properties (`createMultipointShape` + `getProperties()`).

function drawing(tool: Drawing["tool"], points: Drawing["points"], patch: Partial<Drawing> = {}): Drawing {
  return { id: `${tool}-1`, tool, color: "#2962ff", lineWidth: 2, points, ...patch };
}

const TREND_TOOLS = DRAWING_TOOL_MANIFEST.filter((entry) => entry.group === "lines");

test("the Trend tools menu lists TradingView's shortcut hints", () => {
  const hints = Object.fromEntries(
    TREND_TOOLS.map((entry) => [entry.id, drawingToolMenuHotkey(entry.shortcuts)]).filter(([, hint]) => hint),
  );
  assert.deepEqual(hints, {
    trendline: "Alt + T",
    horizontal: "Alt + H",
    horizRay: "Alt + J",
    vertical: "Alt + V",
    crossLine: "Alt + C",
  });
  // Geometric shapes: "Alt + Shift + R" on Rectangle; Shift + digit keys are not shown.
  assert.equal(drawingToolMenuHotkey(getDrawingToolManifestEntry("rectangle").shortcuts), "Alt + Shift + R");
});

test("every Trend tool row has TradingView's help article", () => {
  for (const entry of TREND_TOOLS) {
    assert.match(entry.officialDocs[0], /tradingview\.com\/support\/solutions\/\d+-[a-z-]+-drawing-tool\/$/, entry.id);
  }
  const ids = TREND_TOOLS.map((entry) => entry.officialDocs[0]);
  assert.equal(new Set(ids).size, ids.length, "one article per tool");
});

test("floating toolbars match TradingView per tool", () => {
  // Style button: none on Parallel channel, Regression trend and the pitchforks.
  for (const tool of ["channel", "regressionTrend", "pitchfork", "schiffPitchfork", "modifiedSchiffPitchfork", "insidePitchfork"] as const) {
    assert.equal(getDrawingSettingsSchema(tool).toolbarStyle, false, tool);
  }
  for (const tool of ["trendline", "horizontal", "horizRay", "vertical", "crossLine", "flatTopBottom", "disjointChannel"] as const) {
    assert.equal(getDrawingSettingsSchema(tool).toolbarStyle, true, tool);
  }
  // Regression trend: Templates, Line tool width, Settings, Add Alert.
  const regression = getDrawingSettingsSchema("regressionTrend");
  assert.deepEqual(regression.toolbarColors, []);
  assert.equal(regression.toolbarLineWidth, true);
});

test("Add Alert: channels alert, Crossline does not", () => {
  // Crossline has no Add Alert on tradingview.com.
  assert.deepEqual(drawingAlertTargets(drawing("crossLine", [{ time: 1, price: 100 }]), Date.now()), []);

  // Channels drawn in the past alert on their continuation, like trend lines.
  const channel = drawingAlertTargets(drawing("channel", [
    { time: 1, price: 100 },
    { time: 2, price: 110 },
    { time: 1, price: 90 },
  ]), Date.now());
  assert.ok(channel.length > 0, "parallel channel");
  assert.ok(channel.every((target) =>
    target.technicalTarget?.kind === "dynamic-channel" && target.technicalTarget.boundaryA.domain === "infinite"));

  // Market time inside the drawn span: Disjoint's mirrored second line slopes
  // down and its continuation turns negative far in the future.
  for (const tool of ["flatTopBottom", "disjointChannel"] as const) {
    const targets = drawingAlertTargets(drawing(tool, [
      { time: 100, price: 100 },
      { time: 200, price: 110 },
      { time: 200, price: 90 },
    ]), 150);
    assert.ok(targets.some((target) => target.label === "Enter channel"), tool);
  }

  const samples = [1, 2, 3, 4, 5].map((time) => ({
    time, open: 100 + time, high: 102 + time, low: 99 + time, close: 100 + time * 2, volume: 1,
  }));
  const regression = drawingAlertTargets(drawing("regressionTrend", [
    { time: 1, price: 0 },
    { time: 5, price: 0 },
  ], { dataSnapshot: { version: 1, symbol: "X", capturedAt: 0, samples } }), Date.now());
  assert.ok(regression.some((target) => target.label === "Exit channel"), "regression trend");
});

test("Flat top/bottom and Disjoint channel share one data geometry", () => {
  const points = [
    { time: 1, price: 100 },
    { time: 2, price: 110 },
    { time: 2, price: 90 },
  ];
  assert.deepEqual(twoLineChannelDataLines({ points }, "flat")?.second, {
    a: { time: 1, price: 90 },
    b: { time: 2, price: 90 },
  });
  // Disjoint: line 2 mirrors line 1, its left end is C + (B - A) = 90 + 10.
  assert.deepEqual(twoLineChannelDataLines({ points }, "mirrored")?.second, {
    a: { time: 1, price: 100 },
    b: { time: 2, price: 90 },
  });
});

test("factory text and extend defaults follow tradingview.com", () => {
  // Horizontal ray: 12 px text, centred, below the line (vertLabelsAlign "top").
  const ray = drawing("horizRay", [{ time: 1, price: 100 }]);
  assert.equal(resolveDrawingProperty(ray, "fontSize"), 12);
  assert.equal(resolveDrawingProperty(ray, "textHAlign"), "center");
  assert.equal(resolveDrawingProperty(ray, "textVAlign"), "bottom");

  // Vertical line: "Extend" (on) runs it through every pane; off keeps its pane.
  assert.equal(getDrawingSettingsSchema("vertical").hasFeature("pane-extend"), true);
  assert.equal(drawingSpansPanes(drawing("vertical", [{ time: 1, price: 0 }])), true);
  assert.equal(drawingSpansPanes(drawing("vertical", [{ time: 1, price: 0 }], { extendLine: false })), false);
  assert.equal(drawingSpansPanes(drawing("crossLine", [{ time: 1, price: 0 }])), false);
});

test("Vertical line alerts when the market reaches its time", () => {
  const at = 1_700_000_100;
  const line = drawing("vertical", [{ time: at, price: 0 }]);
  const [target] = drawingAlertTargets(line, (at - 60) * 1000);
  assert.equal(target?.label, "Time");
  assert.equal(target?.time, at);
  assert.deepEqual(target?.technicalTarget, { version: 1, kind: "time", time: at });
  // A line at or before the market time has nothing left to alert on.
  assert.deepEqual(drawingAlertTargets(line, at), []);

  const time = { version: 1, kind: "time", time: at } as const;
  assert.deepEqual(sanitizeTechnicalAlertTarget({ version: 1, kind: "time", time: at * 1000 }), time);
  assert.equal(sanitizeTechnicalAlertTarget({ version: 1, kind: "time", time: 0 }), undefined);
  assert.equal(targetAt(time, at + 1).active, false, "no price projection");

  const before = evaluateTechnicalAlert("crossUp", time, { price: 10, timestamp: at - 2 }, { price: 11, timestamp: (at - 1) * 1000 });
  assert.equal(before.triggered, false);
  assert.equal(before.active, true);
  // Fires at the reaching tick's price whatever the stored condition says.
  const reached = evaluateTechnicalAlert("crossDown", time, { price: 11, timestamp: at - 1 }, { price: 12.5, timestamp: at });
  assert.equal(reached.triggered, true);
  assert.equal(reached.targetPrice, 12.5);
  assert.equal(evaluateTechnicalAlert("crossUp", time, { price: 12.5, timestamp: at }, { price: 13, timestamp: at + 60 }).triggered, false, "once");
  assert.equal(evaluateTechnicalAlert("crossUp", time, undefined, { price: 13, timestamp: at + 60 }).triggered, true, "unobserved time");

  const match = findTechnicalAlertTrigger("crossUp", time, { price: 10, timestamp: at - 30 }, [
    { price: 10.5, timestamp: at - 10 },
    { price: 11.5, timestamp: at + 5 },
    { price: 12, timestamp: at + 10 },
  ]);
  assert.equal(match?.point.price, 11.5);
  assert.equal(alertConditionLabel("crossUp", time), "Đã đến thời điểm của đường thẳng đứng");
});
