/**
 * DoubleCurveTool - TradingView-style 4-point double (S) curve.
 *
 *   points[0] = start, points[1] & points[2] = control points, points[3] = end.
 *
 * Rendered as a cubic Bezier. The two control points create the characteristic
 * S-shape. Before all 4 points are placed it previews as a polyline.
 * Background, Arrow ends and Extend (the cubic continues past its ends) follow
 * TradingView's Double curve dialog; see `renderOpenCurve`.
 */
import type { Drawing } from "@/types";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import type { Projector } from "../../drawingRenderer";
import {
  type DrawingToolPlugin,
  registerTool,
  defaultMovePoints,
} from "../ToolRegistry";
import { handle, shapeFill } from "./shared";
import { renderOpenCurve } from "./openCurve";
import {
  anchorHits,
  anchorsFromProjected,
  boundsFromPoints,
  cubicAt,
  curveBodyHits,
  curveExtendOf,
  polygonBodyHits,
  projectPoints,
  sampleParametricCurve,
  strokeHitTolerance,
  visiblePoints,
  type XY,
} from "./shapeGeometry";

/** Pane-independent extent for hit testing and culling extended curves. */
const HIT_BOUNDS = { width: 4096, height: 4096 };

function doubleCurveGeometry(d: Drawing, points: XY[], bounds: { width: number; height: number }) {
  if (points.length < 4) return { samples: points, body: points };
  return sampleParametricCurve(
    cubicAt(points[0], points[1], points[2], points[3]),
    bounds,
    curveExtendOf(d.extend),
  );
}

const plugin: DrawingToolPlugin = {
  tool: "doubleCurve",
  minPoints: 2,
  maxPoints: 4,
  render(
    g: CanvasRenderingContext2D,
    d: Drawing,
    proj: Projector,
    selected: boolean,
  ) {
    const pts = visiblePoints(projectPoints(d.points, proj.toX, proj.toY));
    if (pts.length < 2) return;
    renderOpenCurve(g, d, doubleCurveGeometry(d, pts, proj));
    if (selected) pts.forEach((p) => handle(g, p.x, p.y, d.color));
  },
  hitTest(
    d: Drawing,
    px: number,
    py: number,
    toX: HitTestProjector,
    toY: HitTestProjector,
  ): HitResult[] {
    const projected = projectPoints(d.points, toX, toY);
    const { samples, body } = doubleCurveGeometry(d, visiblePoints(projected), HIT_BOUNDS);
    return [
      ...anchorHits(d, projected, px, py),
      ...curveBodyHits(d, samples, px, py, strokeHitTolerance(d.lineWidth)),
      ...(shapeFill(d) && body.length > 2 ? polygonBodyHits(d, body, px, py) : []),
    ];
  },
  movePoints: defaultMovePoints,
  getAnchors(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
    return anchorsFromProjected(projectPoints(d.points, toX, toY));
  },
  boundingBox(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
    return boundsFromPoints(
      doubleCurveGeometry(d, visiblePoints(projectPoints(d.points, toX, toY)), HIT_BOUNDS).samples,
      Math.max(1, (d.lineWidth ?? 1.5) / 2),
    );
  },
};

registerTool(plugin);
