/**
 * Fibonacci level presets (TradingView factory defaults). Kept in a module
 * without runtime imports so the drawing manifest can read them at load time
 * (drawing.ts re-exports the manifest, which would otherwise be circular).
 */
import type { FibLevelConfig } from "./drawing";

/**
 * TradingView factory levels of Fib Retracement / Trend-Based Fib Extension / Fib Channel
 * (measured on tradingview.com and the charting-library demo, 2026-12-03): 24 rows, the
 * first 11 visible. Colours are TradingView's palette, 0 and 1 are #808080.
 */
export const DEFAULT_FIB_LEVELS: readonly FibLevelConfig[] = [
  { value: 0, enabled: true, color: "#808080" },
  { value: 0.236, enabled: true, color: "#f23645" },
  { value: 0.382, enabled: true, color: "#ff9800" },
  { value: 0.5, enabled: true, color: "#4caf50" },
  { value: 0.618, enabled: true, color: "#089981" },
  { value: 0.786, enabled: true, color: "#00bcd4" },
  { value: 1, enabled: true, color: "#808080" },
  { value: 1.618, enabled: true, color: "#2962ff" },
  { value: 2.618, enabled: true, color: "#f23645" },
  { value: 3.618, enabled: true, color: "#9c27b0" },
  { value: 4.236, enabled: true, color: "#e91e63" },
  { value: 1.272, enabled: false, color: "#ff9800" },
  { value: 1.414, enabled: false, color: "#f23645" },
  { value: 2.272, enabled: false, color: "#ff9800" },
  { value: 2.414, enabled: false, color: "#4caf50" },
  { value: 2, enabled: false, color: "#089981" },
  { value: 3, enabled: false, color: "#00bcd4" },
  { value: 3.272, enabled: false, color: "#808080" },
  { value: 3.414, enabled: false, color: "#2962ff" },
  { value: 4, enabled: false, color: "#f23645" },
  { value: 4.272, enabled: false, color: "#9c27b0" },
  { value: 4.414, enabled: false, color: "#e91e63" },
  { value: 4.618, enabled: false, color: "#ff9800" },
  { value: 4.764, enabled: false, color: "#089981" },
] as const;

/** Fib Time Zone: 0 grey, Fibonacci numbers blue, each 2px solid. */
export const DEFAULT_FIB_TIME_ZONE_LEVELS: readonly FibLevelConfig[] = [
  0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89,
].map((value) => ({
  value,
  enabled: true,
  color: value === 0 ? "#808080" : "#2962ff",
  lineWidth: 2,
  lineStyle: "solid" as const,
}));

/** Trend-Based Fib Time: 0.5 is listed but hidden by default. */
export const DEFAULT_TREND_FIB_TIME_LEVELS: readonly FibLevelConfig[] = [
  { value: 0, enabled: true, color: "#808080" },
  { value: 0.382, enabled: true, color: "#f23645" },
  { value: 0.5, enabled: false, color: "#81c784" },
  { value: 0.618, enabled: true, color: "#4caf50" },
  { value: 1, enabled: true, color: "#089981" },
  { value: 1.382, enabled: true, color: "#00bcd4" },
  { value: 1.618, enabled: true, color: "#808080" },
  { value: 2, enabled: true, color: "#2962ff" },
  { value: 2.382, enabled: true, color: "#e91e63" },
  { value: 2.618, enabled: true, color: "#9c27b0" },
  { value: 3, enabled: true, color: "#673ab7" },
].map((level) => ({ ...level, lineWidth: 2, lineStyle: "solid" as const }));

/** Fib Circles and Fib Speed Resistance Arcs share these 11 visible rings. */
export const DEFAULT_FIB_CIRCLE_LEVELS: readonly FibLevelConfig[] = [
  { value: 0.236, enabled: true, color: "#f23645" },
  { value: 0.382, enabled: true, color: "#ff9800" },
  { value: 0.5, enabled: true, color: "#089981" },
  { value: 0.618, enabled: true, color: "#4caf50" },
  { value: 0.786, enabled: true, color: "#00bcd4" },
  { value: 1, enabled: true, color: "#808080" },
  { value: 1.618, enabled: true, color: "#2962ff" },
  { value: 2.618, enabled: true, color: "#e91e63" },
  { value: 3.618, enabled: true, color: "#2962ff" },
  { value: 4.236, enabled: true, color: "#e91e63" },
  { value: 4.618, enabled: true, color: "#f23645" },
].map((level) => ({ ...level, lineWidth: 2, lineStyle: "solid" as const }));

/** Fib Wedge: rings up to 1 visible, the outer ones listed but hidden. */
export const DEFAULT_FIB_WEDGE_LEVELS: readonly FibLevelConfig[] = [
  { value: 0.236, enabled: true, color: "#f23645" },
  { value: 0.382, enabled: true, color: "#ff9800" },
  { value: 0.5, enabled: true, color: "#4caf50" },
  { value: 0.618, enabled: true, color: "#089981" },
  { value: 0.786, enabled: true, color: "#00bcd4" },
  { value: 1, enabled: true, color: "#808080" },
  { value: 1.618, enabled: false, color: "#2962ff" },
  { value: 2.618, enabled: false, color: "#f23645" },
  { value: 3.618, enabled: false, color: "#673ab7" },
  { value: 4.236, enabled: false, color: "#e91e63" },
  { value: 4.618, enabled: false, color: "#e91e63" },
].map((level) => ({ ...level, lineWidth: 2, lineStyle: "solid" as const }));

/** Fib Speed Resistance Fan: same seven ratios for price (rays) and time (rays). */
export const DEFAULT_FIB_SPEED_FAN_LEVELS: readonly FibLevelConfig[] = [
  { value: 0, enabled: true, color: "#808080" },
  { value: 0.25, enabled: true, color: "#ff9800" },
  { value: 0.382, enabled: true, color: "#00bcd4" },
  { value: 0.5, enabled: true, color: "#4caf50" },
  { value: 0.618, enabled: true, color: "#089981" },
  { value: 0.75, enabled: true, color: "#2962ff" },
  { value: 1, enabled: true, color: "#808080" },
];

/**
 * Pitchfan (tradingview.com getProperties, 2026-12-14): rays from A through
 * the B-C segment; 0.5 and 1 visible, every row 2px solid.
 */
export const DEFAULT_PITCHFAN_LEVELS: readonly FibLevelConfig[] = [
  { value: 0.25, enabled: false, color: "#ffb74d" },
  { value: 0.382, enabled: false, color: "#81c784" },
  { value: 0.5, enabled: true, color: "#00bcd4" },
  { value: 0.618, enabled: false, color: "#089981" },
  { value: 0.75, enabled: false, color: "#00bcd4" },
  { value: 1, enabled: true, color: "#2962ff" },
  { value: 1.5, enabled: false, color: "#9c27b0" },
  { value: 1.75, enabled: false, color: "#e91e63" },
  { value: 2, enabled: false, color: "#f77c80" },
].map((level) => ({ ...level, lineWidth: 2, lineStyle: "solid" as const }));
