import type { IndicatorConfig } from "@/types";

/**
 * Saved indicator configs hold a full snapshot of the style defaults that were
 * current when they were saved. When a built-in's defaults change to match
 * TradingView, an old snapshot keeps the old look. This rewrites the values that
 * still equal an old default, once per instance (`styleRevision`), so a colour
 * the user later picks on purpose is never changed again.
 */
export const INDICATOR_STYLE_REVISION = 1;

/** MACD before 2026-12-18: Signal #ff9800, MACD and Signal 2 px. TradingView: #ff6d00, 1 px. */
const OLD_MACD_SIGNAL = "#ff9800";
const TV_MACD_SIGNAL = "#ff6d00";
const MACD_LINES = ["builtin:primary", "builtin:secondary"] as const;

function sameColor(value: unknown, color: string): boolean {
  return typeof value === "string" && value.trim().toLowerCase() === color;
}

function migrateMacd(indicator: IndicatorConfig): IndicatorConfig {
  const styleValues = { ...(indicator.styleValues ?? {}) };
  if (sameColor(styleValues["builtin:secondary.color"], OLD_MACD_SIGNAL)) {
    styleValues["builtin:secondary.color"] = TV_MACD_SIGNAL;
  }
  for (const line of MACD_LINES) {
    if (styleValues[`${line}.lineWidth`] === 2) styleValues[`${line}.lineWidth`] = 1;
  }
  const migrated: IndicatorConfig = {
    ...indicator,
    styleRevision: INDICATOR_STYLE_REVISION,
  };
  if (indicator.styleValues) migrated.styleValues = styleValues;
  if (sameColor(indicator.color2, OLD_MACD_SIGNAL)) migrated.color2 = TV_MACD_SIGNAL;
  return migrated;
}

/** Returns the migrated config, or the same object when nothing applies. */
export function migrateIndicatorStyleDefaults(indicator: IndicatorConfig): IndicatorConfig {
  if ((indicator.styleRevision ?? 0) >= INDICATOR_STYLE_REVISION) return indicator;
  if (indicator.type.toUpperCase() !== "MACD" || indicator.sourceCode) return indicator;
  return migrateMacd(indicator);
}

/** Migrates a list; `changed` holds the instances that must be saved again. */
export function migrateIndicatorListStyleDefaults(indicators: readonly IndicatorConfig[]): {
  indicators: IndicatorConfig[];
  changed: IndicatorConfig[];
} {
  const changed: IndicatorConfig[] = [];
  const next = indicators.map((indicator) => {
    const migrated = migrateIndicatorStyleDefaults(indicator);
    if (migrated !== indicator) changed.push(migrated);
    return migrated;
  });
  return { indicators: next, changed };
}
