import type {
  AutoscaleInfo,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  Logical,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";
import type { Candle } from "@/types/market";
import type { IndicatorOverlayLabel } from "@/types/indicators";
import { plainDataEqual } from "./plainDataEqual";
import { pineProjection, repaintPane } from "./pineProjection";
import { layoutPineLabel, paintPineLabel, pineLabelBounds, type LabelLayout } from "./pineLabelShapes";
import type { PineTooltip } from "./pineTooltip";
import { measurePineText } from "./pineText";

type RenderTarget = Parameters<IPrimitivePaneRenderer["draw"]>[0];
type Host = SeriesAttachedParameter<Time>;

/** A label and its bar. `ahead` counts the bars from there to a point after the last one. */
export interface PlacedLabel {
  label: IndicatorOverlayLabel;
  time: Time;
  ahead: number;
}

/** Bars from `last` to `time`, in steps of the chart's bars. */
function barsAhead(candles: readonly Candle[], time: number): number {
  const last = candles[candles.length - 1].time;
  let step = Infinity;
  // A weekend is longer than a bar: the shortest of the last steps is one.
  for (let index = Math.max(1, candles.length - 10); index < candles.length; index += 1) {
    step = Math.min(step, candles[index].time - candles[index - 1].time);
  }
  return Number.isFinite(step) && step > 0 ? Math.round((time - last) / step) : 0;
}

/**
 * The labels on their bars, in the order of the script. A time between two bars
 * belongs to the bar before it, a label without a time to the last bar.
 */
export function placeLabels(labels: readonly IndicatorOverlayLabel[], candles: readonly Candle[]): PlacedLabel[] {
  if (candles.length === 0) return [];
  const last = candles[candles.length - 1].time;
  const placed: PlacedLabel[] = [];
  for (const label of labels) {
    const { time = last } = label;
    if (time < candles[0].time) continue;
    let bar = candles.length - 1;
    if (time < last) {
      let low = 0;
      while (low < bar) {
        const middle = (low + bar + 1) >> 1;
        if (candles[middle].time <= time) low = middle;
        else bar = middle - 1;
      }
    }
    placed.push({ label, time: candles[bar].time as Time, ahead: time > last ? barsAhead(candles, time) : 0 });
  }
  return placed;
}

/** The mark stands at an edge of the pane, not at a price. */
export function isAtPaneEdge({ yloc }: IndicatorOverlayLabel): boolean {
  return yloc === "top" || yloc === "bottom";
}

/**
 * The labels of a Pine script and the marks of plotshape(), over its plots.
 * `scale` is a plot on the same price scale. It gives the place of a price; the
 * host does where the plot has no values.
 */
export class PineLabelPrimitive implements ISeriesPrimitive<Time> {
  private host: Host | null = null;
  private labels: readonly PlacedLabel[] = [];
  private scale: Host["series"] | null = null;
  private layouts = new Map<IndicatorOverlayLabel, LabelLayout>();
  private layoutKey = "";
  private drawnTooltips: PineTooltip[] = [];
  hasTooltips = false;
  private readonly renderer: IPrimitivePaneRenderer = { draw: (target) => this.draw(target) };
  private readonly views: readonly IPrimitivePaneView[] = [{ renderer: () => this.renderer }];

  attached(param: Host): void {
    this.host = param;
  }

  detached(): void {
    this.host = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  update(labels: readonly PlacedLabel[], scale: Host["series"] | null): void {
    if (scale === this.scale && plainDataEqual(labels, this.labels)) return;
    this.labels = labels;
    this.scale = scale;
    this.layouts.clear();
    this.hasTooltips = labels.some(({ label }) => label.tooltip);
    if (this.host) repaintPane(this.host);
  }

  drawn(): readonly PlacedLabel[] {
    return this.labels;
  }

  /** The tooltip of the topmost label at a point of the pane. */
  tooltipAt(x: number, y: number): PineTooltip | null {
    for (let index = this.drawnTooltips.length - 1; index >= 0; index -= 1) {
      const area = this.drawnTooltips[index];
      if (x >= area.x && x <= area.x + area.width && y >= area.y && y <= area.y + area.height) return area;
    }
    return null;
  }

  /** The labels in view stay in the pane with a part of their height. */
  autoscaleInfo(start: Logical, end: Logical): AutoscaleInfo | null {
    const host = this.host;
    if (!host || this.labels.length === 0) return null;
    const timeScale = host.chart.timeScale();
    const layoutOf = this.layoutsAt(host, timeScale.options().barSpacing);
    let minValue = Infinity;
    let maxValue = -Infinity;
    const margins = { above: 0, below: 0 };
    for (const { label, time, ahead } of this.labels) {
      if (isAtPaneEdge(label)) continue;
      const bar = timeScale.timeToIndex(time, false);
      if (bar == null || bar + ahead < start || bar + ahead > end) continue;
      const { above, below } = layoutOf(label).margins;
      margins.above = Math.max(margins.above, above);
      margins.below = Math.max(margins.below, below);
      minValue = Math.min(minValue, label.price);
      maxValue = Math.max(maxValue, label.price);
    }
    return minValue <= maxValue ? { priceRange: { minValue, maxValue }, margins } : null;
  }

  /** Lays out each label once until the bars change their width. */
  private layoutsAt(host: Host, barSpacing: number): (label: IndicatorOverlayLabel) => LabelLayout {
    const inverted = host.series.priceScale().options().invertScale;
    const key = `${barSpacing}:${inverted}`;
    if (key !== this.layoutKey) {
      this.layoutKey = key;
      this.layouts.clear();
    }
    return (label) => {
      let layout = this.layouts.get(label);
      if (!layout) {
        layout = layoutPineLabel(label, { barSpacing, inverted }, measurePineText);
        this.layouts.set(label, layout);
      }
      return layout;
    };
  }

  private draw(target: RenderTarget): void {
    const host = this.host;
    this.drawnTooltips = [];
    if (!host || this.labels.length === 0) return;
    const { timeScale, timeX, priceY: hostY } = pineProjection(host);
    const plotY = this.scale && pineProjection({ ...host, series: this.scale }).priceY;
    const priceY = (price: number) => plotY?.(price) ?? hostY(price);
    const { barSpacing } = timeScale.options();
    const layoutOf = this.layoutsAt(host, barSpacing);
    target.useBitmapCoordinateSpace(({ context, mediaSize, horizontalPixelRatio, verticalPixelRatio }) => {
      const ratios = { horizontalPixelRatio, verticalPixelRatio };
      context.save();
      for (const { label, time, ahead } of this.labels) {
        const bar = timeX(time);
        if (bar == null) continue;
        const x = bar + ahead * barSpacing;
        // TradingView draws a label while its bar is in view.
        if (x < -barSpacing / 2 || x > mediaSize.width + barSpacing / 2) continue;
        const y = label.yloc === "top" ? 0 : label.yloc === "bottom" ? mediaSize.height : priceY(label.price);
        if (y == null) continue;
        const layout = layoutOf(label);
        paintPineLabel(context, layout, x, y, barSpacing, ratios);
        const bounds = label.tooltip ? pineLabelBounds(layout, x, y) : null;
        if (bounds) this.drawnTooltips.push({ text: label.tooltip!, ...bounds });
      }
      context.restore();
    });
  }
}
