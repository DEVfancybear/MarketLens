import type { Drawing } from "@/types";
import { getDrawingToolManifestEntry } from "../../../../types/drawingToolManifest";
import { hasLevelTexts, shownLevelText } from "../tools/plugins/fibLevelTexts";

export interface TextPromptInput {
  drawings: readonly Drawing[];
  selectedDrawingId: string | null;
  selectedDrawingIds?: ReadonlySet<string>;
  machine: { state: string } | null;
  draggingId: string | null;
  hoveredId: string | null;
  /** Handle under the pointer; -1 on the body. */
  hoveredAnchor?: number;
  /** Row of the Fibonacci level under the pointer. */
  hoveredLevel?: number;
  /** A finger never hovers: the prompt shows while the drawing is selected. */
  touch?: boolean;
}

export interface TextPrompt {
  readonly drawing: Drawing;
  /** Row of the level it stands on. */
  readonly level?: number;
}

/**
 * The drawing that shows "+ Add text" (TradingView, measured 2026-12-22): the
 * selected one without a text, while the pointer is on it or drags it. A line
 * hides it on its handles, a shape does not. Where levels have texts of their
 * own the level under the pointer shows it.
 */
export function textPromptOf(input: TextPromptInput): TextPrompt | null {
  const { selectedDrawingId: id, machine } = input;
  if (!id || (input.selectedDrawingIds?.size ?? 0) > 1 || machine?.state === "Drawing") return null;
  const hovered = input.hoveredId === id;
  if (!input.touch && !hovered && input.draggingId !== id) return null;
  const drawing = input.drawings.find((candidate) => candidate.id === id);
  if (!drawing || drawing._textEditing) return null;
  if (hasLevelTexts(drawing)) {
    const level = input.hoveredLevel;
    return level !== undefined && shownLevelText(drawing, level) === "" ? { drawing, level } : null;
  }
  if (drawing.text?.trim()) return null;
  const { chartText } = getDrawingToolManifestEntry(drawing.tool);
  if (chartText === "shape") return { drawing };
  const onHandle = machine?.state === "ResizingHandle" || (hovered && (input.hoveredAnchor ?? -1) >= 0);
  return chartText === "line" && !onHandle ? { drawing } : null;
}
