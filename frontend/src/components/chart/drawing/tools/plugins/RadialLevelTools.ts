/**
 * Radial Fibonacci tools, as measured on tradingview.com (2026-12-03):
 *  - Fib Circles: ellipses centred on the A-B midpoint with semi-axes
 *    level * |dx| / 2 and level * |dy| / 2 (screen space).
 *  - Fib Speed Resistance Arcs: circles centred on A with radius
 *    level * |AB|, the half facing B (or full circles when enabled).
 *  - Fib Wedge: centre A, radius |AB|, the sector swept from direction A-B to
 *    direction A-C; arcs at level * |AB|, edges drawn as the trend line.
 * Rings are filled with the outer level's colour (the innermost one too).
 */
import type { Drawing, DrawingTool, FibLevelConfig, Point } from "@/types";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";
import type { Projector } from "../../drawingRenderer";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import {
  HANDLE_RADIUS,
  LINE_REACH,
  TOL,
  defaultMoveAnchor,
  defaultMovePoints,
  distToSegment,
  pointDist,
  registerTool,
  type DrawingAdapterInteractionContext,
  type DrawingToolPlugin,
  type DrawingTransformProjection,
} from "../ToolRegistry";
import { handle, lineCapOf } from "./shared";
import { paneBottom, paneRight } from "./axisLabels";
import { projectPoint, type XY } from "./lineGeometry";
import { oncePerFrame } from "../../renderer/frameGeometry";
import {
  drawFibLabel,
  enabledFibLevels,
  fibFillAlpha,
  fibFont,
  fibLabelText,
  fibLevelColor,
  setFibLevelStroke,
  strokeFibTrendLine,
} from "./fibGeometry";

/** Room between a ring and its label. */
const LABEL_GAP = 4;
const TAU = Math.PI * 2;

type RadialKind = "circles" | "arcs" | "wedge";

interface Ring {
  level: FibLevelConfig;
  color: string;
  rx: number;
  ry: number;
}

interface RadialGeometry {
  anchors: Array<XY | null>;
  center: XY;
  rings: Ring[];
  /** Arc sweep (canvas angles, clockwise from start to start + sweep). */
  start: number;
  sweep: number;
  /** Trend line: A-B for circles and arcs, the two edges for the wedge. */
  guides: Array<[XY, XY]>;
}

function signedSweep(from: number, to: number): number {
  let delta = (to - from) % TAU;
  if (delta > Math.PI) delta -= TAU;
  if (delta <= -Math.PI) delta += TAU;
  return delta;
}

function onSweep(angle: number, start: number, sweep: number): boolean {
  if (Math.abs(sweep) >= TAU - 1e-9) return true;
  const from = sweep >= 0 ? start : start + sweep;
  const span = Math.abs(sweep);
  const offset = (((angle - from) % TAU) + TAU) % TAU;
  return offset <= span + 1e-6;
}

function sortedRings(rings: Ring[]): Ring[] {
  return [...rings].sort((a, b) => a.level.value - b.level.value);
}

export function radialGeometry(
  drawing: Drawing,
  kind: RadialKind,
  toX: HitTestProjector,
  toY: HitTestProjector,
): RadialGeometry | null {
  return projectRadial[kind](drawing, toX, toY);
}

