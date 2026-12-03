/**
 * CurveTool - TradingView "Curve": two clicks place the ends and a third
 * anchor (stored between them: [start, through, end]) is derived at creation
 * (`creationDerivedPoint: "curve-through"`); the curve is the parabola through
 * all three. Supports Background, Arrow ends and Extend (the parabola
 * continues past its ends). Curves drawn before 2026-12 kept every click
 * (more than three anchors) and still render as a smooth midpoint curve.
 */
import type { Drawing } from "@/types";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import type { Projector } from "../../drawingRenderer";
import {
  type DrawingToolPlugin, registerTool, defaultMovePoints,
} from "../ToolRegistry";
import { handle, shapeFill } from "./shared";
import { renderOpenCurve } from "./openCurve";
import {
  anchorHits,
  anchorsFromProjected,
  boundsFromPoints,
  curveBodyHits,
  curveBulgePoint,
  curveExtendOf,
  polygonBodyHits,
  projectPoints,
  quadControlThroughPoint,
  quadraticAt,
  sampleParametricCurve,
  sampleSmoothCurve,
  strokeHitTolerance,
  visiblePoints,
  type XY,
} from "./shapeGeometry";

/** Pane-independent extent for hit testing and culling extended curves. */
const HIT_BOUNDS = { width: 4096, height: 4096 };

function curveGeometry(d: Drawing, pts: XY[], bounds: { width: number; height: number }) {
  if (pts.length > 3) {
    const body = sampleSmoothCurve(pts);
    return { samples: body, body };
  }
  const [a, through, b] = pts.length === 2
    ? [pts[0], curveBulgePoint(pts[0], pts[1]), pts[1]]
    : pts;
  const at = quadraticAt(a, quadControlThroughPoint(a, b, through), b);
  return sampleParametricCurve(at, bounds, curveExtendOf(d.extend));
}

const plugin: DrawingToolPlugin = {
  tool: "curve",
  minPoints: 2,
  render(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, selected: boolean) {
    const projPts = visiblePoints(projectPoints(d.points, proj.toX, proj.toY));
    if (projPts.length < 2) return;
    renderOpenCurve(g, d, curveGeometry(d, projPts, proj));
    if (selected) projPts.forEach((p) => handle(g, p.x, p.y, d.color));
  },
  hitTest(d: Drawing, px: number, py: number, toX: HitTestProjector, toY: HitTestProjector): HitResult[] {
    const projected = projectPoints(d.points, toX, toY);
    const pts = visiblePoints(projected);
    if (pts.length < 2) return anchorHits(d, projected, px, py);
    const { samples, body } = curveGeometry(d, pts, HIT_BOUNDS);
    return [
      ...anchorHits(d, projected, px, py),
      ...curveBodyHits(d, samples, px, py, strokeHitTolerance(d.lineWidth)),
      ...(shapeFill(d) ? polygonBodyHits(d, body, px, py) : []),
    ];
  },
  getAnchors(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
    return anchorsFromProjected(projectPoints(d.points, toX, toY));
  },
  movePoints: defaultMovePoints,
  boundingBox(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
    const pts = visiblePoints(projectPoints(d.points, toX, toY));
    if (pts.length < 2) return boundsFromPoints(pts);
    return boundsFromPoints(
      curveGeometry(d, pts, HIT_BOUNDS).samples,
      Math.max(1, (d.lineWidth ?? 1.5) / 2),
    );
  },
};

registerTool(plugin);
