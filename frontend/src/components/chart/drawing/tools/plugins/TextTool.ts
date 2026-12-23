/**
 * TextTool - renders and hit-tests a text annotation.
 *
 * TradingView (measured 2026-12-23): the anchor is the top-left corner of the
 * box, a sixth of the font size is left around the text, the line height
 * equals the font size, and the box is an even number of px wide. "Text wrap"
 * gives it a width of its own (200 px at first) that the handle on its right
 * side changes. An empty Text shows "Add text" at half strength. Drawings saved
 * before `textOrigin` keep the historical baseline-left anchor so they do not
 * move.
 */
import type { Drawing } from "@/types";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import type { Projector } from "../../drawingRenderer";
import {
  type Anchor,
  type DrawingToolPlugin,
  registerTool,
  defaultMovePoints,
} from "../ToolRegistry";
import { ADD_TEXT, layoutTextBlock, reportPlacedText, textFont, wrapParagraph, type TextPlacement } from "./attachedText";
import { canvasFont, FAINT_FRAME, selectionFrame, squareHandle, type FrameBox } from "./shared";
import { textMeasurer } from "./textMetrics";

/** TradingView `wordWrapWidth`. */
const DEFAULT_WRAP_WIDTH = 200;
const MIN_WRAP_WIDTH = 100;
const LEGACY_PAD_X = 4;
const LEGACY_PAD_Y = 3;
/** The mouse takes the handle up to here (the engine narrows it), a finger from further away. */
const HANDLE_REACH = 14;

const boxMargin = (fontSize: number) => fontSize / 6;
const isEmpty = (d: Drawing) => !d.text?.trim();

export interface TextBoxLayout {
  /** The filled box, on whole px. */
  readonly box: FrameBox;
  readonly lines: readonly { readonly text: string; readonly x: number; readonly y: number }[];
  readonly baseline: "middle" | "alphabetic";
  /** Where the editor on the chart puts the text; not for the historical anchor. */
  readonly placement?: TextPlacement;
}

export function layoutTextBox(d: Drawing, x: number, y: number): TextBoxLayout {
  const font = textFont(d);
  const measure = textMeasurer(font);
  const text = isEmpty(d) ? ADD_TEXT : d.text!;
  const wrapWidth = d.textWrap ? d.textWrapWidth ?? DEFAULT_WRAP_WIDTH : undefined;
  if (d.textOrigin === "top-left") {
    const margin = boxMargin(font.size);
    const placement: TextPlacement = {
      x: Math.round(x), y: Math.round(y), angle: 0, along: 0, across: 0, margin, wrapWidth,
    };
    const block = layoutTextBlock(text, font.size, placement, measure);
    const width = wrapWidth === undefined ? block.width : wrapWidth + 2 * margin;
    return {
      box: { x: placement.x, y: placement.y, w: 2 * Math.ceil(Math.round(width) / 2), h: Math.round(block.height) },
      lines: block.lines,
      baseline: "middle",
      placement,
    };
  }
  // Historical layout: the anchor is the first line's alphabetic baseline.
  const rows = text.split("\n").flatMap((row) => (wrapWidth === undefined ? [row] : wrapParagraph(row, wrapWidth, measure)));
  const lineHeight = font.size * 1.22;
  const height = font.size + (rows.length - 1) * lineHeight + font.size * 0.25;
  return {
    box: {
      x: x - LEGACY_PAD_X,
      y: y - font.size - LEGACY_PAD_Y,
      w: Math.max(20, ...rows.map(measure)) + LEGACY_PAD_X * 2,
      h: height + LEGACY_PAD_Y * 2,
    },
    lines: rows.map((row, index) => ({ text: row, x, y: y + index * lineHeight })),
    baseline: "alphabetic",
  };
}

