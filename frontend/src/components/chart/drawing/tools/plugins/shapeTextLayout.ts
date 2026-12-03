/**
 * Where TradingView paints the text of a shape (Rectangle, Circle, Ellipse...).
 * Pure geometry so it can be unit-tested; `renderShapeText` paints the result.
 *
 * Measured on the TradingView charting library (2026-12-03) with fillText
 * hooks, font `${italic }${bold }${size}px -apple-system, ..., sans-serif`,
 * `textBaseline = "middle"`, one line every `fontSize` px:
 *
 * Box layout (Rectangle; dialog "Text alignment" = Top | Inside | Bottom and
 * Left | Center | Right). Stored `textVAlign` follows the dialog labels:
 *  - "middle" (Inside): padding = fontSize / 3. Lines wrap at word boundaries
 *    to the box width minus both paddings (an over-long word breaks between
 *    characters). The block is centred on the box centre; x is left + padding
 *    (Left), right - padding (Right) or the centre.
 *  - "top" (above the box): no wrapping; the LAST line's middle sits
 *    padding + fontSize / 2 above the top edge and earlier lines stack upward;
 *    x is flush with the left edge / centre / right edge (no inset).
 *  - "bottom" (below the box): mirror of "top", first line below the edge.
 * Every middle y gets +0.06 * fontSize and is floored, which reproduces the
 * measured rows (e.g. 14px in a 197..434 box: inside 316, above 186, below 446).
 *
 * Inscribed layout (Circle, Ellipse; no alignment control): the block is
 * centred on the shape centre and wraps to the inscribed square's width
 * (width / sqrt 2).
 */
export type ShapeTextLayoutKind = "box" | "inscribed";

export interface ShapeTextLine {
  text: string;
  x: number;
  y: number;
  align: "left" | "center" | "right";
}

export interface ShapeTextInput {
  text: string;
  fontSize: number;
  hAlign: "left" | "center" | "right";
  vAlign: "top" | "middle" | "bottom";
  layout: ShapeTextLayoutKind;
}

export interface ShapeTextBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

const BASELINE_NUDGE = 0.06;

/** Word-wrap one paragraph; words longer than the width break between characters. */
export function wrapParagraph(paragraph: string, maxWidth: number, measure: (s: string) => number): string[] {
  if (!(maxWidth > 0)) return [paragraph];
  const words = paragraph.split(" ");
  const lines: string[] = [];
  let current = "";
  const pushWord = (word: string) => {
    // Break an over-long word into chunks that fit.
    let rest = word;
    while (rest && measure(rest) > maxWidth) {
      let cut = 1;
      while (cut < rest.length && measure(rest.slice(0, cut + 1)) <= maxWidth) cut += 1;
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    current = rest;
  };
  for (const word of words) {
    if (!current) {
      pushWord(word);
      continue;
    }
    const candidate = `${current} ${word}`;
    if (measure(candidate) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      pushWord(word);
    }
  }
  lines.push(current);
  return lines;
}

export function layoutShapeText(
  input: ShapeTextInput,
  box: ShapeTextBox,
  measure: (s: string) => number,
): ShapeTextLine[] {
  const text = input.text.replace(/\r\n?/g, "\n");
  if (!text.trim()) return [];
  const fs = input.fontSize;
  const pad = fs / 3;
  const left = Math.round(box.left);
  const top = Math.round(box.top);
  const right = Math.round(box.left + box.width);
  const bottom = Math.round(box.top + box.height);
  const centreX = (left + right) / 2;
  const centreY = (top + bottom) / 2;
  const nudge = BASELINE_NUDGE * fs;
  const paragraphs = text.split("\n");

  if (input.layout === "inscribed") {
    const wrapWidth = (right - left) / Math.SQRT2;
    const lines = paragraphs.flatMap((p) => wrapParagraph(p, wrapWidth, measure));
    const firstY = centreY - ((lines.length - 1) * fs) / 2;
    return lines.map((line, i) => ({ text: line, x: centreX, y: Math.floor(firstY + i * fs + nudge), align: "center" }));
  }

  const align = input.hAlign;
  if (input.vAlign === "middle") {
    const wrapWidth = right - left - 2 * pad;
    const lines = paragraphs.flatMap((p) => wrapParagraph(p, wrapWidth, measure));
    const x = align === "left" ? Math.round(left + pad) : align === "right" ? Math.round(right - pad) : centreX;
    const firstY = centreY - ((lines.length - 1) * fs) / 2;
    return lines.map((line, i) => ({ text: line, x, y: Math.floor(firstY + i * fs + nudge), align }));
  }

  const x = align === "left" ? left : align === "right" ? right : centreX;
  if (input.vAlign === "top") {
    const lastY = top - pad - fs / 2;
    const n = paragraphs.length;
    return paragraphs.map((line, i) => ({ text: line, x, y: Math.floor(lastY - (n - 1 - i) * fs + nudge), align }));
  }
  const firstY = bottom + pad + fs / 2;
  return paragraphs.map((line, i) => ({ text: line, x, y: Math.floor(firstY + i * fs + nudge), align }));
}
