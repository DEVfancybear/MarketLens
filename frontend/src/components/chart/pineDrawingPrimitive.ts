import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  Logical,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";
import type {
  IndicatorDrawingBorder,
  IndicatorDrawingText,
  IndicatorFutureExtension,
} from "@/types/indicators";
import { plainDataEqual } from "./plainDataEqual";

type RenderTarget = Parameters<IPrimitivePaneRenderer["draw"]>[0];

interface Point {
  x: number;
  y: number;
}

/** Colour, width (media px) and Pine line style of a drawing outline. */
export interface PineDrawingStroke {
  color: string;
  width: number;
  style: number;
}

/**
 * A Pine drawing object as the chart draws it: a line.new polyline or a
 * box.new outline, left fill extension and text. Points stop at the last chart
 * bar; `future` continues the drawing right of it (no time-scale slots there,
 * so no series points). `extendLeft` is extend.left / extend.both.
 */
export type PineDrawingShape =
  | {
      kind: "line";
      points: readonly { time: Time; value: number }[];
      future?: IndicatorFutureExtension;
      stroke: PineDrawingStroke;
      extendLeft: boolean;
      arrow?: "left" | "right" | "both";
    }
  | {
      kind: "box";
      left: Time;
      right: Time;
      top: number;
      bottom: number;
      future?: IndicatorFutureExtension;
      /** Absent when border_color is na. */
      stroke?: PineDrawingStroke;
      extendLeft: boolean;
      /** bgcolor for the left extension and, in a batch, the actual box. */
      fill: string;
      batchFill?: "above" | "both";
      text?: IndicatorDrawingText;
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

/**
 * Arm ends of a TradingView line arrowhead at `tip` on a line running from
 * the tip towards `toward`: two arms at ±45° to the line, each (5w + 0.5)·√2
 * long (5w + 0.5 along each axis), stroked w wide. Measured on
 * tradingview.com 2026-12-10 for w1/w4/w8: arms reach 5.5/20.5/40.5 px along
 * and across a horizontal line. `scale` converts media to bitmap pixels.
 */
export function pineArrowArms(tip: Point, toward: Point, width: number, scale = 1): [Point, Point] | null {
  const dx = toward.x - tip.x;
  const dy = toward.y - tip.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return null;
  const ux = dx / length;
  const uy = dy / length;
  const along = (5 * width + 0.5) * scale;
  // Arm ends: `along` px along the line plus `along` px to either side of it.
  return [
    { x: tip.x + along * (ux - uy), y: tip.y + along * (uy + ux) },
    { x: tip.x + along * (ux + uy), y: tip.y + along * (uy - ux) },
  ];
}

/** Pine size.* text sizes in px, measured on tradingview.com (2026-12-10). */
export const PINE_TEXT_SIZE_PX: Readonly<Record<string, number>> = {
  tiny: 8,
  small: 10,
  normal: 14,
  large: 20,
  huge: 36,
};

/** TradingView's canvas font stack (also chartVisualProfile.ts). */
const PINE_TEXT_FONT_FAMILY = '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif';
const PINE_TEXT_MONOSPACE_FAMILY = 'Menlo, Consolas, "Liberation Mono", monospace';

/** CSS font for box text at `fontPx`. */
export function pineBoxTextFont(text: IndicatorDrawingText, fontPx: number): string {
  const family = text.font === "monospace" ? PINE_TEXT_MONOSPACE_FAMILY : PINE_TEXT_FONT_FAMILY;
  return `${text.italic ? "italic " : ""}${text.bold ? "bold " : ""}${fontPx}px ${family}`;
}

/** Box text laid out in media px: draw each line with textBaseline "top". */
export interface PineBoxTextLayout {
  fontPx: number;
  lines: string[];
  x: number;
  align: CanvasTextAlign;
  /** Top of the first line; line i starts fontPx·i lower (line height = font size). */
  top: number;
}

/**
 * Lays out box.new text the way TradingView draws it (measured 2026-12-10):
 * - fixed sizes tiny/small/normal/large/huge = 8/10/14/20/36 px;
 * - size.auto fits the box: font = min((height − 1) / (lines + 0.5),
 *   0.9 · width / text width per px), so one line fills ~2/3 of the height
 *   or 90% of the width, whichever is smaller;
 * - padding 0.35 · font size on every side, line height = font size;
 * - text.wrap_auto breaks at spaces to the padded width; text is never
 *   clipped to the box (a long text.wrap_none line overflows it).
 * `measure(text, fontPx)` returns the advance width in media px.
 */
export function pineBoxTextLayout(
  text: IndicatorDrawingText,
  box: { left: number; right: number; top: number; bottom: number },
  measure: (value: string, fontPx: number) => number,
): PineBoxTextLayout | null {
  if (!text.text) return null;
  const left = Math.min(box.left, box.right);
  const right = Math.max(box.left, box.right);
  const top = Math.min(box.top, box.bottom);
  const bottom = Math.max(box.top, box.bottom);
  const width = right - left;
  const height = bottom - top;
  const paragraphs = text.text.split("\n");
  let fontPx = PINE_TEXT_SIZE_PX[text.size] ?? Number(text.size);
  if (text.size === "auto" || !Number.isFinite(fontPx) || fontPx <= 0) {
    const reference = 100;
    const widest = Math.max(...paragraphs.map((paragraph) => measure(paragraph, reference))) / reference;
    const byHeight = (height - 1) / (paragraphs.length + 0.5);
    const byWidth = widest > 0 ? (0.9 * width) / widest : byHeight;
    fontPx = Math.min(byHeight, byWidth);
  }
  if (!(fontPx >= 1)) return null;
  const pad = 0.35 * fontPx;
  const lines = text.wrap
    ? paragraphs.flatMap((paragraph) => wrapWords(paragraph, width - 2 * pad, (value) => measure(value, fontPx)))
    : paragraphs;
  const blockHeight = lines.length * fontPx;
  const blockTop =
    text.valign === "top"
      ? top + pad
      : text.valign === "bottom"
        ? bottom - pad - blockHeight
        : (top + bottom) / 2 - blockHeight / 2;
  const x = text.halign === "left" ? left + pad : text.halign === "right" ? right - pad : (left + right) / 2;
  const align: CanvasTextAlign = text.halign === "left" ? "left" : text.halign === "right" ? "right" : "center";
  return { fontPx, lines, x, align, top: blockTop };
}

/** Greedy word wrap to `maxWidth`; a word wider than the line stays whole. */
function wrapWords(paragraph: string, maxWidth: number, measure: (value: string) => number): string[] {
  const lines: string[] = [];
  let current = "";
  for (const word of paragraph.split(" ")) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && measure(candidate) > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  lines.push(current);
  return lines;
}

interface DrawingSeriesFields {
  type?: "line" | "histogram" | "baselineFill";
  color: string;
  lineWidth?: number;
  lineStyle?: number;
  baseValue?: number;
  fillBelowBase?: boolean;
  drawing?: "line" | "box";
  border?: IndicatorDrawingBorder;
  futureExtension?: IndicatorFutureExtension;
  extendLeft?: boolean;
  arrow?: "left" | "right" | "both";
  boxText?: IndicatorDrawingText;
}

/** True for a line.new series: the drawing primitive strokes it, not the series. */
export function usesPineDrawingRenderer(series: DrawingSeriesFields): boolean {
  return series.drawing === "line" && (series.type ?? "line") === "line";
}

/**
 * The drawing to paint for one projected series: a line.new line, a box.new
 * border / left extension / text, or `null` (not a drawing, a box with
 * nothing to add to its series fill, no points).
 */
export function pineDrawingShapeFor(
  series: DrawingSeriesFields,
  points: readonly { time: Time; value: number }[],
  batch = false,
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
      extendLeft: series.extendLeft === true,
      arrow: series.arrow,
    };
  }
  if (
    series.drawing === "box" &&
    series.type === "baselineFill" &&
    (batch || series.border || series.boxText || series.extendLeft)
  ) {
    return {
      kind: "box",
      left: first.time,
      right: last.time,
      top: first.value,
      bottom: series.baseValue ?? first.value,
      future: series.futureExtension,
      stroke: series.border
        ? { color: series.border.color, width: series.border.width, style: series.border.style }
        : undefined,
      extendLeft: series.extendLeft === true,
      fill: series.color,
      ...(batch ? { batchFill: series.fillBelowBase ? "both" as const : "above" as const } : {}),
      text: series.boxText,
    };
  }
  return null;
}

