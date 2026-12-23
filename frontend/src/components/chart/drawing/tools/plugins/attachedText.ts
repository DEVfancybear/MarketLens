/**
 * Text that belongs to a line or a shape, and TradingView's "+ Add text" in its
 * place. One model for all of them: a block with a margin of a third of the
 * font size on every side hangs on a point of the drawing.
 *
 * Measured on the TradingView charting library (2026-12-03 and 2026-12-22) with
 * fillText hooks: one line every `fontSize` px, `textBaseline = "middle"`; the
 * first middle lies a whole number of px below the block's top (`firstMiddle`).
 *  - Line: the block starts, is centred or ends at the line's left end, middle
 *    or right end, and lies above, on or below it. A block of one line on the
 *    line leaves a gap in it. At the edge of the pane it stays `PANE_INSET` away.
 *  - Vertical line: the same along the pane, read upwards; with horizontal
 *    orientation the block stands beside the line.
 *  - Channel: above the upper line, below the lower one or midway between them;
 *    above and below the text starts flush with the line's end.
 *  - Rectangle: inside, lines wrap to the box less both margins; above and below
 *    they do not wrap and start flush with the edge.
 *  - Circle, Ellipse: centred, wrapped to the inscribed square (width / sqrt 2).
 *  - Inside a shape only the first lines that fit its height are painted.
 */
import type { Drawing } from "@/types";
import {
  getDrawingToolManifestEntry,
  resolveDrawingProperty,
} from "../../../../../types/drawingToolManifest";
import { collectingHandles, paintOutside } from "./shared";
import { canvasFont, measureLabel, textMeasurer, type LabelFont } from "./textMetrics";

type ScreenPoint = { readonly x: number; readonly y: number };

/** Share of the block that lies before its point: 0 it starts there, 1 it ends there. */
export type Share = 0 | 0.5 | 1;

export interface TextPlacement {
  readonly x: number;
  readonly y: number;
  /** Direction of the lines, radians around (x, y). */
  readonly angle: number;
  readonly along: Share;
  readonly across: Share;
  /** The text itself starts or ends at the point, its margin hangs over. */
  readonly flush?: boolean;
  /** Room around the text; default `textMargin`. */
  readonly margin?: number;
  /** Lines wrap to this width; without it they do not wrap. */
  readonly wrapWidth?: number;
  /** Lines after these are left out. */
  readonly maxRows?: number;
}

export interface TextLine {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly align: "left" | "center" | "right";
}

/** Before the turn by `angle`, margins included. */
export interface TextBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface TextBlock extends TextBox {
  readonly lines: readonly TextLine[];
  /** The plus sign of "+ Add text". */
  readonly plus?: { readonly x: number; readonly y: number; readonly size: number };
}

export const ADD_TEXT = "Add text";

/** Room around the text of a line or shape. */
export const textMargin = (fontSize: number) => fontSize / 3;
/** From the block's top to the middle of its first line. */
const firstMiddle = (fontSize: number, margin: number) => Math.round(margin + 0.55 * fontSize);

/**
 * Word-wrap one paragraph. A line keeps the spaces at its end where they fit;
 * words longer than the width break between characters.
 */
export function wrapParagraph(paragraph: string, maxWidth: number, measure: (s: string) => number): string[] {
  if (!(maxWidth > 0)) return [paragraph];
  const fits = (row: string) => measure(row) <= maxWidth;
  const lines: string[] = [];
  let current = "";
  const endLine = () => lines.push(fits(current) ? current : current.trimEnd());
  for (const word of paragraph.match(/^\s+|\S+\s*/g) ?? []) {
    if (current && !fits((current + word).trimEnd())) {
      endLine();
      current = "";
    }
    current += word;
    while (!fits(current.trimEnd())) {
      let cut = 0;
      for (const character of current) {
        if (cut && !fits(current.slice(0, cut + character.length))) break;
        cut += character.length;
      }
      if (cut === current.length) break;
      lines.push(current.slice(0, cut));
      current = current.slice(cut);
    }
  }
  endLine();
  return lines;
}

