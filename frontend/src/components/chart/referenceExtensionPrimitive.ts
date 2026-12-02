import type {
  DrawingUtils,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  LineStyle,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";

type RenderTarget = Parameters<IPrimitivePaneRenderer["draw"]>[0];

/** What to paint outside the real-bar span of a Pine `hline()` / `fill()`. */
export type ReferenceExtension =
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
 * chart scroll right forever), so this primitive paints the same line or band
 * from the pane edges to the first/last data point. Drawing only outside the
 * data span keeps translucent fills from doubling where the series paints.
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
    this.extension = extension;
    this.span = span;
    this.host?.requestUpdate();
  }

  private draw(target: RenderTarget, utils?: DrawingUtils): void {
    const host = this.host;
    const extension = this.extension;
    const span = this.span;
    if (!host || !extension || !span) return;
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
      if (segments.length === 0) return;

      context.save();
      if (extension.kind === "line") {
        const width = Math.max(1, Math.round(extension.lineWidth * verticalPixelRatio));
        // Odd widths need a half-pixel offset to stay crisp.
        const lineY = Math.round(y * verticalPixelRatio) + (width % 2 ? 0.5 : 0);
        context.strokeStyle = extension.color;
        context.lineWidth = width;
        utils?.setLineStyle(context, extension.lineStyle);
        context.beginPath();
        for (const [from, to] of segments) {
          context.moveTo(from, lineY);
          context.lineTo(to, lineY);
        }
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
}

/**
 * Build the whitespace extension for one projected `extendToVisibleRange`
 * series, or `null` when there is nothing to extend.
 */
export function referenceExtensionFor(
  series: {
    type?: "line" | "histogram" | "baselineFill";
    color: string;
    lineWidth?: number;
    lineStyle?: number;
    baseValue?: number;
    fillBelowBase?: boolean;
  },
  points: readonly { time: Time; value: number }[],
): [ReferenceExtension, ReferenceSpan] | null {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last || series.type === "histogram") return null;
  const span = { firstTime: first.time, lastTime: last.time };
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
