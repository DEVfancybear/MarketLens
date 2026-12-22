/**
 * Shared canvas drawing helpers used by all tool plugins.
 */

import type { Drawing } from "@/types";
import {
  getDrawingToolManifestEntry,
  resolveDrawingProperty,
} from "../../../../../types/drawingToolManifest";
import { layoutShapeText } from "./shapeTextLayout";

// Canvas `ctx.font` cannot resolve CSS custom properties: `"28px var(--font-sans)"`
// is an UNPARSEABLE font string, so the whole assignment is silently ignored and
// size/bold/italic never take effect. Resolve `--font-sans` to a concrete family
// once (cached) and build canvas font strings from it instead.
let _fontFamily: string | null = null;
export function fontFamily(): string {
  if (_fontFamily) return _fontFamily;
  if (typeof window !== "undefined") {
    const v = getComputedStyle(document.documentElement)
      .getPropertyValue("--font-sans")
      .trim();
    _fontFamily = v || '"Inter", system-ui, sans-serif';
  } else {
    _fontFamily = '"Inter", system-ui, sans-serif';
  }
  return _fontFamily;
}

/** Build a valid canvas font string (optionally bold / italic / weight). */
export function canvasFont(
  sizePx: number,
  opts?: { bold?: boolean; italic?: boolean; weight?: number },
): string {
  const i = opts?.italic ? "italic " : "";
  const w = opts?.weight != null ? `${opts.weight} ` : "";
  const b = opts?.bold ? "bold " : "";
  return `${i}${w}${b}${sizePx}px ${fontFamily()}`;
}

