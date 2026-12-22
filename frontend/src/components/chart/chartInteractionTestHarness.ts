import type { IChartApi, IRange, ISeriesApi, LogicalRange, SeriesType, Time } from "lightweight-charts";
import type { ChartViewportController } from "./chartViewportController";
import { measureChartPaneMetrics } from "./chartPaneMetrics";
import { chartPriceSeries } from "./chartRegistry";
import type { IndicatorTextLayer } from "./indicatorTextLayer";

export interface ChartInteractionSnapshot {
  candleCount: number;
  firstCandleTime: number | null;
  lastCrosshairTime: number | null;
  /** `crosshairMoved` events since the harness was installed. */
  crosshairMoves: number;
  paneBoxes: Array<{ x: number; y: number; width: number; height: number }>;
  paneMetrics: ReturnType<typeof measureChartPaneMetrics>;
  visibleTimeRange: IRange<Time> | null;
  actualLogicalRange: LogicalRange | null;
  viewport: ReturnType<ChartViewportController["snapshot"]>;
  barSpacing: number;
  maxBarSpacing: number;
  rightPriceScaleWidths: number[];
  priceScaleRanges: Array<IRange<number> | null>;
  priceScaleAutoScale: boolean[];
  /** Left price axis per pane (a second indicator in a pane). */
  leftPriceScaleWidth: number;
  leftPriceScaleAutoScale: boolean[];
  paneSeriesPointCounts: number[][];
  /** Labels and tables of Pine scripts drawn in each pane. */
  paneTexts: IndicatorTextLayer[];
}

declare global {
  interface Window {
    __chartInteractionTest?: {
      snapshot: () => ChartInteractionSnapshot;
      prependHistory: (count: number) => void;
      setBarSpacing: (barSpacing: number) => void;
      invalidateIndicatorHistory: () => void;
      /** Time of the main series bar at `index` (coordinates-tab bar index). */
      candleTimeAt: (index: number) => number | null;
    };
  }
}

/** Development-only semantic surface used by Playwright interaction tests. */
export function installChartInteractionTestHarness({
  chart,
  viewport,
  candleCount,
  firstCandleTime,
  lastCrosshairTime,
  drawnText,
  invalidateIndicatorHistory,
}: {
  chart: IChartApi;
  viewport: ChartViewportController;
  candleCount: () => number;
  firstCandleTime: () => number | null;
  lastCrosshairTime: () => number | null;
  drawnText: (series: ISeriesApi<SeriesType>) => IndicatorTextLayer | undefined;
  invalidateIndicatorHistory: () => void;
}) {
  if (process.env.NODE_ENV === "production") return () => {};
  // Lightweight Charts can throw "Value is null" for range reads while it is
  // applying a data swap. Report null for that frame so polling tests retry.
  let crosshairMoves = 0;
  const countCrosshairMove = () => {
    crosshairMoves += 1;
  };
  chart.subscribeCrosshairMove(countCrosshairMove);
  const settled = <T,>(read: () => T): T | null => {
    try {
      return read();
    } catch {
      return null;
    }
  };
  window.__chartInteractionTest = {
    snapshot: () => ({
      candleCount: candleCount(),
      firstCandleTime: firstCandleTime(),
      lastCrosshairTime: lastCrosshairTime(),
      crosshairMoves,
      paneBoxes: chart.panes().map((pane) => {
        const rect = pane.getHTMLElement()?.getBoundingClientRect();
        return rect
          ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
          : { x: 0, y: 0, width: 0, height: 0 };
      }),
      paneMetrics: measureChartPaneMetrics(chart),
      visibleTimeRange: settled(() => chart.timeScale().getVisibleRange()),
      actualLogicalRange: settled(() => chart.timeScale().getVisibleLogicalRange()),
      viewport: viewport.snapshot(),
      barSpacing: chart.timeScale().options().barSpacing,
      maxBarSpacing: chart.timeScale().options().maxBarSpacing,
      rightPriceScaleWidths: chart.panes().map((_pane, index) =>
        chart.priceScale("right", index).width()
      ),
      priceScaleRanges: chart.panes().map((_pane, index) =>
        settled(() => chart.priceScale("right", index).getVisibleRange())
      ),
      priceScaleAutoScale: chart.panes().map((_pane, index) =>
        chart.priceScale("right", index).options().autoScale
      ),
      leftPriceScaleWidth: chart.options().leftPriceScale.visible ? chart.priceScale("left").width() : 0,
      leftPriceScaleAutoScale: chart.panes().map((_pane, index) =>
        chart.priceScale("left", index).options().autoScale
      ),
      paneSeriesPointCounts: chart.panes().map((pane) =>
        pane.getSeries().map((series) => series.data().length)
      ),
      paneTexts: chart.panes().map((pane) => {
        const layers = pane.getSeries().flatMap((series) => drawnText(series) ?? []);
        return {
          labels: layers.flatMap(({ labels }) => labels),
          tables: layers.flatMap(({ tables }) => tables),
        };
      }),
    }),
    prependHistory: (count) => {
      window.dispatchEvent(new CustomEvent("chart-benchmark-prepend", {
        detail: { count },
      }));
    },
    setBarSpacing: (barSpacing) => {
      if (!Number.isFinite(barSpacing) || barSpacing <= 0) return;
      chart.timeScale().applyOptions({ barSpacing });
    },
    invalidateIndicatorHistory,
    candleTimeAt: (index) => {
      const bar = chartPriceSeries(chart)?.data()[index];
      return bar && typeof bar.time === "number" ? bar.time : null;
    },
  };
  return () => {
    chart.unsubscribeCrosshairMove(countCrosshairMove);
    delete window.__chartInteractionTest;
  };
}
