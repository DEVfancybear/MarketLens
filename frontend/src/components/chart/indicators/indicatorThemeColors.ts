import type { Theme } from "@/store/uiStore";
import type {
  IndicatorDashboard,
  IndicatorOverlayLabel,
  IndicatorResult,
  IndicatorSeries,
  LinePoint,
} from "@/types/indicators";
import { chartColors } from "../chartTheme";

/**
 * Light-theme colours of indicator outputs drawn straight on the chart.
 *
 * Scripts written for a dark chart paint in white (Better RSI's line, bands
 * and cycler; dashboard values), which vanishes on the white light-theme pane.
 * TradingView keeps the white there (measured 2026-12-18: its Better RSI line
 * shows only over the blue band fill); the user asked for readable light-theme
 * colours instead, so a near-white colour becomes the light chart's text colour
 * with the same opacity, which is what Pine's `chart.fg_color` gives a script.
 * The dark theme and every other colour stay as the script set them.
 *
 * Results are immutable runtime cache snapshots: the mapped result is cached
 * per source object, and an output without a near-white colour keeps its own
 * object, so its `data` array (and the chart's projection reuse) is unchanged.
 */

const NEAR_WHITE_CHANNEL = 230;

interface Rgba {
  red: number;
  green: number;
  blue: number;
  alpha: number;
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*(\d*\.?\d+)\s*)?\)$/i;

function parseColor(color: string): Rgba | null {
  const value = color.trim();
  const hex = HEX.exec(value);
  if (hex) {
    const digits = hex[1].length === 3 ? hex[1].replace(/./g, (c) => c + c) : hex[1];
    return {
      red: Number.parseInt(digits.slice(0, 2), 16),
      green: Number.parseInt(digits.slice(2, 4), 16),
      blue: Number.parseInt(digits.slice(4, 6), 16),
      alpha: digits.length === 8 ? Number.parseInt(digits.slice(6, 8), 16) / 255 : 1,
    };
  }
  const rgb = RGB.exec(value);
  if (rgb) {
    return {
      red: Number(rgb[1]),
      green: Number(rgb[2]),
      blue: Number(rgb[3]),
      alpha: rgb[4] === undefined ? 1 : Math.max(0, Math.min(1, Number(rgb[4]))),
    };
  }
  return null;
}

function isNearWhite(color: Rgba): boolean {
  return Math.min(color.red, color.green, color.blue) >= NEAR_WHITE_CHANNEL;
}

const LIGHT_FOREGROUND = parseColor(chartColors("light").text)!;

/** `color` as drawn on a `theme` chart: near-white becomes the light text colour. */
export function indicatorColorForTheme(color: string, theme: Theme): string {
  if (theme !== "light") return color;
  const parsed = parseColor(color);
  if (!parsed || !isNearWhite(parsed)) return color;
  const { red, green, blue } = LIGHT_FOREGROUND;
  const alpha = Math.round(parsed.alpha * 1000) / 1000;
  return alpha >= 1 ? chartColors("light").text : `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

function mapOptional(color: string | undefined, theme: Theme): string | undefined {
  return color === undefined ? undefined : indicatorColorForTheme(color, theme);
}

const pointsCache = new WeakMap<LinePoint[], LinePoint[]>();

function themedPoints(points: LinePoint[], theme: Theme): LinePoint[] {
  const cached = pointsCache.get(points);
  if (cached) return cached;
  let mapped: LinePoint[] | null = null;
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];
    if (point.color === undefined) continue;
    const color = indicatorColorForTheme(point.color, theme);
    if (color === point.color) continue;
    mapped ??= points.slice();
    mapped[index] = { ...point, color };
  }
  const result = mapped ?? points;
  pointsCache.set(points, result);
  return result;
}

function themedSeries(series: IndicatorSeries, theme: Theme): IndicatorSeries {
  // A white bgcolor() is no text on the pane: as dark it would hide the bars' pane.
  if (series.type === "background") return series;
  const color = indicatorColorForTheme(series.color, theme);
  const data = themedPoints(series.data, theme);
  const bandEndColor = mapOptional(series.bandEndColor, theme);
  const borderColor = series.border ? indicatorColorForTheme(series.border.color, theme) : undefined;
  if (
    color === series.color &&
    data === series.data &&
    bandEndColor === series.bandEndColor &&
    borderColor === series.border?.color
  ) {
    return series;
  }
  return {
    ...series,
    color,
    data,
    ...(series.bandEndColor !== undefined ? { bandEndColor } : {}),
    ...(series.border && borderColor !== undefined ? { border: { ...series.border, color: borderColor } } : {}),
  };
}

/** A label with its own background keeps its text colour (it is not drawn on the pane). */
function themedLabel(label: IndicatorOverlayLabel, theme: Theme): IndicatorOverlayLabel {
  const background = label.backgroundColor ? parseColor(label.backgroundColor) : null;
  if (background && background.alpha > 0) return label;
  const color = indicatorColorForTheme(label.color, theme);
  return color === label.color ? label : { ...label, color };
}

function themedDashboard(dashboard: IndicatorDashboard, theme: Theme): IndicatorDashboard {
  let changed = false;
  const rows = dashboard.rows.map((row) => {
    const valueColor = mapOptional(row.valueColor, theme);
    if (valueColor === row.valueColor) return row;
    changed = true;
    return { ...row, valueColor };
  });
  return changed ? { ...dashboard, rows } : dashboard;
}

function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

const lightResults = new WeakMap<IndicatorResult, IndicatorResult>();

/** `result` with its colours as drawn on a `theme` chart; the same object when nothing changes. */
export function indicatorResultForTheme(result: IndicatorResult, theme: Theme): IndicatorResult {
  if (theme !== "light") return result;
  const cached = lightResults.get(result);
  if (cached) return cached;
  const series = result.series.map((item) => themedSeries(item, theme));
  const labels = result.labels?.map((label) => themedLabel(label, theme));
  const dashboard = result.dashboard ? themedDashboard(result.dashboard, theme) : undefined;
  const unchanged =
    sameItems(series, result.series) &&
    (labels === undefined || sameItems(labels, result.labels!)) &&
    dashboard === result.dashboard;
  const themed = unchanged
    ? result
    : {
        ...result,
        series,
        ...(labels !== undefined ? { labels } : {}),
        ...(dashboard !== undefined ? { dashboard } : {}),
      };
  lightResults.set(result, themed);
  return themed;
}
