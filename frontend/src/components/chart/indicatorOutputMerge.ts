import type { IndicatorBarPart, IndicatorSeries, LinePoint } from "@/types/indicators";
import { closedBars, withFormingBar } from "../../services/formingBar";
import type { BarPoint } from "../../services/indicatorSeriesProjection";
import { usesPinePlotLineRenderer } from "./pinePlotLinePrimitive";

/**
 * One Lightweight Charts series per Pine output.
 *
 * Both Pine engines split a plot.style_linebr output into a series per run of
 * bars with a value (shared `statusLineKey`, so the legend reads one output).
 * Drawn as is, Better RSI's "Oversold color" alone was ~80 chart series: every
 * series write made Lightweight Charts recalculate the time scale and every
 * pane, and every frame hit-tested and painted each of them. The runs of one
 * output are drawn by one series here; `runStarts` tells PinePlotLinePrimitive
 * where the line breaks, so the picture is unchanged (isolated values stay
 * half-bar dashes).
 */
export interface RenderedIndicatorSeries extends IndicatorSeries {
  /** Times of the first bar of every run after the first: the line breaks before them. */
  runStarts?: ReadonlySet<number>;
  /** plotcandle(): the border's and the wick's colour (`color` is the body's). */
  borderColor?: string;
  wickColor?: string;
}

const BAR_PARTS: readonly IndicatorBarPart[] = ["open", "high", "low", "close"];

const joinedBars = new WeakMap<readonly LinePoint[], { parts: readonly (readonly LinePoint[])[]; data: BarPoint[] }>();

/** The bars of the four outputs of one plotcandle() or plotbar(). */
function barPoints([open, high, low, close]: readonly IndicatorSeries[]): BarPoint[] {
  const join = (index: number): BarPoint => ({
    time: close.data[index].time,
    value: close.data[index].value,
    open: open.data[index].value,
    high: high.data[index].value,
    low: low.data[index].value,
    close: close.data[index].value,
    color: close.data[index].color ?? close.color,
    borderColor: open.data[index].color ?? open.color,
    wickColor: high.data[index].color ?? high.color,
  });
  // A live tick changes the forming bar only: keep the joined closed bars.
  const parts = [open, high, low, close].map(({ data }) => closedBars(data));
  const known = joinedBars.get(parts[3]);
  if (known && parts[3].length > 0 && parts.every((part, index) => part === known.parts[index])) {
    return withFormingBar(known.data, join(close.data.length - 1));
  }
  const data = close.data.map((_, index) => join(index));
  joinedBars.set(parts[3], { parts, data });
  return data;
}

/** One series for the four outputs that start at `index`; null when they are not four that belong together. */
function joinedBarSeries(series: readonly IndicatorSeries[], index: number): RenderedIndicatorSeries | null {
  const parts = series.slice(index, index + BAR_PARTS.length);
  const close = parts[3];
  if (!close || parts.some((item, at) =>
    item.part !== BAR_PARTS[at] || item.type !== close.type || item.data.length !== close.data.length)) return null;
  return { ...close, data: barPoints(parts), borderColor: parts[0].color, wickColor: parts[1].color };
}

const renderedByResult = new WeakMap<readonly IndicatorSeries[], readonly RenderedIndicatorSeries[]>();

function mergeableRun(series: IndicatorSeries): boolean {
  return (
    !!series.statusLineKey &&
    usesPinePlotLineRenderer(series) &&
    !series.drawing &&
    !series.extendToVisibleRange &&
    !series.futureExtension
  );
}

/** Everything but the run's own name, points and last-value flag (only the newest run has one). */
function runSignature(series: IndicatorSeries): string {
  const { key: _key, data: _data, lastValueVisible: _lastValueVisible, ...rest } = series;
  return JSON.stringify(rest);
}

/**
 * The series to draw for an indicator result: linebr runs of one output joined
 * into one series, the four prices of plotcandle() and plotbar() into bars,
 * everything else as is and in place. barcolor() has no series of its own: it
 * colours the chart's bars (`barColors.ts`). Returns the same array when nothing
 * is joined, and the same result for the same input array.
 */
export function renderedIndicatorSeries(
  series: readonly IndicatorSeries[],
): readonly RenderedIndicatorSeries[] {
  const cached = renderedByResult.get(series);
  if (cached) return cached;
  const out: RenderedIndicatorSeries[] = [];
  const openRuns = new Map<string, { index: number; data: IndicatorSeries["data"]; runStarts: Set<number> }>();
  let merged = false;
  for (let index = 0; index < series.length; index += 1) {
    const item = series[index];
    if (item.type === "barcolor") {
      merged = true;
      continue;
    }
    if (item.part) {
      merged = true;
      const bars = joinedBarSeries(series, index);
      if (!bars) continue;
      out.push(bars);
      index += BAR_PARTS.length - 1;
      continue;
    }
    if (!mergeableRun(item)) {
      out.push(item);
      continue;
    }
    const groupKey = `${item.statusLineKey}\u0000${runSignature(item)}`;
    const open = openRuns.get(groupKey);
    const lastPoint = open?.data[open.data.length - 1];
    const firstPoint = item.data[0];
    // A run cut away by the loaded history arrives empty: nothing to draw.
    if (open && (!firstPoint || !lastPoint || Number(firstPoint.time) > Number(lastPoint.time))) {
      if (firstPoint) {
        if (lastPoint) open.runStarts.add(Number(firstPoint.time));
        open.data.push(...item.data);
      }
      out[open.index] = {
        ...out[open.index],
        lastValueVisible: item.lastValueVisible,
      };
      merged = true;
      continue;
    }
    const data = [...item.data];
    const runStarts = new Set<number>();
    openRuns.set(groupKey, { index: out.length, data, runStarts });
    out.push({ ...item, key: item.statusLineKey!, data, runStarts });
  }
  const result = merged ? out : series;
  renderedByResult.set(series, result);
  return result;
}
