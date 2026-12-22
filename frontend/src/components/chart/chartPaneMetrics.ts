import type { IChartApi } from "lightweight-charts";

export interface ChartPaneMetrics {
  paneCount: number;
  plotAreaWidths: number[];
  widthDrift: number;
  timeScaleWidth: number;
}

/**
 * Device pixels across the plot, from the canvas itself: Lightweight Charts
 * sizes it from the device-pixel box, so `width * devicePixelRatio` can differ
 * (fractional ratios, emulated screens).
 */
export function plotPixelWidth(chart: IChartApi): number {
  const width = chart.timeScale().width();
  const canvases = chart.panes()[0]?.getHTMLElement()?.querySelectorAll("canvas") ?? [];
  for (const canvas of canvases) {
    if (Math.abs(parseFloat(canvas.style.width) - width) < 1) return canvas.width;
  }
  return Math.round(width * window.devicePixelRatio);
}

/** Measure native pane plot widths after autoscale, resize, or pane changes. */
export function measureChartPaneMetrics(chart: IChartApi): ChartPaneMetrics {
  const plotAreaWidths = chart.panes().map((pane) =>
    pane.getHTMLElement()?.getBoundingClientRect().width ?? 0
  );
  const finite = plotAreaWidths.filter((width) => Number.isFinite(width) && width > 0);
  const widthDrift = finite.length > 1
    ? Math.max(...finite) - Math.min(...finite)
    : 0;
  return {
    paneCount: plotAreaWidths.length,
    plotAreaWidths,
    widthDrift,
    timeScaleWidth: chart.timeScale().width(),
  };
}