const radialProjection = (kind: RadialKind) => oncePerFrame((
  drawing: Drawing,
  toX: HitTestProjector,
  toY: HitTestProjector,
): RadialGeometry | null => {
  const anchors = drawing.points
    .slice(0, kind === "wedge" ? 3 : 2)
    .map((point) => projectPoint(point, toX, toY));
  const [a, b] = anchors;
  if (!a || !b) return null;
  const levels = enabledFibLevels(drawing);
  const ring = (level: FibLevelConfig, rx: number, ry: number): Ring => ({
    level,
    color: fibLevelColor(drawing, level),
    rx: Math.abs(rx),
    ry: Math.abs(ry),
  });

  if (kind === "circles") {
    const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const hx = Math.abs(b.x - a.x) / 2;
    const hy = Math.abs(b.y - a.y) / 2;
    return {
      anchors,
      center,
      rings: sortedRings(levels.map((level) => ring(level, hx * level.value, hy * level.value))),
      start: 0,
      sweep: TAU,
      guides: [[a, b]],
    };
  }

  const radius = Math.hypot(b.x - a.x, b.y - a.y);
  const rings = sortedRings(levels.map((level) => ring(level, radius * level.value, radius * level.value)));
  if (kind === "arcs") {
    const full = !!resolveDrawingProperty(drawing, "fibFullCircles");
    // The half facing B: upper half when B is above A on screen.
    const upper = b.y <= a.y;
    return {
      anchors,
      center: a,
      rings,
      start: full ? 0 : upper ? Math.PI : 0,
      sweep: full ? TAU : Math.PI,
      guides: [[a, b]],
    };
  }

  const direction = Math.atan2(b.y - a.y, b.x - a.x);
  const c = anchors[2];
  // Until C is placed there is only the wedge's first side.
  if (!c && drawing._creation) return { anchors, center: a, rings: [], start: direction, sweep: 0, guides: [[a, b]] };
  // Older wedges of two points keep their 90-degree sector centred on A-B.
  const start = c ? direction : direction - Math.PI / 4;
  const end = c ? Math.atan2(c.y - a.y, c.x - a.x) : direction + Math.PI / 4;
  const sweep = signedSweep(start, end);
  // The sides end at level 1, whatever the outer levels are.
  const tip = (angle: number) => ({ x: a.x + Math.cos(angle) * radius, y: a.y + Math.sin(angle) * radius });
  return {
    anchors: c ? [a, b, tip(end)] : anchors,
    center: a,
    rings,
    start,
    sweep,
    guides: [[a, tip(start)], [a, tip(start + sweep)]],
  };
});

const projectRadial = {
  circles: radialProjection("circles"),
  arcs: radialProjection("arcs"),
  wedge: radialProjection("wedge"),
};

function ringPath(g: CanvasRenderingContext2D, center: XY, ring: Ring, start: number, sweep: number) {
  g.ellipse(center.x, center.y, Math.max(ring.rx, 0.01), Math.max(ring.ry, 0.01), 0, start, start + sweep, sweep < 0);
}

function fillRing(g: CanvasRenderingContext2D, { center, start, sweep }: RadialGeometry, ring: Ring, inner?: Ring) {
  g.fillStyle = ring.color;
  g.beginPath();
  ringPath(g, center, ring, start, sweep);
  if (Math.abs(sweep) >= TAU - 1e-9) {
    if (inner) {
      g.moveTo(center.x + inner.rx, center.y);
      ringPath(g, center, inner, 0, TAU);
    }
    g.fill("evenodd");
    return;
  }
  // Annular sector: outer arc forward, inner arc back (or the centre).
  if (inner) ringPath(g, center, inner, start + sweep, -sweep);
  else g.lineTo(center.x, center.y);
  g.closePath();
  g.fill();
}

/** Labels end before the point of the ring that is nearest to where the drawing points. */
function labelPoint(kind: RadialKind, { center, start, sweep, guides }: RadialGeometry, ring: Ring): XY {
  if (kind === "wedge") {
    const angle = start + sweep / 2;
    return { x: center.x + Math.cos(angle) * ring.rx, y: center.y + Math.sin(angle) * ring.rx };
  }
  const [a, b] = guides[0];
  const up = kind === "arcs" && b.y <= a.y;
  return { x: center.x, y: center.y + (up ? -ring.ry : ring.ry) };
}

