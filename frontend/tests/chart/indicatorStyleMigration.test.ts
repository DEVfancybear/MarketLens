import assert from "node:assert/strict";
import test from "node:test";

import {
  INDICATOR_STYLE_REVISION,
  migrateIndicatorListStyleDefaults,
  migrateIndicatorStyleDefaults,
} from "../../src/components/chart/indicators/indicatorStyleMigration";
import type { IndicatorConfig } from "../../src/types";

// The production MACD saved before 2026-12-18 (EURAUDm chart): a full snapshot of
// the old defaults.
function savedMacd(overrides: Partial<IndicatorConfig> = {}): IndicatorConfig {
  return {
    id: "macd-1",
    type: "MACD",
    visible: true,
    styleValues: {
      "builtin:primary.color": "#2962ff",
      "builtin:primary.lineWidth": 2,
      "builtin:secondary.color": "#ff9800",
      "builtin:secondary.lineWidth": 2,
      "plot:3.color": "#787b86",
      "plot:3.lineWidth": 2,
    },
    ...overrides,
  };
}

test("an old-default MACD snapshot becomes TradingView's defaults", () => {
  const migrated = migrateIndicatorStyleDefaults(savedMacd({ color2: "#FF9800" }));
  assert.deepEqual(migrated.styleValues, {
    "builtin:primary.color": "#2962ff",
    "builtin:primary.lineWidth": 1,
    "builtin:secondary.color": "#ff6d00",
    "builtin:secondary.lineWidth": 1,
    "plot:3.color": "#787b86",
    "plot:3.lineWidth": 2,
  });
  assert.equal(migrated.color2, "#ff6d00");
  assert.equal(migrated.styleRevision, INDICATOR_STYLE_REVISION);
});

test("values the user changed are kept", () => {
  const migrated = migrateIndicatorStyleDefaults(savedMacd({
    styleValues: { "builtin:secondary.color": "#e91e63", "builtin:primary.lineWidth": 3 },
  }));
  assert.deepEqual(migrated.styleValues, {
    "builtin:secondary.color": "#e91e63",
    "builtin:primary.lineWidth": 3,
  });
});

test("the migration runs once: a later orange Signal stays orange", () => {
  const once = migrateIndicatorStyleDefaults(savedMacd());
  const chosen = { ...once, styleValues: { ...once.styleValues, "builtin:secondary.color": "#ff9800" } };
  assert.equal(migrateIndicatorStyleDefaults(chosen), chosen);
});

test("only built-in MACD instances change, and only they are saved again", () => {
  const rsi: IndicatorConfig = { id: "rsi", type: "RSI", visible: true, styleValues: { "builtin:primary.lineWidth": 2 } };
  const pine = savedMacd({ id: "pine", sourceCode: "//@version=6\nindicator(\"MACD\")" });
  const { indicators, changed } = migrateIndicatorListStyleDefaults([rsi, pine, savedMacd()]);
  assert.equal(indicators[0], rsi);
  assert.equal(indicators[1], pine);
  assert.deepEqual(changed.map((indicator) => indicator.id), ["macd-1"]);
});
