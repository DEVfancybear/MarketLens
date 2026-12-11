import type { IndicatorSeries } from "@/types/indicators";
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
 * into one series, everything else as is and in place. Returns the same array
 * when nothing is joined, and the same result for the same input array.
 */
export function renderedIndicatorSeries(
  series: readonly IndicatorSeries[],
): readonly RenderedIndicatorSeries[] {
  const cached = renderedByResult.get(series);
  if (cached) return cached;
  const out: RenderedIndicatorSeries[] = [];
  const openRuns = new Map<string, { index: number; data: IndicatorSeries["data"]; runStarts: Set<number> }>();
  let merged = false;
  for (const item of series) {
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
