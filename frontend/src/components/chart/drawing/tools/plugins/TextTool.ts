/**
 * TextTool - renders and hit-tests a text annotation.
 *
 * TradingView (measured 2026-12-04): the anchor is the top-left corner of the
 * text box, the box has 2 px padding, the line height equals the font size,
 * "Text wrap" wraps at 200 px, and the selected text shows a 1 px blue box
 * (no handles). Drawings saved before `textOrigin` keep the historical
 * baseline-left anchor so they do not move.
 */
import type { Drawing } from "@/types";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import type { Projector } from "../../drawingRenderer";
import {
  type DrawingToolPlugin,
  registerTool,
  defaultMovePoints,
} from "../ToolRegistry";
import { canvasFont } from "./shared";

/** TradingView `wordWrapWidth`. */
export const TEXT_WRAP_WIDTH = 200;
/** TradingView text box padding around the glyphs. */
export const TEXT_BOX_PADDING = 2;
const SELECTION_COLOR = "#2962ff";
const LEGACY_PAD_X = 4;
const LEGACY_PAD_Y = 3;

type MeasureText = (line: string) => number;

let measureContext: CanvasRenderingContext2D | null | undefined;

/** Text width with a real canvas when one exists (browser), else an estimate. */
function measurerFor(d: Drawing, fontSize: number): MeasureText {
  if (measureContext === undefined) {
    measureContext = typeof document === "undefined"
      ? null
      : document.createElement("canvas").getContext("2d");
  }
  const g = measureContext;
  if (!g) return (line) => line.length * fontSize * 0.55;
  const font = canvasFont(fontSize, { bold: d.bold, italic: d.italic });
  return (line) => {
    g.font = font;
    return g.measureText(line).width;
  };
}

function wrapLine(line: string, width: number, measure: MeasureText): string[] {
  if (!line || measure(line) <= width) return [line];
  const words = line.split(/(\s+)/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current + word;
    if (current && measure(next) > width) {
      lines.push(current.trimEnd());
      current = word.trimStart();
    } else {
      current = next;
    }
  }
  if (current) lines.push(current.trimEnd());
  return lines.length > 0 ? lines : [line];
}

export interface TextBoxLayout {
  /** Box including padding, in canvas px. */
  x: number;
  y: number;
  w: number;
  h: number;
  fontSize: number;
  lineHeight: number;
  lines: string[];
  /** Left edge and first-line centre of the glyphs. */
  textX: number;
  firstLineY: number;
  baseline: CanvasTextBaseline;
}

export function layoutTextBox(d: Drawing, x: number, y: number): TextBoxLayout {
  const fontSize = resolveDrawingProperty(d, "fontSize") ?? 14;
  const measure = measurerFor(d, fontSize);
  const source = (d.text ?? "").split("\n");
  const lines = d.textWrap
    ? source.flatMap((line) => wrapLine(line, TEXT_WRAP_WIDTH, measure))
    : source;
  const textWidth = Math.max(0, ...lines.map((line) => measure(line)));
  if (d.textOrigin === "top-left") {
    const lineHeight = fontSize;
    return {
      x,
      y,
      w: Math.max(textWidth, 1) + TEXT_BOX_PADDING * 2,
      h: lines.length * lineHeight + TEXT_BOX_PADDING * 2,
      fontSize,
      lineHeight,
      lines,
      textX: x + TEXT_BOX_PADDING,
      firstLineY: y + TEXT_BOX_PADDING + lineHeight / 2,
      baseline: "middle",
    };
  }
  // Historical layout: the anchor is the first line's alphabetic baseline.
  const lineHeight = fontSize * 1.22;
  const height = fontSize + Math.max(0, lines.length - 1) * lineHeight + fontSize * 0.25;
  const width = Math.max(20, textWidth);
  return {
    x: x - LEGACY_PAD_X,
    y: y - fontSize - LEGACY_PAD_Y,
    w: width + LEGACY_PAD_X * 2,
    h: height + LEGACY_PAD_Y * 2,
    fontSize,
    lineHeight,
    lines,
    textX: x,
    firstLineY: y,
    baseline: "alphabetic",
  };
}

function anchorXY(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
  const point = d.points[0];
  if (!point) return null;
  const x = toX(point.time);
  const y = toY(point.price);
  return x == null || y == null ? null : { x, y };
}

const plugin: DrawingToolPlugin = {
  tool: "text",
  minPoints: 1,
  render(
    g: CanvasRenderingContext2D,
    d: Drawing,
    proj: Projector,
    selected: boolean,
  ) {
    const anchor = anchorXY(d, proj.toX, proj.toY);
    if (!anchor) return;
    const box = layoutTextBox(d, anchor.x, anchor.y);
    g.save();
    g.font = canvasFont(box.fontSize, { bold: d.bold, italic: d.italic });
    if (d.textBackground) {
      g.fillStyle = resolveDrawingProperty(d, "textBackgroundColor") ?? "rgba(41, 98, 255, 0.25)";
      g.fillRect(box.x, box.y, box.w, box.h);
    }
    if (d.textBorder) {
      g.strokeStyle = resolveDrawingProperty(d, "textBorderColor") ?? "#707070";
      g.lineWidth = 1;
      g.setLineDash([]);
      g.strokeRect(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1);
    }
    g.fillStyle = d.textColor || d.color;
    g.textAlign = "left";
    g.textBaseline = box.baseline;
    for (const [index, line] of box.lines.entries()) {
      g.fillText(line, box.textX, box.firstLineY + index * box.lineHeight);
    }
    if (selected) {
      g.strokeStyle = SELECTION_COLOR;
      g.lineWidth = 1;
      g.setLineDash([]);
      g.strokeRect(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1);
    }
    g.restore();
  },
  hitTest(
    d: Drawing,
    px: number,
    py: number,
    toX: HitTestProjector,
    toY: HitTestProjector,
  ): HitResult[] {
    const anchor = anchorXY(d, toX, toY);
    if (!anchor) return [];
    const box = layoutTextBox(d, anchor.x, anchor.y);
    if (
      px >= box.x - 2 &&
      px <= box.x + box.w + 2 &&
      py >= box.y - 2 &&
      py <= box.y + box.h + 2
    ) {
      return [
        {
          drawing: d,
          target: "body",
          distance: Math.max(2, Math.abs(py - (box.y + box.h / 2))),
        },
      ];
    }
    return [];
  },
  movePoints: defaultMovePoints,
  getAnchors: () => [],
  boundingBox(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
    const anchor = anchorXY(d, toX, toY);
    if (!anchor) return null;
    const box = layoutTextBox(d, anchor.x, anchor.y);
    return { x: box.x - 2, y: box.y - 2, w: box.w + 4, h: box.h + 4 };
  },
};

registerTool(plugin);
