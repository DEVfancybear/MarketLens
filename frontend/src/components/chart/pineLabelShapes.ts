import type { IndicatorOverlayLabel } from "@/types/indicators";
import {
  PINE_ICONS, crisp, outlineWidth, paintPath, type IconSpace, type PineIcon, type PixelRatios,
} from "./pineIcons";
import { pineFont, pineLabelSize, pineTextLines, type MeasurePineText } from "./pineText";

/**
 * Pine's labels as tradingview.com draws them, measured 2026-12-22 on canvas
 * calls. Every size follows from the height `H` of `pineLabelSize`; positions
 * are px of the pane and are rounded to device px when they are drawn.
 */

/** Where the box of a label stands from its point: -1 left or above, 0 centred, 1 right or below. */
interface BoxSide {
  x: -1 | 0 | 1;
  y: -1 | 0 | 1;
}

const BOXES: Readonly<Record<string, BoxSide>> = {
  label_up: { x: 0, y: 1 },
  label_down: { x: 0, y: -1 },
  label_left: { x: 1, y: 0 },
  label_right: { x: -1, y: 0 },
  label_center: { x: 0, y: 0 },
  label_lower_left: { x: 1, y: -1 },
  label_lower_right: { x: -1, y: -1 },
  label_upper_left: { x: 1, y: 1 },
  label_upper_right: { x: -1, y: 1 },
};

/** The text of a label, laid out once per bar width. */
export interface PineTextBlock {
  lines: string[];
  font: string;
  px: number;
  spacing: number;
  /** Room over the first line. */
  padding: number;
  width: number;
  height: number;
}

/** A box with a pointer. */
export interface PineBox {
  box: BoxSide;
  /** Size without the pointer. */
  width: number;
  height: number;
  pointer: number;
  text: PineTextBlock | null;
}

export interface LabelLayout extends Omit<PineBox, "box"> {
  label: IndicatorOverlayLabel;
  /** "label_down", "circle", "none", ... */
  style: string;
  /** `width` and `height` are those of the box, or of the shape. */
  box?: BoxSide;
  icon?: PineIcon;
  /** -1 for a label above its place, 1 for one below it, 0 for one on it. */
  side: -1 | 0 | 1;
  /** The label stands this far below its price; above when negative. */
  offset: number;
  /** Room the label needs above and below its price when the scale fits the data. */
  margins: { above: number; below: number };
}

export function pineLabelStyle(style: string | undefined): string {
  return style?.replace(/^(label\.)?(style_)?/, "") || "label_down";
}

/** Side of its bar, or of the pane's edge, on which a label stands. An inverted scale turns the bars round. */
function labelSide({ yloc }: IndicatorOverlayLabel, inverted: boolean): -1 | 0 | 1 {
  if (!yloc) return 0;
  if (yloc === "top" || yloc === "bottom") return yloc === "top" ? 1 : -1;
  return (yloc === "abovebar") === inverted ? 1 : -1;
}

function layoutText(label: IndicatorOverlayLabel, px: number, measure: MeasurePineText): PineTextBlock | null {
  if (!label.text || !label.color) return null;
  const lines = pineTextLines(label.text);
  const spacing = Math.round(px / 6);
  const padding = Math.trunc(px / 6);
  return {
    lines, px, spacing, padding,
    font: pineFont(label, px),
    width: Math.max(...lines.map((line) => measure(line, label, px))) + 1,
    height: lines.length * px + (lines.length - 1) * spacing + padding,
  };
}

export function layoutPineLabel(
  label: IndicatorOverlayLabel,
  { barSpacing, inverted }: { barSpacing: number; inverted: boolean },
  measure: MeasurePineText,
): LabelLayout {
  const style = pineLabelStyle(label.style);
  const { height: size, font } = pineLabelSize(label.size, barSpacing);
  const text = layoutText(label, font, measure);
  const shape = { width: 0.6 * size, height: 0.5 * size };
  const side = labelSide(label, inverted);
  const hidden = !label.backgroundColor || style === "none";
  const offset = label.mark ? 0 : side * shape.height * (hidden ? 0.5 : style === "text_outline" ? 1.1 : 1.2);
  const box = BOXES[style];
  if (!box) {
    const room = label.mark && text ? text.height : 0;
    return {
      label, style, icon: PINE_ICONS[style], ...shape, pointer: 0, side, offset, text,
      margins: { above: side < 0 ? room : 0, below: side > 0 ? room : 0 },
    };
  }
  const stepX = Math.round(font / 1.5);
  const stepY = Math.round(font / 2) - 1;
  const width = text ? text.width + 2 * stepX : 2 * stepX;
  const height = text ? text.height + 2 * stepY : box.x !== 0 && box.y === 0 ? 2 * stepX : 2.5 * stepY;
  const room = Math.round(shape.height / 2);
  return {
    label, style, box, width, height, side, text,
    pointer: box.x && box.y ? stepX / Math.SQRT2 : box.x || box.y ? stepX : 0,
    // Over a bar, a label that hangs below its point goes up by its whole box, if it has a text.
    offset: text && box.x === 0 && box.y !== 0 && side === -box.y ? offset + side * height : offset,
    margins: { above: box.y <= 0 ? room : 0, below: box.y >= 0 ? room : 0 },
  };
}

