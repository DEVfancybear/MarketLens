/**
 * The two label forms of the pattern tools: names and ratios in a box of the
 * line colour, and Elliott degrees as plain text beside a point. Layout and
 * canvas calls measured on TradingView (2026-12-22).
 */
import { canvasFont } from "./shared";
import type { ElliottLabelStyle } from "./patternGeometry";
import type { XY } from "./shapeGeometry";

export interface LabelFont {
  readonly size: number;
  readonly bold?: boolean;
  readonly italic?: boolean;
}

export interface LabelBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Gap between a point and the near edge of its box, whatever the line width. */
const POINT_GAP = 5;
const BOX_RADIUS = 4;

/**
 * Widths of the labels painted last. Hit tests have no canvas to measure
 * with, so they read what the paint measured (an estimate before that).
 */
const paintedWidths = new Map<string, number>();
const MAX_PAINTED_WIDTHS = 512;

const widthKey = (text: string, font: LabelFont) =>
  `${font.size}|${font.bold ? 1 : 0}|${font.italic ? 1 : 0}|${text}`;

function measureLabel(g: CanvasRenderingContext2D, text: string, font: LabelFont): number {
  const width = g.measureText(text).width;
  if (paintedWidths.size >= MAX_PAINTED_WIDTHS) paintedWidths.clear();
  paintedWidths.set(widthKey(text, font), width);
  return width;
}

export function labelWidth(text: string, font: LabelFont): number {
  return paintedWidths.get(widthKey(text, font)) ?? text.length * font.size * 0.6;
}

export const labelBoxHeight = (font: LabelFont) => Math.round((font.size * 5) / 3);

/** A box above or below a point, or centred on it. */
export function labelBoxAt(
  at: XY,
  side: "above" | "below" | "center",
  textWidth: number,
  font: LabelFont,
): LabelBox {
  // TradingView's boxes are an even number of pixels wide, so the text centre
  // stays on a whole pixel (25 of 25 measured labels, 12 to 40px).
  const rounded = Math.round(textWidth + (font.size * 2) / 3);
  const w = rounded + (rounded % 2);
  const h = labelBoxHeight(font);
  const y = side === "above"
    ? Math.round(at.y - POINT_GAP) - h
    : side === "below"
      ? Math.round(at.y + POINT_GAP)
      : Math.round(at.y - h / 2);
  return { x: Math.round(at.x - w / 2), y, w, h };
}

/** Farthest a point's box reaches from the point. */
export const labelBoxReach = (font: LabelFont) => POINT_GAP + labelBoxHeight(font);

export function setLabelFont(g: CanvasRenderingContext2D, font: LabelFont): void {
  g.font = canvasFont(font.size, { bold: font.bold, italic: font.italic });
  g.textAlign = "center";
  g.textBaseline = "middle";
}

/** Paint one boxed label. The caller has set the font (`setLabelFont`). */
export function paintLabelBox(
  g: CanvasRenderingContext2D,
  text: string,
  at: XY,
  side: "above" | "below" | "center",
  font: LabelFont,
  colors: { box: string; text: string },
): void {
  const box = labelBoxAt(at, side, measureLabel(g, text, font), font);
  g.fillStyle = colors.box;
  g.beginPath();
  g.roundRect(box.x, box.y, box.w, box.h, BOX_RADIUS);
  g.fill();
  g.fillStyle = colors.text;
  g.fillText(text, box.x + box.w / 2, box.y + Math.round(font.size * (1 / 3 + 1 / 2 + 0.05)));
}

/** Centre of an Elliott label, snapped to the pixel grid like its circle. */
export function waveLabelCenter(at: XY, above: boolean, radius: number): XY {
  const distance = radius + 10;
  return {
    x: Math.round(at.x) + 0.5,
    y: Math.round(at.y + (above ? -distance : distance)) + 0.5,
  };
}

/** Farthest an Elliott label reaches from its point. */
export const waveLabelReach = (style: ElliottLabelStyle) =>
  10 + style.radius + Math.max(style.radius, style.fontSize);

/** Paint one Elliott label. The caller has set the font (`setLabelFont`). */
export function paintWaveLabel(
  g: CanvasRenderingContext2D,
  text: string,
  at: XY,
  above: boolean,
  style: ElliottLabelStyle,
  color: string,
): void {
  const center = waveLabelCenter(at, above, style.radius);
  g.fillStyle = color;
  g.fillText(text, center.x, center.y + style.fontSize * 0.05);
  if (style.decoration !== "circle") return;
  g.strokeStyle = color;
  g.lineWidth = 1;
  g.setLineDash([]);
  g.beginPath();
  g.arc(center.x, center.y, style.radius, 0, Math.PI * 2);
  g.stroke();
}