const between = (a: number, b: number, share: number) => a + (b - a) * share;
const ALIGN = { 0: "left", 0.5: "center", 1: "right" } as const;

export function layoutTextBlock(
  text: string,
  fontSize: number,
  at: TextPlacement,
  measure: (s: string) => number,
): TextBlock {
  const paragraphs = text.replace(/\r\n?/g, "\n").split("\n");
  const { wrapWidth, maxRows } = at;
  const rows = wrapWidth === undefined
    ? paragraphs
    : paragraphs.flatMap((paragraph) => wrapParagraph(paragraph, wrapWidth, measure));
  return blockOf(rows.slice(0, maxRows), fontSize, at, measure);
}

/** "+ Add text", left out where it does not fit. */
export function layoutTextPrompt(
  fontSize: number,
  at: TextPlacement,
  measure: (s: string) => number,
): TextBlock | null {
  const block = blockOf([ADD_TEXT], fontSize, at, measure, Math.floor(0.8 * fontSize) + textMargin(fontSize));
  return at.wrapWidth !== undefined && block.width > at.wrapWidth ? null : block;
}

/** `sign`: room for the plus sign and its gap before the text. */
function blockOf(
  rows: readonly string[],
  fontSize: number,
  at: TextPlacement,
  measure: (s: string) => number,
  sign = 0,
): TextBlock {
  const margin = at.margin ?? textMargin(fontSize);
  const width = Math.max(0, ...rows.map(measure)) + sign + 2 * margin;
  const height = rows.length * fontSize + 2 * margin;
  const hanging = at.flush ? (1 - 2 * at.along) * margin : 0;
  const left = at.x - at.along * width - hanging;
  const top = at.y - at.across * height;
  const start = left + margin + sign;
  const end = left + width - margin;
  const x = Math.round(between(start, end, at.along));
  const lines = rows.map((row, index) => ({
    text: row,
    x,
    y: Math.round(top + firstMiddle(fontSize, margin) + index * fontSize),
    align: ALIGN[at.along],
  }));
  return {
    left, top, width, height, lines,
    ...(sign ? { plus: { x: left + margin, y: top + margin + fontSize / 2, size: Math.ceil(0.8 * fontSize) } } : {}),
  };
}

/** A level block at (x, y): `along` and `across` say which part of it lies before the point. */
export const levelAt = (x: number, y: number, along: Share, across: Share): TextPlacement =>
  ({ x, y, angle: 0, along, across });

/**
 * One line of text of a level, a price or an angle, in the current font (`font`) and colour.
 * It takes clicks like the lines of its drawing.
 */
export function drawLabel(
  g: CanvasRenderingContext2D,
  text: string,
  font: LabelFont,
  at: TextPlacement,
  level?: number,
) {
  const margin = at.margin ?? textMargin(font.size);
  const height = font.size + 2 * margin;
  const top = at.y - at.across * height;
  g.textAlign = ALIGN[at.along];
  g.textBaseline = "middle";
  g.fillText(text, Math.round(at.x + (1 - 2 * at.along) * margin), Math.round(top + firstMiddle(font.size, margin)));
  // Many labels, few of them ever near the pointer: they are measured when it is.
  let measured: number | undefined;
  const width = () => (measured ??= textMeasurer(font)(text) + 2 * margin);
  reportPlacedText({
    placement: at,
    block: { top, height, get left() { return at.x - at.along * width(); }, get width() { return width(); } },
    level,
    label: true,
  });
}

/** Left end first; TradingView starts a vertical line's text at its second point. */
const readingOrder = (a: ScreenPoint, b: ScreenPoint): [ScreenPoint, ScreenPoint] => (a.x < b.x ? [a, b] : [b, a]);

