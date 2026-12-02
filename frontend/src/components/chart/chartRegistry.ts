import type { IChartApi } from 'lightweight-charts';
import { getChartViewportController } from "./chartViewportController";

/**
 * Module-level handle to the main chart instance so toolbar actions
 * (screenshot, reset view) can reach it without prop drilling.
 */
let mainChart: IChartApi | null = null;
let defaultViewport = {
  rightOffset: 8,
  barSpacing: 8,
  minBarSpacing: 1.5,
};

export function setMainChart(chart: IChartApi | null) {
  mainChart = chart;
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

/**
 * Capture the chart as a PNG blob — TradingView-style, i.e. WITH every overlay.
 *
 * `IChartApi.takeScreenshot()` only renders lightweight-charts' own canvases
 * (candles, grid, axes, native price lines). The drawing tools, long/short
 * positions and alert overlays live on separate `<canvas>` elements stacked over
 * the chart, so we composite each of those onto the base screenshot at its
 * on-screen position, scaled to the screenshot's pixel resolution.
 */
export async function captureChart(): Promise<Blob | null> {
  if (!mainChart) return null;
  const shot = mainChart.takeScreenshot();
  try {
    const chartEl = mainChart.chartElement();
    const g = shot.getContext("2d");
    if (g && chartEl) {
      // The overlay canvases (drawings, positions, alerts) are siblings of the
      // lightweight-charts element, NOT inside it: `chartElement()` returns LWC's
      // own `div.tv-lightweight-charts`, whose parent is the createChart()
      // container — the overlays live one level higher. Walk up ancestors until
      // we reach a scope that actually contains non-LWC canvases.
      let scope: HTMLElement | null = chartEl.parentElement;
      let overlays: HTMLCanvasElement[] = [];
      while (scope) {
        overlays = Array.from(scope.querySelectorAll("canvas")).filter(
          (cv) => !chartEl.contains(cv) && cv.width > 0 && cv.height > 0,
        );
        if (overlays.length > 0) break;
        scope = scope.parentElement;
      }
      const base = chartEl.getBoundingClientRect();
      const scaleX = base.width ? shot.width / base.width : 1;
      const scaleY = base.height ? shot.height / base.height : 1;
      // Draw in ascending z-index so stacking order matches what the user sees.
      // Crop every overlay to the chart screenshot bounds. Some overlay canvases
      // are full-pane absolute layers and can report geometry that extends past
      // the LWC screenshot rect (especially around the right price scale / lower
      // volume area). Drawing the full bitmap at a negative or oversized offset
      // makes exported screenshots look much heavier than the live UI.
      overlays
        .map((cv) => ({ cv, z: Number(getComputedStyle(cv).zIndex) || 0 }))
        .sort((a, b) => a.z - b.z)
        .forEach(({ cv }) => {
          const style = getComputedStyle(cv);
          if (
            style.display === "none" ||
            style.visibility === "hidden" ||
            Number(style.opacity) === 0
          ) {
            return;
          }
          const r = cv.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) return;
          const ix1 = Math.max(r.left, base.left);
          const iy1 = Math.max(r.top, base.top);
          const ix2 = Math.min(r.right, base.right);
          const iy2 = Math.min(r.bottom, base.bottom);
          if (ix2 <= ix1 || iy2 <= iy1) return;

          const cssToBitmapX = cv.width / r.width;
          const cssToBitmapY = cv.height / r.height;
          const sx = (ix1 - r.left) * cssToBitmapX;
          const sy = (iy1 - r.top) * cssToBitmapY;
          const sw = (ix2 - ix1) * cssToBitmapX;
          const sh = (iy2 - iy1) * cssToBitmapY;
          const dx = (ix1 - base.left) * scaleX;
          const dy = (iy1 - base.top) * scaleY;
          const dw = (ix2 - ix1) * scaleX;
          const dh = (iy2 - iy1) * scaleY;

          g.drawImage(
            cv,
            sx,
            sy,
            sw,
            sh,
            dx,
            dy,
            dw,
            dh,
          );
        });
    }
  } catch {
    /* If compositing fails for any reason, fall back to the chart-only shot. */
  }
  return new Promise((resolve) => {
    try {
      shot.toBlob((b) => resolve(b), "image/png");
    } catch {
      // toBlob can throw (e.g. a tainted canvas after compositing). Retry with a
      // clean chart-only screenshot so the user still gets a usable image.
      try {
        mainChart!
          .takeScreenshot()
          .toBlob((b) => resolve(b), "image/png");
      } catch {
        resolve(null);
      }
    }
  });
}
