/**
 * Shared canvas drawing helpers used by all tool plugins.
 */

import type { Drawing } from "@/types";
import {
  getDrawingToolManifestEntry,
  resolveDrawingProperty,
} from "../../../../../types/drawingToolManifest";
import { STUDY_THEME_INK } from "../../../../../types/studyTools";
import { canvasFont } from "./textMetrics";
import { clipToPane, type PaneEdges, type Segment } from "./lineGeometry";

export { canvasFont, fontFamily } from "./textMetrics";

/**
 * Dash of a line style at the pen's current width: set `lineWidth` first.
 * TradingView's dashes grow with the line: dotted 1:3, dashed 5:6 widths
 * (every tool, 1 to 4px, 2026-12-22).
 */
export function applyStyle(
  g: CanvasRenderingContext2D,
  style: string | undefined,
) {
  const w = g.lineWidth;
  if (style === "dashed") g.setLineDash([5 * w, 6 * w]);
  else if (style === "dotted") g.setLineDash([w, 3 * w]);
  else g.setLineDash([]);
}

export function line(
  g: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
) {
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
  g.stroke();
}

/** Solid lines end round, dashes are cut square. */
export const lineCapOf = (style: string | undefined): CanvasLineCap =>
  style === "dashed" || style === "dotted" ? "butt" : "round";

/** Middle of the pixels that a line of `width` along an axis covers, so that it is sharp. */
export const onPixels = (value: number, width: number) => Math.round(value) + (width % 2 ? 0.5 : 0);

/**
 * One straight line with the current pen. TradingView draws the lines of all its line and
 * Fibonacci tools like this: level and upright ones stand on whole pixels.
 */
export function strokeSegment(
  g: CanvasRenderingContext2D,
  a: ScreenPoint,
  b: ScreenPoint,
  style?: string,
  cap = lineCapOf(style),
) {
  const level = a.y === b.y ? onPixels(a.y, g.lineWidth) : null;
  const upright = level === null && a.x === b.x ? onPixels(a.x, g.lineWidth) : null;
  g.lineCap = cap;
  line(g, upright ?? a.x, level ?? a.y, upright ?? b.x, level ?? b.y);
}

/**
 * A line that runs on past its first point. Its dashes count from that point, both ways: the
 * line starts a whole number of them before it, so a little outside the pane.
 */
export function strokeRunning(
  g: CanvasRenderingContext2D,
  running: Segment,
  from: ScreenPoint,
  style?: string,
  cap?: CanvasLineCap,
) {
  const cycle = running.a === from || lineCapOf(style) === "round" ? 0 : g.getLineDash().reduce((sum, dash) => sum + dash, 0);
  const before = Math.hypot(running.a.x - from.x, running.a.y - from.y);
  const share = cycle && before ? (Math.ceil(before / cycle) * cycle) / before : 1;
  strokeSegment(g, {
    x: from.x + (running.a.x - from.x) * share,
    y: from.y + (running.a.y - from.y) * share,
  }, running.b, style, cap);
}

/**
 * The band between two lines, in the current fill. The lines may run far out of the pane: cut
 * at its edge here, or the canvas would lose the precision of a thin band.
 */
export function fillQuad(g: CanvasRenderingContext2D, first: Segment, second: Segment, pane: PaneEdges) {
  const band = clipToPane([first.a, first.b, second.b, second.a], pane);
  if (band.length < 3) return;
  tracePolygon(g, band);
  g.fill();
}

/** Strokes the current path the way TradingView joins lines: round corners. */
export function strokeCurrentPath(g: CanvasRenderingContext2D, style?: string, cap = lineCapOf(style)) {
  g.save();
  g.lineJoin = "round";
  g.lineCap = cap;
  g.stroke();
  g.restore();
}

/** Arms of an arrow head reach this many line widths back and aside (45 degrees). */
const ARROW_ARM = 5;

/**
 * TradingView's one arrow head, on line ends and ranges alike: two open arms
 * at `tip` pointing away from `from`, in the current pen and dash.
 */
