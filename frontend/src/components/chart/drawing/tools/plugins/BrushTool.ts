/**
 * BrushTool — renders and hit-tests freehand strokes (TradingView's BRUSHES
 * section: Brush and Highlighter).
 *
 * Both tools share one adapter factory; every difference is manifest data
 * (`types/drawingToolManifest.ts`), measured on tradingview.com 2026-12-03:
 * - Brush: 2 px #00bcd4 stroke, optional arrow at either end, optional
 *   Background that fills the stroke closed back to its first sample.
 * - Highlighter: 20 px #f23645 stroke whose colour carries 20% opacity
 *   (`strokeControls.opacity`), thickness presets 8-96 px.
 * Strokes use round caps/joins and a midpoint-quadratic curve through the
 * samples; selection shows ring handles on the first and last sample.
 */
import type { Drawing, Point as Pt } from "@/types";
import type { DrawingTool } from "@/types";
import {
  getDrawingToolManifestEntry,
  resolveDrawingProperty,
} from "../../../../../types/drawingToolManifest";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import type { Projector } from "../../drawingRenderer";
import {
  type DrawingToolPlugin,
  registerTool,
  defaultMovePoints,
  HANDLE_RADIUS,
  TOL,
  distToSegment,
} from "../ToolRegistry";
import { arrowHead, handle } from "./shared";

type XY = { x: number; y: number };

function project(
  pt: Pt,
  toX: (t: number) => number | null,
  toY: (v: number) => number | null,
): XY | null {
  const x = toX(pt.time);
  const y = toY(pt.price);
  return x != null && y != null ? { x, y } : null;
}

const MIN_PRESSURE_SCALE = 0.35;
const PRESSURE_RANGE = 0.9;

/**
 * Map normalized pen pressure to a stable visual width. Mouse/touch points have
 * no pressure and therefore keep the configured width exactly, preserving all
 * historical strokes. The non-zero floor avoids gaps from pen-up jitter.
 */
export function pressureStrokeWidth(baseWidth: number, pressure?: number): number {
  const safeBase = Math.max(0.5, Number.isFinite(baseWidth) ? baseWidth : 1.5);
  if (!Number.isFinite(pressure)) return safeBase;
  const normalized = Math.max(0, Math.min(1, Number(pressure)));
  return safeBase * (MIN_PRESSURE_SCALE + normalized * PRESSURE_RANGE);
}

export function pressureSegmentWidths(
  points: readonly Pt[],
  baseWidth: number,
): number[] {
  const widths: number[] = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const a = pressureStrokeWidth(baseWidth, points[index]?.pressure);
    const b = pressureStrokeWidth(baseWidth, points[index + 1]?.pressure);
    widths.push((a + b) / 2);
  }
  return widths;
}

/**
 * Stroke width of a freehand drawing. Tools with preset thicknesses never go
 * below their smallest preset (older Highlighter drawings stored 1-4 px but
 * always rendered at the 8 px floor).
 */
export function brushStrokeWidth(d: Pick<Drawing, "tool" | "lineWidth">): number {
  const widths = getDrawingToolManifestEntry(d.tool).strokeControls?.widths;
  const floor = widths?.length ? Math.min(...widths) : 0.5;
  const width = Number.isFinite(d.lineWidth) && d.lineWidth > 0 ? d.lineWidth : 2;
  return Math.max(width, floor);
}

/** Stroke alpha: the drawing opacity when the colour carries it, else opaque. */
function strokeAlpha(d: Drawing): number {
  if (getDrawingToolManifestEntry(d.tool).strokeControls?.opacity !== true) return 1;
  const opacity = resolveDrawingProperty(d, "opacity");
  return Number.isFinite(opacity) ? Math.max(0, Math.min(1, Number(opacity))) : 1;
}

/** Background is a dialog option (default off) of tools with a fill feature. */
function backgroundEnabled(d: Drawing): boolean {
  return getDrawingToolManifestEntry(d.tool).settingsFeatures.includes("fill") &&
    resolveDrawingProperty(d, "channelBackground") === true;
}

/** Smooth path through the samples (midpoint quadratic curve). */
function tracePath(g: CanvasRenderingContext2D, pts: readonly XY[]) {
  g.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    g.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2);
  }
  const last = pts[pts.length - 1];
  g.lineTo(last.x, last.y);
}

/** First sample at least `minDistance` px away from the tip, for arrow direction. */
function arrowTail(pts: readonly XY[], fromEnd: boolean, minDistance: number): XY | null {
  const tip = fromEnd ? pts[pts.length - 1] : pts[0];
  for (let step = 1; step < pts.length; step++) {
    const candidate = fromEnd ? pts[pts.length - 1 - step] : pts[step];
    if (Math.hypot(candidate.x - tip.x, candidate.y - tip.y) >= minDistance) return candidate;
  }
  return pts.length > 1 ? (fromEnd ? pts[0] : pts[pts.length - 1]) : null;
}

