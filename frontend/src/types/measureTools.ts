/**
 * Properties of the Forecasting / Measurers tools, named after TradingView's
 * own line-tool properties (read with the chart API on tradingview.com,
 * 2026-12-03): Price range, Date range, Date and price range, Position
 * forecast and Sector.
 */

/** One row of the ranges' "Stats" checklist, in TradingView's order. */
export type RangeStat =
  | "priceRange"
  | "percentChange"
  | "pips"
  | "barsRange"
  | "dateTimeRange"
  | "volume";

export const RANGE_STAT_LABELS: Readonly<Record<RangeStat, string>> = {
  priceRange: "Price range",
  percentChange: "Percent change",
  pips: "Change in pips",
  barsRange: "Bars range",
  dateTimeRange: "Date/time range",
  volume: "Volume",
};

export type RangeVerticalExtend = "none" | "top" | "bottom" | "both";

export interface MeasureToolProperties {
  /** Ranges: enabled label rows (TradingView "Stats"). */
  rangeStats?: RangeStat[];
  /** Ranges: background fill on/off (colour is `fillColor` + `opacity`). */
  rangeBackground?: boolean;
  /** Date range: extend the two vertical edges to the pane top/bottom. */
  rangeExtendVertical?: RangeVerticalExtend;
  /** Date and price range: optional rectangle border. */
  rangeBorder?: boolean;
  rangeBorderColor?: string;
  rangeBorderWidth?: number;
  /** Ranges: info label text colour/size and its dark background. */
  rangeLabelColor?: string;
  rangeLabelFontSize?: number;
  rangeLabelBackground?: boolean;
  rangeLabelBackgroundColor?: string;
  /** Position forecast label colours (source, target, success, failure). */
  forecastSourceTextColor?: string;
  forecastSourceBackColor?: string;
  forecastSourceBorderColor?: string;
  forecastTargetTextColor?: string;
  forecastTargetBackColor?: string;
  forecastTargetBorderColor?: string;
  forecastSuccessTextColor?: string;
  forecastSuccessBackColor?: string;
  forecastFailureTextColor?: string;
  forecastFailureBackColor?: string;
  /** Sector: second background colour of the gradient (first is `fillColor`). */
  fillColor2?: string;
}
