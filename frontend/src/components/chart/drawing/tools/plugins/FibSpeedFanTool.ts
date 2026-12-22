/**
 * Fib Speed Resistance Fan (TradingView, measured 2026-12-03 and 2026-12-22). A and B span a
 * box. Price level v sits at y = B.y + (A.y - B.y) * v (0 on B, 1 on A) and time level v that
 * share of the bars from B to A, on a bar. Rays leave A through every price level on the B.x edge
 * and every time level on the B.y edge; neighbouring rays are filled with the higher level's
 * colour. The box carries a grid at the same levels, and labels sit Left/Right (price) and
 * Top/Bottom (time).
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
import {
  fullViewportBounds,
  projectTwoPoints,
  raySegment,
  twoPointAnchorHits,
  type XY,
} from "./lineGeometry";
import {
  drawFibLabel,
  enabledFibLevels,
  fibFont,
  fibLabelText,
  fibLevelColor,
  paintFanRays,
  timeLevelScale,
  type FibLevelsKey,
} from "./fibGeometry";

/** Room between the box and its labels. */
const LABEL_GAP = 5;

interface FanRay {
  level: FibLevelConfig;
  color: string;
  /** Where the ray crosses the box edge (B.x for price, B.y for time). */
  through: XY;
}

function fanGeometry(drawing: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
  const source = projectTwoPoints(drawing, toX, toY);
  if (!source) return null;
  const { a, b } = source;
  const reverse = !!resolveDrawingProperty(drawing, "fibReverse");
  const levelX = timeLevelScale(drawing, a, b, toX);
  const rays = (key: FibLevelsKey, edgeOf: (v: number) => XY): FanRay[] =>
    enabledFibLevels(drawing, key)
      .map((level) => ({
        level,
        color: fibLevelColor(drawing, level),
        through: edgeOf(reverse ? 1 - level.value : level.value),
      }))
      .sort((left, right) => left.level.value - right.level.value);
  return {
    source,
    a,
    b,
    priceRays: rays("fibLevels", (v) => ({ x: b.x, y: b.y + (a.y - b.y) * v })),
    timeRays: rays("fibTimeLevels", (v) => ({ x: levelX(b.x, -v), y: b.y })),
  };
}

function render(g: CanvasRenderingContext2D, drawing: Drawing, proj: Projector, selected: boolean) {
  const geometry = fanGeometry(drawing, proj.toX, proj.toY);
  if (!geometry) return;
  const { a, b, priceRays, timeRays } = geometry;
  const pane = paneEdges(proj);
  g.save();
  g.beginPath();
  g.rect(0, 0, pane.right, pane.bottom);
  g.clip();

  const grid = resolveDrawingProperty(drawing, "fibGrid");
  const gridStyle = resolveDrawingProperty(drawing, "fibGridStyle") ?? "solid";
  const gridLine = (from: XY, to: XY) => {
    if (!grid) return;
    g.strokeStyle = resolveDrawingProperty(drawing, "fibGridColor") ?? "rgba(21, 56, 153, 0.8)";
    g.lineWidth = resolveDrawingProperty(drawing, "fibGridWidth") ?? 1;
    applyStyle(g, gridStyle);
    strokeSegment(g, from, to, gridStyle);
  };
  const left = Math.min(a.x, b.x);
  const right = Math.max(a.x, b.x);
  const top = Math.min(a.y, b.y);
  const bottom = Math.max(a.y, b.y);
  g.font = fibFont(drawing);
  for (const { level, color, through: { y } } of priceRays) {
    const label = { text: fibLabelText(drawing, level, null), color };
    gridLine({ x: left, y }, { x: right, y });
    if (resolveDrawingProperty(drawing, "fibLabelsLeft")) drawFibLabel(g, drawing, label, left - LABEL_GAP, y, 1, 0.5);
    if (resolveDrawingProperty(drawing, "fibLabelsRight")) drawFibLabel(g, drawing, label, right + LABEL_GAP, y, 0, 0.5);
  }
  for (const { level, color, through: { x } } of timeRays) {
    const label = { text: fibLabelText(drawing, level, null), color };
    gridLine({ x, y: top }, { x, y: bottom });
    if (resolveDrawingProperty(drawing, "fibLabelsTop")) drawFibLabel(g, drawing, label, x, top - LABEL_GAP, 0.5, 1);
    if (resolveDrawingProperty(drawing, "fibLabelsBottom")) drawFibLabel(g, drawing, label, x, bottom + LABEL_GAP, 0.5, 0);
  }
  paintFanRays(g, drawing, a, priceRays, pane);
  paintFanRays(g, drawing, a, timeRays, pane);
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
    const far = raySegment({ a, b: ray.through }).b;
    distance = Math.min(distance, distToSegment(px, py, a.x, a.y, far.x, far.y));
  }
  if (resolveDrawingProperty(drawing, "fibGrid")) {
    for (const ray of geometry.priceRays) {
      distance = Math.min(distance, distToSegment(px, py, a.x, ray.through.y, b.x, ray.through.y));
    }
    for (const ray of geometry.timeRays) {
      distance = Math.min(distance, distToSegment(px, py, ray.through.x, a.y, ray.through.x, b.y));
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