/**
 * Draws Pine drawings the way TradingView does: butt caps, miter joins,
 * TradingView's drawing dashes starting at the first point; a box outline is
 * one path clockwise from its top-left corner (measured: the dash runs on
 * around the corners) without the sides on the pane boundary of an extended
 * box. Arrowheads are open 45° chevrons cut flush at the line end; box text
 * sits inside the box (pineBoxTextLayout). x is rounded to device pixels (bar
 * centres) and odd widths sit on half pixels so straight edges stay crisp.
 */
export class PineDrawingPrimitive implements ISeriesPrimitive<Time> {
  private host: SeriesAttachedParameter<Time> | null = null;
  private shapes: readonly PineDrawingShape[] = [];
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
    this.updateBatch(shape ? [shape] : []);
  }

  updateBatch(shapes: readonly PineDrawingShape[]): void {
    if (plainDataEqual(shapes, this.shapes)) return;
    this.shapes = shapes;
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
    if (!this.host) return;
    for (const shape of this.shapes) {
      if (shape.kind === "line") this.drawLine(target, shape);
      else this.drawBox(target, shape);
    }
  }

  private drawLine(target: RenderTarget, shape: Extract<PineDrawingShape, { kind: "line" }>): void {
    const host = this.host;
    if (!host) return;
    const timeScale = host.chart.timeScale();
    const series = host.series;
    const path: Point[] = [];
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
    if (path.length < 2) return;

    target.useBitmapCoordinateSpace(({ context, bitmapSize, horizontalPixelRatio, verticalPixelRatio }) => {
      const width = Math.max(1, Math.round(shape.stroke.width * horizontalPixelRatio));
      const crisp = width % 2 ? 0.5 : 0;
      const points = path.map((point) => ({
        x: Math.round(point.x * horizontalPixelRatio) + crisp,
        y: Math.round(point.y * verticalPixelRatio) + crisp,
      }));
      // Arrowheads sit on the drawing's own ends, before any extension.
      const heads: [Point, Point][] = [];
      if (shape.arrow === "left" || shape.arrow === "both") heads.push([{ ...points[0] }, { ...points[1] }]);
      if (shape.arrow === "right" || shape.arrow === "both") {
        heads.push([{ ...points[points.length - 1] }, { ...points[points.length - 2] }]);
      }
      if (shape.future?.toEdge) {
        // extend.right: on to the pane's right edge along the last segment.
        const end = points[points.length - 1];
        const start = points[points.length - 2];
        if (end.x > start.x && end.x < bitmapSize.width) {
          end.y = start.y + ((end.y - start.y) * (bitmapSize.width - start.x)) / (end.x - start.x);
          end.x = bitmapSize.width;
        }
      }
      if (shape.extendLeft) {
        // extend.left: back to the pane's left edge along the first segment.
        const start = points[0];
        const next = points[1];
        if (next.x > start.x && start.x > 0) {
          points.unshift({ x: 0, y: start.y - ((next.y - start.y) * start.x) / (next.x - start.x) });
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
      context.stroke();
      context.setLineDash([]);
      for (const [tip, toward] of heads) {
        drawArrowHead(context, tip, toward, shape.stroke.width, horizontalPixelRatio, width);
      }
      context.restore();
    });
  }

  private drawBox(target: RenderTarget, shape: Extract<PineDrawingShape, { kind: "box" }>): void {
    const host = this.host;
    if (!host) return;
    const timeScale = host.chart.timeScale();
    const series = host.series;
    const left = timeScale.timeToCoordinate(shape.left);
    const last = timeScale.timeToCoordinate(shape.right);
    const right = this.futureX(shape.right, shape.future) ?? last;
    const top = series.priceToCoordinate(shape.top);
    const bottom = series.priceToCoordinate(shape.bottom);
    if (left == null || right == null || top == null || bottom == null) return;
    const extendRight = shape.future?.toEdge === true;

    target.useBitmapCoordinateSpace(({ context, bitmapSize, horizontalPixelRatio, verticalPixelRatio }) => {
      context.save();
      if (shape.batchFill && last != null && shape.fill && shape.fill !== "transparent") {
        // Match the native baseline's hard colour stop at the base and its
        // one-bar width for a single point. Future extensions start at the
        // final bar centre and never contribute a time-scale point.
        const x1 = left * horizontalPixelRatio;
        const x2 = last * horizontalPixelRatio;
        const y1 = top * verticalPixelRatio;
        const y2 = bottom * verticalPixelRatio;
        const half = shape.left === shape.right ? timeScale.options().barSpacing * horizontalPixelRatio / 2 : 0;
        if (shape.batchFill === "both") {
          context.fillStyle = shape.fill;
        } else {
          const gradient = context.createLinearGradient(0, 0, 0, bitmapSize.height);
          const stop = Math.max(0, Math.min(1, y2 / Math.max(1, bitmapSize.height)));
          gradient.addColorStop(0, shape.fill);
          gradient.addColorStop(stop, shape.fill);
          gradient.addColorStop(stop, "transparent");
          gradient.addColorStop(1, "transparent");
          context.fillStyle = gradient;
        }
        context.fillRect(x1 - half, y1, x2 - x1 + 2 * half, y2 - y1);
        if (right > last && (shape.top >= shape.bottom || shape.batchFill === "both")) {
          const end = extendRight ? Math.max(right * horizontalPixelRatio, bitmapSize.width) : right * horizontalPixelRatio;
          context.fillStyle = shape.fill;
          context.fillRect(x2, y1, end - x2, y2 - y1);
        }
      }
      if (shape.extendLeft && shape.fill && shape.fill !== "transparent") {
        // The series fills the box from its first bar; extend.left paints the
        // rest to the pane's left edge (same rounding as the fill() bands).
        const fillRight = Math.round(left * horizontalPixelRatio);
        const fillTop = Math.round(Math.min(top, bottom) * verticalPixelRatio);
        const fillBottom = Math.round(Math.max(top, bottom) * verticalPixelRatio);
        if (fillRight > 0) {
          context.fillStyle = shape.fill;
          context.fillRect(0, fillTop, fillRight, fillBottom - fillTop);
        }
      }
      if (shape.stroke) {
        const width = Math.max(1, Math.round(shape.stroke.width * horizontalPixelRatio));
        const crisp = width % 2 ? 0.5 : 0;
        const x1 = shape.extendLeft ? 0 : Math.round(left * horizontalPixelRatio) + crisp;
        const x2 = extendRight ? bitmapSize.width : Math.round(right * horizontalPixelRatio) + crisp;
        const y1 = Math.round(top * verticalPixelRatio) + crisp;
        const y2 = Math.round(bottom * verticalPixelRatio) + crisp;
        context.strokeStyle = shape.stroke.color;
        context.lineWidth = width;
        context.lineCap = "butt";
        context.lineJoin = "miter";
        context.setLineDash(
          pineDrawingDashPattern(shape.stroke.width, shape.stroke.style).map((length) => length * horizontalPixelRatio),
        );
        context.lineDashOffset = 0;
        // Clockwise from the top-left; a side on the pane boundary of an
        // extended box is not drawn (measured: extend.both has no sides).
        context.beginPath();
        context.moveTo(x1, y1);
        context.lineTo(x2, y1);
        if (extendRight) context.moveTo(x2, y2);
        else context.lineTo(x2, y2);
        context.lineTo(x1, y2);
        if (!shape.extendLeft) {
          if (extendRight) context.lineTo(x1, y1);
          else context.closePath();
        }
        context.stroke();
        context.setLineDash([]);
      }
      if (shape.text) {
        drawBoxText(context, shape.text, { left, right, top, bottom }, horizontalPixelRatio, verticalPixelRatio);
      }
      context.restore();
    });
  }
}

/** Strokes one open arrowhead, cut flush with the line's butt end. */
function drawArrowHead(
  context: CanvasRenderingContext2D,
  tip: Point,
  toward: Point,
  mediaWidth: number,
  pixelRatio: number,
  bitmapWidth: number,
): void {
  const arms = pineArrowArms(tip, toward, mediaWidth, pixelRatio);
  if (!arms) return;
  const length = Math.hypot(toward.x - tip.x, toward.y - tip.y);
  const ux = (toward.x - tip.x) / length;
  const uy = (toward.y - tip.y) / length;
  const far = 1e5;
  context.save();
  // Keep only the line's side of the tip: the arms' miter point past the tip
  // is cut off (measured: a flat tip flush with the line end).
  context.beginPath();
  context.moveTo(tip.x - uy * far, tip.y + ux * far);
  context.lineTo(tip.x - uy * far + ux * far, tip.y + ux * far + uy * far);
  context.lineTo(tip.x + uy * far + ux * far, tip.y - ux * far + uy * far);
  context.lineTo(tip.x + uy * far, tip.y - ux * far);
  context.closePath();
  context.clip();
  context.lineWidth = bitmapWidth;
  context.lineCap = "butt";
  context.lineJoin = "miter";
  context.beginPath();
  context.moveTo(arms[0].x, arms[0].y);
  context.lineTo(tip.x, tip.y);
  context.lineTo(arms[1].x, arms[1].y);
  context.stroke();
  context.restore();
}

function drawBoxText(
  context: CanvasRenderingContext2D,
  text: IndicatorDrawingText,
  box: { left: number; right: number; top: number; bottom: number },
  horizontalPixelRatio: number,
  verticalPixelRatio: number,
): void {
  const layout = pineBoxTextLayout(text, box, (value, fontPx) => {
    context.font = pineBoxTextFont(text, fontPx * verticalPixelRatio);
    return context.measureText(value).width / horizontalPixelRatio;
  });
  if (!layout) return;
  context.font = pineBoxTextFont(text, layout.fontPx * verticalPixelRatio);
  context.fillStyle = text.color;
  context.textAlign = layout.align;
  context.textBaseline = "top";
  layout.lines.forEach((line, index) => {
    context.fillText(line, layout.x * horizontalPixelRatio, (layout.top + index * layout.fontPx) * verticalPixelRatio);
  });
}
