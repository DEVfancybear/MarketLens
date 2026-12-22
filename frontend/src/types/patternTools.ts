/**
 * Properties of the Patterns group (chart patterns, Elliott waves, cycles),
 * measured with TradingView's charting library on 2026-12-22.
 */

/**
 * Elliott "Degree" select, in TradingView's order. The index is the stored
 * value: `degree % 3` picks the decoration (circle, brackets, plain) and
 * `floor(degree / 3)` the font tier.
 */
export const ELLIOTT_DEGREES = [
  "Supermillennium", "Millennium", "Submillennium",
  "Grand supercycle", "Supercycle", "Cycle",
  "Primary", "Intermediate", "Minor",
  "Minute", "Minuette", "Subminuette",
  "Micro", "Submicro", "Minuscule",
] as const;

/** Intermediate: "(1)" in 18 px. */
export const DEFAULT_ELLIOTT_DEGREE = 7;

export function isElliottDegree(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= 0 && Number(value) < ELLIOTT_DEGREES.length;
}

export interface PatternToolProperties {
  /** Elliott waves: draw the line through the points ("Wave" checkbox). */
  elliottShowWave?: boolean;
  /** Elliott waves: index into `ELLIOTT_DEGREES`. */
  elliottDegree?: number;
}

/** One row of a pattern Style tab (manifest `patternSettings`). */
export type PatternSettingsRow =
  | "label" | "border" | "background" | "line" | "color" | "wave" | "degree";

export interface PatternSettingsLayout {
  readonly rows: readonly PatternSettingsRow[];
  /** Label of the "line" row: "Lines" (Cyclic lines) or "Line" (Time cycles). */
  readonly lineLabel?: string;
}
