import type { IndicatorTextLook } from "@/types/indicators";

/**
 * Pine's size.* names, measured on tradingview.com (2026-12-10 and 2026-12-22):
 * `text` is the font of a box and of a table cell in px, `label` the height a
 * label is built from (its font is 0.24 of it, a shape half of it).
 */
const PINE_SIZES: Readonly<Record<string, { text: number; label: number }>> = {
  tiny: { text: 8, label: 30 },
  small: { text: 10, label: 40 },
  normal: { text: 14, label: 50 },
  large: { text: 20, label: 75 },
  huge: { text: 36, label: 100 },
};

/** Share of a label's height that its font takes. */
const LABEL_FONT = 0.24;

function pineSize(size: string | undefined, column: "text" | "label"): number | null {
  const known = PINE_SIZES[size ?? "normal"];
  if (known) return known[column];
  const px = Number(size);
  if (!(px > 0)) return null;
  return column === "text" ? px : px / LABEL_FONT;
}

/** Font size of box and table text in px; null for size.auto. */
export function pineTextPx(size: string | undefined): number | null {
  return pineSize(size, "text");
}

/** Height and font of a label in px. size.auto follows the width of a bar. */
export function pineLabelSize(size: string | undefined, barSpacing: number): { height: number; font: number } {
  const height = pineSize(size, "label") ?? Math.round(barSpacing);
  return { height, font: LABEL_FONT * height };
}

/** TradingView's canvas font stack (also chartVisualProfile.ts). */
const PINE_FONT_FAMILY = '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif';

type FontLook = Pick<IndicatorTextLook, "font" | "bold" | "italic">;

export function pineFont(look: FontLook, px: number): string {
  const family = look.font === "monospace" ? "monospace" : PINE_FONT_FAMILY;
  return `${look.italic ? "italic " : ""}${look.bold ? "bold " : ""}${px}px ${family}`;
}

export function pineTextLines(text: string): string[] {
  return text.split(/\r\n|\r|\n/);
}

/** Width of one line of text in px. */
export type MeasurePineText = (line: string, look: FontLook, px: number) => number;

const MAX_MEASURED = 5000;
const measured = new Map<string, number>();
let measuring: CanvasRenderingContext2D | null = null;

/** Measures on a canvas of its own, once per text and font. */
export const measurePineText: MeasurePineText = (line, look, px) => {
  const font = pineFont(look, px);
  const key = `${font}\n${line}`;
  const known = measured.get(key);
  if (known !== undefined) return known;
  measuring ??= document.createElement("canvas").getContext("2d");
  if (!measuring) return 0;
  measuring.font = font;
  const { width } = measuring.measureText(line);
  if (measured.size >= MAX_MEASURED) measured.clear();
  measured.set(key, width);
  return width;
};
