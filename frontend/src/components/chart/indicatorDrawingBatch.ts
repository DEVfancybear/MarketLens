import type { UTCTimestamp } from "lightweight-charts";
import type { Candle, IndicatorSeries, LinePoint } from "@/types";
import { indicatorSeriesDataForCandles } from "../../services/indicatorSeriesProjection";
import type { RenderedIndicatorSeries } from "./indicatorOutputMerge";
import type { IndicatorTextLayer } from "./indicatorTextLayer";
import { pineDrawingShapeFor, type PineDrawingShape } from "./pineDrawingPrimitive";

export interface ChartOutput extends RenderedIndicatorSeries {
  drawingBatch?: readonly PineDrawingShape[];
  /** Labels and tables, painted by primitives; the line itself is invisible. */
  textLayer?: IndicatorTextLayer;
}

function canBatch(s: IndicatorSeries): boolean {
  // Only the runtime's price-pane objects. Keep plots, scales with their own
  // markers, custom fills and non-horizontal bands on the native path.
  if (s.plot || s.band || s.lastValueVisible || s.autoscale === false ||
      s.extendToVisibleRange || s.priceLineVisible || s.paneVisible === false) return false;
  if (s.drawing === "line") return (s.type ?? "line") === "line";
  if (s.drawing !== "box" || s.type !== "baselineFill" || s.lineVisible ||
      s.baseValue == null || !Number.isFinite(s.baseValue)) return false;
  const top = s.data[0]?.value;
  return s.data.every(p => p.value === top && !p.color) &&
    (!s.futureExtension || s.futureExtension.value === top);
}

const cache = new WeakMap<readonly RenderedIndicatorSeries[], {
  candles: readonly Candle[];
  outputs: readonly ChartOutput[];
}>();

/**
 * One native setData per drawing rebuilds the shared time scale many times.
 * Two invisible lines carry exactly the min and max plotted at each real
 * timestamp. Native baseline autoscale sees only the plotted top, not the
 * fill's base. A primitive paints these objects in their original order.
 * Never group across another output, which could paint between them.
 */
export function batchPriceDrawings(
  series: readonly RenderedIndicatorSeries[], candles: readonly Candle[],
): readonly ChartOutput[] {
  if (series.length < 3 || candles.length === 0) return series;
  const cached = cache.get(series);
  if (cached?.candles === candles) return cached.outputs;
  const outputs: ChartOutput[] = [];
  for (let start = 0; start < series.length;) {
    let end = start;
    while (end < series.length && canBatch(series[end])) end++;
    if (end - start < 3) {
      do { outputs.push(series[start++]); } while (start < end);
      continue;
    }
    const shapes: PineDrawingShape[] = [];
    const ranges = new Map<number, { min: number; max: number }>();
    for (let i = start; i < end; i++) {
      const item = series[i];
      const points = indicatorSeriesDataForCandles(item, candles);
      const shape = pineDrawingShapeFor(item, points as { time: UTCTimestamp; value: number }[], true);
      if (shape) shapes.push(shape);
      for (const { time, value } of points) {
        const range = ranges.get(time);
        if (range) {
          range.min = Math.min(range.min, value);
          range.max = Math.max(range.max, value);
        } else ranges.set(time, { min: value, max: value });
      }
    }
    const low: LinePoint[] = [], high: LinePoint[] = [];
    for (const time of [...ranges.keys()].sort((a, b) => a - b)) {
      const range = ranges.get(time)!;
      low.push({ time, value: range.min });
      high.push({ time, value: range.max });
    }
    const base = { color: "transparent", drawing: "line" as const, lastValueVisible: false };
    const key = `drawing-batch-${outputs.length}`;
    outputs.push(
      { ...base, key: key + "-low", data: low, drawingBatch: [] },
      { ...base, key: key + "-high", data: high, drawingBatch: shapes },
    );
    start = end;
  }
  cache.set(series, { candles, outputs });
  return outputs;
}
