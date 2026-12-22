/**
 * What stands on a Fibonacci level (TradingView, measured 2026-12-22): its label "0.236 (347.53)"
 * and, on the tools with a "Text" setting (Fib retracement, Trend-based fib extension), a text of
 * its own with its own alignment. Where both share a place they stand in one row, a dot between
 * them. The level's line leaves a gap for whatever stands on it. The selected drawing offers
 * "+ Add text" on the level under the pointer, always in the middle of it.
 */
import type { Drawing } from "@/types";
import {
  getDrawingToolManifestEntry,
  resolveDrawingProperty,
} from "../../../../../types/drawingToolManifest";
import {
  ADD_TEXT,
  blockCorners,
  drawLabel,
  layoutTextBlock,
  layoutTextPrompt,
  paintTextBlock,
  reportPlacedText,
  type TextBlock,
  type TextPlacement,
} from "./attachedText";
import { fibFontSize, resolvedFibLevels, type EnabledFibLevel } from "./fibGeometry";
import { paintOutside } from "./shared";

type HAlign = "left" | "center" | "right";
type VAlign = "top" | "middle" | "bottom";

/** One level as its line is drawn. */
export interface LevelLine {
  readonly level: EnabledFibLevel;
  readonly color: string;
  readonly label: string;
  /** Where a block with this alignment goes. */
  place(h: HAlign, v: VAlign): TextPlacement;
  /** Whether the line runs through such a block. */
  crosses(h: HAlign, v: VAlign): boolean;
}

export interface LevelTexts {
  /** Runs `stroke`; the line leaves out what stands on it. */
  strokeAround(stroke: () => void): void;
  paint(): void;
}

/** Whether the levels of the tool have texts of their own. */
export const hasLevelTexts = (d: Pick<Drawing, "tool">): boolean =>
  getDrawingToolManifestEntry(d.tool).fibSettings?.rows.includes("text-align") === true;

/** The text of a level, or undefined where the drawing shows none. */
export function shownLevelText(d: Drawing, row: number): string | undefined {
  if (!hasLevelTexts(d) || resolveDrawingProperty(d, "fibShowText") === false) return undefined;
  return resolvedFibLevels(d)[row]?.text?.trim() ?? "";
}

/** The change that gives a level this text. */
export const levelTextPatch = (d: Drawing, row: number, text: string): Partial<Drawing> => ({
  fibLevels: resolvedFibLevels(d).map((level, index) => (index === row ? { ...level, text } : level)),
});

/** The label alone, for tools whose levels have no text of their own; in the current font. */
export function levelLabel(
  g: CanvasRenderingContext2D,
  d: Drawing,
  { level, color, label }: Pick<LevelLine, "level" | "color" | "label">,
  at: TextPlacement,
  crossed: boolean,
): LevelTexts {
  const font = { size: fibFontSize(d) };
  return {
    strokeAround(stroke) {
      const block = crossed && label
        ? layoutTextBlock(label, font.size, at, (text) => g.measureText(text).width)
        : null;
      paintOutside(g, block ? [blockCorners(block, at)] : [], stroke);
    },
    paint() {
      if (!label) return;
      g.fillStyle = color;
      drawLabel(g, label, font, at, level.row);
    },
  };
}

/** The label of a level and its text, "+ Add text" or what the open editor covers. */
export function levelTexts(g: CanvasRenderingContext2D, d: Drawing, line: LevelLine): LevelTexts {
  const { level, color, label, place, crosses } = line;
  const labelAt = [
    resolveDrawingProperty(d, "fibLabelsHAlign") ?? "left",
    resolveDrawingProperty(d, "fibLabelsVAlign") ?? "middle",
  ] as const;
  const own = hasLevelTexts(d) && resolveDrawingProperty(d, "fibShowText") !== false;
  const current = own && d._textLevel === level.row;
  const editing = current && !!d._textEditing;
  const text = own && level.text?.trim() ? level.text : editing ? ADD_TEXT : "";
  const prompt = current && !!d._textPrompt && !text;
  if (!text && !prompt) return levelLabel(g, d, line, place(...labelAt), crosses(...labelAt));

  const fontSize = fibFontSize(d);
  const measure = (row: string) => g.measureText(row).width;
  const textAt = prompt ? (["center", "middle"] as const) : ([
    resolveDrawingProperty(d, "fibTextHAlign") ?? "center",
    resolveDrawingProperty(d, "fibTextVAlign") ?? "middle",
  ] as const);
  let labelPlace = place(...labelAt);
  let textPlace = place(...textAt);
  let labelBlock = label ? layoutTextBlock(label, fontSize, labelPlace, measure) : null;
  let textBlock: TextBlock | null = prompt
    ? layoutTextPrompt(fontSize, textPlace, measure)
    : layoutTextBlock(text, fontSize, textPlace, measure);
  let dot: { x: number; y: number; radius: number } | null = null;
  if (labelBlock && textBlock && !prompt && labelAt[0] === textAt[0] && labelAt[1] === textAt[1]) {
    const { along, x } = labelPlace;
    const radius = 1 + Math.floor(fontSize / 20);
    const left = x - along * (labelBlock.width + 2 * radius + textBlock.width);
    const middle = left + labelBlock.width + radius;
    labelPlace = { ...labelPlace, x: left + along * labelBlock.width };
    textPlace = { ...textPlace, x: middle + radius + along * textBlock.width };
    labelBlock = layoutTextBlock(label, fontSize, labelPlace, measure);
    textBlock = layoutTextBlock(text, fontSize, textPlace, measure);
    dot = { x: Math.round(middle), y: Math.round(labelBlock.top + labelBlock.height / 2), radius };
  }
  return {
    strokeAround(stroke) {
      const holes = [];
      if (labelBlock && crosses(...labelAt)) {
        // A row is one gap, the dot in it.
        const row = dot && textBlock ? { ...labelBlock, width: labelBlock.width + 2 * dot.radius + textBlock.width } : labelBlock;
        holes.push(blockCorners(row, labelPlace));
      }
      if (textBlock && !dot && crosses(...textAt)) holes.push(blockCorners(textBlock, textPlace));
      paintOutside(g, holes, stroke);
    },
    paint() {
      g.fillStyle = color;
      if (labelBlock) drawLabel(g, label, { size: fontSize }, labelPlace, level.row);
      if (textBlock) {
        if (!editing) paintTextBlock(g, textBlock, fontSize);
        reportPlacedText({ placement: textPlace, block: textBlock, level: level.row });
      }
      if (dot) {
        g.beginPath();
        g.arc(dot.x, dot.y, dot.radius, 0, Math.PI * 2);
        g.fill();
      }
    },
  };
}
