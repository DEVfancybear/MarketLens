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
import { applyStyle, handle } from "./shared";
import { paneBottom, paneRight } from "./axisLabels";
import { fullViewportBounds } from "./lineGeometry";
import { anchorHits, anchorsFromProjected, projectPoints, type XY } from "./shapeGeometry";
import { enabledFibLevels, fibFillAlpha, fibLevelColor, setFibLevelStroke } from "./fibGeometry";

const RAY_SPAN = 100000;

interface PitchfanRay {
  level: FibLevelConfig;
  color: string;
  far: XY;
}

function farPoint(a: XY, through: XY): XY | null {
  const length = Math.hypot(through.x - a.x, through.y - a.y);
  if (length < 1e-9) return null;
  return {
    x: a.x + ((through.x - a.x) / length) * RAY_SPAN,
    y: a.y + ((through.y - a.y) / length) * RAY_SPAN,
  };
}

/** Pitchfan rays for a projected A, B, C (exported for the unit tests). */
export function pitchfanGeometry(drawing: Drawing, a: XY, b: XY, c: XY) {
  const middle = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 };
  const half = { x: (c.x - b.x) / 2, y: (c.y - b.y) / 2 };
  const side = (sign: 1 | -1): PitchfanRay[] =>
    enabledFibLevels(drawing).flatMap((level) => {
      const far = farPoint(a, {
        x: middle.x + sign * level.value * half.x,
        y: middle.y + sign * level.value * half.y,
      });
      return far ? [{ level, color: fibLevelColor(drawing, level), far }] : [];
    }).sort((left, right) => left.level.value - right.level.value);
  return { middle, median: farPoint(a, middle), toB: side(-1), toC: side(1) };
}

function project(drawing: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
  const anchors = projectPoints(drawing.points.slice(0, 3), toX, toY);
  const [a, b, c] = anchors;
  return { anchors, a, b, c };
}

function setMedianStroke(g: CanvasRenderingContext2D, drawing: Drawing) {
  g.strokeStyle = drawing.color;
  g.lineWidth = drawing.lineWidth;
  applyStyle(g, resolveDrawingProperty(drawing, "lineStyle") ?? "solid");
}

function fillSide(g: CanvasRenderingContext2D, a: XY, median: XY, rays: readonly PitchfanRay[]) {
  let inner = median;
  for (const ray of rays) {
    g.fillStyle = ray.color;
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(inner.x, inner.y);
    g.lineTo(ray.far.x, ray.far.y);
    g.closePath();
    g.fill();
    inner = ray.far;
  }
}

function render(g: CanvasRenderingContext2D, drawing: Drawing, proj: Projector, selected: boolean) {
  const { anchors, a, b, c } = project(drawing, proj.toX, proj.toY);
  g.save();
  g.beginPath();
  g.rect(0, 0, paneRight(proj), paneBottom(proj));
  g.clip();
  if (a && b && !c) {
    // Creation preview before the third click: the A-B handle.
    setMedianStroke(g, drawing);
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
    g.stroke();
  }
  if (a && b && c) {
    const shape = pitchfanGeometry(drawing, a, b, c);
    const alpha = fibFillAlpha(drawing);
    if (alpha > 0 && shape.median) {
      g.globalAlpha = alpha;
      fillSide(g, a, shape.median, shape.toB);
      fillSide(g, a, shape.median, shape.toC);
      g.globalAlpha = 1;
    }
    for (const ray of [...shape.toB, ...shape.toC]) {
      setFibLevelStroke(g, drawing, ray.level);
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(ray.far.x, ray.far.y);
      g.stroke();
    }
    setMedianStroke(g, drawing);
    g.beginPath();
    if (shape.median) {
      g.moveTo(a.x, a.y);
      g.lineTo(shape.median.x, shape.median.y);
    }
    g.moveTo(b.x, b.y);
    g.lineTo(c.x, c.y);
    g.stroke();
  }
  g.setLineDash([]);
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
    const rays = [...shape.toB, ...shape.toC].map((ray) => ray.far);
    if (shape.median) rays.push(shape.median);
    for (const far of rays) distance = Math.min(distance, distToSegment(px, py, a.x, a.y, far.x, far.y));
  }
  return distance < TOL ? [...hits, { drawing, target: "body", distance }] : hits;
}

const pitchfan: DrawingToolPlugin = {
  tool: "pitchfan",
  minPoints: 3,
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
