/**
 * Pitchfan (tradingview.com, measured 2026-12-14). A is the pivot; B and C
 * span the handle, M is their midpoint. The median ray leaves A through M,
 * and every enabled level v adds two rays from A through M ± v·(C − B)/2, so
 * level 1 passes through B and C. Rays run past the pane, the B-C segment is
 * drawn in the median colour, and neighbouring rays on each side are filled
 * with the outer level's colour (the first band starts at the median). No
 * labels; three handles.
 */
import type { Drawing, FibLevelConfig } from "@/types";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";
import type { Projector } from "../../drawingRenderer";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import {
  TOL,
  defaultMovePoints,
  distToSegment,
  registerTool,
  type DrawingToolPlugin,
} from "../ToolRegistry";
import { applyStyle, handle, strokeSegment } from "./shared";
import { paneEdges } from "./axisLabels";
import { extendInPane, fullViewportBounds, raySegment } from "./lineGeometry";
import { anchorHits, anchorsFromProjected, projectPoints, type XY } from "./shapeGeometry";
import { enabledFibLevels, fibLevelColor, paintFanRays } from "./fibGeometry";

interface PitchfanRay {
  level: FibLevelConfig;
  color: string;
  /** Where the ray crosses the line B-C. */
  through: XY;
}

/** Pitchfan rays for a projected A, B, C (exported for the unit tests). */
export function pitchfanGeometry(drawing: Drawing, a: XY, b: XY, c: XY) {
  const middle = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 };
  const half = { x: (c.x - b.x) / 2, y: (c.y - b.y) / 2 };
  const side = (sign: 1 | -1): PitchfanRay[] =>
    enabledFibLevels(drawing)
      .map((level) => ({
        level,
        color: fibLevelColor(drawing, level),
        through: { x: middle.x + sign * level.value * half.x, y: middle.y + sign * level.value * half.y },
      }))
      .sort((left, right) => left.level.value - right.level.value);
  return { middle, toB: side(-1), toC: side(1) };
}

function project(drawing: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
  const anchors = projectPoints(drawing.points.slice(0, 3), toX, toY);
  const [a, b, c] = anchors;
  return { anchors, a, b, c };
}

function render(g: CanvasRenderingContext2D, drawing: Drawing, proj: Projector, selected: boolean) {
  const { anchors, a, b, c } = project(drawing, proj.toX, proj.toY);
  g.save();
  const pane = paneEdges(proj);
  g.beginPath();
  g.rect(0, 0, pane.right, pane.bottom);
  g.clip();
  if (a && b) {
    const shape = c ? pitchfanGeometry(drawing, a, b, c) : null;
    // Before the third click the median runs through the second point.
    const middle = shape?.middle ?? b;
    const style = resolveDrawingProperty(drawing, "lineStyle") ?? "solid";
    g.strokeStyle = drawing.color;
    g.lineWidth = drawing.lineWidth;
    applyStyle(g, style);
    strokeSegment(g, a, extendInPane({ a, b: middle }, "right", pane).b, style);
    if (c) strokeSegment(g, b, c, style);
    if (shape) {
      for (const rays of [shape.toC, shape.toB]) paintFanRays(g, drawing, a, rays, pane, middle);
    }
  }
  g.restore();
  if (selected) {
    for (const point of anchors) if (point) handle(g, point.x, point.y, drawing.color);
  }
}

function hitTest(
  drawing: Drawing,
  px: number,
  py: number,
  toX: HitTestProjector,
  toY: HitTestProjector,
): HitResult[] {
  const { anchors, a, b, c } = project(drawing, toX, toY);
  const hits = anchorHits(drawing, anchors, px, py);
  if (!a || !b) return hits;
  let distance = Infinity;
  if (!c) {
    distance = distToSegment(px, py, a.x, a.y, b.x, b.y);
  } else {
    const shape = pitchfanGeometry(drawing, a, b, c);
    distance = distToSegment(px, py, b.x, b.y, c.x, c.y);
    for (const through of [shape.middle, ...[...shape.toB, ...shape.toC].map((ray) => ray.through)]) {
      const far = raySegment({ a, b: through }).b;
      distance = Math.min(distance, distToSegment(px, py, a.x, a.y, far.x, far.y));
    }
  }
  return distance < TOL ? [...hits, { drawing, target: "body", distance }] : hits;
}

const pitchfan: DrawingToolPlugin = {
  tool: "pitchfan",
  minPoints: 3,
  previewPoints: 2,
  maxPoints: 3,
  render,
  hitTest,
  getAnchors(drawing, toX, toY) {
    return anchorsFromProjected(projectPoints(drawing.points.slice(0, 3), toX, toY));
  },
  movePoints: defaultMovePoints,
  // The rays leave the pane: never cull the object.
  boundingBox() {
    return fullViewportBounds();
  },
};

registerTool(pitchfan);
