/**
 * Metrics of TradingView's drawing label box, shared by the pattern tools and
 * the arrow tools: `size/3` padding on every side, one `size` per line, whole
 * pixels. Measured on TradingView (2026-12-22, 10 to 40px).
 */
import { canvasFont, labelWidth, measureLabel, type LabelFont } from "./textMetrics";

export { labelWidth, measureLabel, type LabelFont } from "./textMetrics";

export interface LabelBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Padding between the box edge and the text. */
export const labelPadding = (font: LabelFont) => font.size / 3;

/**
 * Boxes are an even number of pixels wide, so the text centre stays on a whole
 * pixel (32 of 32 measured labels).
 */
export function labelBoxWidth(textWidth: number, font: LabelFont): number {
  const rounded = Math.round(textWidth + 2 * labelPadding(font));
  return rounded + (rounded % 2);
}

/** Height of `lines` lines, not rounded. */
export const labelBlockHeight = (font: LabelFont, lines = 1) =>
  lines * font.size + 2 * labelPadding(font);

/** From the top of the box to the middle baseline of its first line. */
export const labelTextOffset = (font: LabelFont) => Math.round(font.size * (1 / 3 + 1 / 2 + 0.05));

export function setLabelFont(g: CanvasRenderingContext2D, font: LabelFont): void {
  g.font = canvasFont(font.size, { bold: font.bold, italic: font.italic });
  g.textAlign = "center";
  g.textBaseline = "middle";
}