/** Angle of text along a line, always read from its left end. */
export function readingAngle(a: ScreenPoint, b: ScreenPoint): number {
  const [left, right] = readingOrder(a, b);
  return Math.atan2(right.y - left.y, right.x - left.x);
}

export const SHARE_ALONG = { left: 0, center: 0.5, right: 1 } as const;
/** "Top" puts the block above its point, so that it ends there. */
export const SHARE_ABOVE = { top: 1, middle: 0.5, bottom: 0 } as const;
/** Room between a line that leaves the pane and its text. */
const PANE_INSET = 3;
/** Room between a vertical line and the text beside it. */
const BESIDE_LINE = 5;

type AlignedDrawing = Pick<Drawing, "tool" | "textHAlign" | "textVAlign">;

/** On a line between two points; Trendline's default is centred above it. */
export function lineTextPlacement(d: AlignedDrawing, a: ScreenPoint, b: ScreenPoint): TextPlacement {
  const [left, right] = readingOrder(a, b);
  const along = SHARE_ALONG[resolveDrawingProperty(d, "textHAlign") ?? "center"];
  return {
    x: between(left.x, right.x, along),
    y: between(left.y, right.y, along),
    angle: readingAngle(a, b),
    along,
    across: SHARE_ABOVE[resolveDrawingProperty(d, "textVAlign") ?? "top"],
  };
}

/** On a line along the pane from `from`, or from edge to edge. */
export function horizontalTextPlacement(
  d: AlignedDrawing,
  from: number | null,
  y: number,
  paneWidth: number,
): TextPlacement {
  const placement = lineTextPlacement(d, { x: from ?? 0, y }, { x: paneWidth, y });
  if (placement.along === 1) return { ...placement, x: paneWidth - PANE_INSET };
  return placement.along === 0 && from === null ? { ...placement, x: PANE_INSET } : placement;
}

type Line = { readonly a: ScreenPoint; readonly b: ScreenPoint };

/** In a channel between two lines over the same time. */
export function channelTextPlacement(d: AlignedDrawing, first: Line, second: Line): TextPlacement {
  const [upper, lower] = first.a.y + first.b.y <= second.a.y + second.b.y ? [first, second] : [second, first];
  const vAlign = resolveDrawingProperty(d, "textVAlign") ?? "top";
  if (vAlign !== "middle") {
    const { a, b } = vAlign === "top" ? upper : lower;
    return { ...lineTextPlacement(d, a, b), flush: true };
  }
  const midway = (p: ScreenPoint, q: ScreenPoint) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
  return lineTextPlacement(d, midway(first.a, second.a), midway(first.b, second.b));
}

/** On a vertical line through the pane: the vertical alignment runs along it. */
export function verticalTextPlacement(
  d: AlignedDrawing & Pick<Drawing, "textOrientation">,
  x: number,
  paneHeight: number,
): TextPlacement {
  const alongPane = { top: 0, middle: 0.5, bottom: 1 } as const;
  const down = alongPane[resolveDrawingProperty(d, "textVAlign") ?? "middle"];
  const side = SHARE_ALONG[resolveDrawingProperty(d, "textHAlign") ?? "center"];
  const y = paneHeight * down;
  const mirrored = (1 - side) as Share;
  if (d.textOrientation !== "horizontal") {
    return { x, y, angle: -Math.PI / 2, along: (1 - down) as Share, across: mirrored };
  }
  return { x: x + (side * 2 - 1) * BESIDE_LINE, y, angle: 0, along: mirrored, across: down };
}

/** Box of a shape on screen, by its centre. */
export interface TextFrame {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Radians; the text of an Ellipse follows its axis. */
  readonly angle?: number;
}

