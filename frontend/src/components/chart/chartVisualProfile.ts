import {
  type AutoscaleInfo,
  type ColorType,
  type CrosshairMode,
  type DeepPartial,
  type GridOptions,
  type LineStyle,
  type PriceScaleOptions,
  type TimeScaleOptions,
} from "lightweight-charts";
import type { Theme } from "@/store/uiStore";
import type { IndicatorSeries, Timeframe } from "@/types";
import { closedBars } from "../../services/formingBar";
import { DEFAULT_BAR_SPACING, chartColors, makeTickMarkFormatter } from "./chartTheme";
import { PRICE_PANE_ID } from "./indicators/indicatorPaneLayout";

// Keep this policy module runtime-independent from Lightweight Charts. Version
// 5 is ESM-only, while the pure Node regression suite compiles these helpers to
// CommonJS. These are the documented stable enum wire values.
const COLOR_TYPE_SOLID = "solid" as ColorType.Solid;
const CROSSHAIR_MODE_NORMAL = 0 as CrosshairMode.Normal;
const LINE_STYLE_SOLID = 0 as LineStyle.Solid;
const LINE_STYLE_DOTTED = 1 as LineStyle.Dotted;
const LINE_STYLE_DASHED = 2 as LineStyle.Dashed;

export const RIGHT_OFFSET_BARS = 10;
// TradingView clamps long date ranges (5D on 5m, 6M on 2H) at 1px per bar
// (measured 2026-12-04, 962px plot); wheel zoom-out also stops at 1px.
export const MIN_BAR_SPACING = 1;
export const PRICE_SCALE_MIN_WIDTH = 74;
export const MAIN_PRICE_SCALE_MARGINS = { top: 0.08, bottom: 0.08 } as const;
/**
 * Pane sizes are proportional, like TradingView: the price pane keeps two
 * shares and each indicator pane one. Measured on tradingview.com
 * (2026-12-10, 1410x865 and 1410x600): one pane 503/252 px, two panes
 * 377/189/188 px. Fixed pixel heights collapsed earlier panes to a few pixels
 * when several panes shared a short chart (e.g. with the bottom panel open).
 */
export const MAIN_PANE_STRETCH = 2;
export const INDICATOR_PANE_STRETCH = 1;

/**
 * Price-pane share for `indicatorPanes` sub-panes. Desktop follows
 * TradingView (always 2:1:1...). The mobile chart keeps 3:1 and at least two
 * shares per sub-pane so the price pane stays the majority: its legend cards
 * would otherwise cover the drawing tap area.
 */
export function mainPaneStretch(indicatorPanes: number, desktop = true): number {
  if (desktop) return MAIN_PANE_STRETCH;
  return Math.max(3, indicatorPanes * 2 * INDICATOR_PANE_STRETCH);
}

/**
 * Pane shares for a rebuilt pane layout; `nextOrder` lists pane ids top to
 * bottom with PRICE_PANE_ID for the price pane. When the panes were only
 * reordered (Move pane up / down) every pane keeps the share it had, so a
 * pane the user resized keeps its height as on TradingView (measured
 * 2026-12-10: RSI 261 px / MACD 133 px swap places with their heights).
 * Any other change (pane added or removed) returns the defaults (2:1:1).
 */
export function paneStretchFactors(
  previousOrder: readonly string[],
  previous: ReadonlyMap<string, number>,
  nextOrder: readonly string[],
  desktop = true,
): number[] {
  const defaults = nextOrder.map((id) =>
    id === PRICE_PANE_ID
      ? mainPaneStretch(nextOrder.length - 1, desktop)
      : INDICATOR_PANE_STRETCH,
  );
  const reordered =
    nextOrder.length > 1 &&
    previousOrder.length === nextOrder.length &&
    new Set(nextOrder).size === nextOrder.length &&
    nextOrder.every((id) => previousOrder.includes(id));
  if (!reordered) return defaults;
  const factors = nextOrder.map((id) => previous.get(id));
  return factors.every((factor) => factor != null && Number.isFinite(factor) && factor > 0)
    ? (factors as number[])
    : defaults;
}

