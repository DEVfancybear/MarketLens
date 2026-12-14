/** Gann Fan (hidden from the palette; kept for saved drawings). Pitchfan lives in PitchfanTool.ts. */
import { resolveGannConfig, type Drawing } from "../../../../../types";
import type { Projector } from "../../drawingRenderer";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import {
  TOL,
  defaultMovePoints,
  distToSegment,
  registerTool,
  type DrawingToolPlugin,
} from "../ToolRegistry";
import { applyStyle, canvasFont, handle, line } from "./shared";
import {
  fullViewportBounds,
  projectPoint,
  rayRenderSegment,
  raySegment,
  type Segment,
} from "./lineGeometry";
import { projectGannFan } from "./gannGeometry";
import { paneBottom, paneRight } from "./axisLabels";

function bodyHits(d: Drawing, segments: Segment[], px: number, py: number): HitResult[] {
  if (segments.length === 0) return [];
  const distance = Math.min(...segments.map((segment) => distToSegment(px, py, segment.a.x, segment.a.y, segment.b.x, segment.b.y)));
  return distance < TOL ? [{ drawing: d, target: "body", distance }] : [];
}

function gannSegments(d: Drawing, toX: HitTestProjector, toY: HitTestProjector): Segment[] {
  return projectGannFan(d, toX, toY)?.strokes.map((item) => item.segment) ?? [];
}

function renderGannFan(
  g: CanvasRenderingContext2D,
  d: Drawing,
  proj: Projector,
): void {
  const geometry = projectGannFan(d, proj.toX, proj.toY);
  if (!geometry) return;
  const config = resolveGannConfig(d.gann, "fan");
  const rendered = geometry.strokes.map((item) => ({
    ...item,
    rendered: rayRenderSegment(item.segment, proj),
  }));
  if (config.background && rendered.length > 1) {
    g.globalAlpha = d.opacity ?? 0.08;
    for (let index = 0; index < rendered.length - 1; index++) {
      const current = rendered[index];
      const next = rendered[index + 1];
      g.fillStyle = config.useOneColor
        ? d.color
        : current.color ?? d.color;
      g.beginPath();
      g.moveTo(geometry.origin.x, geometry.origin.y);
      g.lineTo(current.rendered.b.x, current.rendered.b.y);
      g.lineTo(next.rendered.b.x, next.rendered.b.y);
      g.closePath();
      g.fill();
    }
  }
  g.font = canvasFont(d.fontSize ?? 10, { weight: 500 });
  for (const item of rendered) {
    g.globalAlpha = item.opacity ?? 1;
    g.strokeStyle = config.useOneColor ? d.color : item.color ?? d.color;
    g.fillStyle = g.strokeStyle;
    g.lineWidth = item.lineWidth ?? d.lineWidth;
    applyStyle(g, item.lineStyle ?? d.lineStyle ?? "solid");
    line(g, item.rendered.a.x, item.rendered.a.y, item.rendered.b.x, item.rendered.b.y);
    if (config.labels && item.label) {
      const x = Math.max(4, Math.min(paneRight(proj) - 36, item.segment.b.x + 4));
      const y = Math.max(12, Math.min(paneBottom(proj) - 4, item.segment.b.y - 4));
      g.fillText(item.label, x, y);
    }
  }
  g.globalAlpha = 1;
}

const gannFan: DrawingToolPlugin = {
  tool: "gannFan",
  minPoints: 2,
  render(g, d, proj, selected) {
    g.save();
    renderGannFan(g, d, proj);
    if (selected) {
      for (const point of d.points.slice(0, 2)) {
        const p = projectPoint(point, proj.toX, proj.toY);
        if (p) handle(g, p.x, p.y, d.color);
      }
    }
    g.restore();
  },
  hitTest(d, px, py, toX, toY) {
    const anchors = d.points.slice(0, 2).flatMap((point, index) => {
      const p = projectPoint(point, toX, toY);
      if (!p) return [];
      const distance = Math.hypot(px - p.x, py - p.y);
      return distance <= 24
        ? [{ drawing: d, target: (index === 0 ? "p1" : "p2") as HitResult["target"], anchorIndex: index, distance }]
        : [];
    });
    return [...anchors, ...bodyHits(d, gannSegments(d, toX, toY).map((segment) => raySegment(segment)), px, py)];
  },
  movePoints: defaultMovePoints,
  boundingBox() {
    return fullViewportBounds();
  },
};

registerTool(gannFan);
