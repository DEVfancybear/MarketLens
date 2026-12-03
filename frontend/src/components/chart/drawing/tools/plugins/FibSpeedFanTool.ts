/**
 * Fib Speed Resistance Fan (TradingView, measured 2026-12-03). A and B span a
 * box. Price level v sits at y = B.y + (A.y - B.y) * v (0 on B, 1 on A) and
 * time level v at x = B.x + (A.x - B.x) * v. Rays leave A through every price
 * level on the B.x edge and every time level on the B.y edge; neighbouring
 * rays are filled with the higher level's colour. The box carries a grid
 * at the same levels, and labels sit Left/Right (price) and Top/Bottom (time).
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
import {
  fullViewportBounds,
  projectTwoPoints,
  twoPointAnchorHits,
  type XY,
} from "./lineGeometry";
import {
  FIB_LABEL_PAD,
  enabledFibLevels,
  fibBands,
  fibFillAlpha,
  fibFont,
  fibLabelText,
  fibLevelColor,
  setFibLevelStroke,
  type FibLevelsKey,
} from "./fibGeometry";

const RAY_SPAN = 100000;

interface FanRay {
  level: FibLevelConfig;
  color: string;
  /** Where the ray crosses the box edge (B.x for price, B.y for time). */
  edge: XY;
  far: XY;
}

function farPoint(a: XY, through: XY): XY {
  const length = Math.hypot(through.x - a.x, through.y - a.y);
  if (length < 1e-9) return through;
  return {
    x: a.x + ((through.x - a.x) / length) * RAY_SPAN,
    y: a.y + ((through.y - a.y) / length) * RAY_SPAN,
  };
}

function fanGeometry(drawing: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
  const source = projectTwoPoints(drawing, toX, toY);
  if (!source) return null;
  const { a, b } = source;
  const reverse = !!resolveDrawingProperty(drawing, "fibReverse");
  const position = (value: number) => (reverse ? 1 - value : value);
  const rays = (key: FibLevelsKey, edgeOf: (v: number) => XY): FanRay[] =>
    enabledFibLevels(drawing, key).map((level) => {
      const edge = edgeOf(position(level.value));
      return { level, color: fibLevelColor(drawing, level), edge, far: farPoint(a, edge) };
    });
  const priceRays = rays("fibLevels", (v) => ({ x: b.x, y: b.y + (a.y - b.y) * v }));
  const timeRays = rays("fibTimeLevels", (v) => ({ x: b.x + (a.x - b.x) * v, y: b.y }));
  return { source, a, b, priceRays, timeRays };
}

function fillRays(g: CanvasRenderingContext2D, a: XY, rays: readonly FanRay[]) {
  for (const [lower, upper] of fibBands(rays)) {
    g.fillStyle = upper.color;
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(lower.far.x, lower.far.y);
    g.lineTo(upper.far.x, upper.far.y);
    g.closePath();
    g.fill();
  }
}

function render(g: CanvasRenderingContext2D, drawing: Drawing, proj: Projector, selected: boolean) {
  const geometry = fanGeometry(drawing, proj.toX, proj.toY);
  if (!geometry) return;
  const { a, b, priceRays, timeRays } = geometry;
  g.save();
  g.beginPath();
  g.rect(0, 0, paneRight(proj), paneBottom(proj));
  g.clip();

  const alpha = fibFillAlpha(drawing);
  if (alpha > 0) {
    g.globalAlpha = alpha;
    fillRays(g, a, priceRays);
    fillRays(g, a, timeRays);
    g.globalAlpha = 1;
  }

  if (resolveDrawingProperty(drawing, "fibGrid")) {
    g.strokeStyle = resolveDrawingProperty(drawing, "fibGridColor") ?? "rgba(21, 56, 153, 0.8)";
    g.lineWidth = resolveDrawingProperty(drawing, "fibGridWidth") ?? 1;
    applyStyle(g, resolveDrawingProperty(drawing, "fibGridStyle") ?? "solid");
    g.beginPath();
    for (const ray of priceRays) {
      g.moveTo(a.x, ray.edge.y);
      g.lineTo(b.x, ray.edge.y);
    }
    for (const ray of timeRays) {
      g.moveTo(ray.edge.x, a.y);
      g.lineTo(ray.edge.x, b.y);
    }
    g.stroke();
  }

  for (const ray of [...priceRays, ...timeRays]) {
    setFibLevelStroke(g, drawing, ray.level);
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(ray.far.x, ray.far.y);
    g.stroke();
  }
  g.setLineDash([]);

  g.font = fibFont(drawing);
  const left = Math.min(a.x, b.x) - FIB_LABEL_PAD;
  const right = Math.max(a.x, b.x) + FIB_LABEL_PAD;
  const top = Math.min(a.y, b.y) - FIB_LABEL_PAD / 2;
  const bottom = Math.max(a.y, b.y) + FIB_LABEL_PAD / 2;
  const showLeft = resolveDrawingProperty(drawing, "fibLabelsLeft");
  const showRight = resolveDrawingProperty(drawing, "fibLabelsRight");
  const showTop = resolveDrawingProperty(drawing, "fibLabelsTop");
  const showBottom = resolveDrawingProperty(drawing, "fibLabelsBottom");
  g.textBaseline = "middle";
  for (const ray of priceRays) {
    const text = fibLabelText(drawing, ray.level, null);
    g.fillStyle = ray.color;
    if (showLeft) {
      g.textAlign = "right";
      g.fillText(text, left, ray.edge.y);
    }
    if (showRight) {
      g.textAlign = "left";
      g.fillText(text, right, ray.edge.y);
    }
  }
  g.textAlign = "center";
  for (const ray of timeRays) {
    const text = fibLabelText(drawing, ray.level, null);
    g.fillStyle = ray.color;
    if (showTop) {
      g.textBaseline = "bottom";
      g.fillText(text, ray.edge.x, top);
    }
    if (showBottom) {
      g.textBaseline = "top";
      g.fillText(text, ray.edge.x, bottom);
    }
  }
  g.restore();

  if (selected) {
    handle(g, a.x, a.y, drawing.color);
    handle(g, b.x, b.y, drawing.color);
  }
}

function hitTest(
  drawing: Drawing,
  px: number,
  py: number,
  toX: HitTestProjector,
  toY: HitTestProjector,
): HitResult[] {
  const geometry = fanGeometry(drawing, toX, toY);
  if (!geometry) return [];
  const { a, b } = geometry;
  const anchors = twoPointAnchorHits(drawing, geometry.source, px, py);
  let distance = Infinity;
  for (const ray of [...geometry.priceRays, ...geometry.timeRays]) {
    distance = Math.min(distance, distToSegment(px, py, a.x, a.y, ray.far.x, ray.far.y));
  }
  if (resolveDrawingProperty(drawing, "fibGrid")) {
    for (const ray of geometry.priceRays) {
      distance = Math.min(distance, distToSegment(px, py, a.x, ray.edge.y, b.x, ray.edge.y));
    }
    for (const ray of geometry.timeRays) {
      distance = Math.min(distance, distToSegment(px, py, ray.edge.x, a.y, ray.edge.x, b.y));
    }
  }
  return distance < TOL ? [...anchors, { drawing, target: "body", distance }] : anchors;
}

const fibSpeedFan: DrawingToolPlugin = {
  tool: "fibSpeedFan",
  minPoints: 2,
  render,
  hitTest,
  movePoints: defaultMovePoints,
  // Rays are infinite: never cull the object.
  boundingBox() {
    return fullViewportBounds();
  },
};

registerTool(fibSpeedFan);
