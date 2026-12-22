/**
 * Fib Spiral (TradingView, measured 2026-12-22): turns out from A, clockwise on screen
 * ("Counterclockwise" mirrors it), and reaches the next Fibonacci number (1, 2, 3, 5, ...) with
 * every quarter turn, so that after the first full turn, at 5, it passes through B. An endless
 * ray A→B is drawn with it. One cyan 2px line by default (manifest).
 */
import type { Drawing } from "@/types";
import type { Projector } from "../../drawingRenderer";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import {
  LINE_REACH,
  TOL,
  defaultMovePoints,
  distToSegment,
  registerTool,
  type DrawingToolPlugin,
} from "../ToolRegistry";
import { applyStyle, handle, strokeCurrentPath, strokeSegment } from "./shared";
import { paneEdges } from "./axisLabels";
import { extendInPane, fullViewportBounds, raySegment } from "./lineGeometry";
import {
  anchorHits,
  anchorsFromProjected,
  curveBodyHits,
  projectPoints,
  strokeHitTolerance,
  type XY,
} from "./shapeGeometry";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";

/** Radius after so many quarter turns; B is at the fourth. */
const RADII = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89];
const FULL_TURN = 4;
const SAMPLES = 500;
const ANGLE_STEP = Math.PI / 100;
/** How the radius grows within a quarter turn. */
const GROWTH = 1.15;

/** The spiral for A at the origin and B at (1, 0). */
const UNIT_SPIRAL: readonly XY[] = Array.from({ length: SAMPLES }, (_, index) => {
  const angle = index * ANGLE_STEP;
  const quarters = angle / (Math.PI / 2);
  const whole = Math.floor(quarters);
  const inner = RADII[whole];
  const radius = (inner + (RADII[whole + 1] - inner) * (quarters - whole) ** GROWTH) / RADII[FULL_TURN];
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
});

/** Points of the curve from A outwards. */
export function fibSpiralSamples(center: XY, edge: XY, counterclockwise = false): XY[] {
  const dx = edge.x - center.x;
  const dy = edge.y - center.y;
  const side = counterclockwise ? -1 : 1;
  return UNIT_SPIRAL.map(({ x, y }) => ({
    x: center.x + dx * x - dy * y * side,
    y: center.y + dy * x + dx * y * side,
  }));
}

function geometry(drawing: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
  const anchors = projectPoints(drawing.points.slice(0, 2), toX, toY);
  const [a, b] = anchors;
  if (!a || !b) return { anchors, side: null, samples: [] as XY[] };
  const counterclockwise = !!resolveDrawingProperty(drawing, "fibReverse");
  return { anchors, side: { a, b }, samples: fibSpiralSamples(a, b, counterclockwise) };
}

const plugin: DrawingToolPlugin = {
  tool: "fibSpiral",
  minPoints: 2,
  render(g: CanvasRenderingContext2D, drawing: Drawing, proj: Projector, selected: boolean) {
    const { anchors, side, samples } = geometry(drawing, proj.toX, proj.toY);
    if (!side) return;
    const style = resolveDrawingProperty(drawing, "lineStyle") ?? "solid";
    g.save();
    g.strokeStyle = drawing.color;
    g.lineWidth = drawing.lineWidth;
    applyStyle(g, style);
    strokeSegment(g, side.a, extendInPane(side, "right", paneEdges(proj)).b, style);
    g.beginPath();
    samples.forEach(({ x, y }, index) => (index ? g.lineTo(x, y) : g.moveTo(x, y)));
    strokeCurrentPath(g, style);
    g.setLineDash([]);
    if (selected) {
      for (const point of anchors) {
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
      ...curveBodyHits(drawing, shape.samples, px, py, tolerance).map((hit) => ({ ...hit, reach: LINE_REACH })),
    ];
    if (shape.side && !hits.some((hit) => hit.target === "body")) {
      const { a, b } = raySegment(shape.side);
      const distance = distToSegment(px, py, a.x, a.y, b.x, b.y);
      if (distance < tolerance) hits.push({ drawing, target: "body", distance, reach: LINE_REACH });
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
