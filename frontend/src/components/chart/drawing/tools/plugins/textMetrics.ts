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

let measureContext: CanvasRenderingContext2D | null | undefined;

function measuringCanvas(): CanvasRenderingContext2D | null {
  if (measureContext === undefined) {
    measureContext = typeof document === "undefined"
      ? null
      : document.createElement("canvas").getContext("2d");
  }
  return measureContext;
}

/**
 * Top of a line box of `font.size` whose text stands on the same pixels as
 * canvas text with its "middle" at `middle`. CSS centres the font's ascent and
 * descent (rounding half the leading down), the canvas its em square.
 */
export function lineBoxTop(font: LabelFont, middle: number): number {
  const g = measuringCanvas();
  if (!g) return middle - font.size / 2;
  g.font = canvasFont(font.size, font);
  g.textBaseline = "middle";
  const aboveMiddle = g.measureText("x").fontBoundingBoxAscent;
  g.textBaseline = "alphabetic";
  const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = g.measureText("x");
  const baseline = Math.round(middle + ascent - aboveMiddle);
  return baseline - ascent - Math.floor((font.size - ascent - descent) / 2);
}

/** Text width with a real canvas when one exists (browser), else an estimate. */
export function textMeasurer(font: LabelFont): (text: string) => number {
  const g = measuringCanvas();
  if (!g) return (text) => text.length * font.size * 0.55;
  const css = canvasFont(font.size, font);
  return (text) => {
    g.font = css;
    return g.measureText(text).width;
  };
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