interface Corner {
  x: number;
  y: number;
  round: boolean;
}

/**
 * Outline of a box from the pointer round to it again, as distances from the
 * label's point. The pointer replaces a corner of the box, or stands on a side.
 */
function boxOutline({ box: { x, y }, width, height, pointer, text }: PineBox): { pointer: [number, number][]; corners: Corner[] } {
  const left = x === 0 ? -width / 2 : x > 0 ? pointer : -width - pointer;
  const top = y === 0 ? -height / 2 : y > 0 ? pointer : -height - pointer;
  const right = left + width;
  const bottom = top + height;
  // Clockwise from the top left.
  const corners: Corner[] = [[left, top], [right, top], [right, bottom], [left, bottom]]
    .map(([cx, cy]) => ({ x: cx, y: cy, round: true }));
  const from = (first: number, count = 4) => Array.from({ length: count }, (_, index) => corners[(first + index) % 4]);
  if (x === 0 && y === 0) return { pointer: [[0, top]], corners: from(1) };
  if (x === 0) {
    // As wide as its pointer: the sides go on in one line.
    if (width <= 2 * pointer) for (const corner of y > 0 ? [0, 1] : [2, 3]) corners[corner].round = false;
    return y > 0
      ? { pointer: [[-pointer, top], [0, 0], [pointer, top]], corners: from(1) }
      : { pointer: [[pointer, bottom], [0, 0], [-pointer, bottom]], corners: from(3) };
  }
  if (y === 0) {
    if (!text) for (const corner of x > 0 ? [0, 3] : [1, 2]) corners[corner].round = false;
    return x > 0
      ? { pointer: [[left, pointer], [0, 0], [left, -pointer]], corners: from(0) }
      : { pointer: [[right, -pointer], [0, 0], [right, pointer]], corners: from(2) };
  }
  const side = x > 0 ? left : right;
  const [start, end] = y > 0 ? [top, top + pointer] : [bottom - pointer, bottom];
  // Clockwise is up on the left side and down on the right.
  return x > 0
    ? { pointer: [[side, end], [0, 0], [side, start]], corners: from(y > 0 ? 1 : 0, 3) }
    : { pointer: [[side, start], [0, 0], [side, end]], corners: from(y > 0 ? 2 : 3, 3) };
}

const CORNER_RADIUS = 2;

/** Adds the outline of a box whose point is at (x, y) of the pane to the path. */
export function tracePineBox(context: CanvasRenderingContext2D, layout: PineBox, x: number, y: number, ratios: PixelRatios) {
  const { horizontalPixelRatio, verticalPixelRatio } = ratios;
  const offset = crisp(outlineWidth(horizontalPixelRatio));
  const centred = layout.box.x === 0 && layout.box.y !== 0;
  const centre = Math.round(x * horizontalPixelRatio);
  // A pointer up or down is in the middle of its box, whatever the rounding.
  const px = (dx: number) => offset + (centred
    ? centre + Math.sign(dx) * Math.round(Math.abs(dx) * horizontalPixelRatio)
    : Math.round((x + dx) * horizontalPixelRatio));
  const py = (dy: number) => offset + Math.round((y + dy) * verticalPixelRatio);
  const radius = Math.max(1, Math.floor(CORNER_RADIUS * horizontalPixelRatio));
  const { pointer, corners } = boxOutline(layout);
  pointer.forEach(([dx, dy], index) => (index === 0 ? context.moveTo(px(dx), py(dy)) : context.lineTo(px(dx), py(dy))));
  corners.forEach((corner, index) => {
    const at = { x: px(corner.x), y: py(corner.y) };
    if (!corner.round) {
      context.lineTo(at.x, at.y);
      return;
    }
    // Along the side it comes from, then along the next one (clockwise).
    const [nextX, nextY] = nextSide(corner, corners[index + 1] ?? corners[0], corners[index - 1]);
    context.lineTo(at.x - radius * nextY, at.y + radius * nextX);
    context.arcTo(at.x, at.y, at.x + radius * nextX, at.y + radius * nextY, radius);
  });
  context.lineTo(px(pointer[0][0]), py(pointer[0][1]));
}

