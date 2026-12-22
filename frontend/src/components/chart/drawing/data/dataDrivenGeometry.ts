import type { DrawingDataBar } from "../../../../types/drawing";
import {
  resolveRegressionTrendConfig,
  type RegressionTrendProperties,
  type RegressionTrendSource,
} from "../../../../types/regressionTrend";

export function regressionSourceValue(
  sample: DrawingDataBar,
  source: RegressionTrendSource,
): number {
  switch (source) {
    case "open": return sample.open;
    case "high": return sample.high;
    case "low": return sample.low;
    case "hl2": return (sample.high + sample.low) / 2;
    case "hlc3": return (sample.high + sample.low + sample.close) / 3;
    case "ohlc4": return (sample.open + sample.high + sample.low + sample.close) / 4;
    case "hlcc4": return (sample.high + sample.low + sample.close + sample.close) / 4;
    case "close":
    default:
      return sample.close;
  }
}

export function regressionChannel(
  samples: readonly DrawingDataBar[],
  options?: RegressionTrendProperties,
) {
  const config = resolveRegressionTrendConfig(options);
  const sourceValues = samples.map((sample) =>
    regressionSourceValue(sample, config.regressionSource),
  );
  if (samples.length === 0) {
    return {
      slope: 0,
      intercept: 0,
      deviation: 0,
      correlation: 0,
      sourceValues,
      values: [] as number[],
      upperValues: [] as number[],
      lowerValues: [] as number[],
      config,
    };
  }
  const n = samples.length;
  const meanX = (n - 1) / 2;
  const meanY = sourceValues.reduce((sum, value) => sum + value, 0) / n;
  let covariance = 0, varianceX = 0, varianceY = 0;
  for (let index = 0; index < n; index++) {
    const dx = index - meanX, dy = sourceValues[index] - meanY;
    covariance += dx * dy; varianceX += dx * dx; varianceY += dy * dy;
  }
  const slope = varianceX ? covariance / varianceX : 0;
  const intercept = meanY - slope * meanX;
  const values = samples.map((_, index) => intercept + slope * index);
  // TradingView (measured on AAPL 1h, 2026-12-22): the sample deviation, and the farthest high or
  // low from the line on a side whose "Use ... deviation" is off.
  const deviation = Math.sqrt(
    sourceValues.reduce((sum, value, index) => sum + (value - values[index]) ** 2, 0) / Math.max(1, n - 1),
  );
  const upperOffset = config.regressionUseUpperDeviation
    ? deviation * config.regressionUpperDeviation
    : Math.max(...samples.map((sample, index) => sample.high - values[index]));
  const lowerOffset = config.regressionUseLowerDeviation
    ? deviation * config.regressionLowerDeviation
    : Math.min(...samples.map((sample, index) => sample.low - values[index]));
  const correlation = varianceX && varianceY ? covariance / Math.sqrt(varianceX * varianceY) : 0;
  return {
    slope,
    intercept,
    deviation,
    correlation,
    sourceValues,
    values,
    upperValues: values.map((value) => value + upperOffset),
    lowerValues: values.map((value) => value + lowerOffset),
    config,
  };
}
