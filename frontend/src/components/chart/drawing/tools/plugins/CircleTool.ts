/**
 * CircleTool — center + radius anchor circle.
 */
import type { Drawing } from "@/types";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import type { Projector } from "../../drawingRenderer";
import {
  type DrawingToolPlugin, registerTool, defaultMovePoints,
  HANDLE_RADIUS, TOL, pointDist,
} from "../ToolRegistry";
import { shapeFill, handle } from "./shared";
import { attachText, shapeTextPlacement } from "./attachedText";

const plugin: DrawingToolPlugin = {
  tool: "circle",
  previewHandles: ["live"],
  handleUnderText: "p1",
  minPoints: 2,
  render(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, selected: boolean) {
    const x1 = proj.toX(d.points[0].time), y1 = proj.toY(d.points[0].price);
    const x2 = proj.toX(d.points[1].time), y2 = proj.toY(d.points[1].price);
    if (x1 == null || y1 == null || x2 == null || y2 == null) return;
    const r = Math.hypot(x2 - x1, y2 - y1);
    g.beginPath();
    g.arc(x1, y1, r, 0, Math.PI * 2);
    const fill = shapeFill(d);
    if (fill) {
      g.save();
      g.fillStyle = fill;
      g.globalAlpha = d.opacity ?? 0.3;
      g.fill();
      g.globalAlpha = 1;
      g.restore();
    }
    g.stroke();
    const text = attachText(g, d, () => shapeTextPlacement(d, { x: x1, y: y1, width: r * 2, height: r * 2 }));
    text.paint();
    if (!selected) return;
    if (!text.shown) handle(g, x1, y1, d.color);
    handle(g, x2, y2, d.color);
  },
  hitTest(d: Drawing, px: number, py: number, toX: HitTestProjector, toY: HitTestProjector): HitResult[] {
    const results: HitResult[] = [];
    const x1 = toX(d.points[0].time), y1 = toY(d.points[0].price);
    const x2 = toX(d.points[1].time), y2 = toY(d.points[1].price);
    if (x1 == null || y1 == null || x2 == null || y2 == null) return results;
    if (pointDist(px, py, x1, y1) <= HANDLE_RADIUS) results.push({ drawing: d, target: "p1", anchorIndex: 0, distance: pointDist(px, py, x1, y1) });
    if (pointDist(px, py, x2, y2) <= HANDLE_RADIUS) results.push({ drawing: d, target: "p2", anchorIndex: 1, distance: pointDist(px, py, x2, y2) });
    const r = pointDist(x2, y2, x1, y1);
    const distance = Math.abs(pointDist(px, py, x1, y1) - r);
    if (distance < TOL) results.push({ drawing: d, target: "body", distance });
    return results;
  },
  isInside(d, px, py, toX, toY) {
    const box = plugin.boundingBox(d, toX, toY);
    return !!box && pointDist(px, py, box.x + box.w / 2, box.y + box.h / 2) <= box.w / 2;
  },
  movePoints: defaultMovePoints,
  boundingBox(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
    const x1 = toX(d.points[0].time), y1 = toY(d.points[0].price);
    const x2 = toX(d.points[1].time), y2 = toY(d.points[1].price);
    if (x1 == null || y1 == null || x2 == null || y2 == null) return null;
    const r = Math.hypot(x2 - x1, y2 - y1);
    return { x: x1 - r, y: y1 - r, w: r * 2, h: r * 2 };
  },
};

registerTool(plugin);
