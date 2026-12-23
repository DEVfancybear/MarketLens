/**
 * PolylineTool - renders and hit-tests a multi-point polyline.
 */
import type { Drawing, Point } from "@/types";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import type { Projector } from "../../drawingRenderer";
import {
  type DrawingToolPlugin,
  registerTool,
  defaultMoveAnchor,
  defaultMovePoints,
} from "../ToolRegistry";
import { shapeFill, handle, strokeCurrentPath } from "./shared";
import {
  anchorHits,
  anchorsFromProjected,
  boundsFromPoints,
  projectPoints,
  segmentBodyHits,
  strokeReach,
  visiblePoints,
} from "./shapeGeometry";

function isClosed(points: readonly Point[]): boolean {
  const first = points[0];
  const last = points.at(-1);
  return points.length > 3 && !!first && !!last &&
    first.time === last.time &&
    first.price === last.price;
}

const plugin: DrawingToolPlugin = {
  tool: "polyline",
  mouseReach: strokeReach,
  minPoints: 2,
  freeform: true,
  render(
    g: CanvasRenderingContext2D,
    d: Drawing,
    proj: Projector,
    selected: boolean,
  ) {
    const pts = d.points;
    if (pts.length < 2) return;
    const projPts = projectPoints(pts, proj.toX, proj.toY);
    if (projPts.some((p) => !p)) return;
    g.beginPath();
    g.moveTo(projPts[0]!.x, projPts[0]!.y);
    for (let i = 1; i < projPts.length; i++) {
      if (projPts[i]) g.lineTo(projPts[i]!.x, projPts[i]!.y);
    }
    const closed = isClosed(d.points);
    if (closed) g.closePath();
    const fill = shapeFill(d);
    if (closed && fill) {
      g.save();
      g.fillStyle = fill;
      g.globalAlpha = d.opacity ?? 0.2;
      g.fill();
      g.restore();
    }
    strokeCurrentPath(g, d.lineStyle);
    if (selected)
      projPts.forEach((p) => {
        if (p) handle(g, p.x, p.y, d.color);
      });
  },
  hitTest(
    d: Drawing,
    px: number,
    py: number,
    toX: HitTestProjector,
    toY: HitTestProjector,
  ): HitResult[] {
    const projected = projectPoints(d.points, toX, toY);
    return [
      ...anchorHits(d, projected, px, py),
      ...segmentBodyHits(d, projected, px, py, isClosed(d.points)),
    ];
  },
  getAnchors(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
    return anchorsFromProjected(projectPoints(d.points, toX, toY));
  },
  movePoints: defaultMovePoints,
  /** A closed shape keeps its first point twice: both move, so it stays closed. */
  moveAnchor(points, index, pointer) {
    const last = points.length - 1;
    const atSeam = isClosed(points) && (index === 0 || index === last);
    return defaultMoveAnchor(atSeam ? defaultMoveAnchor(points, 0, pointer) : points, atSeam ? last : index, pointer);
  },
  boundingBox(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
    return boundsFromPoints(visiblePoints(projectPoints(d.points, toX, toY)));
  },
};

registerTool(plugin);
