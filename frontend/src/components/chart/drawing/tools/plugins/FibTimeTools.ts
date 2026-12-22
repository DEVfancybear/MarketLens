/**
 * Vertical (time) Fibonacci tools, as on tradingview.com (2026-12-03):
 *  - Fib Time Zone: x = A.x + (B.x - A.x) * level (0, 1, 2, 3, 5, 8, ...).
 *  - Trend-Based Fib Time: x = C.x + (B.x - A.x) * level.
 * Levels are interpolated in screen space, which is TradingView's bar-index
 * arithmetic (x is linear in the logical bar index, also across session gaps
 * where time arithmetic would drift). Lines span the pane height; bands
 * between neighbouring lines take the higher level's colour.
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
import { fullViewportBounds, projectPoint, type XY } from "./lineGeometry";
import {
  drawVerticalFibLabel,
  enabledFibLevels,
  fibBands,
  fibFillAlpha,
  fibFont,
  fibLabelText,
  fibLevelColor,
  setFibLevelStroke,
  setFibTrendStroke,
} from "./fibGeometry";

type TimeKind = "zone" | "trend";

interface TimeLevel {
  level: FibLevelConfig;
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
  // A two-anchor trend preview projects from B until C is placed.
  const origin = kind === "trend" ? c ?? b : a;
  const step = b.x - a.x;
  const levels: TimeLevel[] = enabledFibLevels(drawing).map((level) => ({
    level,
    x: origin.x + step * level.value,
    color: fibLevelColor(drawing, level),
  }));
  const guide = [a, b, ...(kind === "trend" && c ? [c] : [])];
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

  const alpha = fibFillAlpha(drawing);
  if (alpha > 0) {
    g.globalAlpha = alpha;
    for (const [lower, upper] of fibBands(geometry.levels)) {
      g.fillStyle = upper.color;
      g.fillRect(Math.min(lower.x, upper.x), 0, Math.abs(upper.x - lower.x), bottom);
    }
    g.globalAlpha = 1;
  }

  if (setFibTrendStroke(g, drawing)) {
    g.beginPath();
    g.moveTo(geometry.guide[0].x, geometry.guide[0].y);
    for (const point of geometry.guide.slice(1)) g.lineTo(point.x, point.y);
    g.stroke();
  }

  for (const item of geometry.levels) {
    if (item.x < -20 || item.x > right + 20) continue;
    setFibLevelStroke(g, drawing, item.level);
    g.beginPath();
    g.moveTo(item.x, 0);
    g.lineTo(item.x, bottom);
    g.stroke();
  }
  g.setLineDash([]);

  if (resolveDrawingProperty(drawing, "fibShowLevels") !== false) {
    g.font = fibFont(drawing);
    const hAlign = resolveDrawingProperty(drawing, "fibLabelsHAlign") ?? "right";
    const vAlign = resolveDrawingProperty(drawing, "fibLabelsVAlign") ?? "bottom";
    for (const item of geometry.levels) {
      if (item.x < -60 || item.x > right + 60) continue;
      const text = fibLabelText(drawing, item.level, null);
      if (!text) continue;
      g.fillStyle = item.color;
      drawVerticalFibLabel(g, text, item.x, hAlign, vAlign, bottom);
    }
  }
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
