import type {
  AutoscaleInfo,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  Logical,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";
import type {
  IndicatorDrawingBorder,
  IndicatorDrawingPath,
  IndicatorDrawingText,
  IndicatorFutureExtension,
  IndicatorSeries,
  IndicatorSeriesType,
} from "@/types/indicators";
import { plainDataEqual } from "./plainDataEqual";
import { pineProjection } from "./pineProjection";
import { pineFont, pineTextPx } from "./pineText";

type RenderTarget = Parameters<IPrimitivePaneRenderer["draw"]>[0];

type BitmapScope = Parameters<Parameters<RenderTarget["useBitmapCoordinateSpace"]>[0]>[0];
type Projection = ReturnType<typeof pineProjection>;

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
 * A Pine drawing object as the chart draws it: a line.new line, a polyline.new
 * or a box.new outline, left fill extension and text. Points stop at the last chart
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
    }
  | {
      kind: "polyline";
      /** The bar that the bars of `path` are counted from. */
      anchor: Time;
      path: IndicatorDrawingPath;
      /** Its first and last bar. */
      from: number;
      to: number;
      stroke: PineDrawingStroke;
      arrow?: "left" | "right" | "both";
    };

type PolylineShape = Extract<PineDrawingShape, { kind: "polyline" }>;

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
 * - fixed sizes of `pineTextPx`;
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
  let fontPx = pineTextPx(text.size);
  if (fontPx === null) {
    const reference = 100;
    const widest = Math.max(...paragraphs.map((paragraph) => measure(paragraph, reference))) / reference;
    const byHeight = (height - 1) / (paragraphs.length + 0.5);
    const byWidth = widest > 0 ? (0.9 * width) / widest : byHeight;
    fontPx = Math.min(byHeight, byWidth);
  }
  if (!(fontPx >= 1)) return null;
  const pad = 0.35 * fontPx;
  const px = fontPx;
  const lines = text.wrap
    ? paragraphs.flatMap((paragraph) => wrapWords(paragraph, width - 2 * pad, (value) => measure(value, px)))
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
  type?: IndicatorSeriesType;
  color: string;
  lineWidth?: number;
  lineStyle?: number;
  baseValue?: number;
  fillBelowBase?: boolean;
  drawing?: IndicatorSeries["drawing"];
  path?: IndicatorDrawingPath;
  border?: IndicatorDrawingBorder;
  futureExtension?: IndicatorFutureExtension;
  extendLeft?: boolean;
  arrow?: "left" | "right" | "both";
  boxText?: IndicatorDrawingText;
}

/** True for a line.new or polyline.new series: the drawing primitive strokes it, not the series. */
export function usesPineDrawingRenderer(series: DrawingSeriesFields): boolean {
  return (series.drawing === "line" || series.drawing === "polyline") && (series.type ?? "line") === "line";
}

/** A place in bars and prices, or on the pane. */
type Place = readonly [number, number];

/** A piece of a polyline: straight, or a cubic curve with two control points. */
export interface PolylineSegment {
  from: Place;
  to: Place;
  control?: readonly [Place, Place];
}

/**
 * The pieces of a polyline.new. TradingView's curve (measured 2026-12-22 on its
 * painter) goes through every point; its direction there is that from the point
 * before to the point after. A closed one goes round, an open one bends less at
 * its ends. The control points lie between bars and prices, not on the screen.
 */
export function pinePolylineSegments({ bars, prices, curved, closed }: IndicatorDrawingPath): PolylineSegment[] {
  const count = bars.length;
  const at = (index: number): Place => [bars[(index + count) % count], prices[(index + count) % count]];
  const pieces = Array.from({ length: closed ? count : count - 1 }, (_, index) => ({ from: at(index), to: at(index + 1) }));
  if (!curved || count < 3) return pieces;
  const mix = (place: (axis: 0 | 1) => number): Place => [place(0), place(1)];
  return pieces.map(({ from, to }, index) => {
    const before = at(index - 1);
    const after = at(index + 2);
    let first = mix((axis) => from[axis] + (to[axis] - before[axis]) / 3);
    let second = mix((axis) => to[axis] - (after[axis] - from[axis]) / 3);
    if (!closed && index === 0) first = mix((axis) => (from[axis] + second[axis]) / 2);
    if (!closed && index === count - 2) second = mix((axis) => (to[axis] + first[axis]) / 2);
    return { from, to, control: [first, second] };
  });
}

