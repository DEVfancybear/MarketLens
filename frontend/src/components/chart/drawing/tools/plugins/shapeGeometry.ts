/**
 * Shared geometry helpers for shape-like drawing tools.
 *
 * These helpers keep TradingView-style shape behavior consistent across
 * Rectangle / Ellipse / Triangle / Polyline / Path / Arc / Curve tools:
 * anchors are always draggable, bodies are selectable from their lines and text
 * (never from the fill: TradingView pans the chart there, 2026-12-22), and bounding boxes include the full sampled curve rather than only raw
 * control points.
 */
import type { Drawing, Point } from "@/types";
import type { HitResult } from "../../hittest/HitTestEngine";
import { HANDLE_RADIUS, LINE_REACH, TOL, distToSegment, pointDist } from "../ToolRegistry";
import type { LineEnds } from "./shared";

export type XY = { x: number; y: number };

export function projectPoint(
  pt: Point,
  toX: (t: number) => number | null,
  toY: (v: number) => number | null,
): XY | null {
  const x = toX(pt.time);
  const y = toY(pt.price);
  return x != null && y != null ? { x, y } : null;
}

export function projectPoints(
  points: readonly Point[],
  toX: (t: number) => number | null,
  toY: (v: number) => number | null,
): Array<XY | null> {
  return points.map((pt) => projectPoint(pt, toX, toY));
}

export function visiblePoints(points: Array<XY | null>): XY[] {
  return points.filter((pt): pt is XY => pt != null);
}

export function boundsFromPoints(points: readonly XY[], pad = 0) {
  if (points.length === 0) return null;
  const xs = points.map((pt) => pt.x);
  const ys = points.map((pt) => pt.y);
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  return {
    x: left - pad,
    y: top - pad,
    w: right - left + pad * 2,
    h: bottom - top + pad * 2,
  };
}

export function vertexTarget(index: number, lastIndex: number): HitResult["target"] {
  if (index === 0) return "p1";
  if (index === lastIndex) return "p2";
  return "p0";
}

export function anchorHits(
  drawing: HitResult["drawing"],
  projected: ReadonlyArray<XY | null>,
  px: number,
  py: number,
): HitResult[] {
  const lastIndex = projected.length - 1;
  const hits: HitResult[] = [];
  for (let i = 0; i < projected.length; i++) {
    const pt = projected[i];
    if (!pt) continue;
    const distance = pointDist(px, py, pt.x, pt.y);
    if (distance <= HANDLE_RADIUS) {
      hits.push({
        drawing,
        target: vertexTarget(i, lastIndex),
        anchorIndex: i,
        distance,
      });
    }
  }
  return hits;
}

export function anchorsFromProjected(
  projected: ReadonlyArray<XY | null>,
): { index: number; x: number | null; y: number | null; target: HitResult["target"] }[] {
  const lastIndex = projected.length - 1;
  return projected.map((pt, index) => ({
    index,
    x: pt?.x ?? null,
    y: pt?.y ?? null,
    target: vertexTarget(index, lastIndex),
  }));
}

export function segmentBodyHits(
  drawing: HitResult["drawing"],
  projected: ReadonlyArray<XY | null>,
  px: number,
  py: number,
  closed = false,
): HitResult[] {
  const hits: HitResult[] = [];
  const max = closed ? projected.length : projected.length - 1;
  for (let i = 0; i < max; i++) {
    const a = projected[i];
    const b = projected[(i + 1) % projected.length];
    if (!a || !b) continue;
    const distance = distToSegment(px, py, a.x, a.y, b.x, b.y);
    if (distance < TOL) hits.push({ drawing, target: "body", distance });
  }
  return hits;
}

