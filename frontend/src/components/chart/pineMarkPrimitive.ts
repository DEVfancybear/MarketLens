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
import type { IndicatorPlotMark, IndicatorSeries, LinePoint } from "@/types/indicators";
import { barPlace, drawnBars, type BarPlace } from "./barPlace";
import { plainDataEqual } from "./plainDataEqual";
import { layoutPineMark, paintPineArrows, paintPineMarks, type MarkLayout, type MarkPlace } from "./pineMarkShapes";
import { pineProjection, repaintPane } from "./pineProjection";
import { measurePineText } from "./pineText";

type RenderTarget = Parameters<IPrimitivePaneRenderer["draw"]>[0];
type Host = SeriesAttachedParameter<Time>;

/** One mark: the point of its bar in the host series. */
export interface PineMarkPoint {
  time: Time;
  value: number;
  color?: string;
  base?: number;
}

interface MarkAhead extends BarPlace {
  point: PineMarkPoint;
}

/** Look of an output of plotshape(), plotchar() or plotarrow(), and its marks on bars to come. */
export interface PineMarkStyle {
  mark: Omit<IndicatorPlotMark, "ahead">;
  color: string;
  ahead: readonly MarkAhead[];
}

const NO_MARKS: readonly MarkAhead[] = [];

export function usesPineMarkRenderer(series: Pick<IndicatorSeries, "type" | "mark">): boolean {
  return series.type === "marks" && series.mark !== undefined;
}

/** The price of a mark that moved to `bar`, or that stands after it, the last one drawn. */
export function markPrice({ kind, location }: Omit<IndicatorPlotMark, "ahead">, { value, base = 0 }: LinePoint, bar: Candle): number {
  if (location === "abovebar" || (kind === "arrow" && base < 0)) return bar.high;
  return location === "belowbar" || kind === "arrow" ? bar.low : value;
}

/**
 * `cutoff`: in Replay, the bar up to which the chart is drawn. The script may have
 * run on bars after it: a mark is there once its own bar is, `offset` bars before it.
 */
export function pineMarkStyleFor(
  { color, mark, data }: Pick<IndicatorSeries, "color" | "mark" | "data">,
  candles: readonly Candle[],
  cutoff: number | undefined,
): PineMarkStyle {
  const { ahead, ...look } = mark!;
  if (!ahead && !look.offset) return { mark: look, color, ahead: NO_MARKS };
  const drawn = drawnBars(candles, cutoff);
  if (drawn === 0) return { mark: look, color, ahead: NO_MARKS };
  const bar = candles[drawn - 1];
  const waiting = drawn < candles.length;
  let first = data.length;
  while (waiting && first > 0 && data[first - 1].time > bar.time) first -= 1;
  const placed: MarkAhead[] = [];
  for (const point of [...data.slice(first), ...(ahead ?? [])]) {
    const place = barPlace(candles, point.time, drawn);
    if (!place || (waiting && place.ahead > (look.offset ?? 0))) continue;
    const value = waiting && place.ahead > 0 ? markPrice(look, point, bar) : point.value;
    placed.push({ point: { ...point, value } as LinePoint & { time: Time }, ...place });
  }
  return { mark: look, color, ahead: placed };
}

/** The first of `points`, which are sorted by time, from the bar `index` on. */
function firstFrom(points: readonly PineMarkPoint[], index: number, indexOf: (time: Time) => number | null): number {
  let low = 0;
  let high = points.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((indexOf(points[middle].time) ?? -1) < index) low = middle + 1;
    else high = middle;
  }
  return low;
}

/**
 * Paints the marks of one output on their bars. The host line series is invisible
 * and carries them, so the price scale knows their prices.
 */
export class PineMarkPrimitive implements ISeriesPrimitive<Time> {
  private host: Host | null = null;
  private points: readonly PineMarkPoint[] = [];
  private style: PineMarkStyle | null = null;
  private scale: Host["series"] | null = null;
  private bars: Host["series"] | null = null;
  private layout: MarkLayout | null = null;
  private layoutKey = "";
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

  /**
   * `points` are the host series' own data: the series write that carries them
   * repaints the pane, so only another look asks for a repaint.
   *
   * `scale` is a series on the same price scale. It gives the place of a price, the
   * host does where that one has no values. `bars` are the chart's bars if they are on another
   * scale: marks over and under bars bring their prices to this one.
   */
  update(
    points: readonly PineMarkPoint[],
    style: PineMarkStyle | null,
    scale: Host["series"] | null = null,
    bars: Host["series"] | null = null,
  ): void {
    this.points = points;
    this.bars = bars;
    if (scale === this.scale && plainDataEqual(style, this.style)) return;
    this.style = style;
    this.scale = scale;
    this.layoutKey = "";
    if (this.host) repaintPane(this.host);
  }

