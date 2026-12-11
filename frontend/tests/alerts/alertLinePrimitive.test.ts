import assert from "node:assert/strict";
import test from "node:test";

import {
  ALERT_AXIS_MARKER,
  ALERT_LINE_COLORS,
  ALERT_LINE_DASH,
  ALERT_PILL_CONDITION,
  alertLineColor,
  alertPillLayout,
} from "../../src/components/chart/alertLinePrimitive";
import {
  DEFAULT_ALERT_LINE_DISPLAY,
  decodeAlertLineDisplay,
} from "../../src/components/chart/alertLineDisplay";

// Reference numbers measured on tradingview.com (dark theme, DPR 1) on a live
// "USDCHF Crossing 0.84816" alert: line on pane row 451, pane 556px wide,
// pill 189..367 x 442..461, text at x 197, divider at x 341.

test("alert line uses TradingView's dash, colour and axis marker", () => {
  assert.deepEqual([...ALERT_LINE_DASH], [5, 6]);
  assert.equal(ALERT_LINE_COLORS.dark.line, "#dbdbdb");
  assert.equal(ALERT_LINE_COLORS.dark.pillBackground, "#000000");
  assert.deepEqual({ ...ALERT_AXIS_MARKER }, { width: 6, halfHeight: 5 });
});

test("hover pill is centred in the pane and wraps text + delete cell", () => {
  // 12px "USDCHF Crossing 0.84816" measured 136px wide on TradingView.
  const pill = alertPillLayout(136, 556, 451);
  assert.equal(pill.y, 442);
  assert.equal(pill.height, 20);
  assert.equal(pill.textX - pill.x, 8);
  assert.equal(pill.dividerX - pill.textX, 136 + 8);
  assert.equal(pill.x + pill.width - pill.deleteX, 26);
  // Centred: equal space on both sides (±1px rounding).
  assert.ok(Math.abs(pill.x - (556 - (pill.x + pill.width))) <= 1);
  assert.ok(Math.abs(pill.x - 189) <= 1);
});

test("pill sentence uses TradingView condition names", () => {
  assert.equal(ALERT_PILL_CONDITION.crossUp, "Crossing Up");
  assert.equal(ALERT_PILL_CONDITION.crossDown, "Crossing Down");
  assert.equal(ALERT_PILL_CONDITION.above, "Greater Than");
  assert.equal(ALERT_PILL_CONDITION.below, "Less Than");
});

test("alert line display decodes stored choices and falls back to the theme colour", () => {
  assert.deepEqual(decodeAlertLineDisplay(undefined), { lines: true, color: null });
  assert.deepEqual(decodeAlertLineDisplay({ lines: false, color: "#f23645" }), {
    lines: false,
    color: "#f23645",
  });
  assert.deepEqual(decodeAlertLineDisplay({ lines: "no", color: "url(x)" }), {
    lines: true,
    color: null,
  });
  assert.equal(decodeAlertLineDisplay({ color: "rgba(242, 54, 69, 0.5)" }).color, "rgba(242, 54, 69, 0.5)");
  // "Change alerts color…" overrides the line; null keeps TradingView's theme colour.
  assert.equal(alertLineColor("dark", DEFAULT_ALERT_LINE_DISPLAY), "#dbdbdb");
  assert.equal(alertLineColor("light", DEFAULT_ALERT_LINE_DISPLAY), "#000000");
  assert.equal(alertLineColor("dark", { lines: true, color: "#f23645" }), "#f23645");
});
