/**
 * Shared geometry helpers for TradingView-style line drawing tools.
 *
 * Line tools have three different geometry contracts:
 * - finite two-point segments: Trendline, Info line, Trend angle
 * - infinite/one-way extensions: Extended line, Ray
 * - axis-aligned one-point tools: Horizontal line/ray, Vertical line, Crossline
 *
 * Keeping those contracts here prevents each plugin from inventing slightly
 * different anchor, body hit-test, drag, and viewport-culling behavior.
 */
import type { Drawing, Point } from "@/types";
import type { Projector } from "../../drawingRenderer";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import type { Anchor, DrawingTransformProjection } from "../ToolRegistry";
import {
  HANDLE_RADIUS,
  LINE_REACH,
  TOL,
  distToSegment,
  pointDist,
} from "../ToolRegistry";

export type XY = { x: number; y: number };
export type Segment = { a: XY; b: XY };

const HUGE_SPAN = 100000;

/**
 * The point on the nearest 45-degree step around another one (Shift). Along an
 * axis it stays at the pointer; on a diagonal it keeps its distance, on a bar.
 */
export function constrainPointTo45Degrees(
  around: Point,
  point: Point,
  projection: DrawingTransformProjection,
): Point {
  const a = projectPoint(around, projection.toX, projection.toY);
  const p = projectPoint(point, projection.toX, projection.toY);
  if (!a || !p) return point;
  const dx = p.x - a.x;
  const dy = p.y - a.y;
  const step = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
  if (step % 4 === 0) return { time: point.time, price: around.price };
  if (step % 2 === 0) return { time: around.time, price: point.price };
  return onDiagonal(a, p, Math.hypot(dx, dy) * Math.SQRT1_2, projection) ?? point;
}

/** The corner of the square on `around` that the pointer asks for: its longer side counts, on a bar. */
export function squareCorner(
  around: Point,
  point: Point,
  projection: DrawingTransformProjection,
): Point | null {
  const a = projectPoint(around, projection.toX, projection.toY);
  const p = projectPoint(point, projection.toX, projection.toY);
  return a && p && onDiagonal(a, p, Math.max(Math.abs(p.x - a.x), Math.abs(p.y - a.y)), projection);
}

/** `side` px away from `a` both ways, towards `p`, with the bar deciding what `side` becomes. */
function onDiagonal(a: XY, p: XY, side: number, { toX, fromXY }: DrawingTransformProjection): Point | null {
  const bar = fromXY(a.x + (p.x < a.x ? -side : side), a.y, true);
  const x = bar && toX(bar.time);
  if (x == null) return null;
  const reach = Math.abs(x - a.x);
  const level = fromXY(x, a.y + (p.y < a.y ? -reach : reach));
  return level && { time: bar!.time, price: level.price };
}

export function projectPoint(
  pt: Point,
  toX: (time: number) => number | null,
  toY: (price: number) => number | null,
): XY | null {
  const x = toX(pt.time);
  const y = toY(pt.price);
  return x == null || y == null ? null : { x, y };
}

export function projectOnePoint(
  d: Drawing,
  toX: (time: number) => number | null,
  toY: (price: number) => number | null,
): XY | null {
  const pt = d.points[0];
  return pt ? projectPoint(pt, toX, toY) : null;
}

export function projectTwoPoints(
  d: Drawing,
  toX: (time: number) => number | null,
  toY: (price: number) => number | null,
): Segment | null {
  const a = d.points[0] ? projectPoint(d.points[0], toX, toY) : null;
  const b = d.points[1] ? projectPoint(d.points[1], toX, toY) : null;
  return a && b ? { a, b } : null;
}

export function onePointAnchorHits(
  drawing: Drawing,
  pt: XY | null,
  px: number,
  py: number,
): HitResult[] {
  if (!pt) return [];
  const distance = pointDist(px, py, pt.x, pt.y);
  return distance <= HANDLE_RADIUS
    ? [{ drawing, target: "p1", anchorIndex: 0, distance }]
    : [];
}