/** Height of a collapsed pane: its legend row (TradingView, measured 2026-12-10). */
export const COLLAPSED_PANE_HEIGHT = 33;

/**
 * Stretch factors that show collapsed and maximized panes like TradingView.
 * `shares` are the panes' normal shares (what the user sized). A maximized
 * pane takes the whole height (the others get 0, which Lightweight Charts
 * draws 2px tall). Collapsed panes get COLLAPSED_PANE_HEIGHT px and the open
 * panes split the rest by their shares (TradingView: 395/197/197 with RSI
 * collapsed -> 504/33/252, restored -> 395/197/197). The result is in pixels
 * when anything is collapsed, so it must be recomputed when the chart resizes.
 */
export function paneHeightFactors(
  order: readonly string[],
  shares: ReadonlyMap<string, number>,
  collapsed: ReadonlySet<string>,
  maximized: string | null,
  totalHeight: number,
): number[] {
  const share = (id: string) => {
    const value = shares.get(id);
    return value != null && Number.isFinite(value) && value > 0
      ? value
      : id === PRICE_PANE_ID ? MAIN_PANE_STRETCH : INDICATOR_PANE_STRETCH;
  };
  if (maximized != null && order.includes(maximized)) {
    return order.map((id) => (id === maximized ? 1 : 0));
  }
  const isCollapsed = (id: string) => id !== PRICE_PANE_ID && collapsed.has(id);
  const collapsedCount = order.filter(isCollapsed).length;
  if (collapsedCount === 0) return order.map(share);
  const open = order.filter((id) => !isCollapsed(id));
  const remaining = totalHeight - collapsedCount * COLLAPSED_PANE_HEIGHT;
  const openShares = open.reduce((sum, id) => sum + share(id), 0);
  if (!Number.isFinite(totalHeight) || remaining <= 0 || openShares <= 0) {
    return order.map((id) => (isCollapsed(id) ? 0 : share(id)));
  }
  return order.map((id) =>
    isCollapsed(id) ? COLLAPSED_PANE_HEIGHT : (remaining * share(id)) / openShares,
  );
}
export const VOLUME_TYPICAL_BAR_FRACTION = 0.25;
const MIN_VOLUME_SCALE_SAMPLES = 5;

/**
 * Price format of one indicator series. Without a script precision a price
 * output inherits the symbol precision (Pine format.inherit): TradingView's
 * Better RSI pane on XAUUSD reads 54.573 on the scale and in the legend.
 */
export function indicatorSeriesPriceFormatOptions(series: IndicatorSeries, symbolPrecision?: number) {
  const type = series.valueFormat;
  if (type === "volume" || type === "percent") {
    return {
      priceFormat: {
        type,
        ...(series.precision == null
          ? {}
          : { precision: series.precision, minMove: 1 / 10 ** series.precision }),
      },
    };
  }
  const precision = series.precision ?? symbolPrecision;
  if (precision == null) return {};
  return {
    priceFormat: {
      type: "price" as const,
      precision,
      minMove: 1 / 10 ** precision,
    },
  };
}

interface VolumeRanks {
  count: number;
  lower: number;
  middle: number;
  upper: number;
}

const volumeRanksByWindow = new WeakMap<readonly { value: number }[], VolumeRanks>();

// Three-way quickselect on scratch storage. Partition only around the
// middle rank, including runs of equal volumes. The two adjacent ranks
// are the extrema of the partitions. Never reorder chart data.
function closedVolumeRanks(base: readonly { value: number }[]): VolumeRanks {
  const sample = new Float64Array(base.length - 1);
  let count = 0;
  for (let i = 0; i < sample.length; i++) {
    const value = base[i].value;
    if (Number.isFinite(value) && value > 0) sample[count++] = value;
  }
  const mid = Math.floor(count / 2);
  let left = 0, right = count - 1;
  while (left < right) {
    const pivot = sample[left + Math.floor(Math.random() * (right - left + 1))];
    let low = left, high = right, i = left;
    while (i <= high) {
      const value = sample[i];
      if (value < pivot) {
        sample[i++] = sample[low];
        sample[low++] = value;
      } else if (value > pivot) {
        sample[i] = sample[high];
        sample[high--] = value;
      } else {
        i++;
      }
    }
    if (mid < low) right = low - 1;
    else if (mid > high) left = high + 1;
    else break;
  }
  let lower = -Infinity, upper = Infinity;
  for (let i = 0; i < mid; i++) lower = Math.max(lower, sample[i]);
  for (let i = mid + 1; i < count; i++) upper = Math.min(upper, sample[i]);
  return { count, lower, middle: sample[mid], upper };
}