function render(g: CanvasRenderingContext2D, drawing: Drawing, kind: RadialKind, proj: Projector, selected: boolean) {
  const geometry = radialGeometry(drawing, kind, proj.toX, proj.toY);
  if (!geometry) return;
  const { center, rings, start, sweep, guides } = geometry;
  g.save();
  g.beginPath();
  g.rect(0, 0, paneRight(proj), paneBottom(proj));
  g.clip();
  const strokeGuides = () => {
    for (const [from, to] of guides) strokeFibTrendLine(g, drawing, from, to);
  };
  if (kind === "wedge") strokeGuides();
  const alpha = fibFillAlpha(drawing);
  const labels = resolveDrawingProperty(drawing, "fibShowLevels") !== false;
  g.font = fibFont(drawing);
  // Rings of a wedge are painted from the outside in, the others from the inside out.
  const order = rings.map((_, index) => (kind === "wedge" ? rings.length - 1 - index : index));
  for (const index of order) {
    const ring = rings[index];
    const style = setFibLevelStroke(g, drawing, ring.level);
    g.lineCap = kind === "arcs" ? lineCapOf(style) : "butt";
    g.beginPath();
    ringPath(g, center, ring, start, sweep);
    g.stroke();
    if (alpha > 0) {
      g.globalAlpha = alpha;
      fillRing(g, geometry, ring, rings[index - 1]);
      g.globalAlpha = 1;
    }
    if (labels) {
      const at = labelPoint(kind, geometry, ring);
      const text = fibLabelText(drawing, ring.level, null);
      drawFibLabel(g, drawing, { text, color: ring.color }, at.x - LABEL_GAP, at.y, 1, 0.5);
    }
  }
  if (kind !== "wedge") strokeGuides();
  g.restore();
  if (selected) {
    for (const anchor of geometry.anchors) {
      if (anchor) handle(g, anchor.x, anchor.y, drawing.color);
    }
  }
}

function ringDistance(geometry: RadialGeometry, px: number, py: number): number {
  const { center, start, sweep } = geometry;
  const angle = Math.atan2(py - center.y, px - center.x);
  let distance = Infinity;
  for (const ring of geometry.rings) {
    if (ring.rx < 0.5 && ring.ry < 0.5) continue;
    if (Math.abs(ring.rx - ring.ry) < 1e-6) {
      if (!onSweep(angle, start, sweep)) continue;
      distance = Math.min(distance, Math.abs(Math.hypot(px - center.x, py - center.y) - ring.rx));
      continue;
    }
    const rx = Math.max(ring.rx, 0.5);
    const ry = Math.max(ring.ry, 0.5);
    const normalized = Math.hypot((px - center.x) / rx, (py - center.y) / ry);
    distance = Math.min(distance, Math.abs(normalized - 1) * Math.min(rx, ry));
  }
  return distance;
}

function hitTest(
  drawing: Drawing,
  kind: RadialKind,
  px: number,
  py: number,
  toX: HitTestProjector,
  toY: HitTestProjector,
): HitResult[] {
  const geometry = radialGeometry(drawing, kind, toX, toY);
  if (!geometry) return [];
  const results: HitResult[] = [];
  geometry.anchors.forEach((anchor, index) => {
    if (!anchor) return;
    const distance = pointDist(px, py, anchor.x, anchor.y);
    if (distance <= HANDLE_RADIUS) {
      results.push({ drawing, target: index === 0 ? "p1" : index === 1 ? "p2" : "p3", anchorIndex: index, distance });
    }
  });
  let distance = ringDistance(geometry, px, py);
  // Measured: a whole ring is hit from the same distance however thick it is, an arc of a wedge like any line.
  let reach = kind === "wedge" ? undefined : LINE_REACH;
  if (resolveDrawingProperty(drawing, "fibTrendLine")) {
    for (const [from, to] of geometry.guides) {
      const toGuide = distToSegment(px, py, from.x, from.y, to.x, to.y);
      if (toGuide < distance) [distance, reach] = [toGuide, undefined];
    }
  }
  if (distance < TOL) results.push({ drawing, target: "body", distance, reach });
  return results;
}