export function twoPointAnchorHits(
  drawing: Drawing,
  segment: Segment | null,
  px: number,
  py: number,
): HitResult[] {
  if (!segment) return [];
  const d1 = pointDist(px, py, segment.a.x, segment.a.y);
  const d2 = pointDist(px, py, segment.b.x, segment.b.y);
  const hits: HitResult[] = [];
  if (d1 <= HANDLE_RADIUS) {
    hits.push({ drawing, target: "p1", anchorIndex: 0, distance: d1 });
  }
  if (d2 <= HANDLE_RADIUS) {
    hits.push({ drawing, target: "p2", anchorIndex: 1, distance: d2 });
  }
  return hits;
}

export function onePointAnchors(
  d: Drawing,
  toX: HitTestProjector,
  toY: HitTestProjector,
): Anchor[] {
  const pt = d.points[0];
  const projected = pt ? projectPoint(pt, toX, toY) : null;
  return [
    {
      index: 0,
      x: projected?.x ?? null,
      y: projected?.y ?? null,
      target: "p1",
    },
  ];
}

export function twoPointAnchors(
  d: Drawing,
  toX: HitTestProjector,
  toY: HitTestProjector,
): Anchor[] {
  const a = d.points[0] ? projectPoint(d.points[0], toX, toY) : null;
  const b = d.points[1] ? projectPoint(d.points[1], toX, toY) : null;
  return [
    { index: 0, x: a?.x ?? null, y: a?.y ?? null, target: "p1" },
    { index: 1, x: b?.x ?? null, y: b?.y ?? null, target: "p2" },
  ];
}

function unitVector(segment: Segment): XY | null {
  const dx = segment.b.x - segment.a.x;
  const dy = segment.b.y - segment.a.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.0001) return null;
  return { x: dx / len, y: dy / len };
}

function renderSpan(segment: Segment, proj: Projector): number {
  return (
    Math.max(
      proj.width,
      proj.height,
      Math.abs(segment.a.x),
      Math.abs(segment.a.y),
      Math.abs(segment.b.x),
      Math.abs(segment.b.y),
    ) + 2000
  );
}

export function finiteSegmentBodyHits(
  drawing: Drawing,
  segment: Segment | null,
  px: number,
  py: number,
  tolerance = TOL,
): HitResult[] {
  if (!segment) return [];
  const distance = distToSegment(
    px,
    py,
    segment.a.x,
    segment.a.y,
    segment.b.x,
    segment.b.y,
  );
  return distance < tolerance ? [{ drawing, target: "body", distance }] : [];
}

export function raySegment(segment: Segment, span = HUGE_SPAN): Segment {
  const dir = unitVector(segment);
  if (!dir) return segment;
  return {
    a: segment.a,
    b: {
      x: segment.a.x + dir.x * span,
      y: segment.a.y + dir.y * span,
    },
  };
}

export function extendedLineSegment(segment: Segment, span = HUGE_SPAN): Segment {
  const dir = unitVector(segment);
  if (!dir) return segment;
  return {
    a: {
      x: segment.a.x - dir.x * span,
      y: segment.a.y - dir.y * span,
    },
    b: {
      x: segment.a.x + dir.x * span,
      y: segment.a.y + dir.y * span,
    },
  };
}

/** Stretch a segment past its points on the requested side(s). */
export function extendSegment(
  segment: Segment,
  extension: NonNullable<Drawing["extend"]>,
  span?: number,
): Segment {
  if (extension === "none") return segment;
  const forward = extension === "left" ? segment.b : raySegment(segment, span).b;
  const backward = extension === "right"
    ? segment.a
    : raySegment({ a: segment.b, b: segment.a }, span).b;
  return { a: backward, b: forward };
}

export function rayRenderSegment(segment: Segment, proj: Projector): Segment {
  return raySegment(segment, renderSpan(segment, proj));
}

/** Right and bottom edge of a pane; it starts at (0, 0). */
export interface PaneEdges { readonly right: number; readonly bottom: number }