/** The point at `t` (0 to 1) of a curve. */
function curvePoint({ from, to, control: [first, second] }: Required<PolylineSegment>, t: number): Place {
  const rest = 1 - t;
  const along = (axis: 0 | 1) =>
    rest ** 3 * from[axis] + 3 * rest * rest * t * first[axis] + 3 * rest * t * t * second[axis] + t ** 3 * to[axis];
  return [along(0), along(1)];
}

/** Length in px of the piece of a curve that gives its arrowhead a direction. */
const CURVE_ARROW = 10;

/**
 * The strokes of a polyline's arrowhead, as TradingView draws them (measured
 * 2026-12-22): arms at 45°, each 5 widths along the line, but no more than 0.35 of
 * its `length`, and two short ones that close the gap at the tip. `toward` is a
 * point of the line. A curve's arrow is so short that only a thin line has one.
 */
export function polylineArrowStrokes(tip: Point, toward: Point, width: number, length?: number): [Point, Point][] {
  const { x: tx, y: ty } = tip;
  const distance = Math.hypot(toward.x - tx, toward.y - ty);
  length ??= distance;
  const reach = Math.min(5 * width, 0.35 * length);
  const half = width / 2;
  if (!(distance > 0) || length < 1 || reach * Math.SQRT2 * 0.2 <= half) return [];
  const back = { x: (toward.x - tx) / distance, y: (toward.y - ty) / distance };
  /** `along` px back from the tip and `across` px to a side. */
  const at = (along: number, across: number): Point =>
    ({ x: tx + along * back.x - across * back.y, y: ty + along * back.y + across * back.x });
  const blunt = half / Math.SQRT2;
  const gap = half * (Math.SQRT2 - 1);
  const fill = Math.min(reach - blunt, half * Math.SQRT2);
  return [1, -1].flatMap((side): [Point, Point][] => [
    [at(reach, side * reach), at(blunt, side * blunt)],
    [at(0, side * gap), at(fill, side * gap)],
  ]);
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
  if (series.drawing === "polyline") {
    const { path } = series;
    if (!path) return null;
    let from = Infinity;
    let to = -Infinity;
    for (const bar of path.bars) {
      from = Math.min(from, bar);
      to = Math.max(to, bar);
    }
    return {
      kind: "polyline", anchor: first.time, path, from, to,
      stroke: { color: series.color, width: series.lineWidth ?? 1, style: series.lineStyle ?? 0 },
      arrow: series.arrow,
    };
  }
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
 * centres) and odd widths sit on half pixels so straight edges stay crisp. Only a
 * polyline is not rounded.
 */
