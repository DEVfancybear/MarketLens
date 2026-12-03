/**
 * Fib Spiral (TradingView, measured 2026-12-03): a golden logarithmic spiral
 * with its pole on A that passes through B, r(θ) = |AB| · φ^(Δθ / (π/2)).
 * It winds outward clockwise on screen ("Counterclockwise" mirrors it), from
 * a sub-pixel radius near A out past the pane, and an infinite ray A→B is
 * drawn with it. One cyan 2px line by default (manifest).
 */
import type { Drawing } from "@/types";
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
import { fullViewportBounds } from "./lineGeometry";
import {
  anchorHits,
  anchorsFromProjected,
  curveBodyHits,
  projectPoints,
  strokeHitTolerance,
  type XY,
} from "./shapeGeometry";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";

const GOLDEN_RATIO = (1 + Math.sqrt(5)) / 2;
const QUARTER_TURN = Math.PI / 2;
const MIN_RADIUS = 0.5;
/** Default outer radius when no pane size is known (hit testing). */
const DEFAULT_MAX_RADIUS = 4000;
const ANGLE_STEP = Math.PI / 48;
const RAY_SPAN = 100000;

/** Angle offset (from B) at which the spiral reaches `radius`. */
function offsetForRadius(baseRadius: number, radius: number): number {
  return (QUARTER_TURN * Math.log(radius / baseRadius)) / Math.log(GOLDEN_RATIO);
}

/**
 * Samples from the pole outwards. `counterclockwise` mirrors the winding;
 * B itself is always one of the samples.
 */
export function fibSpiralSamples(
  center: XY,
  edge: XY,
  counterclockwise = false,
  maxRadius = DEFAULT_MAX_RADIUS,
): XY[] {
  const radius = Math.hypot(edge.x - center.x, edge.y - center.y);
  if (radius < MIN_RADIUS) return [center, edge];
  const edgeAngle = Math.atan2(edge.y - center.y, edge.x - center.x);
  const direction = counterclockwise ? -1 : 1;
  const inner = Math.ceil(-offsetForRadius(radius, MIN_RADIUS) / ANGLE_STEP);
  const outer = Math.ceil(offsetForRadius(radius, Math.max(maxRadius, radius * GOLDEN_RATIO)) / ANGLE_STEP);
  const samples: XY[] = [];
  for (let step = -inner; step <= outer; step++) {
    if (step === 0) {
      samples.push({ ...edge });
      continue;
    }
    const offset = step * ANGLE_STEP;
    const sampleRadius = radius * Math.pow(GOLDEN_RATIO, offset / QUARTER_TURN);
    const angle = edgeAngle + direction * offset;
    samples.push({
      x: center.x + Math.cos(angle) * sampleRadius,
      y: center.y + Math.sin(angle) * sampleRadius,
    });
  }
  return samples;
}

function geometry(drawing: Drawing, toX: HitTestProjector, toY: HitTestProjector, maxRadius?: number) {
  const anchors = projectPoints(drawing.points.slice(0, 2), toX, toY);
  const [center, edge] = anchors;
  if (!center || !edge) return { anchors, samples: [] as XY[], ray: null };
  const counterclockwise = !!resolveDrawingProperty(drawing, "fibReverse");
  const length = Math.hypot(edge.x - center.x, edge.y - center.y) || 1;
  return {
    anchors,
    samples: fibSpiralSamples(center, edge, counterclockwise, maxRadius),
    ray: {
      a: center,
      b: {
        x: center.x + ((edge.x - center.x) / length) * RAY_SPAN,
        y: center.y + ((edge.y - center.y) / length) * RAY_SPAN,
      },
    },
  };
}

const plugin: DrawingToolPlugin = {
  tool: "fibSpiral",
  minPoints: 2,
  render(g: CanvasRenderingContext2D, drawing: Drawing, proj: Projector, selected: boolean) {
    const [center] = projectPoints(drawing.points.slice(0, 1), proj.toX, proj.toY);
    const reach = center
      ? Math.hypot(Math.max(center.x, proj.width - center.x), Math.max(center.y, proj.height - center.y))
      : DEFAULT_MAX_RADIUS;
    const shape = geometry(drawing, proj.toX, proj.toY, reach * 1.1);
    if (shape.samples.length < 2) return;
    g.save();
    g.strokeStyle = drawing.color;
    g.lineWidth = drawing.lineWidth;
    applyStyle(g, resolveDrawingProperty(drawing, "lineStyle") ?? "solid");
    g.beginPath();
    g.moveTo(shape.samples[0].x, shape.samples[0].y);
    for (let index = 1; index < shape.samples.length; index++) {
      g.lineTo(shape.samples[index].x, shape.samples[index].y);
    }
    if (shape.ray) {
      g.moveTo(shape.ray.a.x, shape.ray.a.y);
      g.lineTo(shape.ray.b.x, shape.ray.b.y);
    }
    g.stroke();
    g.setLineDash([]);
    if (selected) {
      for (const point of shape.anchors) {
        if (point) handle(g, point.x, point.y, drawing.color);
      }
    }
    g.restore();
  },
  hitTest(drawing, px, py, toX, toY): HitResult[] {
    const shape = geometry(drawing, toX, toY);
    const tolerance = Math.max(TOL, strokeHitTolerance(drawing.lineWidth));
    const hits = [
      ...anchorHits(drawing, shape.anchors, px, py),
      ...curveBodyHits(drawing, shape.samples, px, py, tolerance),
    ];
    if (shape.ray && !hits.some((hit) => hit.target === "body")) {
      const distance = distToSegment(px, py, shape.ray.a.x, shape.ray.a.y, shape.ray.b.x, shape.ray.b.y);
      if (distance < tolerance) hits.push({ drawing, target: "body", distance });
    }
    return hits;
  },
  getAnchors(drawing, toX, toY) {
    return anchorsFromProjected(projectPoints(drawing.points.slice(0, 2), toX, toY));
  },
  movePoints: defaultMovePoints,
  // The spiral and its ray leave the pane: never cull the object.
  boundingBox() {
    return fullViewportBounds();
  },
};

registerTool(plugin);