/** A line that runs on past its points, cut where it leaves the pane. One that misses the pane stays as it is. */
export function extendInPane(
  { a, b }: Segment,
  extension: NonNullable<Drawing["extend"]>,
  { right, bottom }: PaneEdges,
): Segment {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (extension === "none" || (!dx && !dy)) return { a, b };
  let from = -Infinity;
  let to = Infinity;
  for (const [start, step, size] of [[a.x, dx, right], [a.y, dy, bottom]]) {
    if (!step) {
      if (start < 0 || start > size) return { a, b };
      continue;
    }
    const first = -start / step;
    const second = (size - start) / step;
    from = Math.max(from, Math.min(first, second));
    to = Math.min(to, Math.max(first, second));
  }
  if (from > to) return { a, b };
  const at = (share: number): XY => ({ x: a.x + dx * share, y: a.y + dy * share });
  return {
    a: extension !== "right" && from < 0 ? at(from) : a,
    b: extension !== "left" && to > 1 ? at(to) : b,
  };
}

/** The part of a convex polygon inside the pane, corners of the pane included. */
export function clipToPane(polygon: readonly XY[], { right, bottom }: PaneEdges): readonly XY[] {
  const edges = [["x", 1, 0], ["x", -1, -right], ["y", 1, 0], ["y", -1, -bottom]] as const;
  return edges.reduce<readonly XY[]>((points, [axis, side, limit]) => {
    const room = (point: XY) => point[axis] * side - limit;
    return points.flatMap((point, index) => {
      const previous = points[(index || points.length) - 1];
      const here = room(point);
      const before = room(previous);
      const kept = here >= 0 ? [point] : [];
      if (here >= 0 === before >= 0) return kept;
      const share = before / (before - here);
      return [{
        x: previous.x + (point.x - previous.x) * share,
        y: previous.y + (point.y - previous.y) * share,
      }, ...kept];
    });
  }, polygon);
}

export function horizontalLineBodyHits(
  drawing: Drawing,
  y: number | null,
  py: number,
): HitResult[] {
  if (y == null) return [];
  const distance = Math.abs(y - py);
  return distance < TOL ? [{ drawing, target: "body", distance }] : [];
}

export function horizontalRayBodyHits(
  drawing: Drawing,
  start: XY | null,
  px: number,
  py: number,
): HitResult[] {
  if (!start || px < start.x - TOL) return [];
  const distance = Math.abs(start.y - py);
  // Measured: however thick the ray is.
  return distance < TOL ? [{ drawing, target: "body", distance, reach: LINE_REACH }] : [];
}

export function verticalLineBodyHits(
  drawing: Drawing,
  x: number | null,
  px: number,
): HitResult[] {
  if (x == null) return [];
  const distance = Math.abs(x - px);
  return distance < TOL ? [{ drawing, target: "body", distance }] : [];
}

export function twoPointBounds(segment: Segment | null, pad = TOL) {
  if (!segment) return null;
  return {
    x: Math.min(segment.a.x, segment.b.x) - pad,
    y: Math.min(segment.a.y, segment.b.y) - pad,
    w: Math.abs(segment.b.x - segment.a.x) + pad * 2,
    h: Math.abs(segment.b.y - segment.a.y) + pad * 2,
  };
}

export function horizontalBounds(y: number | null) {
  if (y == null) return null;
  return { x: -HUGE_SPAN / 2, y: y - TOL, w: HUGE_SPAN, h: TOL * 2 };
}

export function horizontalRayBounds(start: XY | null) {
  if (!start) return null;
  return { x: start.x - TOL, y: start.y - TOL, w: HUGE_SPAN, h: TOL * 2 };
}

export function verticalBounds(x: number | null) {
  if (x == null) return null;
  return { x: x - TOL, y: -HUGE_SPAN / 2, w: TOL * 2, h: HUGE_SPAN };
}

export function fullViewportBounds() {
  return {
    x: -HUGE_SPAN / 2,
    y: -HUGE_SPAN / 2,
    w: HUGE_SPAN,
    h: HUGE_SPAN,
  };
}