export function pointInPolygon(px: number, py: number, polygon: readonly XY[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    const crosses = a.y > py !== b.y > py;
    if (crosses && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/** Distance to an ellipse outline from a point relative to its centre (exact near the outline). */
export function ellipseDistance(x: number, y: number, rx: number, ry: number): number {
  if (rx <= 0 || ry <= 0) return distToSegment(x, y, -rx, -ry, rx, ry);
  const normalized = Math.hypot(x / rx, y / ry);
  if (normalized < 1e-6) return Math.min(rx, ry);
  return (Math.abs(normalized - 1) * normalized) / Math.hypot(x / rx ** 2, y / ry ** 2);
}

/** One Bézier piece of a curve: its start, one or two control points, its end. */
export type Bezier = readonly [XY, XY, XY] | readonly [XY, XY, XY, XY];

const bezierAt = (piece: Bezier): ((t: number) => XY) =>
  piece.length === 3 ? quadraticAt(...piece) : cubicAt(...piece);

/**
 * The smooth curve TradingView's Curve and Double curve draw through their
 * points (2026-12-23): at every inner point it runs parallel to the line
 * between that point's neighbours.
 */
export function curveThrough(points: readonly XY[]): Bezier[] {
  const last = points.length - 1;
  const beside = (index: number, side: 1 | -1): XY[] => (index === 0 || index === last ? [] : [{
    x: points[index].x + (side * (points[index + 1].x - points[index - 1].x)) / 4,
    y: points[index].y + (side * (points[index + 1].y - points[index - 1].y)) / 4,
  }]);
  return points.slice(1).map((to, index) =>
    [points[index], ...beside(index, 1), ...beside(index + 1, -1), to] as unknown as Bezier);
}

/** Curve that only leans on its inner points: how curves and strokes were drawn before 2026-12. */
export function curveAlong(points: readonly XY[]): Bezier[] {
  let from = points[0];
  return points.slice(1).map((point, index) => {
    const next = points[index + 2];
    const to = next ? midpoint(point, next) : point;
    const piece = [from, next ? point : midpoint(from, point), to] as const;
    from = to;
    return piece;
  });
}

export const midpoint = (a: XY, b: XY): XY => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Adds the curve to the current path, from its first point. */
export function traceCurve(g: CanvasRenderingContext2D, curve: readonly Bezier[]): void {
  g.moveTo(curve[0][0].x, curve[0][0].y);
  for (const piece of curve) {
    if (piece.length === 3) g.quadraticCurveTo(piece[1].x, piece[1].y, piece[2].x, piece[2].y);
    else g.bezierCurveTo(piece[1].x, piece[1].y, piece[2].x, piece[2].y, piece[3].x, piece[3].y);
  }
}

/** Adds straight lines through the points to the current path, from the first one. */
export function traceLines(g: CanvasRenderingContext2D, points: readonly XY[]): void {
  points.forEach(({ x, y }, index) => (index === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
}

/** The curve as short straight steps, for its reach and its click area. */
export const sampleCurve = (curve: readonly Bezier[]): XY[] =>
  [curve[0][0], ...curve.flatMap((piece) => samplePiece(piece).slice(1))];

function samplePiece(piece: Bezier): XY[] {
  const at = bezierAt(piece);
  const count = adaptiveSampleCount(piece);
  return Array.from({ length: count + 1 }, (_, index) => at(index / count));
}

/** The two tips of a curve, each with a point just inside it. */
export const curveEnds = (curve: readonly Bezier[]): LineEnds => {
  const last = curve[curve.length - 1];
  return [
    { tip: curve[0][0], from: bezierAt(curve[0])(0.001) },
    { tip: last[last.length - 1], from: bezierAt(last)(0.999) },
  ];
};

/**
 * "Extend" of a curve: from each chosen end on, its last piece keeps running
 * until it leaves the pane. Each tail starts at the end it continues.
 */
export function curveTails(
  curve: readonly Bezier[],
  extend: string | undefined,
  pane: { width: number; height: number },
): XY[][] {
  const margin = Math.max(pane.width, pane.height);
  const inside = ({ x, y }: XY) =>
    x > -margin && x < pane.width + margin && y > -margin && y < pane.height + margin;
  const tail = (piece: Bezier, from: 0 | 1): XY[] => {
    const at = bezierAt(piece);
    const step = (from ? 1 : -1) / adaptiveSampleCount(piece);
    const points = [at(from)];
    while (points.length < 4096 && inside(points[points.length - 1])) points.push(at(from + points.length * step));
    return points;
  };
  return [
    ...(extend === "left" || extend === "both" ? [tail(curve[0], 0)] : []),
    ...(extend === "right" || extend === "both" ? [tail(curve[curve.length - 1], 1)] : []),
  ];
}

export function quadraticAt(a: XY, c: XY, b: XY): (t: number) => XY {
  return (t) => {
    const mt = 1 - t;
    return {
      x: mt * mt * a.x + 2 * mt * t * c.x + t * t * b.x,
      y: mt * mt * a.y + 2 * mt * t * c.y + t * t * b.y,
    };
  };
}

export function cubicAt(p0: XY, p1: XY, p2: XY, p3: XY): (t: number) => XY {
  return (t) => {
    const mt = 1 - t;
    const a = mt * mt * mt;
    const b = 3 * mt * mt * t;
    const c = 3 * mt * t * t;
    const d = t * t * t;
    return {
      x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
      y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
    };
  };
}

const CURVE_SAMPLE_STEP_CSS_PX = 8;
const MIN_CURVE_SAMPLES = 12;
const MAX_CURVE_SAMPLES = 128;

function adaptiveSampleCount(points: readonly XY[]): number {
  let controlNetLength = 0;
  for (let index = 0; index < points.length - 1; index++) {
    controlNetLength += Math.hypot(
      points[index + 1].x - points[index].x,
      points[index + 1].y - points[index].y,
    );
  }
  return Math.max(
    MIN_CURVE_SAMPLES,
    Math.min(MAX_CURVE_SAMPLES, Math.ceil(controlNetLength / CURVE_SAMPLE_STEP_CSS_PX)),
  );
}

/** A sample of a freehand stroke on screen, with the line width there. */
export interface StrokeSample extends XY { readonly width: number }

const mix = (a: StrokeSample, b: StrokeSample, share: number): StrokeSample => ({
  x: a.x + (b.x - a.x) * share,
  y: a.y + (b.y - a.y) * share,
  width: a.width + (b.width - a.width) * share,
});

/** TradingView's own smoothing of Brush and Highlighter. */
const STROKE_REACH = 5;

/**
 * A freehand stroke as TradingView smooths it (2026-12-23, the same line to
 * half a pixel on 22 strokes): longer stretches between two samples are cut
 * into up to 5 steps of at least 5 px, then every step moves to the average of
 * the 5 steps to either side. The stroke still ends on its last sample.
 */
export function smoothStroke(samples: readonly StrokeSample[], reach = STROKE_REACH): StrokeSample[] {
  const end = samples[samples.length - 1];
  const steps = [samples[0]];
  for (let index = 1; index < samples.length; index++) {
    const from = samples[index - 1], to = samples[index];
    const cuts = Math.min(reach, Math.floor(Math.hypot(to.x - from.x, to.y - from.y) / reach));
    for (let cut = 0; cut < cuts - 1; cut++) steps.push(mix(from, to, cut / cuts));
    if (cuts) steps.push(to);
  }
  steps.push(end);
  const last = steps.length - 1;
  return steps.map((_, index) => {
    if (index === last) return end;
    let x = 0, y = 0, width = 0;
    for (let away = 0; away < reach; away++) {
      const before = steps[Math.max(0, index - away)], after = steps[Math.min(last, index + away)];
      x += before.x + after.x;
      y += before.y + after.y;
      width += before.width + after.width;
    }
    return { x: x / (2 * reach), y: y / (2 * reach), width: width / (2 * reach) };
  });
}

/** `mouseReach` of closed shapes and curves: as near to a wide line as to a thin one (TradingView, 2026-12-23). */
export const outlineReach = () => LINE_REACH;

/** `mouseReach` of paths and strokes: all over a wide line, but no further. */
export const strokeReach = (d: Pick<Drawing, "lineWidth">) => Math.max(LINE_REACH, (d.lineWidth || 0) / 2);

export function strokeHitTolerance(lineWidth = 1.5): number {
  return Math.max(TOL, Math.max(0, lineWidth) / 2 + 6);
}

/** Shortest distance from a point to straight lines through the points. */
export function distanceToLines(points: readonly XY[], px: number, py: number): number {
  let best = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    best = Math.min(best, distToSegment(px, py, points[i].x, points[i].y, points[i + 1].x, points[i + 1].y));
  }
  return best;
}

export function curveBodyHits(
  drawing: HitResult["drawing"],
  samples: readonly XY[],
  px: number,
  py: number,
  tolerance = TOL,
): HitResult[] {
  const distance = distanceToLines(samples, px, py);
  return distance < tolerance ? [{ drawing, target: "body", distance }] : [];
}
