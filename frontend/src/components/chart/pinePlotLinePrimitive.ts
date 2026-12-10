import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  Logical,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";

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
}

export interface PinePlotLineStyle {
  color: string;
  lineWidth: number;
  lineStyle: number;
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

  update(points: readonly PinePlotLinePoint[], style: PinePlotLineStyle | null): void {
    const previous = this.style;
    if (
      points === this.points &&
      previous?.color === style?.color &&
      previous?.lineWidth === style?.lineWidth &&
      previous?.lineStyle === style?.lineStyle
    ) {
      return;
    }
    this.points = points;
    this.style = style;
    this.host?.requestUpdate();
  }

  private draw(target: RenderTarget): void {
    const host = this.host;
    const style = this.style;
    const points = this.points;
    if (!host || !style || points.length === 0) return;
    const timeScale = host.chart.timeScale();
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
    target.useBitmapCoordinateSpace(({ context, horizontalPixelRatio, verticalPixelRatio }) => {
      // TradingView draws plots in media units on a context scaled to the
      // bitmap, with bar centres on whole device pixels (measured: an 8 px
      // two-bar run has sharp ends at 3 px spacing); lightweight-charts puts
      // centres on half pixels at odd spacings, which blurs both ends.
      const items: (PinePlotLineItem | null)[] = [];
      for (let index = first; index <= last; index += 1) {
        const point = points[index];
        const x = timeScale.timeToCoordinate(point.time);
        const y = host.series.priceToCoordinate(point.value);
        items.push(
          x == null || y == null
            ? null
            : { x: Math.round(x * horizontalPixelRatio) / horizontalPixelRatio, y, color: point.color ?? style.color },
        );
      }
      context.save();
      context.scale(horizontalPixelRatio, verticalPixelRatio);
      context.lineCap = "round";
      context.lineJoin = "round";
      context.lineWidth = style.lineWidth;
      const dashPattern = pinePlotDashPattern(style.lineWidth, style.lineStyle);
      context.setLineDash(dashPattern);
      walkPinePlotLine(items, barSpacing, dashPattern, {
        beginStroke(color, dashOffset) {
          context.beginPath();
          context.strokeStyle = color;
          context.lineDashOffset = dashOffset;
        },
        moveTo: (x, y) => context.moveTo(x, y),
        lineTo: (x, y) => context.lineTo(x, y),
        endStroke: () => context.stroke(),
      });
      context.restore();
    });
  }
}