export function applyStyle(
  g: CanvasRenderingContext2D,
  style: string | undefined,
) {
  if (style === "dashed") g.setLineDash([6, 3]);
  else if (style === "dotted") g.setLineDash([2, 3]);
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

/**
 * Filled triangular arrowhead at the tip (x2,y2), oriented along the segment
 * (x1,y1)→(x2,y2). Used by the Path tool (TradingView draws a single arrow at
 * the end of the connected segments).
 */
export function arrowHead(
  g: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  size = 11,
  /** "open": two stroked barbs (TradingView's Brush line ends). */
  style: "filled" | "open" = "filled",
  strokeWidth = 2,
) {
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const spread = Math.PI / 7; // ~26° half-angle
  const left = { x: x2 - size * Math.cos(ang - spread), y: y2 - size * Math.sin(ang - spread) };
  const right = { x: x2 - size * Math.cos(ang + spread), y: y2 - size * Math.sin(ang + spread) };
  g.save();
  g.setLineDash([]);
  g.beginPath();
  if (style === "open") {
    g.strokeStyle = color;
    g.lineWidth = strokeWidth;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.moveTo(left.x, left.y);
    g.lineTo(x2, y2);
    g.lineTo(right.x, right.y);
    g.stroke();
  } else {
    g.fillStyle = color;
    g.moveTo(x2, y2);
    g.lineTo(left.x, left.y);
    g.lineTo(right.x, right.y);
    g.closePath();
    g.fill();
  }
  g.restore();
}

/**
 * Draws a shape's text inside / above / below the given screen-space box the
 * way TradingView does (see `layoutShapeText` for the measured rules). The
 * layout comes from the tool manifest (`shapeText.layout`): Rectangle-style
 * "box" honours Top/Inside/Bottom and Left/Center/Right; Circle/Ellipse use
 * "inscribed" (centred, wrapped to the inscribed square). Defaults for
 * colour, size and alignment resolve through the manifest as well.
 */
export function renderShapeText(
  g: CanvasRenderingContext2D,
  d: Pick<Drawing, "tool" | "text" | "fontSize" | "bold" | "italic" | "textColor" | "color" | "textHAlign" | "textVAlign">,
  ox: number,
  oy: number,
  w: number,
  h: number,
) {
  if (!d.text?.trim()) return;
  const fontSize = resolveDrawingProperty(d, "fontSize") ?? 14;
  g.save();
  g.setLineDash([]);
  g.font = canvasFont(fontSize, {
    bold: resolveDrawingProperty(d, "bold"),
    italic: resolveDrawingProperty(d, "italic"),
  });
  // Raw value: payloads saved before per-tool text colours fall back to the
  // border colour, as they always did.
  g.fillStyle = d.textColor || d.color;
  g.textBaseline = "middle";
  const lines = layoutShapeText(
    {
      text: d.text,
      fontSize,
      hAlign: resolveDrawingProperty(d, "textHAlign") ?? "center",
      vAlign: resolveDrawingProperty(d, "textVAlign") ?? "middle",
      layout: getDrawingToolManifestEntry(d.tool).shapeText?.layout ?? "box",
    },
    { left: ox, top: oy, width: w, height: h },
    (s) => g.measureText(s).width,
  );
  for (const line of lines) {
    g.textAlign = line.align;
    g.fillText(line.text, line.x, line.y);
  }
  g.restore();
}

/**
 * Text attached to a line, as TradingView draws it: rotated with the line,
 * anchored at the left end / midpoint / right end (`textHAlign`) and placed
 * above / on / below the line (`textVAlign`). Defaults come from the tool's
 * manifest, falling back to TradingView's Trendline default (Top, Center).
 */
export function renderLineText(
  g: CanvasRenderingContext2D,
  d: Pick<Drawing, "tool" | "text" | "fontSize" | "bold" | "italic" | "textColor" | "color" | "textHAlign" | "textVAlign">,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  _selected?: boolean,
) {
  const text = d.text?.trim() ?? "";
  if (!text) return;
  // Read left to right whatever the drawing direction.
  const [left, right] = x1 <= x2 ? [{ x: x1, y: y1 }, { x: x2, y: y2 }] : [{ x: x2, y: y2 }, { x: x1, y: y1 }];
  const hAlign = resolveDrawingProperty(d, "textHAlign") ?? "center";
  const vAlign = resolveDrawingProperty(d, "textVAlign") ?? "top";
  const anchor = hAlign === "left" ? left : hAlign === "right" ? right : {
    x: (left.x + right.x) / 2,
    y: (left.y + right.y) / 2,
  };
  const fontSize = resolveDrawingProperty(d, "fontSize") ?? 14;
  const lines = text.split(/\r?\n/);
  const lineHeight = fontSize * 1.22;
  const gap = 4;
  // Offset of the first line's baseline-centre from the line.
  const blockHeight = lineHeight * lines.length;
  const firstLineY = vAlign === "top"
    ? -gap - blockHeight + lineHeight / 2
    : vAlign === "bottom"
      ? gap + lineHeight / 2
      : -blockHeight / 2 + lineHeight / 2;

  g.save();
  g.translate(anchor.x, anchor.y);
  g.rotate(Math.atan2(right.y - left.y, right.x - left.x));
  g.setLineDash([]);
  g.font = canvasFont(fontSize, { bold: d.bold, italic: d.italic });
  g.fillStyle = d.textColor || d.color;
  g.textAlign = hAlign === "left" ? "left" : hAlign === "right" ? "right" : "center";
  g.textBaseline = "middle";
  const inset = hAlign === "left" ? gap : hAlign === "right" ? -gap : 0;
  lines.forEach((lineText, index) => {
    g.fillText(lineText, inset, firstLineY + index * lineHeight);
  });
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

type ScreenPoint = { x: number; y: number };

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
 * first / last point of a stroked path, aimed along the path. Values resolve
 * through the manifest, so a tool can default one end to an arrow (Path).
 */
export function strokeLineEnds(
  g: CanvasRenderingContext2D,
  d: Drawing,
  pts: readonly ScreenPoint[],
  strokeWidth: number,
): void {
  if (pts.length < 2) return;
  const arrowSize = Math.max(10, strokeWidth * 4);
  const ends = [
    [resolveDrawingProperty(d, "lineStart"), false],
    [resolveDrawingProperty(d, "lineEnd"), true],
  ] as const;
  for (const [end, fromEnd] of ends) {
    if (end !== "arrow") continue;
    const tip = fromEnd ? pts[pts.length - 1] : pts[0];
    const tail = arrowTail(pts, fromEnd, arrowSize / 2);
    if (tail) arrowHead(g, tail.x, tail.y, tip.x, tip.y, d.color, arrowSize, "open", strokeWidth);
  }
}

export const SELECTION_COLOR = "#2962ff";
const HANDLE_RADIUS_PX = 5.5;
const SQUARE_HANDLE_SIZE_PX = 11;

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

function beginHandle(g: CanvasRenderingContext2D) {
  g.save();
  g.globalAlpha = 1;
  g.fillStyle = paneBackground();
  g.strokeStyle = SELECTION_COLOR;
  g.lineWidth = 2;
  g.setLineDash([]);
  g.beginPath();
}

/** Round anchor handle. `_color` is kept for call-site compatibility. */
export function handle(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  _color?: string,
) {
  beginHandle(g);
  g.arc(x, y, HANDLE_RADIUS_PX, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.restore();
}

/** Rounded-square handle for constrained (single-axis / offset) resizing. */
export function squareHandle(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  _color?: string,
) {
  const size = SQUARE_HANDLE_SIZE_PX;
  const left = x - size / 2;
  const top = y - size / 2;
  const radius = 2.5;
  beginHandle(g);
  g.moveTo(left + radius, top);
  g.arcTo(left + size, top, left + size, top + size, radius);
  g.arcTo(left + size, top + size, left, top + size, radius);
  g.arcTo(left, top + size, left, top, radius);
  g.arcTo(left, top, left + size, top, radius);
  g.closePath();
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
    g.beginPath();
    polygon.forEach(({ x, y }, index) => (index === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
    g.closePath();
    fillCurrentPath(g, color, opacity);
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

/**
 * Draw a small arc at the origin point illustrating the angle between the
 * horizontal baseline and the segment p1→p2 (TradingView "Trend angle" style).
 */
export function angleArc(
  g: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
) {
  const radius = 50;
  // Baseline points to the right; the segment ends at the screen angle.
  const a = Math.atan2(y2 - y1, x2 - x1); // canvas-space angle (y down)
  g.save();
  g.strokeStyle = color;
  g.lineWidth = 1;
  // TradingView draws both the reference baseline and the arc dotted.
  g.setLineDash([1, 2]);
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x1 + radius, y1);
  g.stroke();
  g.beginPath();
  const ccw = a < 0; // upward segments sweep counter-clockwise in canvas space
  g.arc(x1, y1, radius, 0, a, ccw);
  g.stroke();
  // Plain text label beside the baseline, one decimal like TradingView.
  g.setLineDash([]);
  g.fillStyle = color;
  g.font = canvasFont(12);
  g.textAlign = "left";
  g.textBaseline = "middle";
  g.fillText(`${angleDeg(x1, y1, x2, y2).toFixed(1)}\u00B0`, x1 + radius + 8, y1);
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
