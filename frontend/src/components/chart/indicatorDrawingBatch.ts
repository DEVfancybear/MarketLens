import type { UTCTimestamp } from "lightweight-charts";
import type { Candle, IndicatorSeries, LinePoint } from "@/types";
import { indicatorSeriesDataForCandles } from "../../services/indicatorSeriesProjection";
import type { RenderedIndicatorSeries } from "./indicatorOutputMerge";
import type { IndicatorTextLayer } from "./indicatorTextLayer";
import { barIndexAt } from "../../services/barTimes";
import { drawnBars, movedTime } from "./barPlace";
import { pineDrawingShapeFor, type PineDrawingShape } from "./pineDrawingPrimitive";
import { markPrice } from "./pineMarkPrimitive";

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
  if (s.drawing === "line" || s.drawing === "polyline") return (s.type ?? "line") === "line";
  if (s.drawing !== "box" || s.type !== "baselineFill" || s.lineVisible ||
      s.baseValue == null || !Number.isFinite(s.baseValue)) return false;
  const top = s.data[0]?.value;
  return s.data.every(p => p.value === top && !p.color) &&
    (!s.futureExtension || s.futureExtension.value === top);
}

const isPolyline = (s: IndicatorSeries) => s.drawing === "polyline";

/** From so many drawings on a batch is cheaper than a series for each. */
const MIN_BATCH = 3;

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
 *
 * A polyline is always in a batch: its series has a point for its place only,
 * which must not move the price scale. Here that point has a price of its bar.
 */
export function batchPriceDrawings(
  series: readonly RenderedIndicatorSeries[], candles: readonly Candle[],
): readonly ChartOutput[] {
  if (candles.length === 0 || (series.length < MIN_BATCH && !series.some(isPolyline))) return series;
  const cached = cache.get(series);
  if (cached?.candles === candles) return cached.outputs;
  const outputs: ChartOutput[] = [];
  for (let start = 0; start < series.length;) {
    let end = start;
    while (end < series.length && canBatch(series[end])) end++;
    if (end - start < MIN_BATCH && !series.slice(start, end).some(isPolyline)) {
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
      for (const point of points) {
        const { time } = point;
        const value = isPolyline(item) ? candles[barIndexAt(candles, time)].close : point.value;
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

/**
 * A polyline while a Replay step of several bars, computed at once, is drawn bar by
 * bar. Like the end of a line, a point of a later bar waits at the last bar drawn,
 * and one after the script's last bar stands as far after that.
 */
function polylineWhileDrawn(series: RenderedIndicatorSeries, candles: readonly Candle[], drawn: number): RenderedIndicatorSeries {
  const { path, data: [place] } = series;
  if (!path || !place) return series;
  const last = candles.length - 1;
  const shown = drawn - 1;
  // The place is the bar furthest to the right that the polyline reaches.
  const anchor = barIndexAt(candles, place.time);
  const waits = (bar: number) => anchor + bar > shown && anchor + bar <= last;
  if (anchor <= shown || path.bars.every(waits)) return series;
  const bars = path.bars.map((bar) => Math.min(anchor + bar, shown) + Math.max(0, anchor + bar - last) - shown);
  return { ...series, data: [{ ...place, time: candles[shown].time }], path: { ...path, bars } };
}

/** An output that moves with the script's last bar, at the last one drawn. */
function movedSeries(series: RenderedIndicatorSeries, movesWith: number, candles: readonly Candle[], drawn: number): RenderedIndicatorSeries {
  if (candles[drawn - 1].time === movesWith) return series;
  const { data, mark, runStarts, secondEdge } = series;
  const moved = (time: number) => movedTime(candles, time, movesWith, drawn) ?? [];
  const points = (from: readonly LinePoint[]) => from.flatMap((point) => {
    const time = movedTime(candles, point.time, movesWith, drawn);
    if (time == null) return [];
    const bar = candles[Math.min(barIndexAt(candles, time), drawn - 1)];
    return [{ ...point, time, value: mark ? markPrice(mark, point, bar) : point.value }];
  });
  return {
    ...series,
    data: points(data),
    ...(mark?.ahead ? { mark: { ...mark, ahead: points(mark.ahead) } } : {}),
    ...(runStarts ? { runStarts: new Set([...runStarts].flatMap(moved)) } : {}),
    ...(secondEdge ? { secondEdge: secondEdge.flatMap(moved) } : {}),
  };
}

/** `series` while a Replay is drawn up to `cutoff`. */
export function seriesThroughCutoff(
  series: readonly RenderedIndicatorSeries[], candles: readonly Candle[], cutoff: number,
): readonly RenderedIndicatorSeries[] {
  const drawn = drawnBars(candles, cutoff);
  if (drawn === 0) return series;
  const placed = series.map((item) => {
    if (item.movesWith != null) return movedSeries(item, item.movesWith, candles, drawn);
    return isPolyline(item) ? polylineWhileDrawn(item, candles, drawn) : item;
  });
  return placed.some((item, index) => item !== series[index]) ? placed : series;
}
