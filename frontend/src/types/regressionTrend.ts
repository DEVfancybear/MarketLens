import type { LineStyle } from "./drawing";

export const REGRESSION_TREND_SOURCES = [
  "open",
  "high",
  "low",
  "close",
  "hl2",
  "hlc3",
  "ohlc4",
  "hlcc4",
] as const;

export type RegressionTrendSource = (typeof REGRESSION_TREND_SOURCES)[number];

/** Optional persisted fields owned by the Regression Trend capability. */
export interface RegressionTrendProperties {
  regressionUpperDeviation?: number;
  regressionLowerDeviation?: number;
  regressionUseUpperDeviation?: boolean;
  regressionUseLowerDeviation?: boolean;
  regressionSource?: RegressionTrendSource;
  regressionShowBaseLine?: boolean;
  regressionShowUpperLine?: boolean;
  regressionShowLowerLine?: boolean;
  regressionExtendLines?: boolean;
  regressionShowPearsonR?: boolean;
  /**
   * Upper and lower deviation lines; the base line is the drawing's own stroke. The opacity is
   * that of the band below the line's colour, never of the line.
   */
  regressionUpColor?: string;
  regressionUpWidth?: number;
  regressionUpStyle?: LineStyle;
  regressionUpOpacity?: number;
  regressionDownColor?: string;
  regressionDownWidth?: number;
  regressionDownStyle?: LineStyle;
  regressionDownOpacity?: number;
}

/** Fully resolved settings used by creation, rendering, and persistence. */
export type RegressionTrendConfig = Required<RegressionTrendProperties>;

export const DEFAULT_REGRESSION_TREND_CONFIG: Readonly<RegressionTrendConfig> =
  Object.freeze({
    regressionUpperDeviation: 2,
    regressionLowerDeviation: -2,
    regressionUseUpperDeviation: true,
    regressionUseLowerDeviation: true,
    regressionSource: "close",
    regressionShowBaseLine: true,
    regressionShowUpperLine: true,
    regressionShowLowerLine: true,
    regressionExtendLines: false,
    regressionShowPearsonR: true,
    regressionUpColor: "#2962ff",
    regressionUpWidth: 2,
    regressionUpStyle: "solid",
    regressionUpOpacity: 0.3,
    regressionDownColor: "#2962ff",
    regressionDownWidth: 2,
    regressionDownStyle: "solid",
    regressionDownOpacity: 0.3,
  });

export function isRegressionTrendSource(
  value: unknown,
): value is RegressionTrendSource {
  return (
    typeof value === "string" &&
    (REGRESSION_TREND_SOURCES as readonly string[]).includes(value)
  );
}

/**
 * Historical payloads had no Regression Trend fields. Resolving every value at
 * the boundary preserves their original Close / +/-2 / all-lines behavior.
 */
export function resolveRegressionTrendConfig(
  value: RegressionTrendProperties | Record<string, unknown> | null | undefined,
): RegressionTrendConfig {
  const saved = (value ?? {}) as Record<string, unknown>;
  const valid = Object.entries(DEFAULT_REGRESSION_TREND_CONFIG).map(([key, fallback]) => {
    const own = saved[key];
    const usable = key === "regressionSource"
      ? isRegressionTrendSource(own)
      : typeof own === typeof fallback && own !== "" && !Number.isNaN(own) && Math.abs(Number(own) || 0) !== Infinity;
    return [key, usable ? own : fallback];
  });
  return Object.fromEntries(valid) as RegressionTrendConfig;
}
