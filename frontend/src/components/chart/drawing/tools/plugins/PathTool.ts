/**
 * PathTool - TradingView "Path": a series of connected straight segments, open
 * and never filled. Left/Right end (Normal | Arrow) come from the dialog; the
 * manifest defaults the right end to Arrow, so paths saved before the option
 * existed keep their single arrowhead.
 */
import type { Drawing } from "@/types";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import type { Projector } from "../../drawingRenderer";
import {
  type DrawingToolPlugin, registerTool, defaultMovePoints,
} from "../ToolRegistry";
import { applyStyle, handle, lineCapOf, pathEnds, strokeCurrentPath, strokeLineEnds } from "./shared";
import {
  anchorHits,
  anchorsFromProjected,
  boundsFromPoints,
  projectPoints,
  segmentBodyHits,
  strokeReach,
  visiblePoints,
} from "./shapeGeometry";

const plugin: DrawingToolPlugin = {
  tool: "path",
  mouseReach: strokeReach,
  minPoints: 2,
  freeform: true,
  render(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, selected: boolean) {
    const pts = d.points;
    if (pts.length < 2) return;
    const projPts = projectPoints(pts, proj.toX, proj.toY);
    if (projPts.some((p) => !p)) return;
    // Open connected segments (no closePath, no fill).
    g.save();
    applyStyle(g, d.lineStyle);
    g.beginPath();
    g.moveTo(projPts[0]!.x, projPts[0]!.y);
    for (let i = 1; i < projPts.length; i++) {
      g.lineTo(projPts[i]!.x, projPts[i]!.y);
    }
    strokeCurrentPath(g, d.lineStyle);
    g.restore();
    const width = d.lineWidth || 2;
    const past = lineCapOf(d.lineStyle) === "round" ? width / 2 : 0;
    strokeLineEnds(g, d, pathEnds(projPts.filter((p) => p !== null)), width, { past });
    if (selected)
      projPts.forEach((p) => {
        if (p) handle(g, p.x, p.y, d.color);
      });
  },
  hitTest(d: Drawing, px: number, py: number, toX: HitTestProjector, toY: HitTestProjector): HitResult[] {
    const projected = projectPoints(d.points, toX, toY);
    return [
      ...anchorHits(d, projected, px, py),
      ...segmentBodyHits(d, projected, px, py),
    ];
  },
  getAnchors(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
    return anchorsFromProjected(projectPoints(d.points, toX, toY));
  },
  movePoints: defaultMovePoints,
  boundingBox(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
    return boundsFromPoints(visiblePoints(projectPoints(d.points, toX, toY)));
  },
};

registerTool(plugin);
