/**
 * Vertical (time) Fibonacci tools (TradingView, measured 2026-12-03 and 2026-12-22):
 *  - Fib Time Zone: x = A.x + (B.x - A.x) * level (0, 1, 2, 3, 5, 8, ...).
 *  - Trend-Based Fib Time: x = C.x + (B.x - A.x) * level.
 * Levels are counted in bars and stand on one, also across session gaps where time arithmetic
 * would drift. Lines span the pane height; bands between neighbouring lines take the higher
 * level's colour.
 */
import type { Drawing, DrawingTool } from "@/types";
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
import { handle, strokeSegment } from "./shared";
import { SHARE_ALONG, levelAt, type Share } from "./attachedText";
import { paneBottom, paneRight } from "./axisLabels";
import { levelLabel } from "./fibLevelTexts";
import { fullViewportBounds, projectPoint, type XY } from "./lineGeometry";
import {
  enabledFibLevels,
  fibBands,
  fibFillAlpha,
  fibFont,
  fibLabelText,
  fibLevelColor,
  setFibLevelStroke,
  strokeFibTrendLine,
  timeLevelScale,
  type EnabledFibLevel,
} from "./fibGeometry";

/** Room between a level's line and its label. */
const LABEL_GAP = 2;

type TimeKind = "zone" | "trend";

interface TimeLevel {
  level: EnabledFibLevel;
  x: number;
  color: string;
}

function timeGeometry(
  drawing: Drawing,
  kind: TimeKind,
  toX: HitTestProjector,
  toY: HitTestProjector,
) {
  const anchors = drawing.points
    .slice(0, kind === "trend" ? 3 : 2)
    .map((point) => projectPoint(point, toX, toY));
  const [a, b, c] = anchors;
  if (!a || !b) return null;
  const guide = [a, b, ...(kind === "trend" && c ? [c] : [])];
  // Until C is placed there is only the line to it.
  if (kind === "trend" && !c && drawing._creation) return { anchors, guide, levels: [] };
  const originX = (kind === "trend" ? c ?? b : a).x;
  const levelX = timeLevelScale(drawing, a, b, toX);
  const levels: TimeLevel[] = enabledFibLevels(drawing).map((level) => ({
    level,
    x: levelX(originX, level.value),
    color: fibLevelColor(drawing, level),
  }));
  return { anchors, guide, levels };
}

function render(
  g: CanvasRenderingContext2D,
  drawing: Drawing,
  kind: TimeKind,
  proj: Projector,
  selected: boolean,
) {
  const geometry = timeGeometry(drawing, kind, proj.toX, proj.toY);
  if (!geometry) return;
  const right = paneRight(proj);
  const bottom = paneBottom(proj);
  g.save();
  g.beginPath();
  g.rect(0, 0, right, bottom);
  g.clip();

  const strokeGuides = () =>
    geometry.guide.slice(1).forEach((to, index) => strokeFibTrendLine(g, drawing, geometry.guide[index], to));
  if (kind === "trend") strokeGuides();

  const alpha = fibFillAlpha(drawing);
  if (alpha > 0) {
    g.globalAlpha = alpha;
    for (const [lower, upper] of fibBands(geometry.levels)) {
      const left = Math.round(Math.min(lower.x, upper.x));
      g.fillStyle = upper.color;
      g.fillRect(left, 0, Math.round(Math.max(lower.x, upper.x)) - left + 1, bottom);
    }
    g.globalAlpha = 1;
  }

  const labels = resolveDrawingProperty(drawing, "fibShowLevels") !== false;
  const along = (1 - SHARE_ALONG[resolveDrawingProperty(drawing, "fibLabelsHAlign") ?? "right"]) as Share;
  const across = ({ top: 0, middle: 0.5, bottom: 1 } as const)[
    resolveDrawingProperty(drawing, "fibLabelsVAlign") ?? "bottom"
  ];
  g.font = fibFont(drawing);
  for (const { level, x, color } of geometry.levels) {
    if (x < -60 || x > right + 60) continue;
    const label = labels ? fibLabelText(drawing, level, null) : "";
    const at = levelAt(x + (1 - 2 * along) * LABEL_GAP, bottom * across, along, across);
    const text = levelLabel(g, drawing, { level, color, label }, at, along === 0.5);
    text.paint();
    text.strokeAround(() =>
      strokeSegment(g, { x, y: 0 }, { x, y: bottom }, setFibLevelStroke(g, drawing, level), "butt"));
  }
  if (kind === "zone") strokeGuides();
  g.restore();

  if (selected) {
    for (const anchor of geometry.anchors) {
      if (anchor) handle(g, anchor.x, anchor.y, drawing.color);
    }
  }
}

function hitTest(
  drawing: Drawing,
  kind: TimeKind,
  px: number,
  py: number,
  toX: HitTestProjector,
  toY: HitTestProjector,
): HitResult[] {
  const geometry = timeGeometry(drawing, kind, toX, toY);
  if (!geometry) return [];
  const results: HitResult[] = [];
  geometry.anchors.forEach((anchor, index) => {
    if (!anchor) return;
    const distance = pointDist(px, py, anchor.x, anchor.y);
    if (distance <= HANDLE_RADIUS) {
      results.push({
        drawing,
        target: index === 0 ? "p1" : index === 1 ? "p2" : "p3",
        anchorIndex: index,
        distance,
      });
    }
  });
  let body = Math.min(Infinity, ...geometry.levels.map((item) => Math.abs(px - item.x)));
  if (resolveDrawingProperty(drawing, "fibTrendLine")) {
    for (let index = 1; index < geometry.guide.length; index++) {
      const from: XY = geometry.guide[index - 1];
      const to: XY = geometry.guide[index];
      body = Math.min(body, distToSegment(px, py, from.x, from.y, to.x, to.y));
    }
  }
  if (body < TOL) results.push({ drawing, target: "body", distance: body });
  return results;
}

function createFibTimePlugin(tool: DrawingTool, kind: TimeKind): DrawingToolPlugin {
  return {
    tool,
    minPoints: kind === "trend" ? 3 : 2,
    previewPoints: 2,
    maxPoints: kind === "trend" ? 3 : undefined,
    previewHandles: [kind === "trend" ? "placed" : "live"],
    render(g, drawing, proj, selected) {
      render(g, drawing, kind, proj, selected);
    },
    hitTest(drawing, px, py, toX, toY) {
      return hitTest(drawing, kind, px, py, toX, toY);
    },
    movePoints: defaultMovePoints,
    // Lines span the whole pane height, so the object is never culled.
    boundingBox() {
      return fullViewportBounds();
    },
    getAnchors(drawing, toX, toY) {
      return drawing.points.slice(0, kind === "trend" ? 3 : 2).map((point, index) => ({
        index,
        x: toX(point.time),
        y: toY(point.price),
        target: index === 0 ? "p1" : index === 1 ? "p2" : "p3",
      }));
    },
  };
}

registerTool(createFibTimePlugin("fibTimeZone", "zone"));
registerTool(createFibTimePlugin("trendFibTime", "trend"));
