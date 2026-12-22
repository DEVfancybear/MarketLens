import type { DrawingDataBar } from "../../../../types/drawing";
import type { VwapStudy } from "../../../../types/studyTools";
import { regressionSourceValue } from "./dataDrivenGeometry";

export interface VwapPoint {
  time: number;
  value: number;
  /** One step of the bands: a standard deviation, or 1 % of the value. */
  band: number;
}

/**
 * TradingView's Anchored VWAP: the source price weighted by volume from the
 * first bar on. Bars before any volume show the source itself.
 */
export function anchoredVwap(
  bars: readonly DrawingDataBar[],
  { source, bandMode }: Pick<VwapStudy, "source" | "bandMode">,
): VwapPoint[] {
  let volumeSum = 0;
  let valueSum = 0;
  let squareSum = 0;
  return bars.map((bar) => {
    const volume = Math.max(0, bar.volume);
    const price = regressionSourceValue(bar, source);
    volumeSum += volume;
    valueSum += price * volume;
    squareSum += price * price * volume;
    const value = volumeSum ? valueSum / volumeSum : price;
    const deviation = volumeSum ? Math.sqrt(Math.max(0, squareSum / volumeSum - value * value)) : 0;
    return { time: bar.time, value, band: bandMode === "percentage" ? value / 100 : deviation };
  });
}