/** The Text on screen. A drag of its side hands over `[anchor, pointer]` (see `moveAnchor`). */
function placed(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
  const [point, side] = d.points;
  const x = point && toX(point.time);
  const y = point && toY(point.price);
  if (x == null || y == null) return null;
  const sideX = side && toX(side.time);
  const shown = sideX == null
    ? d
    : { ...d, textWrapWidth: Math.max(MIN_WRAP_WIDTH, Math.round(sideX - x - boxMargin(textFont(d).size))) };
  return { shown, layout: layoutTextBox(shown, x, y) };
}

/** The handle on the right side of a box with a width of its own. */
const sideHandle = (d: Drawing, { x, y, w, h }: FrameBox) =>
  d.textWrap ? { x: x + w, y: y + Math.floor(h / 2) } : null;

const grown = ({ x, y, w, h }: FrameBox, by: number): FrameBox => ({ x: x - by, y: y - by, w: w + 2 * by, h: h + 2 * by });

const plugin: DrawingToolPlugin = {
  tool: "text",
  minPoints: 1,
  render(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, selected: boolean) {
    const at = placed(d, proj.toX, proj.toY);
    if (!at) return;
    const { box, lines, baseline, placement } = at.layout;
    const font = textFont(d);
    const empty = isEmpty(d);
    g.save();
    g.font = canvasFont(font.size, font);
    if (d.textBackground) {
      g.fillStyle = resolveDrawingProperty(d, "textBackgroundColor") ?? "rgba(41, 98, 255, 0.25)";
      g.fillRect(box.x, box.y, box.w, box.h);
    }
    if (d.textBorder) {
      g.strokeStyle = resolveDrawingProperty(d, "textBorderColor") ?? "#707070";
      g.lineWidth = 1;
      g.setLineDash([]);
      g.strokeRect(box.x - 0.5, box.y - 0.5, box.w + 1, box.h + 1);
    }
    g.fillStyle = d.textColor || d.color;
    g.textAlign = "left";
    g.textBaseline = baseline;
    if (empty) g.globalAlpha *= 0.5;
    for (const line of lines) g.fillText(line.text, line.x, line.y);
    g.restore();
    if (placement) {
      reportPlacedText({ placement, block: { left: box.x, top: box.y, width: box.w, height: box.h } });
    }
    if (!selected) return;
    selectionFrame(g, d.textBorder ? grown(box, 1) : box, d._textEditing && empty ? FAINT_FRAME : 1);
    const side = sideHandle(d, box);
    if (side) squareHandle(g, side.x, side.y);
  },
  hitTest(d: Drawing, px: number, py: number, toX: HitTestProjector, toY: HitTestProjector): HitResult[] {
    const at = placed(d, toX, toY);
    if (!at) return [];
    const { x, y, w, h } = at.layout.box;
    const hits: HitResult[] = [];
    const side = sideHandle(d, at.layout.box);
    const distance = side ? Math.hypot(px - side.x, py - side.y) : Infinity;
    if (distance <= HANDLE_REACH) hits.push({ drawing: d, target: "p1", anchorIndex: 0, distance });
    if (px >= x && px <= x + w && py >= y && py <= y + h) hits.push({ drawing: d, target: "body", distance: 0 });
    return hits;
  },
  movePoints: defaultMovePoints,
  // Live preview only: `settleTransform` turns the pointer into a width.
  moveAnchor: ([anchor], _index, pointer) => [{ ...anchor }, { time: pointer.time, price: pointer.price }],
  settleTransform(d, points, projection) {
    if (points.length < 2) return null;
    const at = placed({ ...d, points }, projection.toX, projection.toY);
    return at && { points: [points[0]], textWrapWidth: at.shown.textWrapWidth };
  },
  getAnchors(d: Drawing, toX: HitTestProjector, toY: HitTestProjector): Anchor[] {
    const at = placed(d, toX, toY);
    const side = at && sideHandle(d, at.layout.box);
    return side ? [{ index: 0, ...side, target: "p1" }] : [];
  },
  boundingBox(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
    const at = placed(d, toX, toY);
    return at && grown(at.layout.box, 3);
  },
};

registerTool(plugin);