export function strokeArrowHead(
  g: CanvasRenderingContext2D,
  from: ScreenPoint,
  tip: ScreenPoint,
  width: number,
  cap: CanvasLineCap = "round",
) {
  const length = Math.hypot(tip.x - from.x, tip.y - from.y);
  if (length === 0) return;
  const reach = (ARROW_ARM * width) / length;
  const back = { x: (from.x - tip.x) * reach, y: (from.y - tip.y) * reach };
  g.save();
  g.lineWidth = width;
  g.lineJoin = "round";
  g.lineCap = cap;
  strokePath(g, [
    { x: tip.x + back.x + back.y, y: tip.y + back.y - back.x },
    tip,
    { x: tip.x + back.x - back.y, y: tip.y + back.y + back.x },
  ]);
  g.restore();
}

/**
 * Selection chrome shared by every drawing. TradingView paints anchors in its
 * accent blue regardless of the drawing's own colour, filled with the pane
 * background so the chart stays readable underneath.
 */
/**
 * Background colour of a filled shape, or null when it has none. The dialog's
 * "Background" checkbox (`channelBackground`, manifest default) switches it
 * off; payloads without the flag keep their stored `fillColor` behaviour.
 * `fallback` is used by tools whose background defaults to the stroke colour.
 */
export function shapeFill(d: Drawing, fallback?: string): string | null {
  if (resolveDrawingProperty(d, "channelBackground") === false) return null;
  const color = d.fillColor && d.fillColor !== "none" ? d.fillColor : fallback;
  return color ?? null;
}

/** Body colour of shapes that paint a box even without a stored `fillColor`. */
const SHAPE_BACKGROUND_FALLBACK: Partial<Record<Drawing["tool"], string>> = {
  callout: "#2a2e39",
  table: "#131722",
};

/**
 * Background of a shape-profile drawing (TradingView's `fillBackground` +
 * `backgroundColor`), shared by the renderers, the settings dialog and the
 * floating toolbar so "Background" means the same thing everywhere.
 */
export function shapeBackground(d: Drawing): string | null {
  return shapeFill(d, SHAPE_BACKGROUND_FALLBACK[d.tool]);
}

/**
 * TradingView's "Background" checkbox: switching it off keeps the colour and
 * opacity (only `fillBackground` changes); switching it on restores them, or
 * the tool's default colour when an old payload cleared the fill.
 */
export function shapeBackgroundPatch(d: Drawing, enabled: boolean): Partial<Drawing> {
  if (!enabled) return { channelBackground: false };
  const stored = d.fillColor && d.fillColor !== "none" ? d.fillColor : undefined;
  const manifestFill: unknown = getDrawingToolManifestEntry(d.tool).defaultProperties.fillColor;
  return {
    channelBackground: true,
    fillColor: stored ??
      (typeof manifestFill === "string" ? manifestFill : undefined) ??
      SHAPE_BACKGROUND_FALLBACK[d.tool] ??
      d.color,
  };
}

type ScreenPoint = { readonly x: number; readonly y: number };
/** The two ends of an open line: its tip, and the point an arrow there comes from. */
export type LineEnds = readonly [LineEnd, LineEnd];
interface LineEnd { readonly tip: ScreenPoint; readonly from: ScreenPoint }

/** Ends of a stroked path; `minDistance` skips the last pixels of a freehand stroke. */
export function pathEnds(pts: readonly ScreenPoint[], minDistance = 0.01): LineEnds | null {
  const start = arrowTail(pts, false, minDistance);
  const end = arrowTail(pts, true, minDistance);
  return start && end ? [{ tip: pts[0], from: start }, { tip: pts[pts.length - 1], from: end }] : null;
}

/** First point at least `minDistance` px away from the tip, for arrow direction. */
export function arrowTail(
  pts: readonly ScreenPoint[],
  fromEnd: boolean,
  minDistance: number,
): ScreenPoint | null {
  const tip = fromEnd ? pts[pts.length - 1] : pts[0];
  for (let step = 1; step < pts.length; step++) {
    const candidate = fromEnd ? pts[pts.length - 1 - step] : pts[step];
    if (Math.hypot(candidate.x - tip.x, candidate.y - tip.y) >= minDistance) return candidate;
  }
  return pts.length > 1 ? (fromEnd ? pts[0] : pts[pts.length - 1]) : null;
}

/**
 * TradingView "Left end" / "Right end" = Arrow: open barbs (two strokes) at the
 * first / last point, aimed along the line. Values resolve through the
 * manifest, so a tool can default one end to an arrow (Path). `past` moves the
 * tip beyond the point: half the width on Brush and on a solid Path.
 */