/**
 * Reserve stable headroom for volume panes based on the typical visible bar.
 * A quiet symbol whose largest bar is only slightly above its median should
 * not render as a solid wall, while genuine spikes remain fully visible.
 */
export function volumeScaleCeiling(points: readonly { value: number }[]): number | undefined {
  if (points.length < MIN_VOLUME_SCALE_SAMPLES) return undefined;
  const base = closedBars(points);
  let ranks = volumeRanksByWindow.get(base);
  if (!ranks) {
    ranks = closedVolumeRanks(base);
    volumeRanksByWindow.set(base, ranks);
  }
  const { count, lower, middle, upper } = ranks;
  const tail = points[points.length - 1].value;
  const include = Number.isFinite(tail) && tail > 0;
  const size = count + Number(include);
  if (size < MIN_VOLUME_SCALE_SAMPLES) return undefined;
  // The kth value after inserting a single sample is that sample clamped
  // between the old ranks k-1 and k. No insertion or per-tick sort.
  const low = include ? Math.max(lower, Math.min(tail, middle)) : lower;
  const high = include ? Math.max(middle, Math.min(tail, upper)) : middle;
  const median = size % 2 === 0 ? (low + high) / 2 : include ? low : middle;
  return median / VOLUME_TYPICAL_BAR_FRACTION;
}

export function volumeAutoscaleInfo(
  original: AutoscaleInfo | null,
  ceiling: number | undefined,
): AutoscaleInfo | null {
  if (!original?.priceRange || ceiling == null || !Number.isFinite(ceiling)) return original;
  return {
    ...original,
    priceRange: {
      minValue: Math.min(0, original.priceRange.minValue),
      maxValue: Math.max(ceiling, original.priceRange.maxValue),
    },
  };
}

export function getDefaultBarSpacing(_timeframe: Timeframe): number {
  return DEFAULT_BAR_SPACING;
}

export function timeScaleDefaults(timeframe: Timeframe) {
  return {
    rightOffset: RIGHT_OFFSET_BARS,
    barSpacing: getDefaultBarSpacing(timeframe),
    minBarSpacing: MIN_BAR_SPACING,
  };
}

export function mainPriceScaleOptions(theme: Theme): DeepPartial<PriceScaleOptions> {
  const colors = chartColors(theme);
  return {
    borderColor: colors.border,
    borderVisible: false,
    scaleMargins: MAIN_PRICE_SCALE_MARGINS,
    entireTextOnly: true,
    ticksVisible: false,
    minimumWidth: PRICE_SCALE_MIN_WIDTH,
    textColor: colors.axisText,
  };
}

export function panePriceScaleOptions(theme: Theme): DeepPartial<PriceScaleOptions> {
  const colors = chartColors(theme);
  return {
    borderColor: colors.border,
    borderVisible: false,
    entireTextOnly: true,
    ticksVisible: false,
    minimumWidth: PRICE_SCALE_MIN_WIDTH,
    textColor: colors.axisText,
  };
}

export function timeScaleOptions(
  theme: Theme,
  timeframe: Timeframe,
  timeZone?: string,
): DeepPartial<TimeScaleOptions> {
  return {
    ...timeScaleRuntimeOptions(theme, timeZone),
    ...timeScaleDefaults(timeframe),
  };
}

/**
 * Time-scale presentation options that are safe to reapply to a live chart.
 *
 * Viewport defaults deliberately live in `timeScaleOptions()` for chart
 * creation and in `ChartViewportController.reset()` for market changes. A
 * runtime theme/time-format update must not mutate bar spacing or right offset
 * ahead of the controller's single market-change transaction.
 */
