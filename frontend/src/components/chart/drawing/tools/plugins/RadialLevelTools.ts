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
import type { Drawing, DrawingTool, FibLevelConfig } from "@/types";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";
import type { Projector } from "../../drawingRenderer";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import {
  HANDLE_RADIUS,
  TOL,
  defaultMovePoints,
  distToSegment,
  pointDist,
  registerTool,
  type DrawingToolPlugin,
} from "../ToolRegistry";
import { handle } from "./shared";
import { paneBottom, paneRight } from "./axisLabels";
import { projectPoint, type XY } from "./lineGeometry";
import { oncePerFrame } from "../../renderer/frameGeometry";
import {
  enabledFibLevels,
  fibFillAlpha,
  fibFont,
  fibLabelText,
  fibLevelColor,
  setFibLevelStroke,
  setFibTrendStroke,
} from "./fibGeometry";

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

  // Wedge. Older two-point wedges (and the preview before the third click)
  // keep their 90-degree sector centred on A-B.
  const direction = Math.atan2(b.y - a.y, b.x - a.x);
  const c = anchors[2];
  const start = c ? direction : direction - Math.PI / 4;
  const end = c ? Math.atan2(c.y - a.y, c.x - a.x) : direction + Math.PI / 4;
  const sweep = signedSweep(start, end);
  const edge = Math.max(radius, ...rings.map((item) => item.rx));
  const tip = (angle: number) => ({ x: a.x + Math.cos(angle) * edge, y: a.y + Math.sin(angle) * edge });
  return {
    anchors,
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

function fillRings(g: CanvasRenderingContext2D, geometry: RadialGeometry, alpha: number) {
  const { center, rings, start, sweep } = geometry;
  const closed = Math.abs(sweep) >= TAU - 1e-9;
  g.globalAlpha = alpha;
  rings.forEach((ring, index) => {
    const inner = rings[index - 1];
    g.fillStyle = ring.color;
    g.beginPath();
    if (closed) {
      ringPath(g, center, ring, 0, TAU);
      if (inner) {
        g.moveTo(center.x + inner.rx, center.y);
        ringPath(g, center, inner, 0, TAU);
      }
      g.fill("evenodd");
      return;
    }
    // Annular sector: outer arc forward, inner arc back (or the centre).
    ringPath(g, center, ring, start, sweep);
    if (inner) {
      g.ellipse(center.x, center.y, Math.max(inner.rx, 0.01), Math.max(inner.ry, 0.01), 0, start + sweep, start, sweep > 0);
    } else {
      g.lineTo(center.x, center.y);
    }
    g.closePath();
    g.fill();
  });
  g.globalAlpha = 1;
}

function drawLabels(g: CanvasRenderingContext2D, drawing: Drawing, kind: RadialKind, geometry: RadialGeometry) {
  if (resolveDrawingProperty(drawing, "fibShowLevels") === false) return;
  g.font = fibFont(drawing);
  const { center, start, sweep } = geometry;
  for (const ring of geometry.rings) {
    const text = fibLabelText(drawing, ring.level, null);
    if (!text) continue;
    g.fillStyle = ring.color;
    if (kind === "wedge") {
      // Along the bisector, ending just inside each arc.
      const angle = start + sweep / 2;
      const r = Math.max(0, ring.rx - 6);
      g.textAlign = "right";
      g.textBaseline = "middle";
      g.fillText(text, center.x + Math.cos(angle) * r, center.y + Math.sin(angle) * r);
    } else if (kind === "arcs") {
      // At the arc's apex, just left of the centre line.
      const upper = Math.abs(sweep) >= TAU - 1e-9 || start === Math.PI;
      g.textAlign = "right";
      g.textBaseline = upper ? "bottom" : "top";
      g.fillText(text, center.x - 8, upper ? center.y - ring.ry : center.y + ring.ry);
    } else {
      // Near the bottom of each ellipse, just left of the centre.
      g.textAlign = "right";
      g.textBaseline = "bottom";
      g.fillText(text, center.x - 4, center.y + ring.ry - 2);
    }
  }
}

function render(g: CanvasRenderingContext2D, drawing: Drawing, kind: RadialKind, proj: Projector, selected: boolean) {
  const geometry = radialGeometry(drawing, kind, proj.toX, proj.toY);
  if (!geometry) return;
  g.save();
  g.beginPath();
  g.rect(0, 0, paneRight(proj), paneBottom(proj));
  g.clip();
  const alpha = fibFillAlpha(drawing);
  if (alpha > 0) fillRings(g, geometry, alpha);
  for (const ring of geometry.rings) {
    setFibLevelStroke(g, drawing, ring.level);
    g.beginPath();
    ringPath(g, geometry.center, ring, geometry.start, geometry.sweep);
    g.stroke();
  }
  if (setFibTrendStroke(g, drawing)) {
    for (const [from, to] of geometry.guides) {
      g.beginPath();
      g.moveTo(from.x, from.y);
      g.lineTo(to.x, to.y);
      g.stroke();
    }
  }
  g.setLineDash([]);
  drawLabels(g, drawing, kind, geometry);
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
  if (resolveDrawingProperty(drawing, "fibTrendLine")) {
    for (const [from, to] of geometry.guides) {
      distance = Math.min(distance, distToSegment(px, py, from.x, from.y, to.x, to.y));
    }
  }
  if (distance < TOL) results.push({ drawing, target: "body", distance });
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
      return drawing.points.slice(0, points).map((point, index) => ({
        index,
        x: toX(point.time),
        y: toY(point.price),
        target: index === 0 ? "p1" : index === 1 ? "p2" : "p3",
      }));
    },
  };
}

registerTool(createRadial("fibCircles", "circles"));
registerTool(createRadial("fibSpeedArcs", "arcs"));
registerTool(createRadial("fibWedge", "wedge"));
