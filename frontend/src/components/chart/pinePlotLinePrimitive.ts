import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  Logical,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";
import type { IndicatorPlotStyle } from "@/types/indicators";
import { closedBars } from "../../services/formingBar";
import { plainDataEqual } from "./plainDataEqual";

type RenderTarget = Parameters<IPrimitivePaneRenderer["draw"]>[0];

/** One plot value on screen (media pixels); `null` is a hole (no coordinate). */
export interface PinePlotLineItem {
  x: number;
  y: number;
  color: string;
}

/** Receives the strokes of one plot line; the canvas in the chart, a recorder in tests. */
export interface PinePlotLineSink {
  beginStroke(color: string, dashOffset: number): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  endStroke(): void;
}

export interface PinePlotLinePoint {
  time: Time;
  value: number;
  color?: string;
  /** First value of a plot.style_linebr run joined into this series: the line breaks before it. */
  runStart?: boolean;
}

export interface PinePlotLineStyle {
  color: string;
  lineWidth: number;
  lineStyle: number;
  /** Plot type painted for the points; "none" paints only the price line (columns). */
  plotStyle?: IndicatorPlotStyle | "none";
  /** Style tab "Price line": dotted 1px line at the last value across the pane. */
  priceLine?: boolean;
}

/** tradingview.com price line of a plot (measured 2026-12-11): 1px, 1 on / 3 off. */
export const PINE_PLOT_PRICE_LINE_DASH = [1, 3] as const;

/** A pixel rectangle relative to the marker's centre pixel. */
export interface PinePlotMarkerRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * tradingview.com plot markers at line width w, read pixel by pixel from the
 * oscillator pane canvas (dpr 1, bar spacing 6, widths 1-4, 2026-12-11):
 * - circles: a filled disc 2w + 1 across (3 / 5 / 7 / 9 px);
 * - cross: arms 3w long and w thick (3x3, 6x6, 9x9, 12x12), an even width
 *   leaning left / up of the centre pixel like a w-wide line;
 * - step-line diamond: 9 / 14 / 17 / 20 px across and tall, rows widening by
 *   2 px from a w-wide top (3 at 1px) to a flat middle.
 */
export function pinePlotCircleRadius(lineWidth: number): number {
  return Math.max(1, lineWidth) + 0.5;
}

export function pinePlotCrossRects(lineWidth: number): PinePlotMarkerRect[] {
  const w = Math.max(1, Math.round(lineWidth));
  const length = 3 * w;
  const arm = -Math.floor(length / 2);
  const thick = -Math.floor(w / 2);
  return [
    { x: arm, y: thick, width: length, height: w },
    { x: thick, y: arm, width: w, height: length },
  ];
}

export function pinePlotDiamondRows(lineWidth: number): PinePlotMarkerRect[] {
  const w = Math.max(1, Math.round(lineWidth));
  const size = w === 1 ? 9 : 3 * w + 8;
  const top = w === 1 ? 3 : w;
  const rows: PinePlotMarkerRect[] = [];
  for (let row = 0; row < size; row += 1) {
    const width = Math.min(size, top + 2 * row, top + 2 * (size - 1 - row));
    rows.push({ x: -Math.floor(width / 2), y: row - Math.floor(size / 2), width, height: 1 });
  }
  return rows;
}

/**
 * Offset that puts a w-px axis-aligned stroke on whole device pixels: half a
 * device pixel for odd device widths (tradingview.com step lines are crisp, a
 * 3 px step centred on the bar's pixel column like its diamond).
 */
export function pinePlotCrispOffset(lineWidth: number, pixelRatio: number): number {
  return (Math.round(lineWidth * pixelRatio) % 2) / 2 / pixelRatio;
}

/**
 * Step line: from each value a horizontal run to the next bar, then a vertical
 * jump to its value (a corner point at the next x, previous y).
 */
export function steppedPinePlotItems(
  items: readonly (PinePlotLineItem | null)[],
): (PinePlotLineItem | null)[] {
  const out: (PinePlotLineItem | null)[] = [];
  let previous: PinePlotLineItem | null = null;
  for (const item of items) {
    if (item && previous) out.push({ x: item.x, y: previous.y, color: item.color });
    out.push(item);
    previous = item;
  }
  return out;
}

/**
 * TradingView's dash pattern for a line style (0 solid, 1 dotted, 2 dashed,
 * 3 large dashed, 4 sparse dotted), in multiples of the line width. Read from
 * TradingView's chart bundle (computeDashPattern) and measured on the canvas:
 * plot.linestyle_dashed at width 2 repeats every 22 px, dotted every 8 px.
 * lightweight-charts uses other ratios ([2w, 2w] for dashed).
 */
export function pinePlotDashPattern(lineWidth: number, lineStyle: number): number[] {
  const w = lineWidth;
  switch (lineStyle) {
    case 1:
      return [w, 3 * w];
    case 2:
      return [5 * w, 6 * w];
    case 3:
      return [6 * w, 6 * w];
    case 4:
      return [w, 4 * w];
    default:
      return [];
  }
}

