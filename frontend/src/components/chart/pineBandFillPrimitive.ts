import type {
  AutoscaleInfo,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  Logical,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";
import type { PixelRatios } from "./pineIcons";
import { plainDataEqual } from "./plainDataEqual";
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

/** What an area is painted with. */
export interface PineBandPaint {
  color: string;
  gradient?: PineBandGradient;
}

/**
 * One bar on screen (media pixels): x, its place on the two edges and the paint of
 * the area that ends on it. Only a fill with fillgaps = true has bars on one edge.
 */
export interface PineBandFillItem extends PineBandPaint {
  x: number;
  top: number | null;
  bottom: number | null;
}

/** The areas of one paint, polygons in device px. */
export interface PineBandFillShape extends PineBandPaint {
  polygons: (readonly [number, number])[][];
}

/** The runtime's na fill colour: the segment ending on that bar is not painted. */
const TRANSPARENT_FILL = "rgba(0, 0, 0, 0)";

function samePaint(a: PineBandPaint, b: PineBandPaint): boolean {
  return a.color === b.color && a.gradient?.color === b.gradient?.color &&
    a.gradient?.from === b.gradient?.from && a.gradient?.to === b.gradient?.to;
}

function isPainted({ color, gradient }: PineBandPaint): boolean {
  return color !== TRANSPARENT_FILL || (gradient !== undefined && gradient.color !== TRANSPARENT_FILL);
}

interface BandArea {
  paint: PineBandPaint;
  top: [number, number][];
  bottom: [number, number][];
}

/**
 * tradingview.com's fill(plot1, plot2), measured 2026-12-22 on its own painter:
 * - straight edges from bar centre to bar centre, the area from bar i-1 to bar i
 *   in the paint of bar i; neighbours of one paint are one polygon without seams;
 * - each edge joins the bars that are on it (fillgaps = true leaves bars out);
 * - an area with a single bar on an edge is a column half a bar wide around it.
 *   That is what is left after the last bar when the next one has another paint;
 * - a gradient runs down the pane between the bar's two prices, whatever its
 *   edges are;
 * - areas of one paint are filled together, in the order in which a paint is
 *   first used. The nonzero rule fills both lobes of crossing edges.
 *
 * `end` is the paint of the bar after the last one, where the band stops.
 */
export function pineBandFillShapes(
  items: readonly PineBandFillItem[],
  barSpacing: number,
  end?: PineBandPaint,
  { horizontalPixelRatio, verticalPixelRatio }: PixelRatios = { horizontalPixelRatio: 1, verticalPixelRatio: 1 },
): PineBandFillShape[] {
  const areas: BandArea[] = [];
  const add = (area: BandArea, { x, top, bottom }: PineBandFillItem) => {
    if (top !== null) area.top.push([x, top]);
    if (bottom !== null) area.bottom.push([x, bottom]);
  };
  items.forEach((item, index) => {
    const paint = items[index + 1] ?? end;
    const open = areas[areas.length - 1];
    if (open && (!paint || !samePaint(open.paint, paint))) add(open, item);
    if (!paint) return;
    if (!open || !samePaint(open.paint, paint)) areas.push({ paint, top: [], bottom: [] });
    add(areas[areas.length - 1], item);
  });
  /** Bar centres are on whole device px, prices are not. */
  const at = (x: number, y: number) => [Math.round(x * horizontalPixelRatio), y * verticalPixelRatio] as const;
  const shapes: PineBandFillShape[] = [];
  for (const { paint, top, bottom } of areas) {
    if (!isPainted(paint)) continue;
    let shape = shapes.find((known) => samePaint(known, paint));
    if (!shape) {
      shape = { color: paint.color, ...(paint.gradient ? { gradient: paint.gradient } : {}), polygons: [] };
      shapes.push(shape);
    }
    if (top.length === 0 || bottom.length === 0) continue;
    if (top.length === 1 || bottom.length === 1) {
      const [[x1, y1], [x2, y2], half] = [top[0], bottom[0], barSpacing / 4];
      shape.polygons.push([at(x1, y1), at(x1 + half, y1), at(x2 + half, y2), at(x2 - half, y2), at(x1 - half, y1)]);
    } else shape.polygons.push([...top, ...bottom.reverse()].map(([x, y]) => at(x, y)));
  }
  return shapes.filter(({ polygons }) => polygons.length > 0);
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

function verticalGradient(
  context: CanvasRenderingContext2D, color: string, { from, to, color: end }: PineBandGradient, ratio: number,
) {
  const gradient = context.createLinearGradient(0, from * ratio, 0, to * ratio);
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

/** `IndicatorSeries.bandEndColor` and `bandEnd`. */
export interface PineBandFillEnd {
  color: string;
  gradient?: PineBandFillPoint["gradient"];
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
  private end: PineBandFillEnd | null = null;
  private secondEdge: ReadonlySet<number> | null = null;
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
  update(
    points: readonly PineBandFillPoint[],
    color: string,
    end: PineBandFillEnd | null = null,
    secondEdge?: readonly number[],
  ): void {
    const restyled = color !== this.color || !plainDataEqual(end, this.end) ||
      (points.length === 0) !== (this.points.length === 0);
    this.points = points;
    this.color = color;
    this.end = end;
    this.secondEdge = secondEdge?.length ? new Set(secondEdge) : null;
    if (restyled) this.host?.requestUpdate();
  }

  /** The bar from `index` on that ends a stretch with bars on both edges. */
  private withBothEdges(index: number, step: -1 | 1): number {
    let at = index;
    for (let first = false, second = false; ; at += step) {
      const point = this.points[at];
      const onSecond = this.secondEdge?.has(Number(point.time)) ?? false;
      first ||= !onSecond;
      second ||= onSecond || point.base != null;
      if ((first && second) || !this.points[at + step]) return at;
    }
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
    // One bar beyond each side of the pane, so that segments leaving it keep their slope.
    const first = this.withBothEdges(Math.max(0, lowerBound(points, Number(range.from)) - 1), -1);
    const last = this.withBothEdges(Math.min(points.length - 1, lowerBound(points, Number(range.to) + 1)), 1);
    if (first > last) return;
    const gradientOf = (gradient: PineBandFillPoint["gradient"]): Pick<PineBandPaint, "gradient"> => {
      const from = gradient && priceY(gradient.value);
      const to = gradient?.base == null ? null : priceY(gradient.base);
      return from != null && to != null ? { gradient: { from, to, color: gradient!.color ?? TRANSPARENT_FILL } } : {};
    };
    target.useBitmapCoordinateSpace(({ context, horizontalPixelRatio, verticalPixelRatio }) => {
      const items: PineBandFillItem[] = [];
      for (let index = first; index <= last; index += 1) {
        const point = points[index];
        const x = timeX(point.time);
        const y = priceY(point.value);
        if (x == null || y == null) continue;
        const second = this.secondEdge?.has(Number(point.time));
        items.push({
          x, top: second ? null : y, bottom: second ? y : point.base == null ? null : priceY(point.base),
          color: point.color ?? this.color, ...gradientOf(point.gradient),
        });
      }
      const end = last === points.length - 1 && this.end
        ? { color: this.end.color, ...gradientOf(this.end.gradient) }
        : undefined;
      const shapes = pineBandFillShapes(items, barSpacing, end, { horizontalPixelRatio, verticalPixelRatio });
      if (shapes.length === 0) return;
      context.save();
      for (const shape of shapes) {
        context.beginPath();
        for (const polygon of shape.polygons) {
          polygon.forEach(([x, y], index) => (index === 0 ? context.moveTo(x, y) : context.lineTo(x, y)));
          context.closePath();
        }
        context.fillStyle = shape.gradient ? verticalGradient(context, shape.color, shape.gradient, verticalPixelRatio) : shape.color;
        context.fill("nonzero");
      }
      context.restore();
    });
  }
}
