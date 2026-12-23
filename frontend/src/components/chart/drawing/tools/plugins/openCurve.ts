/**
 * Curve and Double curve: two clicks place the ends, the tool adds the points
 * between them (TradingView, 2026-12-23). They share everything but those
 * points: a smooth curve through all of them, optional Background between the
 * curve and its chord, Arrow line ends along the tangents and Extend.
 */
import type { Drawing, Point } from "@/types";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";
import type { HitTestProjector } from "../../hittest/HitTestEngine";
import { type DrawingToolPlugin, defaultMovePoints } from "../ToolRegistry";
import { applyStyle, fillCurrentPath, handles, shapeFill, strokeLineEnds } from "./shared";
import {
  anchorHits,
  anchorsFromProjected,
  boundsFromPoints,
  curveBodyHits,
  curveEnds,
  curveTails,
  curveThrough,
  outlineReach,
  projectPoints,
  sampleCurve,
  strokeHitTolerance,
  traceCurve,
  traceLines,
  visiblePoints,
  type Bezier,
  type XY,
} from "./shapeGeometry";

interface OpenCurveOptions {
  readonly tool: "curve" | "doubleCurve";
  /** The points between two ends, on screen: y counts from the top of the pane. */
  readonly between: (a: XY, b: XY) => XY[];
  /** The curve of a drawing without `pointOrder`: its points run along it, start to end. */
  readonly legacyCurve: (points: readonly XY[]) => Bezier[];
}

/** Pane-independent extent for hit testing and culling extended curves. */
const HIT_PANE = { width: 4096, height: 4096 };

export function createOpenCurveTool({ tool, between, legacyCurve }: OpenCurveOptions): DrawingToolPlugin {
  const curveOf = (d: Drawing, points: readonly XY[]): Bezier[] | null => {
    const [a, b, ...inner] = points;
    if (!b) return null;
    if (points.length === 2) return curveThrough([a, ...between(a, b), b]);
    return d.pointOrder === "ends-first" ? curveThrough([a, ...inner, b]) : legacyCurve(points);
  };
  const project = (d: Drawing, toX: HitTestProjector, toY: HitTestProjector) => {
    const points = projectPoints(d.points, toX, toY);
    return { points, curve: curveOf(d, visiblePoints(points)) };
  };
  /** The curve and its extensions as straight steps. */
  const reachOf = (d: Drawing, curve: readonly Bezier[]): XY[][] =>
    [sampleCurve(curve), ...curveTails(curve, d.extend, HIT_PANE)];

  return {
    tool,
    minPoints: 2,
    mouseReach: outlineReach,
    render(g, d, proj, selected) {
      const { points, curve } = project(d, proj.toX, proj.toY);
      if (!curve) return;
      g.save();
      g.beginPath();
      traceCurve(g, curve);
      fillCurrentPath(g, shapeFill(d), resolveDrawingProperty(d, "opacity") ?? 0.2);
      applyStyle(g, d.lineStyle);
      g.lineCap = "round";
      g.beginPath();
      traceCurve(g, curve);
      for (const tail of curveTails(curve, d.extend, proj)) traceLines(g, tail);
      g.stroke();
      g.restore();
      strokeLineEnds(g, d, curveEnds(curve), d.lineWidth || 2, { cap: "round" });
      if (selected) handles(g, visiblePoints(points));
    },
    hitTest(d, px, py, toX, toY) {
      const { points, curve } = project(d, toX, toY);
      return [
        ...anchorHits(d, points, px, py),
        ...(curve ? reachOf(d, curve) : [])
          .flatMap((part) => curveBodyHits(d, part, px, py, strokeHitTolerance(d.lineWidth))),
      ];
    },
    getAnchors: (d, toX, toY) => anchorsFromProjected(projectPoints(d.points, toX, toY)),
    movePoints: defaultMovePoints,
    completePoints(points, { toX, toY, fromXY, paneTop }) {
      const [a, b] = projectPoints(points, toX, (price) => {
        const y = toY(price);
        return y == null ? null : y - paneTop;
      });
      if (points.length !== 2 || !a || !b) return points;
      const inner = between(a, b).map(({ x, y }) => fromXY(x, y + paneTop, true));
      return inner.every((point): point is Point => point !== null) ? [...points, ...inner] : points;
    },
    boundingBox(d, toX, toY) {
      const { points, curve } = project(d, toX, toY);
      return boundsFromPoints(
        curve ? reachOf(d, curve).flat() : visiblePoints(points),
        Math.max(1, (d.lineWidth ?? 1.5) / 2),
      );
    },
  };
}
