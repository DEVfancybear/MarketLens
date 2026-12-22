import type {
  DrawingUtils,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  LineStyle,
  Logical,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";
import type { IndicatorFutureExtension, IndicatorSeries, IndicatorSeriesType } from "@/types/indicators";
import { tradingViewDashPattern } from "./dashPattern";
import { plainDataEqual } from "./plainDataEqual";

type RenderTarget = Parameters<IPrimitivePaneRenderer["draw"]>[0];

/**
 * What to paint outside the real-bar span of a series: a Pine `hline()` /
 * `fill()` guide across the whole pane ("line" / "band"), or the part of a
 * Pine drawing right of the last bar ("future").
 */
export type ReferenceExtension =
  | {
      kind: "future";
      shape: "line" | "band";
      /** Value at the last bar. */
      fromValue: number;
      future: IndicatorFutureExtension;
      color: string;
      lineWidth: number;
      lineStyle: LineStyle;
      baseValue: number;
      fillBelowBase: boolean;
    }
  | {
      kind: "line";
      value: number;
      color: string;
      lineWidth: number;
      lineStyle: LineStyle;
    }
  | {
      kind: "band";
      value: number;
      baseValue: number;
      color: string;
      fillBelowBase: boolean;
    };

interface ReferenceSpan {
  firstTime: Time;
  lastTime: Time;
}

/**
 * Pine `hline()` / `fill()` guides span the whole pane in TradingView,
 * including the empty area right of the last bar. Their series data only
 * covers real bars (future points would add time-scale slots and let the
 * chart scroll right forever), so this primitive paints them past the data:
 * - an hline is one stroke across the whole pane (its series has
 *   lineVisible false, see `paintsWholeGuideLine`), as TradingView draws it:
 *   butt caps, dashes [5w, 6w] / dots [w, 3w] starting at the left edge;
 * - a fill band is painted from the pane edges to the first/last data point
 *   only, so translucent fills do not double where the series paints.
 */
export class ReferenceExtensionPrimitive implements ISeriesPrimitive<Time> {
  private host: SeriesAttachedParameter<Time> | null = null;
  private extension: ReferenceExtension | null = null;
  private span: ReferenceSpan | null = null;
  private readonly views: readonly IPrimitivePaneView[] = [
    { renderer: () => this.renderer },
  ];
  private readonly renderer: IPrimitivePaneRenderer = {
    draw: (target, utils) => this.draw(target, utils),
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

  update(extension: ReferenceExtension | null, span: ReferenceSpan | null): void {
    if (plainDataEqual(extension, this.extension) && plainDataEqual(span, this.span)) return;
    this.extension = extension;
    this.span = span;
    this.host?.requestUpdate();
  }

  private draw(target: RenderTarget, utils?: DrawingUtils): void {
    const host = this.host;
    const extension = this.extension;
    const span = this.span;
    if (!host || !extension || !span) return;
    if (extension.kind === "future") {
      this.drawFuture(target, extension, span, utils);
      return;
    }
    const timeScale = host.chart.timeScale();
    const firstX = timeScale.timeToCoordinate(span.firstTime);
    const lastX = timeScale.timeToCoordinate(span.lastTime);
    const y = host.series.priceToCoordinate(extension.value);
    if (firstX == null || lastX == null || y == null) return;
    const baseY =
      extension.kind === "band" ? host.series.priceToCoordinate(extension.baseValue) : null;
    if (extension.kind === "band" && baseY == null) return;

    target.useBitmapCoordinateSpace(({ context, bitmapSize, horizontalPixelRatio, verticalPixelRatio }) => {
      const segments: [number, number][] = [];
      const left = Math.round(firstX * horizontalPixelRatio);
      const right = Math.round(lastX * horizontalPixelRatio);
      if (left > 0) segments.push([0, left]);
      if (right < bitmapSize.width) segments.push([right, bitmapSize.width]);
      if (segments.length === 0 && extension.kind !== "line") return;

      context.save();
      if (extension.kind === "line") {
        const width = Math.max(1, Math.round(extension.lineWidth * verticalPixelRatio));
        // Odd widths need a half-pixel offset to stay crisp.
        const lineY = Math.round(y * verticalPixelRatio) + (width % 2 ? 0.5 : 0);
        context.strokeStyle = extension.color;
        context.lineWidth = width;
        context.lineCap = "butt";
        context.setLineDash(
          tradingViewDashPattern(extension.lineWidth, extension.lineStyle).map((length) => length * horizontalPixelRatio),
        );
        context.lineDashOffset = 0;
        context.beginPath();
        context.moveTo(0, lineY);
        context.lineTo(bitmapSize.width, lineY);
        context.stroke();
      } else if (baseY != null && (extension.value >= extension.baseValue || extension.fillBelowBase)) {
        const top = Math.round(Math.min(y, baseY) * verticalPixelRatio);
        const bottom = Math.round(Math.max(y, baseY) * verticalPixelRatio);
        context.fillStyle = extension.color;
        for (const [from, to] of segments) {
          context.fillRect(from, top, to - from, bottom - top);
        }
      }
      context.restore();
    });
  }

  /**
   * Paint a drawing from the last bar to `bars` bars later (the time scale
   * has no slots there, so the x position comes from the logical index), and
   * on to the pane edge for extend.right.
   */
  private drawFuture(
    target: RenderTarget,
    extension: Extract<ReferenceExtension, { kind: "future" }>,
    span: ReferenceSpan,
    utils?: DrawingUtils,
  ): void {
    const host = this.host;
    if (!host) return;
    const timeScale = host.chart.timeScale();
    const lastIndex = timeScale.timeToIndex(span.lastTime, false);
    const fromX = timeScale.timeToCoordinate(span.lastTime);
    if (lastIndex == null || fromX == null) return;
    const toX = timeScale.logicalToCoordinate((lastIndex + extension.future.bars) as Logical);
    const fromY = host.series.priceToCoordinate(extension.fromValue);
    const toY = host.series.priceToCoordinate(extension.future.value);
    const baseY = host.series.priceToCoordinate(extension.baseValue);
    if (toX == null || fromY == null || toY == null || toX <= fromX) return;
    if (extension.shape === "band" && baseY == null) return;

    target.useBitmapCoordinateSpace(({ context, bitmapSize, horizontalPixelRatio, verticalPixelRatio }) => {
      let endX = toX * horizontalPixelRatio;
      let endY = toY * verticalPixelRatio;
      const startX = fromX * horizontalPixelRatio;
      const startY = fromY * verticalPixelRatio;
      if (extension.future.toEdge && endX < bitmapSize.width) {
        endY = startY + ((endY - startY) * (bitmapSize.width - startX)) / (endX - startX);
        endX = bitmapSize.width;
      }
      context.save();
      if (extension.shape === "line") {
        context.strokeStyle = extension.color;
        context.lineWidth = Math.max(1, Math.round(extension.lineWidth * verticalPixelRatio));
        utils?.setLineStyle(context, extension.lineStyle);
        context.beginPath();
        context.moveTo(startX, startY);
        context.lineTo(endX, endY);
        context.stroke();
      } else if (baseY != null && (extension.fromValue >= extension.baseValue || extension.fillBelowBase)) {
        const base = baseY * verticalPixelRatio;
        context.fillStyle = extension.color;
        context.beginPath();
        context.moveTo(startX, startY);
        context.lineTo(endX, endY);
        context.lineTo(endX, base);
        context.lineTo(startX, base);
        context.closePath();
        context.fill();
      }
      context.restore();
    });
  }
}

/**
 * True for a Pine hline() guide: the primitive strokes it across the whole
 * pane, so its lightweight-charts series must not draw the line too.
 */
export function paintsWholeGuideLine(series: {
  type?: IndicatorSeriesType;
  extendToVisibleRange?: boolean;
  futureExtension?: IndicatorFutureExtension;
}): boolean {
  return (series.type ?? "line") === "line" && series.extendToVisibleRange === true && !series.futureExtension;
}

/**
 * Build the whitespace extension for one projected `extendToVisibleRange` or
 * `futureExtension` series, or `null` when there is nothing to extend.
 */
export function referenceExtensionFor(
  series: {
    type?: IndicatorSeriesType;
    color: string;
    lineWidth?: number;
    lineStyle?: number;
    baseValue?: number;
    fillBelowBase?: boolean;
    extendToVisibleRange?: boolean;
    futureExtension?: IndicatorFutureExtension;
    drawing?: IndicatorSeries["drawing"];
  },
  points: readonly { time: Time; value: number }[],
): [ReferenceExtension, ReferenceSpan] | null {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last || series.type === "histogram") return null;
  // line.new lines are stroked whole (future part included) by PineDrawingPrimitive.
  if (series.drawing === "line" && (series.type ?? "line") === "line") return null;
  const span = { firstTime: first.time, lastTime: last.time };
  if (series.futureExtension) {
    return [
      {
        kind: "future",
        shape: series.type === "baselineFill" ? "band" : "line",
        fromValue: last.value,
        future: series.futureExtension,
        color: series.color,
        lineWidth: series.lineWidth ?? 2,
        lineStyle: (series.lineStyle ?? 0) as LineStyle,
        baseValue: series.baseValue ?? 0,
        fillBelowBase: series.fillBelowBase ?? false,
      },
      span,
    ];
  }
  if (!series.extendToVisibleRange) return null;
  if (series.type === "baselineFill") {
    return [
      {
        kind: "band",
        value: last.value,
        baseValue: series.baseValue ?? 0,
        color: series.color,
        fillBelowBase: series.fillBelowBase ?? false,
      },
      span,
    ];
  }
  return [
    {
      kind: "line",
      value: last.value,
      color: series.color,
      lineWidth: series.lineWidth ?? 2,
      lineStyle: (series.lineStyle ?? 0) as LineStyle,
    },
    span,
  ];
}