/** Stroked length of the path `walkPinePlotLine` emits (dash phase anchor). */
function pinePlotLineLength(items: readonly (PinePlotLineItem | null)[], halfDash: number): number {
  let length = 0;
  for (let index = 0; index < items.length; index += 1) {
    const current = items[index];
    if (!current) continue;
    const previous = index > 0 ? items[index - 1] : null;
    const next = index + 1 < items.length ? items[index + 1] : null;
    if (previous) length += Math.hypot(current.x - previous.x, current.y - previous.y);
    else if (!next) length += 2 * halfDash;
  }
  return length;
}

/**
 * TradingView's plot line walk (its PaneRendererLine `_drawLines`):
 * - consecutive values are joined; a colour change starts a new stroke at the
 *   previous value, so the segment ending on a bar has that bar's colour
 *   (lightweight-charts colours it with the bar it starts from);
 * - a value with no neighbour (an isolated plot.style_linebr value) is a
 *   horizontal dash from x - barSpacing/4 to x + barSpacing/4;
 * - dashes are phased so the pattern ends on a full dash at the last value and
 *   continues across colour changes.
 * Round caps and joins are the caller's canvas state.
 */
export function walkPinePlotLine(
  items: readonly (PinePlotLineItem | null)[],
  barSpacing: number,
  dashPattern: readonly number[],
  sink: PinePlotLineSink,
): void {
  const halfDash = 0.25 * barSpacing;
  const period = dashPattern.reduce((sum, value) => sum + value, 0);
  const initialOffset = period > 0
    ? period - (pinePlotLineLength(items, halfDash) % period) - (dashPattern[1] ?? 0)
    : 0;
  let distance = 0;
  let color: string | null = null;
  for (let index = 0; index < items.length; index += 1) {
    const current = items[index];
    if (!current) continue;
    const previous = index > 0 ? items[index - 1] : null;
    const next = index + 1 < items.length ? items[index + 1] : null;
    if (current.color !== color) {
      if (color !== null) sink.endStroke();
      color = current.color;
      sink.beginStroke(color, period > 0 ? (distance % period) + initialOffset : 0);
      const start = previous ?? current;
      sink.moveTo(start.x, start.y);
    }
    if (previous) {
      sink.lineTo(current.x, current.y);
      distance += Math.hypot(current.x - previous.x, current.y - previous.y);
    } else if (next) {
      sink.moveTo(current.x, current.y);
    } else {
      sink.moveTo(current.x - halfDash, current.y);
      sink.lineTo(current.x + halfDash, current.y);
      distance += 2 * halfDash;
    }
  }
  if (color !== null) sink.endStroke();
}

/** Pine plot() line outputs use this renderer; hlines and drawings keep the library's butt caps. */
export function usesPinePlotLineRenderer(series: { type?: string; plot?: boolean }): boolean {
  return (series.type ?? "line") === "line" && series.plot === true;
}

