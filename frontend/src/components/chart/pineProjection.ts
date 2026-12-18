import type { SeriesAttachedParameter, Time } from "lightweight-charts";

/** Capture the current scale once per synchronous draw, never across frames. */
export function pineProjection(host: SeriesAttachedParameter<Time>) {
  const timeScale = host.chart.timeScale() as ReturnType<typeof host.chart.timeScale> & {
    plotTimeProjector?: () => (time: Time) => number | null;
  };
  const series = host.series as typeof host.series & {
    plotPriceProjector?: () => (value: number) => number | null;
  };
  return {
    timeScale,
    timeX: timeScale.plotTimeProjector?.() ?? ((time: Time) => timeScale.timeToCoordinate(time)),
    priceY: series.plotPriceProjector?.() ?? ((value: number) => series.priceToCoordinate(value)),
  };
}
