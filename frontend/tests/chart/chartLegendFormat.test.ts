import assert from "node:assert/strict";
import { test } from "node:test";

import { legendChangeText, legendIntervalLabel } from "../../src/components/chart/chartLegendFormat";

// TradingView legend measured 2026-12-09: "… · 15 · OANDA … C0.85607 +0.00017 (+0.02%)".
test("legend interval labels follow TradingView", () => {
  assert.equal(legendIntervalLabel("1m"), "1");
  assert.equal(legendIntervalLabel("15m"), "15");
  assert.equal(legendIntervalLabel("1H"), "1h");
  assert.equal(legendIntervalLabel("4H"), "4h");
  assert.equal(legendIntervalLabel("1D"), "1D");
  assert.equal(legendIntervalLabel("1W"), "1W");
  assert.equal(legendIntervalLabel("1M"), "1M");
});

test("legend change is close minus the previous close, signed like TradingView", () => {
  assert.equal(legendChangeText(0.85607, 0.8559, 5), "+0.00017 (+0.02%)");
  assert.equal(legendChangeText(105.595, 105.65, 3), "−0.055 (−0.05%)");
  assert.equal(legendChangeText(47154.15, 47154.15, 2), "0.00 (0.00%)");
  assert.equal(legendChangeText(1, undefined, 2), null);
});