function insidePolygon(px: number, py: number, pts: readonly XY[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if ((a.y > py) !== (b.y > py) && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

function makeBrushTool(tool: Extract<DrawingTool, "brush" | "highlighter">): DrawingToolPlugin {
  return {
    tool,
    minPoints: 2,
    continuous: true,
    render(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, selected: boolean) {
      if (d.points.length < 2) return;
      const projected = d.points.map((pt) => project(pt, proj.toX, proj.toY));
      const pts = projected.filter((pt): pt is XY => pt !== null);
      if (pts.length < 2) return;
      const baseWidth = brushStrokeWidth(d);

      g.save();
      g.setLineDash([]);
      g.lineCap = "round";
      g.lineJoin = "round";

      if (backgroundEnabled(d)) {
        g.save();
        g.globalAlpha = resolveDrawingProperty(d, "opacity") ?? 0.2;
        g.fillStyle = d.fillColor ?? d.color;
        g.beginPath();
        tracePath(g, pts);
        g.closePath();
        g.fill();
        g.restore();
      }

      g.globalAlpha = strokeAlpha(d);
      g.strokeStyle = d.color;
      const pressureAware = d.points.some((point) => Number.isFinite(point.pressure));
      if (pressureAware) {
        // Pointer-continuous points are already sampled at a <=2px cadence.
        // Stroking each short segment with round caps yields a smooth envelope
        // while allowing Canvas2D's otherwise path-wide lineWidth to vary.
        const widths = pressureSegmentWidths(d.points, baseWidth);
        for (let index = 0; index < d.points.length - 1; index += 1) {
          const a = projected[index];
          const b = projected[index + 1];
          if (!a || !b) continue;
          g.lineWidth = widths[index];
          g.beginPath();
          g.moveTo(a.x, a.y);
          g.lineTo(b.x, b.y);
          g.stroke();
        }
      } else {
        g.lineWidth = baseWidth;
        g.beginPath();
        tracePath(g, pts);
        g.stroke();
      }

      const arrowSize = Math.max(10, baseWidth * 4);
      for (const [end, fromEnd] of [[d.lineStart, false], [d.lineEnd, true]] as const) {
        if (end !== "arrow") continue;
        const tip = fromEnd ? pts[pts.length - 1] : pts[0];
        const tail = arrowTail(pts, fromEnd, arrowSize / 2);
        if (tail) arrowHead(g, tail.x, tail.y, tip.x, tip.y, d.color, arrowSize, "open", baseWidth);
      }
      g.restore();

      if (selected) {
        handle(g, pts[0].x, pts[0].y);
        handle(g, pts[pts.length - 1].x, pts[pts.length - 1].y);
      }
    },
    hitTest(
      d: Drawing,
      px: number,
      py: number,
      toX: HitTestProjector,
      toY: HitTestProjector,
    ): HitResult[] {
      const results: HitResult[] = [];
      const projected = d.points.map((pt) => ({
        x: toX(pt.time),
        y: toY(pt.price),
      }));
      const baseWidth = brushStrokeWidth(d);
      const segmentWidths = pressureSegmentWidths(d.points, baseWidth);
      const first = projected[0];
      const last = projected[projected.length - 1];
      if (first?.x != null && first.y != null) {
        const distance = Math.hypot(px - first.x, py - first.y);
        if (distance <= HANDLE_RADIUS) {
          results.push({ drawing: d, target: "p1", anchorIndex: 0, distance });
        }
      }
      if (last?.x != null && last.y != null) {
        const distance = Math.hypot(px - last.x, py - last.y);
        if (distance <= HANDLE_RADIUS) {
          results.push({
            drawing: d,
            target: "p2",
            anchorIndex: projected.length - 1,
            distance,
          });
        }
      }
      for (let j = 0; j < projected.length - 1; j++) {
        const a = projected[j],
          b = projected[j + 1];
        if (a.x == null || a.y == null || b.x == null || b.y == null) continue;
        const segDist = distToSegment(px, py, a.x, a.y, b.x, b.y);
        const tolerance = Math.max(TOL, (segmentWidths[j] ?? baseWidth) / 2 + 3);
        if (segDist < tolerance)
          results.push({ drawing: d, target: "body", distance: segDist });
      }
      if (results.length === 0 && backgroundEnabled(d)) {
        const polygon = projected.filter(
          (pt): pt is XY => pt.x != null && pt.y != null,
        );
        if (polygon.length > 2 && insidePolygon(px, py, polygon)) {
          results.push({ drawing: d, target: "body", distance: TOL });
        }
      }
      return results;
    },
    getAnchors(d, toX, toY) {
      if (d.points.length === 0) return [];
      const first = project(d.points[0], toX, toY);
      const lastIndex = d.points.length - 1;
      if (lastIndex === 0) {
        return [{
          index: 0,
          x: first?.x ?? null,
          y: first?.y ?? null,
          target: "p1" as const,
        }];
      }
      const last = project(d.points[lastIndex], toX, toY);
      return [
        {
          index: 0,
          x: first?.x ?? null,
          y: first?.y ?? null,
          target: "p1" as const,
        },
        {
          index: lastIndex,
          x: last?.x ?? null,
          y: last?.y ?? null,
          target: "p2" as const,
        },
      ];
    },
    movePoints: defaultMovePoints,
    boundingBox(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
      const xs = d.points
        .map((pt) => toX(pt.time))
        .filter((v): v is number => v != null);
      const ys = d.points
        .map((pt) => toY(pt.price))
        .filter((v): v is number => v != null);
      if (xs.length === 0 || ys.length === 0) return null;
      const baseWidth = brushStrokeWidth(d);
      const strokeRadius = Math.max(
        TOL,
        Math.max(10, baseWidth * 4),
        ...d.points.map((point) => pressureStrokeWidth(baseWidth, point.pressure) / 2 + 3),
      );
      return {
        x: Math.min(...xs) - strokeRadius,
        y: Math.min(...ys) - strokeRadius,
        w: Math.max(...xs) - Math.min(...xs) + strokeRadius * 2,
        h: Math.max(...ys) - Math.min(...ys) + strokeRadius * 2,
      };
    },
  };
}

registerTool(makeBrushTool("brush"));
registerTool(makeBrushTool("highlighter"));