export function shapeTextPlacement(d: AlignedDrawing & Pick<Drawing, "fontSize">, frame: TextFrame): TextPlacement {
  const angle = frame.angle ?? 0;
  const { x, y, width, height } = frame;
  const { size } = textFont(d);
  const rowsIn = (space: number) => Math.floor(space / size);
  if (getDrawingToolManifestEntry(d.tool).shapeText?.layout === "inscribed") {
    return {
      x, y, angle, along: 0.5, across: 0.5,
      wrapWidth: width / Math.SQRT2, maxRows: rowsIn(height / Math.SQRT2),
    };
  }
  const along = SHARE_ALONG[resolveDrawingProperty(d, "textHAlign") ?? "center"];
  const vAlign = resolveDrawingProperty(d, "textVAlign") ?? "middle";
  const edge = { x: x + (along - 0.5) * width, angle, along };
  if (vAlign === "middle") {
    return { ...edge, y, across: 0.5, wrapWidth: width - 2 * textMargin(size), maxRows: rowsIn(height) };
  }
  return {
    ...edge,
    y: vAlign === "top" ? y - height / 2 : y + height / 2,
    across: SHARE_ABOVE[vAlign],
    flush: true,
  };
}

/** A text of a drawing, or "+ Add text" in its place, as the last paint put it on screen. */
export interface PlacedText {
  readonly placement: TextPlacement;
  readonly block: TextBox;
  /** Row of the level it stands on. */
  readonly level?: number;
  /** A value, a price or an angle: a click selects the drawing, there is nothing to edit. */
  readonly label?: true;
}

type PlaceListener = (d: Drawing, texts: readonly PlacedText[]) => void;
let listener: PlaceListener | null = null;
let placedTexts: PlacedText[] | null = null;

/** Tells `onPlaced` where the texts of each drawing painted during `paint` go. */
export function withPlacedTexts(onPlaced: PlaceListener, paint: () => void): void {
  const outer = listener;
  listener = onPlaced;
  try {
    paint();
  } finally {
    listener = outer;
  }
}

/** Paints one drawing and tells the listener all its texts. */
export function paintWithTexts(d: Drawing, paint: () => void): void {
  // Collecting handles paints nothing: a card that only the selection has is not there.
  if (!listener || collectingHandles()) return paint();
  const outer = placedTexts;
  const texts: PlacedText[] = [];
  placedTexts = texts;
  try {
    paint();
  } finally {
    placedTexts = outer;
  }
  listener(d, texts);
}

/** The text to edit among those of a drawing: its own, or that of a level. */
export const ownText = (texts: readonly PlacedText[] | undefined, level?: number): PlacedText | undefined =>
  texts?.find((text) => !text.label && text.level === level);

/** For tools that paint their text themselves. */
export function reportPlacedText(placed: PlacedText): void {
  placedTexts?.push(placed);
}

/** The same text seen from `dy` px higher: a pane's own coordinates to the canvas's. */
export function movedText(text: PlacedText, dy: number): PlacedText {
  const { placement, block } = text;
  return { ...text, placement: { ...placement, y: placement.y + dy }, block: { ...block, top: block.top + dy } };
}

/**
 * Whether a point is on the block, margins included (TradingView's click area). Its edge is outside:
 * text that stands on a line leaves the line itself to the line.
 */
export function isOnText({ placement: { x, y, angle }, block }: PlacedText, px: number, py: number): boolean {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const across = x + (px - x) * cos + (py - y) * sin;
  const down = y + (py - y) * cos - (px - x) * sin;
  // The height first: the width of a label is still to be measured.
  return down > block.top && down < block.top + block.height &&
    across > block.left && across < block.left + block.width;
}

/** Corners of a block on screen, around its turn. */
export function blockCorners({ left, top, width, height }: TextBox, { x, y, angle }: TextPlacement): ScreenPoint[] {
  const corners = [[left, top], [left + width, top], [left + width, top + height], [left, top + height]];
  if (!angle) return corners.map(([cornerX, cornerY]) => ({ x: cornerX, y: cornerY }));
  const cos = Math.cos(angle), sin = Math.sin(angle);
  return corners.map(([cornerX, cornerY]) => {
    const dx = cornerX - x, dy = cornerY - y;
    return { x: x + dx * cos - dy * sin, y: y + dx * sin + dy * cos };
  });
}

