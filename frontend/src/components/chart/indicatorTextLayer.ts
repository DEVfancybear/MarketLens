import type { Candle, IndicatorOverlayLabel, IndicatorResult, IndicatorTable, LinePoint } from "@/types";
import type { ChartOutput } from "./indicatorDrawingBatch";
import { isAtPaneEdge, placeLabels, type PlacedLabel } from "./pineLabelPrimitive";

/** What stands over the plots of an indicator: its labels, and its tables over them. */
export interface IndicatorTextLayer {
  labels: readonly PlacedLabel[];
  tables: readonly IndicatorTable[];
}

interface Placed {
  candles: readonly Candle[];
  cutoff: number | undefined;
  labels: readonly PlacedLabel[];
  data: LinePoint[];
}

const NO_LABELS: Pick<Placed, "labels" | "data"> = { labels: [], data: [] };
const placedByLabels = new WeakMap<readonly IndicatorOverlayLabel[], Placed>();

/** The label furthest to the right; one on a bar rather than one after the last bar. */
function lastAtPrice(labels: readonly PlacedLabel[]): PlacedLabel | undefined {
  let last: PlacedLabel | undefined;
  for (const item of labels) {
    if (isAtPaneEdge(item.label)) continue;
    const later = last ? Number(item.time) - Number(last.time) : 1;
    if (later > 0 || (later === 0 && item.ahead < last!.ahead)) last = item;
  }
  return last;
}

/** `cutoff`: in Replay, the bar up to which the chart is drawn. */
function placed(
  labels: readonly IndicatorOverlayLabel[],
  candles: readonly Candle[],
  cutoff: number | undefined,
): Pick<Placed, "labels" | "data"> {
  const known = placedByLabels.get(labels);
  if (known?.candles === candles && known.cutoff === cutoff) return known;
  const last = candles[candles.length - 1]?.time ?? 0;
  const shown = cutoff == null || last <= cutoff
    ? labels
    : labels.filter((label) => (label.time ?? last) <= cutoff);
  const onBars = placeLabels(shown, candles);
  const anchor = lastAtPrice(onBars);
  const next = {
    candles, cutoff, labels: onBars,
    // The price scale asks a series for its range and the place of a price only
    // while it has a point in view or to the right of it: one at the last label
    // is there for as long as any label is in view.
    data: anchor ? [{ time: Number(anchor.time), value: anchor.label.price }] : [],
  };
  placedByLabels.set(labels, next);
  return next;
}

/**
 * `outputs` with one more for the labels and tables of `result`. It comes last:
 * they are painted over everything else the indicator draws.
 */
export function withTextLayer(
  outputs: readonly ChartOutput[],
  { labels, tables }: Pick<IndicatorResult, "labels" | "tables">,
  candles: readonly Candle[],
  cutoff: number | undefined,
): readonly ChartOutput[] {
  if (!labels?.length && !tables?.length) return outputs;
  const onBars = labels?.length ? placed(labels, candles, cutoff) : NO_LABELS;
  return [...outputs, {
    key: "text-layer",
    color: "transparent",
    data: onBars.data,
    lastValueVisible: false,
    textLayer: { labels: onBars.labels, tables: tables ?? [] },
  }];
}
