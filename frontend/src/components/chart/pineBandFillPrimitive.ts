import type {
  AutoscaleInfo,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  Logical,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";
import { pineProjection } from "./pineProjection";

type RenderTarget = Parameters<IPrimitivePaneRenderer["draw"]>[0];

/** One bar of a fill(plot1, plot2) band: both edges and its fill colour. */
export interface PineBandFillPoint {
  time: Time;
  value: number;
  base?: number;
  color?: string;
  /** `LinePoint.gradient`. */
  gradient?: { value: number; base?: number; color?: string };
}

/** From the band's colour at `from` to `color` at `to`, and on in both beyond them (media pixels). */
export interface PineBandGradient {
  from: number;
  to: number;
  color: string;
}

/** One bar on screen (media pixels): x, the two edges and the bar's colour. */
export interface PineBandFillItem {
  x: number;
  top: number;
  bottom: number;
  color: string;
  gradient?: PineBandGradient;
}

/** A filled polygon in media pixels. */
export interface PineBandFillShape {
  color: string;
  gradient?: PineBandGradient;
  points: readonly (readonly [number, number])[];
}

/** The runtime's na fill colour: the segment ending on that bar is not painted. */
const TRANSPARENT_FILL = "rgba(0, 0, 0, 0)";

type BandPaint = Pick<PineBandFillItem, "color" | "gradient">;

function samePaint(a: BandPaint, b: BandPaint): boolean {
  return a.color === b.color && a.gradient?.color === b.gradient?.color &&
    a.gradient?.from === b.gradient?.from && a.gradient?.to === b.gradient?.to;
}

function isPainted({ color, gradient }: BandPaint): boolean {
  return color !== TRANSPARENT_FILL || (gradient !== undefined && gradient.color !== TRANSPARENT_FILL);
}

/**
 * tradingview.com's fill(plot1, plot2), measured 2026-12-11 with one colour
 * per bar: straight edges from bar centre to bar centre, the segment from bar
 * i-1 to bar i in the colour of bar i (same-coloured segments are one polygon,
 * so no seams), and - when the next bar has an na edge - a stub a quarter bar
 * wide right of the last bar between its own edges, in the na bar's colour.
 * A gradient (measured 2026-12-22) runs down the pane between the bar's two
 * prices, whatever its edges are.
 * Crossing edges make a self-intersecting polygon; the nonzero rule fills
 * both lobes like TradingView.
 */
export function pineBandFillShapes(
  items: readonly PineBandFillItem[],
  barSpacing: number,
  endColor?: string,
): PineBandFillShape[] {
  const shapes: PineBandFillShape[] = [];
  let start = 0;
  while (start < items.length - 1) {
    const paint = items[start + 1];
    let end = start + 1;
    while (end + 1 < items.length && samePaint(items[end + 1], paint)) end += 1;
    if (isPainted(paint)) {
      const points: [number, number][] = [];
      for (let index = start; index <= end; index += 1) points.push([items[index].x, items[index].top]);
      for (let index = end; index >= start; index -= 1) points.push([items[index].x, items[index].bottom]);
      shapes.push({ color: paint.color, ...(paint.gradient ? { gradient: paint.gradient } : {}), points });
    }
    start = end;
  }
  const last = items[items.length - 1];
  if (last && endColor && endColor !== TRANSPARENT_FILL) {
    const right = last.x + barSpacing / 4;
    shapes.push({
      color: endColor,
      points: [[last.x, last.top], [right, last.top], [right, last.bottom], [last.x, last.bottom]],
    });
  }
  return shapes;
}

/**
 * Price range of both band edges over the bars from `start` to `end` (time
 * scale indexes), so plot2 stays in the pane autoscale like plot1 (the host
 * series' own value). `indexOf` maps a point's time to its index; points are
 * sorted by time, so the visible ones are found by binary search.
 */
export function pineBandFillPriceRange(
  points: readonly PineBandFillPoint[],
  indexOf: (time: Time) => number | null,
  start: number,
  end: number,
): { minValue: number; maxValue: number } | null {
  let low = 0;
  let high = points.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    const index = indexOf(points[middle].time);
    if (index != null && index < start) low = middle + 1;
    else high = middle;
  }
  let minValue = Infinity;
  let maxValue = -Infinity;
  for (let position = low; position < points.length; position += 1) {
    const point = points[position];
    const index = indexOf(point.time);
    if (index == null) continue;
    if (index > end) break;
    for (const value of [point.value, point.base]) {
      if (value == null || !Number.isFinite(value)) continue;
      minValue = Math.min(minValue, value);
      maxValue = Math.max(maxValue, value);
    }
  }
  return minValue <= maxValue ? { minValue, maxValue } : null;
}