  autoscaleInfo(start: Logical, end: Logical): AutoscaleInfo | null {
    const { host, style, points } = this;
    if (!host || !style || points.length === 0) return null;
    const timeScale = host.chart.timeScale();
    const priceRange = style.mark.location === "absolute" ? null : this.barRange(start, end);
    const indexOf = (time: Time) => timeScale.timeToIndex(time, false);
    const first = points[firstFrom(points, start, indexOf)];
    const inView = (first && indexOf(first.time)! <= end) || style.ahead.some(({ time, ahead }) => {
      const bar = indexOf(time)! + ahead;
      return bar >= start && bar <= end;
    });
    const margins = inView && style.mark.kind !== "arrow"
      ? this.layoutAt(host, style, timeScale.options().barSpacing).margins
      : undefined;
    return priceRange || margins ? { priceRange, margins } : null;
  }

  /** Prices of the chart's bars in view, if they are on another scale. */
  private barRange(start: number, end: number): { minValue: number; maxValue: number } | null {
    let minValue = Infinity;
    let maxValue = -Infinity;
    if (!this.bars) return null;
    for (let index = Math.max(0, start); index <= end; index += 1) {
      const bar = this.bars.dataByIndex(index);
      if (!bar || !("high" in bar)) continue;
      minValue = Math.min(minValue, bar.low);
      maxValue = Math.max(maxValue, bar.high);
    }
    return minValue <= maxValue ? { minValue, maxValue } : null;
  }

  /** The marks are laid out once until the bars change their width. */
  private layoutAt(host: Host, style: PineMarkStyle, barSpacing: number): MarkLayout {
    const inverted = host.series.priceScale().options().invertScale;
    const key = `${barSpacing}:${inverted}`;
    if (!this.layout || key !== this.layoutKey) {
      this.layoutKey = key;
      this.layout = layoutPineMark(style.mark, { barSpacing, inverted }, measurePineText);
    }
    return this.layout;
  }

  private draw(target: RenderTarget): void {
    const { host, style, points } = this;
    if (!host || !style) return;
    const { timeScale, timeX, priceY: hostY } = pineProjection(host);
    const range = timeScale.getVisibleLogicalRange();
    if (!range) return;
    const { barSpacing } = timeScale.options();
    const scaleY = this.scale && pineProjection({ ...host, series: this.scale }).priceY;
    const priceY = (price: number) => scaleY?.(price) ?? hostY(price);
    const { mark } = style;
    target.useBitmapCoordinateSpace(({ context, mediaSize, horizontalPixelRatio, verticalPixelRatio }) => {
      const edge = this.edgeY(host, mark, mediaSize.height);
      const places: (MarkPlace & { value: number })[] = [];
      const add = (point: PineMarkPoint, x: number) => {
        const y = edge ?? priceY(point.value);
        if (y == null) return;
        const color = point.color ?? style.color;
        const value = point.base ?? 0;
        places.push({ x, y, color, value, textColor: mark.textColors?.[value] ?? color });
      };
      const indexOf = (time: Time) => timeScale.timeToIndex(time, false);
      // As on TradingView a mark is drawn while a part of its bar is in view.
      const first = Math.floor(range.from);
      const last = Math.ceil(range.to);
      for (let at = firstFrom(points, first, indexOf); at < points.length; at += 1) {
        const { time } = points[at];
        const x = timeX(time);
        if (x == null) continue;
        if (indexOf(time)! > last) break;
        add(points[at], x);
      }
      for (const { point, time, ahead } of style.ahead) {
        const bar = timeX(time);
        const index = indexOf(time);
        if (bar == null || index == null || index + ahead < first || index + ahead > last) continue;
        add(point, bar + ahead * barSpacing);
      }
      if (places.length === 0) return;
      const ratios = { horizontalPixelRatio, verticalPixelRatio };
      context.save();
      if (mark.kind === "arrow") paintPineArrows(context, places, mark, barSpacing, ratios);
      else paintPineMarks(context, this.layoutAt(host, style, barSpacing), places, barSpacing, ratios, measurePineText);
      context.restore();
    });
  }

  /** location.top and location.bottom: where the scale's margins begin. */
  private edgeY(host: Host, { location }: PineMarkStyle["mark"], height: number): number | null {
    if (location !== "top" && location !== "bottom") return null;
    const { invertScale, scaleMargins } = host.series.priceScale().options();
    return (location === "top") === invertScale ? height * (1 - scaleMargins.bottom) : height * scaleMargins.top;
  }
}