export function strokeLineEnds(
  g: CanvasRenderingContext2D,
  d: Drawing,
  ends: LineEnds | null,
  strokeWidth: number,
  { past = 0, cap = lineCapOf(d.lineStyle) }: { past?: number; cap?: CanvasLineCap } = {},
): void {
  ends?.forEach(({ tip, from }, index) => {
    if (resolveDrawingProperty(d, index === 0 ? "lineStart" : "lineEnd") !== "arrow") return;
    const shift = past / (Math.hypot(tip.x - from.x, tip.y - from.y) || 1);
    strokeArrowHead(g, from, {
      x: tip.x + (tip.x - from.x) * shift,
      y: tip.y + (tip.y - from.y) * shift,
    }, strokeWidth, cap);
  });
}

export const SELECTION_COLOR = "#2962ff";
const HANDLE_COLOR = "#1e53e5";
const HANDLE_SIZE_PX = 13;

let _paneBackground: { key: string; color: string } | null = null;
/** Resolved chart pane colour, re-read only when the document theme changes. */
export function paneBackground(): string {
  if (typeof document === "undefined") return "#000000";
  const root = document.documentElement;
  const key = `${root.className}|${root.getAttribute("data-theme") ?? ""}`;
  if (_paneBackground?.key !== key) {
    const color = getComputedStyle(root).getPropertyValue("--chart-bg").trim();
    _paneBackground = { key, color: color || "#000000" };
  }
  return _paneBackground.color;
}

export const isLightTheme = () =>
  typeof document !== "undefined" && document.documentElement.classList.contains("theme-light");

/** `color`, with the ink of the current theme for `STUDY_THEME_INK`. */
export function themeColor(color: string): string {
  if (color !== STUDY_THEME_INK) return color;
  return isLightTheme() ? "#0f0f0f" : "#dbdbdb";
}

type HandleShape = "round" | "square" | "small";
interface Handle { readonly x: number; readonly y: number; readonly shape: HandleShape }
/** A box in screen px, turned around its middle. */
export interface FrameBox { readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly turn?: number }
/** What marks a drawing as selected: its handles, and the frame around a text or a picture. */
export interface SelectionMarks { readonly handles: Handle[]; readonly frames: FrameBox[] }

/** The marks are collected here instead of painted while `collectHandles` runs. */
let collected: SelectionMarks | null = null;
/** Where the handle being dragged is: TradingView leaves that one out. */
let draggedHandle: ScreenPoint | null = null;
export function setDraggedHandle(at: ScreenPoint | null) {
  draggedHandle = at;
}
/** The small ring marks a drawing that only moves: it has no grip of its own. */
function isGripAt(handle: Handle, at: ScreenPoint) {
  const { x, y } = onPixel(at);
  return handle.shape !== "small" && Math.abs(handle.x - x) < 1 && Math.abs(handle.y - y) < 1;
}

/** TradingView puts every handle on the middle of a pixel, whatever the line under it does. */
const onPixel = ({ x, y }: ScreenPoint): ScreenPoint => ({ x: Math.round(x) + 0.5, y: Math.round(y) + 0.5 });

/**
 * Anchor handle: a ring on a disc of the pane colour, 13px across. TradingView
 * draws the ring 2px wide on the selection and 1px on the hovered drawing; the
 * small one (Arrow marks) is the same in both.
 */
function paintHandle(g: CanvasRenderingContext2D, { x, y, shape }: Handle, ring: 1 | 2) {
  g.save();
  g.globalAlpha = 1;
  g.fillStyle = paneBackground();
  g.strokeStyle = HANDLE_COLOR;
  g.lineWidth = ring;
  g.setLineDash([]);
  g.beginPath();
  if (shape === "small") g.arc(x, y, 5.5, 0, Math.PI * 2);
  else traceHandle(g, { x, y, shape }, HANDLE_SIZE_PX - ring);
  g.fill();
  if (shape === "small") {
    g.lineWidth = 1;
    g.beginPath();
    g.arc(x, y, 3.5, 0, Math.PI * 2);
  }
  g.stroke();
  g.restore();
}

function traceHandle(g: CanvasRenderingContext2D, { x, y, shape }: Handle, size: number) {
  const half = size / 2;
  if (shape === "square") g.roundRect(x - half, y - half, size, size, Math.max(0, half - 2.25));
  else g.arc(x, y, half, 0, Math.PI * 2);
}

