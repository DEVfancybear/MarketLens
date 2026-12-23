/**
 * TriangleTool - renders and hit-tests a 3-point triangle.
 */
import type { Drawing } from "@/types";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import type { Projector } from "../../drawingRenderer";
import {
  type DrawingToolPlugin,
  registerTool,
  defaultMovePoints,
} from "../ToolRegistry";
import { shapeFill, handle, strokeCurrentPath } from "./shared";
import { attachText, shapeTextPlacement } from "./attachedText";
import {
  anchorHits,
  anchorsFromProjected,
  boundsFromPoints,
  outlineReach,
  projectPoints,
  segmentBodyHits,
  visiblePoints,
} from "./shapeGeometry";

const plugin: DrawingToolPlugin = {
  tool: "triangle",
  mouseReach: outlineReach,
  minPoints: 3,
  maxPoints: 3,
  render(
    g: CanvasRenderingContext2D,
    d: Drawing,
    proj: Projector,
    selected: boolean,
  ) {
    const pts = d.points.slice(0, 3);
    const projPts = projectPoints(pts, proj.toX, proj.toY);
    if (projPts.some((p) => !p)) return;
    g.beginPath();
    g.moveTo(projPts[0]!.x, projPts[0]!.y);
    for (let i = 1; i < projPts.length; i++)
      g.lineTo(projPts[i]!.x, projPts[i]!.y);
    g.closePath();
    const fill = shapeFill(d);
    if (fill) {
      g.save();
      g.globalAlpha = d.opacity ?? 0.15;
      g.fillStyle = fill;
      g.fill();
      g.restore();
    }
    strokeCurrentPath(g, d.lineStyle);
    const xs = projPts.map((p) => p!.x);
    const ys = projPts.map((p) => p!.y);
    const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
    attachText(g, d, () => shapeTextPlacement(d, { x: (left + right) / 2, y: (top + bottom) / 2, width: right - left, height: bottom - top })).paint();
    if (selected) projPts.forEach((p) => handle(g, p!.x, p!.y, d.color));
  },
  hitTest(
    d: Drawing,
    px: number,
    py: number,
    toX: HitTestProjector,
    toY: HitTestProjector,
  ): HitResult[] {
    const projected = projectPoints(d.points.slice(0, 3), toX, toY);
    return [
      ...anchorHits(d, projected, px, py),
      ...segmentBodyHits(d, projected, px, py, true),
    ];
  },
  getAnchors(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
    return anchorsFromProjected(projectPoints(d.points.slice(0, 3), toX, toY));
  },
  movePoints: defaultMovePoints,
  boundingBox(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
    return boundsFromPoints(
      visiblePoints(projectPoints(d.points.slice(0, 3), toX, toY)),
    );
  },
};

registerTool(plugin);