/** First index whose time is >= `time` (points are sorted by time). */
function lowerBound(points: readonly PinePlotLinePoint[], time: number): number {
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
 * Draws a Pine plot() line the way TradingView does: round caps and joins in
 * media coordinates, isolated values as half-bar dashes, TradingView's dash
 * patterns and per-bar colours. The host line series keeps `lineVisible:
 * false` and still owns data, autoscale, crosshair marker, last value and
 * price line; this primitive only paints the visible part of its points.
 */
export class PinePlotLinePrimitive implements ISeriesPrimitive<Time> {
  private host: SeriesAttachedParameter<Time> | null = null;
  private points: readonly PinePlotLinePoint[] = [];
  private style: PinePlotLineStyle | null = null;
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

  /**
   * `points` are the host series' own data: the series write that carries them
   * repaints the pane, so new points alone request no (full) update.
   */
  update(points: readonly PinePlotLinePoint[], style: PinePlotLineStyle | null): void {
    const restyled = !plainDataEqual(style, this.style) ||
      (points.length === 0) !== (this.points.length === 0);
    this.points = points;
    this.style = style;
    if (restyled) this.host?.requestUpdate();
  }

  private draw(target: RenderTarget): void {
    const host = this.host;
    const style = this.style;
    const points = this.points;
    if (!host || !style || points.length === 0) return;
    const timeScale = host.chart.timeScale() as ReturnType<typeof host.chart.timeScale> & {
      plotTimeProjector?: () => (time: Time) => number | null;
    };
    const range = timeScale.getVisibleRange();
    const origin = timeScale.logicalToCoordinate(0 as Logical);
    const nextBar = timeScale.logicalToCoordinate(1 as Logical);
    if (!range || origin == null || nextBar == null) return;
    const barSpacing = nextBar - origin;
    // One value beyond each edge so lines leaving the pane keep their slope
    // and a run is never mistaken for an isolated value.
    const first = Math.max(0, lowerBound(points, Number(range.from)) - 1);
    const last = Math.min(points.length - 1, lowerBound(points, Number(range.to) + 1));
    if (first > last) return;
    target.useBitmapCoordinateSpace(({ context, bitmapSize, horizontalPixelRatio, verticalPixelRatio }) => {
      // TradingView draws plots in media units on a context scaled to the
      // bitmap, with bar centres on whole device pixels (measured: an 8 px
      // two-bar run has sharp ends at 3 px spacing); lightweight-charts puts
      // centres on half pixels at odd spacings, which blurs both ends.
      // Never carry a price scale or first visible value across paints.
      const series = host.series as typeof host.series & {
        plotPriceProjector?: () => (value: number) => number | null;
      };
      const priceY = series.plotPriceProjector?.() ?? ((value: number) => series.priceToCoordinate(value));
      const timeX = timeScale.plotTimeProjector?.() ?? ((time: Time) => timeScale.timeToCoordinate(time));
      const prefix = closedBars(points);
      const tail = prefix.length - 1;
      const items: (PinePlotLineItem | null)[] = [];
      for (let index = first; index <= last && style.plotStyle !== "none"; index += 1) {
        const point = index === tail ? points[index] : prefix[index];
        if (point.runStart && items.length > 0) items.push(null);
        const x = timeX(point.time);
        const y = priceY(point.value);
        items.push(
          x == null || y == null
            ? null
            : { x: Math.round(x * horizontalPixelRatio) / horizontalPixelRatio, y, color: point.color ?? style.color },
        );
      }
      context.save();
      context.scale(horizontalPixelRatio, verticalPixelRatio);
      const plotStyle = style.plotStyle;
      const w = style.lineWidth;
      const baseY = priceY(0) ?? bitmapSize.height / verticalPixelRatio;
      const strokeLine = (lineItems: readonly (PinePlotLineItem | null)[]) => {
        context.lineCap = "round";
        context.lineJoin = "round";
        context.lineWidth = w;
        const dashPattern = pinePlotDashPattern(w, style.lineStyle);
        context.setLineDash(dashPattern);
        walkPinePlotLine(lineItems, barSpacing, dashPattern, {
          beginStroke(color, dashOffset) {
            context.beginPath();
            context.strokeStyle = color;
            context.lineDashOffset = dashOffset;
          },
          moveTo: (x, y) => context.moveTo(x, y),
          lineTo: (x, y) => context.lineTo(x, y),
          endStroke: () => context.stroke(),
        });
        context.setLineDash([]);
      };
      const fillMarkers = (rects: readonly PinePlotMarkerRect[]) => {
        for (const item of items) {
          if (!item) continue;
          const x = Math.round(item.x);
          const y = Math.round(item.y);
          context.fillStyle = item.color;
          for (const rect of rects) context.fillRect(x + rect.x, y + rect.y, rect.width, rect.height);
        }
      };
      if (plotStyle === "histogram") {
        // A w-wide bar from the value to the 0 base per bar.
        const left = Math.floor(w / 2);
        for (const item of items) {
          if (!item) continue;
          context.fillStyle = item.color;
          context.fillRect(item.x - left, Math.min(item.y, baseY), w, Math.abs(baseY - item.y));
        }
      } else if (plotStyle === "cross") {
        fillMarkers(pinePlotCrossRects(w));
      } else if (plotStyle === "circles") {
        const radius = pinePlotCircleRadius(w);
        for (const item of items) {
          if (!item) continue;
          context.beginPath();
          context.fillStyle = item.color;
          context.arc(item.x + 0.5, item.y, radius, 0, 2 * Math.PI);
          context.fill();
        }
      } else if (plotStyle === "area") {
        // Filled down to the 0 base with the plot colour (opaque on
        // tradingview.com), then the line on top.
        for (let index = 1; index < items.length; index += 1) {
          const previous = items[index - 1];
          const current = items[index];
          if (!previous || !current) continue;
          context.beginPath();
          context.fillStyle = current.color;
          context.moveTo(previous.x, baseY);
          context.lineTo(previous.x, previous.y);
          context.lineTo(current.x, current.y);
          context.lineTo(current.x, baseY);
          context.closePath();
          context.fill();
        }
        strokeLine(items);
      } else if (plotStyle === "stepline" || plotStyle === "stepline_diamond") {
        const offsetX = pinePlotCrispOffset(w, horizontalPixelRatio);
        const offsetY = pinePlotCrispOffset(w, verticalPixelRatio);
        strokeLine(steppedPinePlotItems(items).map((item) => item && {
          ...item,
          x: item.x + offsetX,
          y: Math.round(item.y * verticalPixelRatio) / verticalPixelRatio + offsetY,
        }));
        if (plotStyle === "stepline_diamond") fillMarkers(pinePlotDiamondRows(w));
      } else if (plotStyle !== "none") {
        strokeLine(items);
      }
      if (style.priceLine) {
        const last = points[points.length - 1];
        const y = priceY(last.value);
        if (y != null) {
          context.beginPath();
          context.strokeStyle = last.color ?? style.color;
          context.lineWidth = 1;
          context.lineCap = "butt";
          context.setLineDash([...PINE_PLOT_PRICE_LINE_DASH]);
          context.lineDashOffset = 0;
          const lineY = Math.round(y) + 0.5;
          context.moveTo(0, lineY);
          context.lineTo(bitmapSize.width / horizontalPixelRatio, lineY);
          context.stroke();
        }
      }
      context.restore();
    });
  }
}