/** Points that bound one ring's drawn sweep (its ends and axis extremes). */
function sweepExtrema(center: XY, ring: Ring, start: number, sweep: number): XY[] {
  const at = (angle: number) => ({ x: center.x + Math.cos(angle) * ring.rx, y: center.y + Math.sin(angle) * ring.ry });
  const points = [at(start), at(start + sweep)];
  for (const angle of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
    if (onSweep(angle, start, sweep)) points.push(at(angle));
  }
  return points;
}

function bounds(drawing: Drawing, kind: RadialKind, toX: HitTestProjector, toY: HitTestProjector) {
  const geometry = radialGeometry(drawing, kind, toX, toY);
  if (!geometry) return null;
  const points = [
    ...geometry.anchors.filter((point): point is XY => point != null),
    ...geometry.guides.flat(),
    geometry.center,
    ...geometry.rings.flatMap((ring) => sweepExtrema(geometry.center, ring, geometry.start, geometry.sweep)),
  ];
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  // Circle and arc labels sit left of the centre and beyond the ring apex;
  // wedge labels stay inside the sector.
  const padX = kind === "wedge" ? 0 : 60;
  const padY = kind === "wedge" ? 0 : 16;
  return {
    x: minX - TOL - padX,
    y: minY - TOL - padY,
    w: Math.max(...xs) - minX + TOL * 2 + padX,
    h: Math.max(...ys) - minY + TOL * 2 + padY * 2,
  };
}

/** A wedge's two sides are as long as each other: the other one follows the side that ends at `lead`. */
function evenSides(points: Point[], lead: 1 | 2, projection?: DrawingTransformProjection): Point[] {
  const [a, b, c] = projection ? points.map((point) => projectPoint(point, projection.toX, projection.toY)) : [];
  if (!a || !b || !c) return points;
  const [from, to] = lead === 1 ? [b, c] : [c, b];
  const length = pointDist(to.x, to.y, a.x, a.y);
  if (length < 1) return points;
  const ratio = pointDist(from.x, from.y, a.x, a.y) / length;
  const end = projection!.fromXY(a.x + (to.x - a.x) * ratio, a.y + (to.y - a.y) * ratio);
  return end ? points.map((point, index) => (index === 3 - lead ? end : point)) : points;
}

function createRadial(tool: DrawingTool, kind: RadialKind): DrawingToolPlugin {
  const points = kind === "wedge" ? 3 : 2;
  return {
    tool,
    minPoints: 2,
    maxPoints: kind === "wedge" ? 3 : undefined,
    render(g, drawing, proj, selected) {
      render(g, drawing, kind, proj, selected);
    },
    hitTest(drawing, px, py, toX, toY) {
      return hitTest(drawing, kind, px, py, toX, toY);
    },
    movePoints: defaultMovePoints,
    boundingBox(drawing, toX, toY) {
      return bounds(drawing, kind, toX, toY);
    },
    getAnchors(drawing, toX, toY) {
      const shown = radialGeometry(drawing, kind, toX, toY)?.anchors;
      return drawing.points.slice(0, points).map((point, index) => ({
        index,
        x: shown?.[index]?.x ?? toX(point.time),
        y: shown?.[index]?.y ?? toY(point.price),
        target: index === 0 ? "p1" : index === 1 ? "p2" : "p3",
      }));
    },
    ...(kind === "wedge" && {
      placePoints: (placed: Point[], projection: DrawingTransformProjection) => evenSides(placed, 1, projection),
      moveAnchor: (original: Point[], index: number, pointer: Point, context?: DrawingAdapterInteractionContext) =>
        evenSides(defaultMoveAnchor(original, index, pointer), index === 2 ? 2 : 1, context?.projection),
    }),
  };
}

registerTool(createRadial("fibCircles", "circles"));
registerTool(createRadial("fibSpeedArcs", "arcs"));
registerTool(createRadial("fibWedge", "wedge"));
