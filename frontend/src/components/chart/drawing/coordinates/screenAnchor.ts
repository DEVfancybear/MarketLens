import type { Drawing, Point } from "../../../../types/drawing";
import { drawingCanvasAbove } from "../interaction/FrameRectCache";

/**
 * TradingView's "Anchor drawing" (Text toolbar, measured 2026-12-03): an
 * anchored drawing keeps its place on the screen while the chart scrolls or
 * zooms; unanchoring moves its points to where it is shown.
 *
 * Stored as `anchorPosition` (fractions of the drawing canvas) plus
 * `anchorRef`, the point that position was measured for. Every projection of
 * an anchored drawing goes through `screenAnchoredProjectors`, which places
 * `anchorRef` at `anchorPosition` and keeps other points (a live drag) at
 * their pixel offset from it. A committed move re-bases the anchor
 * (`settleScreenAnchorPatch`) so offsets never survive a zoom.
 */

export type ScreenProjector = (value: number) => number | null;

export interface DrawingCanvasSize {
  width: number;
  height: number;
}

/** CSS size of the drawing canvas, the frame anchor positions are measured in. */
export function canvasSizeOf(element: Element | null | undefined): DrawingCanvasSize | undefined {
  if (!element) return undefined;
  const rect = element.getBoundingClientRect();
  // The drawing canvas may reach above the price pane; anchors use the frame.
  const height = rect.height - drawingCanvasAbove(element);
  return rect.width > 0 && height > 0 ? { width: rect.width, height } : undefined;
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function screenAnchorOf(
  drawing: Pick<Drawing, "anchored" | "anchorPosition" | "anchorRef">,
): { position: { x: number; y: number }; ref: Point } | null {
  const { anchored, anchorPosition: position, anchorRef: ref } = drawing;
  if (anchored !== true || !position || !ref) return null;
  if (!finite(position.x) || !finite(position.y) || !finite(ref.time) || !finite(ref.price)) return null;
  return { position, ref };
}

export function screenAnchoredProjectors<P extends ScreenProjector>(
  drawing: Pick<Drawing, "anchored" | "anchorPosition" | "anchorRef">,
  toX: P,
  toY: P,
  size: DrawingCanvasSize | null | undefined,
): { toX: ScreenProjector; toY: ScreenProjector } {
  const anchor = screenAnchorOf(drawing);
  if (!anchor || !size || !(size.width > 0) || !(size.height > 0)) return { toX, toY };
  const refX = toX(anchor.ref.time);
  const refY = toY(anchor.ref.price);
  if (refX == null || refY == null) return { toX, toY };
  const baseX = anchor.position.x * size.width;
  const baseY = anchor.position.y * size.height;
  return {
    toX: (time) => {
      const x = toX(time);
      return x == null ? null : baseX + x - refX;
    },
    toY: (price) => {
      const y = toY(price);
      return y == null ? null : baseY + y - refY;
    },
  };
}

/** A renderer projector (toX/toY + canvas width/height) for one drawing. */
export function anchoredProjector<T extends { toX: ScreenProjector; toY: ScreenProjector; width: number; height: number }>(
  drawing: Pick<Drawing, "anchored" | "anchorPosition" | "anchorRef">,
  projector: T,
): T {
  if (!drawing.anchored) return projector;
  return { ...projector, ...screenAnchoredProjectors(drawing, projector.toX, projector.toY, projector) };
}

/** Patch that anchors a drawing where it is shown now. */
export function anchorDrawingPatch(
  drawing: Drawing,
  toX: ScreenProjector,
  toY: ScreenProjector,
  size: DrawingCanvasSize,
): Partial<Drawing> | null {
  const ref = drawing.points[0];
  if (!ref || !(size.width > 0) || !(size.height > 0)) return null;
  const x = toX(ref.time);
  const y = toY(ref.price);
  if (x == null || y == null) return null;
  return {
    anchored: true,
    anchorPosition: { x: x / size.width, y: y / size.height },
    anchorRef: { ...ref },
  };
}

/** Patch that unanchors a drawing, moving its points to where it is shown. */
export function unanchorDrawingPatch(
  drawing: Drawing,
  toX: ScreenProjector,
  toY: ScreenProjector,
  size: DrawingCanvasSize,
  fromScreen: (x: number, y: number) => Point | null,
): Partial<Drawing> {
  const cleared: Partial<Drawing> = {
    anchored: false,
    anchorPosition: undefined,
    anchorRef: undefined,
  };
  const shown = screenAnchoredProjectors(drawing, toX, toY, size);
  const points: Point[] = [];
  for (const point of drawing.points) {
    const x = shown.toX(point.time);
    const y = shown.toY(point.price);
    const moved = x == null || y == null ? null : fromScreen(x, y);
    if (!moved) return cleared;
    points.push({ ...point, time: moved.time, price: moved.price });
  }
  return { ...cleared, points };
}

/**
 * After a committed move of an anchored drawing: shift the anchor by the
 * move's pixel offset and measure it for the new first point.
 */
export function settleScreenAnchorPatch(
  drawing: Drawing,
  points: readonly Point[],
  toX: ScreenProjector,
  toY: ScreenProjector,
  size: DrawingCanvasSize,
): Pick<Drawing, "anchorPosition" | "anchorRef"> | null {
  const anchor = screenAnchorOf(drawing);
  const next = points[0];
  if (!anchor || !next || !(size.width > 0) || !(size.height > 0)) return null;
  const refX = toX(anchor.ref.time);
  const refY = toY(anchor.ref.price);
  const nextX = toX(next.time);
  const nextY = toY(next.price);
  if (refX == null || refY == null || nextX == null || nextY == null) return null;
  return {
    anchorPosition: {
      x: anchor.position.x + (nextX - refX) / size.width,
      y: anchor.position.y + (nextY - refY) / size.height,
    },
    anchorRef: { ...next },
  };
}
