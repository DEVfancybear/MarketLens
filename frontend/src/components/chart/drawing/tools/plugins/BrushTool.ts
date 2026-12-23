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
 * The stroke is smoothed (`smoothStroke`); strokes saved before 2026-12-23
 * have no `strokeSmoothing` and keep the curve they were drawn with.
 */
import type { Drawing } from "@/types";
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
  TOL,
} from "../ToolRegistry";
import { fillCurrentPath, pathEnds, shapeFill, smallHandle, strokeLineEnds } from "./shared";
import {
  boundsFromPoints,
  curveAlong,
  curveBodyHits,
  projectPoint,
  projectPoints,
  smoothStroke,
  strokeReach,
  traceCurve,
  traceLines,
  visiblePoints,
  type StrokeSample,
} from "./shapeGeometry";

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
function brushBackground(d: Drawing): string | null {
  return getDrawingToolManifestEntry(d.tool).settingsFeatures.includes("fill")
    ? shapeFill(d, d.color)
    : null;
}

type Stroke = { readonly line: readonly StrokeSample[]; readonly pressure: boolean };

/** The stroke on screen, smoothed as the drawing asks (`strokeSmoothing`). */
function projectStroke(d: Drawing, toX: HitTestProjector, toY: HitTestProjector): Stroke | null {
  const width = brushStrokeWidth(d);
  const samples = d.points.flatMap((point): StrokeSample[] => {
    const at = projectPoint(point, toX, toY);
    return at ? [{ ...at, width: pressureStrokeWidth(width, point.pressure) }] : [];
  });
  if (samples.length === 0) return null;
  // A canvas paints no line of length 0, not even its round caps.
  if (samples.length === 1) samples.push({ ...samples[0], x: samples[0].x + 0.01 });
  return {
    line: d.strokeSmoothing ? smoothStroke(samples) : samples,
    pressure: d.points.some((point) => Number.isFinite(point.pressure)),
  };
}

function traceStroke(g: CanvasRenderingContext2D, d: Drawing, line: readonly StrokeSample[]) {
  if (d.strokeSmoothing) traceLines(g, line);
  else traceCurve(g, curveAlong(line));
}

function makeBrushTool(tool: Extract<DrawingTool, "brush" | "highlighter">): DrawingToolPlugin {
  return {
    tool,
    // A click without a move leaves a dot (TradingView).
    minPoints: 1,
    continuous: true,
    render(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, selected: boolean) {
      const stroke = projectStroke(d, proj.toX, proj.toY);
      if (!stroke) return;
      const { line, pressure } = stroke;
      const baseWidth = brushStrokeWidth(d);

      g.save();
      g.setLineDash([]);
      g.lineCap = "round";
      g.lineJoin = "round";

      const background = brushBackground(d);
      if (background) {
        g.beginPath();
        traceStroke(g, d, line);
        fillCurrentPath(g, background, resolveDrawingProperty(d, "opacity") ?? 0.2);
      }

      g.globalAlpha = strokeAlpha(d);
      g.strokeStyle = d.color;
      if (pressure) {
        // One width per path: short round-capped steps make the width flow.
        for (let index = 0; index < line.length - 1; index += 1) {
          g.lineWidth = (line[index].width + line[index + 1].width) / 2;
          g.beginPath();
          traceLines(g, [line[index], line[index + 1]]);
          g.stroke();
        }
      } else {
        g.lineWidth = baseWidth;
        g.beginPath();
        traceStroke(g, d, line);
        g.stroke();
      }

      // Its points lie a pixel or two apart: aim along the last stretch instead.
      strokeLineEnds(g, d, d.points.length > 1 ? pathEnds(line, baseWidth * 2.5) : null, baseWidth, { past: baseWidth / 2, cap: "round" });
      g.restore();

      // Marks on the ends: they move the stroke, as its line does.
      if (selected) for (const { x, y } of [line[0], line[line.length - 1]]) smallHandle(g, x, y);
    },
    hitTest(d, px, py, toX, toY): HitResult[] {
      const stroke = projectStroke(d, toX, toY);
      if (!stroke) return [];
      const widest = Math.max(...stroke.line.map((sample) => sample.width));
      return curveBodyHits(d, stroke.line, px, py, Math.max(TOL, widest / 2 + 3));
    },
    mouseReach: (d) => strokeReach({ lineWidth: brushStrokeWidth(d) }),
    getAnchors: () => [],
    movePoints: defaultMovePoints,
    boundingBox(d, toX, toY) {
      const width = brushStrokeWidth(d);
      return boundsFromPoints(
        visiblePoints(projectPoints(d.points, toX, toY)),
        Math.max(TOL, width * 4, ...d.points.map(({ pressure }) => pressureStrokeWidth(width, pressure) / 2 + 3)),
      );
    },
  };
}

registerTool(makeBrushTool("brush"));
registerTool(makeBrushTool("highlighter"));
