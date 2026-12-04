import type { IChartApi } from 'lightweight-charts';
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
  const series = mainChart?.panes()[0]?.getSeries()[0];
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
  const series = mainChart?.panes()[0]?.getSeries()[0];
  if (!mainChart || !series) return null;
  const x = mainChart.timeScale().timeToCoordinate(point.time as never);
  const y = series.priceToCoordinate(point.price);
  return x == null || y == null ? null : { x, y };
}

/** Price under a pixel row of the main chart's price pane. */
export function mainChartPriceAtY(y: number): number | null {
  const series = mainChart?.panes()[0]?.getSeries()[0];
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
