/**
 * The two label forms of the pattern tools: names and ratios in a box of the
 * line colour, and Elliott degrees as plain text beside a point. Layout and
 * canvas calls measured on TradingView (2026-12-22).
 */
import {
  labelBlockHeight,
  labelBoxWidth,
  labelTextOffset,
  measureLabel,
  type LabelBox,
  type LabelFont,
} from "./labelBox";
import type { ElliottLabelStyle } from "./patternGeometry";
import type { XY } from "./shapeGeometry";

/** Gap between a point and the near edge of its box, whatever the line width. */
const POINT_GAP = 5;
const BOX_RADIUS = 4;

export const labelBoxHeight = (font: LabelFont) => Math.round(labelBlockHeight(font));

/** A box above or below a point, or centred on it. */
export function labelBoxAt(
  at: XY,
  side: "above" | "below" | "center",
  textWidth: number,
  font: LabelFont,
): LabelBox {
  const w = labelBoxWidth(textWidth, font);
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
  g.fillText(text, box.x + box.w / 2, box.y + labelTextOffset(font));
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
