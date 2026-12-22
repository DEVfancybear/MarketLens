import type { IndicatorPlotMark } from "@/types/indicators";
import {
  PINE_ICONS, crisp, outlineWidth, paintPath, scaled, traceArrow, type IconSpace, type PixelRatios,
} from "./pineIcons";
import { paintPineText, tracePineBox, type PineBox, type PineTextBlock } from "./pineLabelShapes";
import { pineFont, pineTextLines, type MeasurePineText } from "./pineText";

/**
 * The marks of plotshape(), plotchar() and plotarrow() as tradingview.com draws
 * them, measured 2026-12-22 on its own painters.
 */

/** Height of a character in px, which is its font; a shape is half as high. */
const CHAR_SIZES: Readonly<Record<string, number>> = { tiny: 15, small: 30, normal: 50, large: 75, huge: 100 };
const TEXT_PX = 12;
/** A character of up to so many device px is painted as a square. */
const SMALL_CHARACTER = 4;
/** Room between a shape and the edge of the pane when the scale fits the data. */
const SHAPE_MARGIN = 3;

/** A mark in the pane: `y` is its price, or the pane's edge. */
export interface MarkPlace {
  x: number;
  y: number;
  color: string;
  textColor: string;
}

export interface MarkLayout {
  kind: "shape" | "char";
  /** A key of `PINE_ICONS`; a label has a box. */
  shape: string;
  char: string;
  height: number;
  box: PineBox | null;
  /** A shape stands this far below its price; above when negative. */
  offset: number;
  text: PineTextBlock | null;
  /** Room the marks need above and below their prices when the scale fits the data. */
  margins: { above: number; below: number };
}

function markHeight({ kind, size }: IndicatorPlotMark, barSpacing: number): number {
  const known = size === undefined ? undefined : CHAR_SIZES[size] ?? Number(size);
  if (known !== undefined && known > 0) return kind === "shape" && CHAR_SIZES[size!] ? known / 2 : known;
  return kind === "shape" ? Math.max(1, Math.round(barSpacing / 2)) : Math.round(barSpacing);
}

