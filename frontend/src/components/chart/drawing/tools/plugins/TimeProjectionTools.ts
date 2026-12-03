/** Phase 8 Wave A cyclic lines (Fib Time Zone lives in FibTimeTools.ts). */
import type { Drawing } from "@/types";
import type { Projector } from "../../drawingRenderer";
import type { HitResult } from "../../hittest/HitTestEngine";
import { TOL, defaultMovePoints, registerTool, type DrawingToolPlugin } from "../ToolRegistry";
import { handle, line } from "./shared";
import { fullViewportBounds, projectTwoPoints, twoPointAnchorHits } from "./lineGeometry";

const MAX_CYCLIC_LINES = 512;

const cyclicLines: DrawingToolPlugin = {
  tool: "cyclicLines",
  minPoints: 2,
  render(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, selected: boolean) {
    const source = projectTwoPoints(d, proj.toX, proj.toY);
    if (!source) return;
    const step = source.b.x - source.a.x;
    if (Math.abs(step) < 0.5) return;
    const available = step > 0 ? proj.width - source.a.x : source.a.x;
    const count = Math.min(MAX_CYCLIC_LINES, Math.max(2, Math.ceil(Math.max(0, available) / Math.abs(step)) + 1));
    g.save();
    g.strokeStyle = d.color;
    g.lineWidth = d.lineWidth;
    for (let index = 0; index < count; index++) {
      const x = source.a.x + step * index;
      if (x < -20 || x > proj.width + 20) continue;
      line(g, x, 0, x, proj.height);
    }
    if (selected) {
      handle(g, source.a.x, source.a.y, d.color);
      handle(g, source.b.x, source.b.y, d.color);
    }
    g.restore();
  },
  hitTest(d, px, py, toX, toY): HitResult[] {
    const source = projectTwoPoints(d, toX, toY);
    if (!source) return [];
    const anchors = twoPointAnchorHits(d, source, px, py);
    let distance = Infinity;
    const step = source.b.x - source.a.x;
    if (Math.abs(step) >= 0.5) {
      const index = Math.round((px - source.a.x) / step);
      if (index >= 0 && index < MAX_CYCLIC_LINES) distance = Math.abs(px - (source.a.x + step * index));
    }
    return distance < TOL ? [...anchors, { drawing: d, target: "body", distance }] : anchors;
  },
  movePoints: defaultMovePoints,
  boundingBox() {
    return fullViewportBounds();
  },
};

registerTool(cyclicLines);
