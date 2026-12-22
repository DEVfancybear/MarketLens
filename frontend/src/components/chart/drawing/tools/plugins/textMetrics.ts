/** Fonts of drawing text and the widths it was painted with. */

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

export interface LabelFont {
  readonly size: number;
  readonly bold?: boolean;
  readonly italic?: boolean;
}

/**
 * Widths of the labels painted last. Hit tests have no canvas to measure
 * with, so they read what the paint measured (an estimate before that).
 */
const paintedWidths = new Map<string, number>();
const MAX_PAINTED_WIDTHS = 512;

const widthKey = (text: string, font: LabelFont) =>
  `${font.size}|${font.bold ? 1 : 0}|${font.italic ? 1 : 0}|${text}`;

export function measureLabel(g: CanvasRenderingContext2D, text: string, font: LabelFont): number {
  const width = g.measureText(text).width;
  if (paintedWidths.size >= MAX_PAINTED_WIDTHS) paintedWidths.clear();
  paintedWidths.set(widthKey(text, font), width);
  return width;
}

export function labelWidth(text: string, font: LabelFont): number {
  return paintedWidths.get(widthKey(text, font)) ?? text.length * font.size * 0.6;
}