/** Side of its price on which a mark stands. An inverted scale turns the bars round. */
function markSide(location: IndicatorPlotMark["location"], inverted: boolean): -1 | 0 | 1 {
  if (location === "absolute") return 0;
  const above = location !== "belowbar" && location !== "top";
  return above === inverted ? 1 : -1;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** plotchar() draws the first character of its text. */
export function firstCharacter(text: string | undefined): string {
  const [first] = graphemes.segment(text ?? "");
  return first?.segment.trim() ?? "";
}

function layoutText(text: string | undefined, measure: MeasurePineText): PineTextBlock | null {
  if (!text?.trim()) return null;
  const lines = pineTextLines(text);
  const padding = TEXT_PX / 6;
  return {
    lines, px: TEXT_PX, spacing: 0, padding,
    font: pineFont({}, TEXT_PX),
    width: Math.max(...lines.map((line) => measure(line, {}, TEXT_PX))) + 1,
    height: lines.length * TEXT_PX + padding,
  };
}

/** Half a shape above and below its centre, where it is not the same as half its height. */
function shapeReach(shape: string, height: number): { above: number; below: number } {
  const half = height / 2;
  switch (shape) {
    case "flag":
      return { above: half + Math.max(0, (height - 3) / 3), below: half };
    case "diamond":
      return { above: Math.round(half), below: Math.round(half) };
    case "triangleup":
    case "triangledown": {
      const above = (shape === "triangleup" ? 2 : 1) * Math.round(height / 3);
      return { above, below: Math.max(0, height - above) };
    }
    default:
      return { above: half, below: half };
  }
}

/** Top of a character from its price. */
function characterTop(offset: number, height: number): number {
  return offset > 0
    ? offset - Math.round(height / 2) + Math.trunc(height / 6)
    : offset + Math.round(height / 2) - height;
}

export function layoutPineMark(
  mark: IndicatorPlotMark,
  { barSpacing, inverted }: { barSpacing: number; inverted: boolean },
  measure: MeasurePineText,
): MarkLayout {
  const kind = mark.kind === "char" ? "char" : "shape";
  const shape = mark.shape ?? "xcross";
  const height = markHeight(mark, barSpacing);
  const side = markSide(mark.location, inverted);
  const text = layoutText(mark.text, measure);
  const offset = side * (kind === "char" ? height : Math.round(1.5 * height));
  const layout: MarkLayout = {
    kind, shape, char: kind === "char" ? firstCharacter(mark.char) : "", height, box: null, offset, text,
    margins: { above: 0, below: 0 },
  };
  let top: number;
  let bottom: number;
  if (kind === "shape" && (shape === "labelup" || shape === "labeldown")) {
    const down = shape === "labelup" ? 1 : -1;
    const step = Math.round(0.65 * (height / 2)) + 0.5;
    layout.box = {
      box: { x: 0, y: down }, pointer: step, text,
      width: text ? text.width + 2 * step : 2 * step,
      height: text ? text.height + 2 * step : 2.5 * step,
    };
    // Its pointer is at the price's side of the box, unless the box has a text and hangs over the bar.
    if (text && side === -down) layout.offset += side * layout.box.height;
    const far = layout.offset + down * (layout.box.height + step);
    top = Math.min(layout.offset, far) - SHAPE_MARGIN;
    bottom = Math.max(layout.offset, far) + SHAPE_MARGIN;
  } else {
    const reach = shapeReach(shape, height);
    const start = characterTop(offset, height) - (height <= SMALL_CHARACTER && offset < 0 ? height : 0);
    top = kind === "char" ? start : offset - reach.above - SHAPE_MARGIN;
    bottom = kind === "char" ? characterTop(offset, height) + height : offset + reach.below + SHAPE_MARGIN;
    if (text) {
      const room = height + text.height + (kind === "char" ? 0 : SHAPE_MARGIN);
      if (offset > 0) bottom = Math.max(bottom, offset + room);
      else top = Math.min(top, offset - room);
    }
  }
  if (mark.location !== "top" && mark.location !== "bottom") {
    layout.margins = { above: Math.max(0, Math.ceil(-top)), below: Math.max(0, Math.ceil(bottom)) };
  }
  return layout;
}

/** Top left corner of a mark's text: in its box, else on the far side of the shape. */
function textCorner({ box, offset, height, text }: MarkLayout, { x, y }: MarkPlace) {
  const left = x - text!.width / 2;
  if (box) {
    return { left, top: Math.floor(y + offset + box.box.y * (box.height / 2 + box.pointer)) - text!.height / 2 };
  }
  return { left, top: offset > 0 ? y + offset + height : y + offset - height - text!.height };
}

function paintSmallCharacter(
  context: CanvasRenderingContext2D, x: number, top: number, width: number, down: boolean,
  { horizontalPixelRatio, verticalPixelRatio }: PixelRatios,
) {
  const line = outlineWidth(horizontalPixelRatio);
  let side = Math.max(1, Math.floor(width * horizontalPixelRatio));
  if (side % 2 !== line % 2) side += side > 1 ? -1 : 1;
  context.fillRect(
    Math.round(x * horizontalPixelRatio) + (horizontalPixelRatio % 2 ? 0.5 : 0) - side / 2,
    Math.round(top * verticalPixelRatio) - (down ? 0 : side),
    side, side,
  );
}

function paintCharacters(
  context: CanvasRenderingContext2D, { char, height, offset }: MarkLayout, places: readonly MarkPlace[], ratios: PixelRatios,
  measure: MeasurePineText,
) {
  if (!char || !(height > 0)) return;
  const { horizontalPixelRatio, verticalPixelRatio } = ratios;
  const top = characterTop(offset, height);
  const small = height <= SMALL_CHARACTER / horizontalPixelRatio;
  context.save();
  if (!small) context.scale(horizontalPixelRatio, verticalPixelRatio);
  context.font = pineFont({}, height);
  context.textAlign = "center";
  context.textBaseline = "top";
  for (const { x, y, color } of places) {
    context.fillStyle = color;
    if (small) paintSmallCharacter(context, x, y + top, measure(char, {}, height), offset >= 0, ratios);
    else context.fillText(char, x, y + top);
  }
  context.restore();
}

/** Paints the shapes of an output, then their texts. Neighbours of one colour are one path. */
export function paintPineMarks(
  context: CanvasRenderingContext2D,
  layout: MarkLayout,
  places: readonly MarkPlace[],
  barSpacing: number,
  ratios: PixelRatios,
  measure: MeasurePineText,
): void {
  const { shape, height, box, offset, text } = layout;
  if (layout.kind === "char") paintCharacters(context, layout, places, ratios, measure);
  else if (box || PINE_ICONS[shape]) {
    const icon = box ? undefined : PINE_ICONS[shape];
    const spaceOf = ({ x, y }: MarkPlace): IconSpace =>
      ({ context, x, y: y + offset, width: height, height, barSpacing, ...ratios });
    for (let start = 0; start < places.length;) {
      const { color } = places[start];
      const space = spaceOf(places[start]);
      context.beginPath();
      for (; start < places.length && places[start].color === color; start += 1) {
        const place = places[start];
        if (box) tracePineBox(context, box, place.x, place.y + offset, ratios);
        else icon!.path(spaceOf(place));
      }
      paintPath(context, color, space, icon);
    }
  }
  if (!text) return;
  for (const place of places) paintPineText(context, text, textCorner(layout, place), { color: place.textColor }, ratios);
}

/** An arrow of plotarrow(): `value` is the script's, up when it is positive. */
export interface ArrowPlace {
  x: number;
  y: number;
  value: number;
  color: string;
}

/** Length of each arrow in px: the largest value among them has the largest one. */
export function pineArrowLengths(values: readonly number[], { minHeight = 5, maxHeight = 100 }: IndicatorPlotMark): number[] {
  const ends = [Math.abs(minHeight), Math.abs(maxHeight)];
  const shortest = Math.min(...ends);
  const largest = values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  const scale = (Math.max(...ends) - shortest) / largest;
  return values.map((value) => Math.abs(value) * scale + shortest);
}

/** Alpha of a CSS colour as the runtime writes it. */
function colorAlpha(color: string): number {
  if (color === "transparent") return 0;
  const alpha = /^rgba\(.*,\s*([\d.]+)\s*\)$/i.exec(color)?.[1];
  if (alpha !== undefined) return Number(alpha);
  return /^#[\da-f]{8}$/i.test(color) ? parseInt(color.slice(7), 16) / 255 : 1;
}

/** Paints the arrows of plotarrow(): away from their bar, their tip a quarter of a bar's width from it. */
export function paintPineArrows(
  context: CanvasRenderingContext2D,
  arrows: readonly ArrowPlace[],
  mark: IndicatorPlotMark,
  barSpacing: number,
  ratios: PixelRatios,
): void {
  const { horizontalPixelRatio, verticalPixelRatio } = ratios;
  const width = Math.round(barSpacing / 2);
  const gap = Math.round(barSpacing / 4);
  const thin = width < 4;
  const line = outlineWidth(horizontalPixelRatio);
  const lengths = pineArrowLengths(arrows.map(({ value }) => value), mark);
  context.save();
  context.lineCap = "butt";
  context.lineJoin = "miter";
  context.lineWidth = thin ? Math.max(width / 2, 1) : line;
  arrows.forEach(({ x, y, value, color }, index) => {
    const sign = value > 0 ? -1 : 1;
    context.beginPath();
    traceArrow({ context, ...ratios }, {
      x: Math.round(x * horizontalPixelRatio) + crisp(line),
      y: Math.round((y - sign * gap) * verticalPixelRatio) + crisp(line),
    }, { sign, width, length: lengths[index], thin });
    context.strokeStyle = thin ? color : `rgba(0, 0, 0, ${colorAlpha(color)})`;
    context.stroke();
    if (thin) return;
    context.fillStyle = color;
    context.fill();
  });
  context.restore();
}