export class PineDrawingPrimitive implements ISeriesPrimitive<Time> {
  private host: SeriesAttachedParameter<Time> | null = null;
  private shapes: readonly PineDrawingShape[] = [];
  private polylines: readonly PolylineShape[] = [];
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
    this.polylines = shapes.filter((shape) => shape.kind === "polyline");
    this.host?.requestUpdate();
  }

  /** The points of a polyline that are in view stay in the pane. */
  autoscaleInfo(start: Logical, end: Logical): AutoscaleInfo | null {
    if (!this.host || this.polylines.length === 0) return null;
    const timeScale = this.host.chart.timeScale();
    let minValue = Infinity;
    let maxValue = -Infinity;
    for (const { anchor, path: { bars, prices }, from, to } of this.polylines) {
      const bar = timeScale.timeToIndex(anchor, false);
      if (bar == null || bar + to < start || bar + from > end) continue;
      bars.forEach((offset, index) => {
        if (bar + offset < start || bar + offset > end) return;
        minValue = Math.min(minValue, prices[index]);
        maxValue = Math.max(maxValue, prices[index]);
      });
    }
    return minValue <= maxValue ? { priceRange: { minValue, maxValue } } : null;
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
    if (!this.host || !this.shapes.length) return;
    const projection = pineProjection(this.host);
    // The canvas transform and first visible price are common to this
    // batch. Keep per-shape styling and the original draw order.
    target.useBitmapCoordinateSpace(scope => {
      for (const shape of this.shapes) {
        if (shape.kind === "line") this.drawLine(scope, projection, shape);
        else if (shape.kind === "polyline") this.drawPolyline(scope, projection, shape);
        else this.drawBox(scope, projection, shape);
      }
    });
  }

  private drawLine(scope: BitmapScope, projection: Projection, shape: Extract<PineDrawingShape, { kind: "line" }>): void {
    const { timeX, priceY } = projection;
    const path: Point[] = [];
    for (const point of shape.points) {
      const x = timeX(point.time);
      const y = priceY(point.value);
      if (x == null || y == null) continue;
      path.push({ x, y });
    }
    const last = shape.points.at(-1);
    const endX = last ? this.futureX(last.time, shape.future) : null;
    const endY = shape.future ? priceY(shape.future.value) : null;
    if (endX != null && endY != null && path.length > 0) {
      path.push({ x: endX, y: endY });
    }
    if (path.length < 2) return;

    const { context, bitmapSize, horizontalPixelRatio, verticalPixelRatio } = scope;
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
  }

  private drawPolyline(scope: BitmapScope, { timeScale, timeX, priceY }: Projection, shape: PolylineShape): void {
    const { path, stroke } = shape;
    const { context, mediaSize, horizontalPixelRatio, verticalPixelRatio } = scope;
    const anchor = timeX(shape.anchor);
    const { barSpacing } = timeScale.options();
    if (anchor == null || anchor + shape.to * barSpacing < 0 || anchor + shape.from * barSpacing > mediaSize.width) return;
    const place = ([bar, price]: Place): Place => [anchor + bar * barSpacing, priceY(price) ?? NaN];
    const pieces = pinePolylineSegments(path);
    const segments = pieces.map(({ from, to, control }): PolylineSegment => ({
      from: place(from), to: place(to), ...(control ? { control: [place(control[0]), place(control[1])] } : {}),
    }));
    if (segments.some(({ to, from }) => !Number.isFinite(to[1]) || !Number.isFinite(from[1]))) return;
    const width = Math.max(1, stroke.width);
    const point = ([x, y]: Place): Point => ({ x, y });
    /** The arrowhead at the start (0) or the end (1) of a piece. */
    const arrowAt = (index: number, end: 0 | 1) => {
      const ends = [point(segments[index].from), point(segments[index].to)];
      const { control, ...piece } = pieces[index];
      return control
        ? polylineArrowStrokes(ends[end], point(place(curvePoint({ ...piece, control }, 0.1 + 0.8 * end))), width, CURVE_ARROW)
        : polylineArrowStrokes(ends[end], ends[1 - end], width);
    };
    context.save();
    context.scale(horizontalPixelRatio, verticalPixelRatio);
    context.beginPath();
    context.moveTo(...segments[0].from);
    for (const { to, control } of segments) {
      if (control) context.bezierCurveTo(...control[0], ...control[1], ...to);
      else context.lineTo(...to);
    }
    if (path.closed) context.closePath();
    if (path.fill) {
      context.fillStyle = path.fill;
      context.fill();
    }
    if (stroke.color !== "transparent") {
      context.strokeStyle = stroke.color;
      context.lineWidth = width;
      context.lineCap = "butt";
      context.lineJoin = "miter";
      context.setLineDash(pineDrawingDashPattern(width, stroke.style));
      context.lineDashOffset = 0;
      const heads = [
        ...(shape.arrow === "left" || shape.arrow === "both" ? arrowAt(0, 0) : []),
        // At the last point, from which a closed polyline goes back to the first.
        ...(shape.arrow === "right" || shape.arrow === "both" ? arrowAt(path.bars.length - 2, 1) : []),
      ];
      for (const [from, to] of heads) {
        context.moveTo(from.x, from.y);
        context.lineTo(to.x, to.y);
      }
      context.stroke();
      context.setLineDash([]);
    }
    context.restore();
  }

  private drawBox(scope: BitmapScope, projection: Projection, shape: Extract<PineDrawingShape, { kind: "box" }>): void {
    const { timeScale, timeX, priceY } = projection;
    const left = timeX(shape.left);
    const last = timeX(shape.right);
    const right = this.futureX(shape.right, shape.future) ?? last;
    const top = priceY(shape.top);
    const bottom = priceY(shape.bottom);
    if (left == null || right == null || top == null || bottom == null) return;
    const extendRight = shape.future?.toEdge === true;

    const { context, bitmapSize, horizontalPixelRatio, verticalPixelRatio } = scope;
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
    context.font = pineFont(text, fontPx * verticalPixelRatio);
    return context.measureText(value).width / horizontalPixelRatio;
  });
  if (!layout) return;
  context.font = pineFont(text, layout.fontPx * verticalPixelRatio);
  context.fillStyle = text.color;
  context.textAlign = layout.align;
  context.textBaseline = "top";
  layout.lines.forEach((line, index) => {
    context.fillText(line, layout.x * horizontalPixelRatio, (layout.top + index * layout.fontPx) * verticalPixelRatio);
  });
}