export function timeScaleRuntimeOptions(
  theme: Theme,
  timeZone?: string,
): DeepPartial<TimeScaleOptions> {
  const colors = chartColors(theme);
  return {
    borderColor: colors.border,
    borderVisible: false,
    timeVisible: true,
    secondsVisible: false,
    tickMarkFormatter: makeTickMarkFormatter(timeZone),
    fixLeftEdge: false,
    fixRightEdge: false,
    // TradingView keeps bar spacing and right offset when the plot narrows or
    // widens (measured 2026-12-07: 1263 -> 923px stayed 6px / 10 bars). Locking
    // the range rescaled spacing on every price-axis label width change
    // (6 -> 5.987 on first load) and zoomed the chart on window resizes.
    lockVisibleTimeRangeOnResize: false,
    rightBarStaysOnScroll: true,
    shiftVisibleRangeOnNewBar: true,
    allowShiftVisibleRangeOnWhitespaceReplacement: false,
    ticksVisible: false,
  };
}

export function gridOptions(
  theme: Theme,
  visible: boolean,
): DeepPartial<GridOptions> {
  const colors = chartColors(theme);
  const color = visible ? colors.grid : "rgba(0,0,0,0)";
  return {
    vertLines: { color, style: LINE_STYLE_SOLID },
    horzLines: { color, style: LINE_STYLE_SOLID },
  };
}

/** TradingView's UI/canvas font stack (also `--font-sans` in globals.css). */
const TRADINGVIEW_FONT_FAMILY =
  '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif';

export function layoutOptions(theme: Theme, fontSize = 12) {
  const colors = chartColors(theme);
  return {
    background: { type: COLOR_TYPE_SOLID, color: colors.background },
    // The time axis takes the layout text colour; TradingView paints it like
    // the price axis labels.
    textColor: colors.axisText,
    fontFamily: TRADINGVIEW_FONT_FAMILY,
    fontSize,
    attributionLogo: false,
  };
}

export function crosshairOptions(theme: Theme) {
  const colors = chartColors(theme);
  return {
    mode: CROSSHAIR_MODE_NORMAL,
    vertLine: {
      color: colors.crosshair,
      width: 1 as const,
      style: LINE_STYLE_DASHED,
      labelBackgroundColor: colors.crosshairLabelBg,
    },
    horzLine: {
      color: colors.crosshair,
      width: 1 as const,
      style: LINE_STYLE_DASHED,
      labelBackgroundColor: colors.crosshairLabelBg,
    },
  };
}

const groupedPriceFormatters = new Map<number, Intl.NumberFormat>();

/** TradingView price-axis text: en-US thousands separators ("3,651.185"). */
export function formatGroupedPrice(price: number, precision: number): string {
  let formatter = groupedPriceFormatters.get(precision);
  if (!formatter) {
    formatter = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: precision,
      maximumFractionDigits: precision,
    });
    groupedPriceFormatters.set(precision, formatter);
  }
  return formatter.format(price);
}

export function candlestickOptions(theme: Theme, precision: number) {
  const colors = chartColors(theme);
  return {
    upColor: colors.bull,
    downColor: colors.bear,
    borderUpColor: colors.bull,
    borderDownColor: colors.bear,
    wickUpColor: colors.bull,
    wickDownColor: colors.bear,
    borderVisible: false,
    wickVisible: true,
    priceFormat: {
      type: "custom" as const,
      minMove: 1 / 10 ** precision,
      formatter: (price: number) => formatGroupedPrice(price, precision),
    },
    priceLineVisible: true,
    priceLineWidth: 1 as const,
    priceLineStyle: LINE_STYLE_DOTTED,
    lastValueVisible: false,
  };
}

/**
 * Keep the live-price marker aligned with the candle body instead of the most
 * recent tick direction. A downtick above the candle open is still bullish,
 * and an uptick below the candle open is still bearish.
 */
export function currentPriceMarkerIsUp(
  price: number,
  candleOpen: number | null | undefined,
): boolean {
  return candleOpen == null ? true : price >= candleOpen;
}
