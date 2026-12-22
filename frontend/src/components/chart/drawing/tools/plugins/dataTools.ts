/** What the tools computed from chart bars (VWAP, profiles, regression, copied bars) share. */
import type { Drawing, Point } from "@/types";
import type { Projector } from "../../drawingRenderer";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import { HANDLE_RADIUS, TOL, distToSegment } from "../ToolRegistry";
import { paneBottom } from "./axisLabels";
import type { XY } from "./lineGeometry";
import { handle } from "./shared";

export function boxOf(...paths: (readonly XY[])[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let empty = true;
  for (const path of paths) {
    for (const { x, y } of path) {
      empty = false;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return empty ? null : { x: minX - TOL, y: minY - TOL, w: maxX - minX + TOL * 2, h: maxY - minY + TOL * 2 };
}

export function tracePath(g: CanvasRenderingContext2D, points: readonly XY[]) {
  points.forEach((point, index) => (index ? g.lineTo(point.x, point.y) : g.moveTo(point.x, point.y)));
}

export function drawPath(g: CanvasRenderingContext2D, points: readonly XY[]) {
  if (!points.length) return;
  g.beginPath();
  tracePath(g, points);
  g.stroke();
}

export function bodyHits(d: Drawing, points: readonly XY[], px: number, py: number): HitResult[] {
  let distance = Infinity;
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1];
    const b = points[index];
    distance = Math.min(distance, distToSegment(px, py, a.x, a.y, b.x, b.y));
  }
  return distance <= TOL ? [{ drawing: d, target: "body", distance }] : [];
}

function projected(points: readonly Point[], toX: HitTestProjector, toY: HitTestProjector) {
  return points.map((point) => ({ x: toX(point.time), y: toY(point.price) }));
}

export function pointHits(
  d: Drawing,
  points: readonly Point[],
  px: number,
  py: number,
  toX: HitTestProjector,
  toY: HitTestProjector,
): HitResult[] {
  return projected(points, toX, toY).flatMap(({ x, y }, index): HitResult[] => {
    if (x == null || y == null) return [];
    const distance = Math.hypot(px - x, py - y);
    return distance <= HANDLE_RADIUS
      ? [{ drawing: d, target: index === 0 ? "p1" : "p2", anchorIndex: index, distance }]
      : [];
  });
}

export function paintPointHandles(g: CanvasRenderingContext2D, points: readonly Point[], proj: Projector) {
  for (const { x, y } of projected(points, proj.toX, proj.toY)) {
    if (x != null && y != null) handle(g, x, y);
  }
}

/**
 * What TradingView shows while the bar range of a data tool is chosen or moved:
 * a thin grey line down the pane at each point, and for most tools one between
 * them. The data itself is computed when the pointer is released.
 */
export function paintRangeGuide(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, joined: boolean) {
  const ends = projected(d.points.slice(0, 2), proj.toX, proj.toY)
    .filter((point): point is XY => point.x != null && point.y != null);
  g.save();
  g.strokeStyle = "#808080";
  g.lineWidth = 1;
  g.setLineDash([]);
  for (const { x } of ends) {
    const column = Math.round(x) + 0.5;
    drawPath(g, [{ x: column, y: 0 }, { x: column, y: paneBottom(proj) }]);
  }
  if (joined && ends.length > 1) drawPath(g, ends);
  g.restore();
}