/** fill(plot1, plot2) bands use this renderer; hline fills and boxes keep the baseline series. */
export function usesPineBandFillRenderer(series: { type?: string; band?: boolean }): boolean {
  return series.type === "baselineFill" && series.band === true;
}

function verticalGradient(context: CanvasRenderingContext2D, color: string, { from, to, color: end }: PineBandGradient) {
  const gradient = context.createLinearGradient(0, from, 0, to);
  gradient.addColorStop(0, color);
  gradient.addColorStop(1, end);
  return gradient;
}

/** First index whose time is >= `time` (points are sorted by time). */
function lowerBound(points: readonly PineBandFillPoint[], time: number): number {
  let low = 0;
  let high = points.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (Number(points[middle].time) < time) low = middle + 1;
    else high = middle;
  }
  return low;
}

/**
 * Paints one run of a Pine fill(plot1, plot2) band. The host line series is
 * invisible and carries the points; `autoscaleInfo` adds both edges to the
 * pane autoscale, so the band stays in view when a plot is hidden.
 */
export class PineBandFillPrimitive implements ISeriesPrimitive<Time> {
  private host: SeriesAttachedParameter<Time> | null = null;
  private points: readonly PineBandFillPoint[] = [];
  private color = "";
  private endColor: string | undefined;
  private readonly views: readonly IPrimitivePaneView[] = [{ renderer: () => this.renderer }];
  private readonly renderer: IPrimitivePaneRenderer = {
    draw: (target) => this.draw(target),
  };

  attached(param: SeriesAttachedParameter<Time>): void {
    this.host = param;
  }

  detached(): void {
    this.host = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  autoscaleInfo(startTimePoint: Logical, endTimePoint: Logical): AutoscaleInfo | null {
    const host = this.host;
    if (!host || this.points.length === 0) return null;
    const timeScale = host.chart.timeScale();
    const priceRange = pineBandFillPriceRange(
      this.points,
      (time) => timeScale.timeToIndex(time, false),
      startTimePoint,
      endTimePoint,
    );
    return priceRange ? { priceRange } : null;
  }

  /**
   * `points` are the host series' own data: the series write that carries them
   * repaints the pane, so new points alone request no (full) update.
   */
  update(points: readonly PineBandFillPoint[], color: string, endColor: string | undefined): void {
    const restyled = color !== this.color || endColor !== this.endColor ||
      (points.length === 0) !== (this.points.length === 0);
    this.points = points;
    this.color = color;
    this.endColor = endColor;
    if (restyled) this.host?.requestUpdate();
  }

  private draw(target: RenderTarget): void {
    const host = this.host;
    const points = this.points;
    if (!host || points.length === 0) return;
    const { timeScale, timeX, priceY } = pineProjection(host);
    const range = timeScale.getVisibleRange();
    const origin = timeScale.logicalToCoordinate(0 as Logical);
    const nextBar = timeScale.logicalToCoordinate(1 as Logical);
    if (!range || origin == null || nextBar == null) return;
    const barSpacing = nextBar - origin;
    // One bar beyond each edge so segments leaving the pane keep their slope.
    const first = Math.max(0, lowerBound(points, Number(range.from)) - 1);
    const last = Math.min(points.length - 1, lowerBound(points, Number(range.to) + 1));
    if (first > last) return;
    target.useBitmapCoordinateSpace(({ context, horizontalPixelRatio, verticalPixelRatio }) => {
      const items: PineBandFillItem[] = [];
      for (let index = first; index <= last; index += 1) {
        const point = points[index];
        const x = timeX(point.time);
        const top = priceY(point.value);
        const bottom = point.base == null ? null : priceY(point.base);
        if (x == null || top == null || bottom == null) continue;
        // Bar centres on whole device pixels, like the plot renderer.
        const item: PineBandFillItem = {
          x: Math.round(x * horizontalPixelRatio) / horizontalPixelRatio, top, bottom, color: point.color ?? this.color,
        };
        const from = point.gradient && priceY(point.gradient.value);
        const to = point.gradient?.base == null ? null : priceY(point.gradient.base);
        if (from != null && to != null) item.gradient = { from, to, color: point.gradient?.color ?? TRANSPARENT_FILL };
        items.push(item);
      }
      const endColor = last === points.length - 1 ? this.endColor : undefined;
      const shapes = pineBandFillShapes(items, barSpacing, endColor);
      if (shapes.length === 0) return;
      context.save();
      context.scale(horizontalPixelRatio, verticalPixelRatio);
      for (const shape of shapes) {
        context.beginPath();
        shape.points.forEach(([x, y], index) => (index === 0 ? context.moveTo(x, y) : context.lineTo(x, y)));
        context.closePath();
        context.fillStyle = shape.gradient ? verticalGradient(context, shape.color, shape.gradient) : shape.color;
        context.fill("nonzero");
      }
      context.restore();
    });
  }
}