function addHandle(g: CanvasRenderingContext2D, at: Handle) {
  const handle: Handle = { ...onPixel(at), shape: at.shape };
  if (draggedHandle && isGripAt(handle, draggedHandle)) return;
  if (collected) collected.handles.push(handle);
  else paintHandle(g, handle, 2);
}

/** The frame is this strong on the drawing under the pointer, and around an empty text. */
export const FAINT_FRAME = 0.4;

/** 2px just outside the box. */
function paintFrame(g: CanvasRenderingContext2D, { x, y, w, h, turn }: FrameBox, alpha: number) {
  g.save();
  g.globalAlpha = alpha;
  g.strokeStyle = SELECTION_COLOR;
  g.lineWidth = 2;
  g.lineJoin = "miter";
  g.setLineDash([]);
  if (turn) {
    g.translate(x + w / 2, y + h / 2);
    g.rotate(turn);
    g.translate(-x - w / 2, -y - h / 2);
  }
  g.strokeRect(x - 1, y - 1, w + 2, h + 2);
  g.restore();
}

/** Frame of a selected text or picture. TradingView shows it, fainter, on the hovered one too. */
export function selectionFrame(g: CanvasRenderingContext2D, box: FrameBox, alpha = 1) {
  if (collected) collected.frames.push(box);
  else paintFrame(g, box, alpha);
}

/** Whether the current paint only collects handles: nothing of it shows. */
export const collectingHandles = () => collected !== null;

/**
 * The marks a tool paints when selected. `paintSelected` runs with an empty
 * clip, so nothing of it shows.
 */
export function collectHandles(g: CanvasRenderingContext2D, paintSelected: () => void): SelectionMarks {
  const outer = collected;
  const marks: SelectionMarks = { handles: [], frames: [] };
  collected = marks;
  g.save();
  g.beginPath();
  g.rect(0, 0, 0, 0);
  g.clip();
  try {
    paintSelected();
  } finally {
    collected = outer;
    g.restore();
  }
  return marks;
}

/** Paints collected marks: 2px rings while drawing, 1px and a faint frame on the hovered drawing. */
export function paintHandles(g: CanvasRenderingContext2D, { handles, frames }: SelectionMarks, ring: 1 | 2) {
  for (const frame of frames) paintFrame(g, frame, ring === 1 ? FAINT_FRAME : 1);
  for (const handle of handles) paintHandle(g, handle, ring);
}

/** Handles of the drawing under the pointer. */
export const paintHoverHandles = (g: CanvasRenderingContext2D, paintSelected: () => void) =>
  paintHandles(g, collectHandles(g, paintSelected), 1);

/** Glow of 3px around the handle under the pointer (`at`), selected or not. */
export function paintHandleHalo(g: CanvasRenderingContext2D, { handles }: SelectionMarks, at: ScreenPoint) {
  const grip = handles.find((handle) => isGripAt(handle, at));
  if (!grip) return;
  g.save();
  g.globalAlpha = 0.2;
  g.fillStyle = HANDLE_COLOR;
  g.beginPath();
  traceHandle(g, grip, HANDLE_SIZE_PX + 6);
  g.closePath();
  traceHandle(g, grip, HANDLE_SIZE_PX);
  g.fill("evenodd");
  g.restore();
}

/** Round anchor handle. `_color` is kept for call-site compatibility. */
export function handle(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  _color?: string,
) {
  addHandle(g, { x, y, shape: "round" });
}

/** Handle of a drawing that only moves (Arrow marks, brush strokes). */
export function smallHandle(g: CanvasRenderingContext2D, x: number, y: number) {
  addHandle(g, { x, y, shape: "small" });
}

/** Rounded-square handle for constrained (single-axis / offset) resizing. */
export function squareHandle(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  _color?: string,
) {
  addHandle(g, { x, y, shape: "square" });
}

