import type { IChartApi, ISeriesApi, SeriesType } from 'lightweight-charts';
import { getChartViewportController } from "./chartViewportController";
import { timeScaleDefaults } from "./chartVisualProfile";

/**
 * Module-level handle to the main chart instance so toolbar actions
 * (snapshot, reset view) can reach it without prop drilling.
 */
let mainChart: IChartApi | null = null;
let defaultViewport = timeScaleDefaults("1m");

export function setMainChart(chart: IChartApi | null) {
  mainChart = chart;
}

export function getMainChart(): IChartApi | null {
  return mainChart;
}

/**
 * The price (candle) series of each chart. The price pane can be moved below
 * indicator panes (TradingView "Move pane down"), so pane 0 is not always the
 * price pane: look the series up here instead of `panes()[0].getSeries()[0]`.
 */
const priceSeriesByChart = new WeakMap<IChartApi, ISeriesApi<SeriesType>>();

export function setChartPriceSeries(chart: IChartApi, series: ISeriesApi<SeriesType> | null) {
  if (series) priceSeriesByChart.set(chart, series);
  else priceSeriesByChart.delete(chart);
}

export function chartPriceSeries(chart: IChartApi | null | undefined): ISeriesApi<SeriesType> | null {
  if (!chart) return null;
  return priceSeriesByChart.get(chart) ?? chart.panes()[0]?.getSeries()[0] ?? null;
}

/** Index of the chart's price pane (0 unless the user moved it). */
export function chartPricePaneIndex(chart: IChartApi | null | undefined): number {
  try {
    return chartPriceSeries(chart)?.getPane().paneIndex() ?? 0;
  } catch {
    return 0;
  }
}

/**
 * Width of the left price axis in CSS px (0 without one). Lightweight Charts'
 * x coordinates (timeToCoordinate, coordinateToTime) start after it, so
 * anything laid out from the chart element's left edge adds it.
 */
export function chartPlotLeft(chart: IChartApi | null | undefined): number {
  if (!chart) return 0;
  try {
    if (!chart.options().leftPriceScale.visible) return 0;
    const width = chart.priceScale("left").width();
    return Number.isFinite(width) && width > 0 ? width : 0;
  } catch {
    return 0;
  }
}

/** Top of the price pane below the top of the chart element, in CSS px. */
export function chartPricePaneTop(chart: IChartApi | null | undefined): number {
  if (!chart) return 0;
  const pane = chart.panes()[chartPricePaneIndex(chart)]?.getHTMLElement();
  if (!pane) return 0;
  const top = pane.getBoundingClientRect().top - chart.chartElement().getBoundingClientRect().top;
  return Number.isFinite(top) ? Math.max(0, top) : 0;
}

/** Every mounted PriceChart (main and multi-chart previews), for snapshots. */
const registeredCharts = new Set<IChartApi>();

export function registerChartInstance(chart: IChartApi): () => void {
  registeredCharts.add(chart);
  return () => {
    registeredCharts.delete(chart);
  };
}

export function getRegisteredCharts(): IChartApi[] {
  return Array.from(registeredCharts);
}

export function setMainChartDefaultViewport(defaults: {
  rightOffset: number;
  barSpacing: number;
  minBarSpacing: number;
}) {
  defaultViewport = defaults;
}

/**
 * Bar times currently rendered by the main chart's price series (live,
 * Replay or fixture data alike), oldest first. Empty when no chart is mounted.
 */
export function getMainChartBarTimes(): { time: number }[] {
  const series = chartPriceSeries(mainChart);
  if (!series) return [];
  const times: { time: number }[] = [];
  for (const bar of series.data()) {
    if (typeof bar.time === "number") times.push({ time: bar.time });
  }
  return times;
}

/**
 * Pixel position of a data point on the main chart's price pane, or null when
 * the chart is not mounted or the point is off the time scale.
 */
export function projectMainChartPoint(point: { time: number; price: number }): { x: number; y: number } | null {
  const series = chartPriceSeries(mainChart);
  if (!mainChart || !series) return null;
  const x = mainChart.timeScale().timeToCoordinate(point.time as never);
  const y = series.priceToCoordinate(point.price);
  return x == null || y == null ? null : { x, y };
}

/** Price under a pixel row of the main chart's price pane. */
export function mainChartPriceAtY(y: number): number | null {
  const series = chartPriceSeries(mainChart);
  const price = series?.coordinateToPrice(y);
  return price == null || !Number.isFinite(price) ? null : price;
}

/**
 * Reset the chart viewport to its default (TradingView "Reset chart view"):
 * restores the timeframe's default zoom/scroll and re-enables price autoscale.
 */
export function resetChartView(): boolean {
  if (!mainChart) return false;
  return getChartViewportController(mainChart)?.reset(defaultViewport) ?? false;
}

/** One zoom step, shared by Ctrl+Up/Down and the on-chart + / - buttons. */
export const CHART_ZOOM_STEP = 1.2;

/** Keyboard navigation on the main chart (TradingView Ctrl+Up/Down, Left/Right). */
export function zoomMainChart(direction: 1 | -1): boolean {
  if (!mainChart) return false;
  const factor = direction > 0 ? CHART_ZOOM_STEP : 1 / CHART_ZOOM_STEP;
  return getChartViewportController(mainChart)?.zoomBy(factor) ?? false;
}

export function scrollMainChart(bars: number): boolean {
  if (!mainChart) return false;
  return getChartViewportController(mainChart)?.scrollByBars(bars) ?? false;
}