/** The lines of a block, with the plus sign of "+ Add text", in the current font and fill. */
export function paintTextBlock(g: CanvasRenderingContext2D, block: TextBlock, fontSize: number): void {
  g.textBaseline = "middle";
  if (block.plus) {
    const { x, y, size } = block.plus;
    const pen = Math.max(1, Math.round(fontSize / 10));
    const crisp = (value: number) => (pen % 2 ? Math.floor(value) + 0.5 : Math.round(value));
    const middle = { x: crisp(x + size / 2), y: crisp(y) };
    g.strokeStyle = g.fillStyle;
    g.lineWidth = pen;
    g.lineCap = "butt";
    g.setLineDash([]);
    g.beginPath();
    g.moveTo(middle.x - size / 2, middle.y);
    g.lineTo(middle.x + size / 2, middle.y);
    g.moveTo(middle.x, middle.y - size / 2);
    g.lineTo(middle.x, middle.y + size / 2);
    g.stroke();
  }
  for (const line of block.lines) {
    g.textAlign = line.align;
    g.fillText(line.text, line.x, line.y);
  }
}

export function textFont(d: Pick<Drawing, "tool" | "fontSize" | "bold" | "italic">): LabelFont {
  return {
    size: resolveDrawingProperty(d, "fontSize") ?? 14,
    bold: resolveDrawingProperty(d, "bold"),
    italic: resolveDrawingProperty(d, "italic"),
  };
}

export interface AttachedText {
  /** Whether there is a text, "+ Add text" or an editor in the drawing. */
  readonly shown: boolean;
  /** Runs `stroke`, which leaves out the place of a one-line text on the line. */
  strokeAround(stroke: () => void): void;
  paint(): void;
}

const NO_TEXT: AttachedText = { shown: false, strokeAround: (stroke) => stroke(), paint: () => undefined };

/** The drawing's text, "+ Add text" or what the open editor covers, at `place()`. */
export function attachText(g: CanvasRenderingContext2D, d: Drawing, place: () => TextPlacement): AttachedText {
  const empty = !d.text?.trim();
  if (empty && !d._textPrompt && !d._textEditing) return NO_TEXT;
  // The editor shows every line, also those that do not fit.
  const placement = d._textEditing ? { ...place(), maxRows: undefined } : place();
  const font = textFont(d);
  g.save();
  g.font = canvasFont(font.size, font);
  const measure = (row: string) => measureLabel(g, row, font);
  const block = empty && !d._textEditing
    ? layoutTextPrompt(font.size, placement, measure)
    : layoutTextBlock(empty ? ADD_TEXT : d.text!, font.size, placement, measure);
  g.restore();
  if (!block?.lines.length) return NO_TEXT;
  reportPlacedText({ placement, block });
  /** Turns the canvas so that the block can be drawn upright. */
  const turn = () => {
    if (!placement.angle) return;
    g.translate(placement.x, placement.y);
    g.rotate(placement.angle);
    g.translate(-placement.x, -placement.y);
  };
  return {
    shown: true,
    strokeAround(stroke) {
      const onLine = block.lines.length === 1 && placement.across === 0.5;
      paintOutside(g, onLine ? [blockCorners(block, placement)] : [], stroke);
    },
    paint() {
      g.save();
      g.font = canvasFont(font.size, font);
      // Raw value: payloads saved before per-tool text colours fall back to the
      // border colour, as they always did.
      g.fillStyle = d.textColor || d.color;
      turn();
      if (block.plus) g.globalAlpha *= 0.5;
      paintTextBlock(g, block, font.size);
      g.restore();
    },
  };
}