/** Small ring on a line of the selected drawing: a mark, not a handle, so hovering shows none. */
export function selectionMark(g: CanvasRenderingContext2D, x: number, y: number) {
  if (collected) return;
  g.save();
  g.fillStyle = paneBackground();
  g.strokeStyle = HANDLE_COLOR;
  g.lineWidth = 1;
  g.setLineDash([]);
  g.beginPath();
  g.arc(x, y, 3, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.restore();
}

/** One handle on every point. */
export function handles(g: CanvasRenderingContext2D, points: readonly ScreenPoint[]) {
  for (const point of points) handle(g, point.x, point.y);
}

/** Stroke an open path through the points with the current pen. */
export function strokePath(g: CanvasRenderingContext2D, points: readonly ScreenPoint[]) {
  g.beginPath();
  points.forEach(({ x, y }, index) => (index === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
  g.stroke();
}

/** Fill the current path at `opacity` of the context's own alpha; no colour fills nothing. */
export function fillCurrentPath(g: CanvasRenderingContext2D, color: string | null, opacity = 1) {
  if (!color || color === "transparent") return;
  const alpha = g.globalAlpha;
  g.globalAlpha = alpha * opacity;
  g.fillStyle = color;
  g.fill();
  g.globalAlpha = alpha;
}

/** Fill each polygon on its own: overlaps add up, as in TradingView. */
export function fillPolygons(
  g: CanvasRenderingContext2D,
  polygons: readonly (readonly ScreenPoint[])[],
  color: string | null,
  opacity?: number,
) {
  for (const polygon of polygons) {
    tracePolygon(g, polygon);
    fillCurrentPath(g, color, opacity);
  }
}

function tracePolygon(g: CanvasRenderingContext2D, polygon: readonly ScreenPoint[]) {
  g.beginPath();
  addPolygon(g, polygon);
}

function addPolygon(g: CanvasRenderingContext2D, polygon: readonly ScreenPoint[]) {
  polygon.forEach(({ x, y }, index) => (index === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
  g.closePath();
}

const EVERYWHERE = 1e5;

/** Runs `paint` with the canvas closed inside each of the holes: a line's gap for its text. */
export function paintOutside(
  g: CanvasRenderingContext2D,
  holes: readonly (readonly ScreenPoint[])[],
  paint: () => void,
) {
  if (holes.length === 0) return paint();
  g.save();
  // One after the other: two holes that overlap must not open again.
  for (const hole of holes) {
    g.beginPath();
    g.rect(-EVERYWHERE, -EVERYWHERE, 2 * EVERYWHERE, 2 * EVERYWHERE);
    addPolygon(g, hole);
    g.clip("evenodd");
  }
  try {
    paint();
  } finally {
    g.restore();
  }
}

/**
 * Visual screen angle (degrees) of the segment p1→p2, measured from the
 * horizontal axis. Positive = upward (TradingView convention, where the
 * y-axis is inverted because canvas y grows downward).
 */
export function angleDeg(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  return (Math.atan2(y1 - y2, x2 - x1) * 180) / Math.PI;
}

/** "46.13º": at most two decimals, with TradingView's ordinal sign. */
export const formatAngle = (degrees: number) => `${Math.round(100 * degrees) / 100}\u00BA`;

/** Reach of the arc from the angle's corner. */
export const ANGLE_RADIUS = 50;

/** The dotted corner of Trend angle: a level leg from `a`, then the arc up or down to `b`. */
export function strokeAngle(g: CanvasRenderingContext2D, a: ScreenPoint, b: ScreenPoint, color: string) {
  const turn = Math.atan2(b.y - a.y, b.x - a.x);
  g.save();
  g.strokeStyle = color;
  g.lineWidth = 1;
  g.lineCap = "butt";
  g.setLineDash([1, 2]);
  g.beginPath();
  g.moveTo(a.x, a.y);
  g.lineTo(a.x + ANGLE_RADIUS, a.y);
  g.arc(a.x, a.y, ANGLE_RADIUS, 0, turn, turn < 0);
  g.stroke();
  g.restore();
}

export function chip(
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  bgAlpha?: number,
  /** Border radius (default 4). TradingView positions use 2 for tighter look. */
  radius?: number,
  /** Optional font size (px, default 11) and text colour (default #fff). */
  opts?: { fontSize?: number; textColor?: string },
) {
  g.save();
  const fs = opts?.fontSize ?? 11;
  g.font = canvasFont(fs, { weight: 500 });
  const w = g.measureText(text).width + 6; // 3 px horizontal padding each side
  g.fillStyle = color;
  g.globalAlpha = bgAlpha ?? 0.85;
  const r = radius ?? 4;
  const h = Math.max(15, fs + 4); // chip height grows with font size
  g.beginPath();
  // arcTo-based roundRect for cross-browser compatibility.
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
  g.fill();
  g.globalAlpha = 1;
  g.fillStyle = opts?.textColor ?? "#fff";
  g.textBaseline = "middle";
  // Vertically centered in the chip.
  g.fillText(text, x + 3, y + h / 2 + 0.5);
  g.restore();
}