/** Direction in which a clockwise outline leaves a corner. */
function nextSide(corner: Corner, next: Corner, previous: Corner | undefined): [number, number] {
  if (previous) {
    // Clockwise on a screen: right, down, left, up.
    const dx = Math.sign(corner.x - previous.x);
    const dy = Math.sign(corner.y - previous.y);
    return [-dy, dx];
  }
  return [Math.sign(next.x - corner.x), Math.sign(next.y - corner.y)];
}

/** Paints a label whose point is at (x, y) of the pane. */
export function paintPineLabel(
  context: CanvasRenderingContext2D,
  layout: LabelLayout,
  x: number,
  y: number,
  barSpacing: number,
  ratios: PixelRatios,
): void {
  const { label, box, icon } = layout;
  const top = y + layout.offset;
  if (label.backgroundColor && (box || icon)) {
    const space: IconSpace = {
      context, x, y: top, width: layout.width, height: layout.height, barSpacing, ...ratios,
    };
    context.beginPath();
    if (box) tracePineBox(context, { ...layout, box }, x, top, ratios);
    else icon!.path(space);
    paintPath(context, label.backgroundColor, space, icon);
  }
  if (layout.text) paintLabelText(context, layout, x, y, ratios);
}

/** Top left corner of the text: in its box, else over or under the shape. */
function textCorner({ style, box, width, height, pointer, side, offset, text, label }: LabelLayout, x: number, y: number) {
  const left = x + (box ? box.x * (width / 2 + pointer) : 0) - text!.width / 2;
  const at = y + offset;
  if (box) return { left, top: Math.floor(at + box.y * (height / 2 + pointer)) - text!.height / 2 };
  if (style === "text_outline") return { left, top: at - text!.height / 2 };
  if (label.mark) return { left, top: y + ((side - 1) * text!.height) / 2 };
  if (style === "none") return { left, top: side > 0 ? y + height : y + side * height - text!.height };
  return { left, top: offset > 0 ? at + height : at - height - text!.height };
}

function paintLabelText(context: CanvasRenderingContext2D, layout: LabelLayout, x: number, y: number, ratios: PixelRatios) {
  const { label, style, text } = layout;
  const { color, align, backgroundColor } = label;
  paintPineText(context, text!, textCorner(layout, x, y), {
    color, align, outline: style === "text_outline" ? backgroundColor : undefined,
  }, ratios);
}

/** Paints lines of text whose block has its top left corner at a place of the pane. */
export function paintPineText(
  context: CanvasRenderingContext2D,
  text: PineTextBlock,
  corner: { left: number; top: number },
  { color, align, outline }: { color: string; align?: "left" | "right"; outline?: string },
  { horizontalPixelRatio, verticalPixelRatio }: PixelRatios,
) {
  context.save();
  context.translate(
    Math.round(Math.round(corner.left) * horizontalPixelRatio),
    Math.round(Math.round(corner.top) * verticalPixelRatio),
  );
  context.scale(horizontalPixelRatio, verticalPixelRatio);
  context.font = text.font;
  context.fillStyle = color;
  context.textBaseline = "top";
  context.textAlign = align ?? "center";
  const start = align === "left" ? 0 : align === "right" ? text.width - 1 : text.width / 2;
  if (outline) {
    context.strokeStyle = outline;
    context.lineWidth = 4;
    context.lineJoin = "round";
  }
  text.lines.forEach((line, index) => {
    const top = text.padding + index * (text.px + text.spacing);
    if (outline) context.strokeText(line, start, top);
    context.fillText(line, start, top);
  });
  context.restore();
}

/** The rectangle that shows the label's tooltip. */
export function pineLabelBounds(layout: LabelLayout, x: number, y: number) {
  const { box, icon, width, height, pointer, offset, text } = layout;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  const add = (x1: number, y1: number, x2: number, y2: number) => {
    left = Math.min(left, x1);
    top = Math.min(top, y1);
    right = Math.max(right, x2);
    bottom = Math.max(bottom, y2);
  };
  const at = y + offset;
  if (box) {
    const centreX = x + box.x * (width / 2);
    const centreY = at + box.y * (height / 2);
    const reachY = box.y ? pointer : 0;
    add(centreX - width / 2, centreY - height / 2 - (box.y < 0 ? reachY : 0), centreX + width / 2, centreY + height / 2 + (box.y > 0 ? reachY : 0));
  } else {
    if (icon) add(x - width / 2, at - height / 2, x + width / 2, at + height / 2);
    if (text) {
      const corner = textCorner(layout, x, y);
      add(corner.left, corner.top, corner.left + text.width, corner.top + text.height);
    }
  }
  return left <= right ? { x: left, y: top, width: right - left, height: bottom - top } : null;
}
