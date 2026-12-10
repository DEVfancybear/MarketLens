import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  Logical,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";
import type { IndicatorDrawingBorder, IndicatorFutureExtension } from "@/types/indicators";

type RenderTarget = Parameters<IPrimitivePaneRenderer["draw"]>[0];

/** Colour, width (media px) and Pine line style of a drawing outline. */
export interface PineDrawingStroke {
  color: string;
  width: number;
  style: number;
}

/**
 * A Pine drawing object as the chart strokes it: a line.new polyline or a
 * box.new outline. Points stop at the last chart bar; `future` continues the
 * drawing right of it (no time-scale slots there, so no series points).
 */
export type PineDrawingShape =
  | {
      kind: "line";
      points: readonly { time: Time; value: number }[];
      future?: IndicatorFutureExtension;
      stroke: PineDrawingStroke;
    }
  | {
      kind: "box";
      left: Time;
      right: Time;
      top: number;
      bottom: number;
      future?: IndicatorFutureExtension;
      stroke: PineDrawingStroke;
    };

/**
 * TradingView's dash pattern for a drawing (line.new, box border), in
 * multiples of the width. Measured on tradingview.com (2026-12-10, bar
 * spacing 6): line.style_dashed 5w on / 6w off (w1 5/6, w2 10/12, w8 40/48),
 * line.style_dotted w on / 2w off (w1 1/2, w2 2/4, w8 8/16), butt caps.
 * Drawings differ from plot()/hline() dots, which are [w, 3w].
 */
export function pineDrawingDashPattern(width: number, style: number): number[] {
  switch (style) {
    case 1:
      return [width, 2 * width];
    case 2:
      return [5 * width, 6 * width];
    default:
      return [];
  }
}

interface DrawingSeriesFields {
  type?: "line" | "histogram" | "baselineFill";
  color: string;
  lineWidth?: number;
  lineStyle?: number;
  baseValue?: number;
  drawing?: "line" | "box";
  border?: IndicatorDrawingBorder;
  futureExtension?: IndicatorFutureExtension;
}

/** True for a line.new series: the drawing primitive strokes it, not the series. */
export function usesPineDrawingRenderer(series: DrawingSeriesFields): boolean {
  return series.drawing === "line" && (series.type ?? "line") === "line";
}

/**
 * The drawing to stroke for one projected series: a line.new line, a box.new
 * border, or `null` (not a drawing, a box without border, no points).
 */
export function pineDrawingShapeFor(
  series: DrawingSeriesFields,
  points: readonly { time: Time; value: number }[],
): PineDrawingShape | null {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last) return null;
  if (usesPineDrawingRenderer(series)) {
    return {
      kind: "line",
      points,
      future: series.futureExtension,
      stroke: { color: series.color, width: series.lineWidth ?? 1, style: series.lineStyle ?? 0 },
    };
  }
  if (series.drawing === "box" && series.type === "baselineFill" && series.border) {
    return {
      kind: "box",
      left: first.time,
      right: last.time,
      top: first.value,
      bottom: series.baseValue ?? first.value,
      future: series.futureExtension,
      stroke: { color: series.border.color, width: series.border.width, style: series.border.style },
    };
  }
  return null;
}

/**
 * Strokes Pine drawings the way TradingView does: butt caps, miter joins,
 * TradingView's drawing dashes starting at the first point; a box outline is
 * one closed path clockwise from its top-left corner (measured: the dash runs
 * on around the corners). x is rounded to device pixels (bar centres) and odd
 * widths sit on half pixels so horizontal and vertical edges stay crisp.
 */
export class PineDrawingPrimitive implements ISeriesPrimitive<Time> {
  private host: SeriesAttachedParameter<Time> | null = null;
  private shape: PineDrawingShape | null = null;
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

  update(shape: PineDrawingShape | null): void {
    this.shape = shape;
    this.host?.requestUpdate();
  }

  /** x of the drawing's right end past the last bar, or null when it has none. */
  private futureX(lastTime: Time, future: IndicatorFutureExtension | undefined): number | null {
    if (!this.host || !future) return null;
    const timeScale = this.host.chart.timeScale();
    const lastIndex = timeScale.timeToIndex(lastTime, false);
    if (lastIndex == null) return null;
    return timeScale.logicalToCoordinate((lastIndex + future.bars) as Logical);
  }

  private draw(target: RenderTarget): void {
    const host = this.host;
    const shape = this.shape;
    if (!host || !shape) return;
    const timeScale = host.chart.timeScale();
    const series = host.series;

    // Media coordinates of the path; `closed` for a box outline.
    const path: { x: number; y: number }[] = [];
    let closed = false;
    let paneEdge = false;
    if (shape.kind === "line") {
      for (const point of shape.points) {
        const x = timeScale.timeToCoordinate(point.time);
        const y = series.priceToCoordinate(point.value);
        if (x == null || y == null) continue;
        path.push({ x, y });
      }
      const last = shape.points.at(-1);
      const endX = last ? this.futureX(last.time, shape.future) : null;
      const endY = shape.future ? series.priceToCoordinate(shape.future.value) : null;
      if (endX != null && endY != null && path.length > 0) {
        path.push({ x: endX, y: endY });
      }
      paneEdge = shape.future?.toEdge === true;
    } else {
      const left = timeScale.timeToCoordinate(shape.left);
      const right = this.futureX(shape.right, shape.future) ?? timeScale.timeToCoordinate(shape.right);
      const top = series.priceToCoordinate(shape.top);
      const bottom = series.priceToCoordinate(shape.bottom);
      if (left == null || right == null || top == null || bottom == null) return;
      path.push({ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom });
      closed = true;
      paneEdge = shape.future?.toEdge === true;
    }
    if (path.length < 2) return;

    target.useBitmapCoordinateSpace(({ context, bitmapSize, horizontalPixelRatio, verticalPixelRatio }) => {
      const width = Math.max(1, Math.round(shape.stroke.width * horizontalPixelRatio));
      const crisp = width % 2 ? 0.5 : 0;
      const points = path.map((point) => ({
        x: Math.round(point.x * horizontalPixelRatio) + crisp,
        y: Math.round(point.y * verticalPixelRatio) + crisp,
      }));
      if (paneEdge) {
        // extend.right: on to the pane's right edge.
        if (closed) {
          points[1].x = bitmapSize.width;
          points[2].x = bitmapSize.width;
        } else {
          const end = points[points.length - 1];
          const start = points[points.length - 2];
          if (end.x > start.x && end.x < bitmapSize.width) {
            end.y = start.y + ((end.y - start.y) * (bitmapSize.width - start.x)) / (end.x - start.x);
            end.x = bitmapSize.width;
          }
        }
      }
      context.save();
      context.strokeStyle = shape.stroke.color;
      context.lineWidth = width;
      context.lineCap = "butt";
      context.lineJoin = "miter";
      context.setLineDash(
        pineDrawingDashPattern(shape.stroke.width, shape.stroke.style).map((length) => length * horizontalPixelRatio),
      );
      context.lineDashOffset = 0;
      context.beginPath();
      context.moveTo(points[0].x, points[0].y);
      for (let index = 1; index < points.length; index += 1) {
        context.lineTo(points[index].x, points[index].y);
      }
      if (closed) context.closePath();
      context.stroke();
      context.restore();
    });
  }
}
