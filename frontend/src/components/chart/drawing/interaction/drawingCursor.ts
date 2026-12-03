import { getDrawingToolManifestEntry } from "../../../../types/drawingToolManifest";
import type { HitResult } from "../hittest/HitTestEngine";

/**
 * Pointer cursors over drawings, as tradingview.com shows them (measured on
 * a Rectangle, 2026-12-03): "pointer" over the body or an anchor, a resize
 * arrow over the 8 box handles, "grabbing" while the body is being dragged.
 * Index order follows `BOX_HANDLES` (TOP_LEFT clockwise to LEFT_CENTER).
 */
const BOX_HANDLE_CURSORS = [
  "nwse-resize",
  "ns-resize",
  "nesw-resize",
  "ew-resize",
  "nwse-resize",
  "ns-resize",
  "nesw-resize",
  "ew-resize",
] as const;

export const DRAWING_MOVE_CURSOR = "grabbing";

export function drawingHoverCursor(
  hit: Pick<HitResult, "drawing" | "target"> | null | undefined,
): string | null {
  if (!hit) return null;
  if (hit.target === "body") return "pointer";
  if (getDrawingToolManifestEntry(hit.drawing.tool).handleProfile === "rect-8") {
    const index = Number(hit.target.slice(1));
    return BOX_HANDLE_CURSORS[index] ?? "pointer";
  }
  return "pointer";
}

/**
 * Lightweight-charts owns the cursor of its canvases; the drawing canvas has
 * pointer-events: none. The chart container carries the drawing cursor as a
 * CSS variable that a global rule applies to its canvases (globals.css), so
 * hover changes never re-render React.
 */
export function applyDrawingCursor(
  container: HTMLElement | null | undefined,
  cursor: string | null,
  hoveringSelected = false,
): void {
  if (!container) return;
  // TradingView reveals a selected shape's "+ Add text" only while it is hovered.
  if (hoveringSelected) container.dataset.drawingHoverSelected = "";
  else if (container.dataset.drawingHoverSelected !== undefined) delete container.dataset.drawingHoverSelected;
  if (cursor) {
    if (container.dataset.drawingCursor === cursor) return;
    container.dataset.drawingCursor = cursor;
    container.style.setProperty("--drawing-cursor", cursor);
  } else if (container.dataset.drawingCursor !== undefined) {
    delete container.dataset.drawingCursor;
    container.style.removeProperty("--drawing-cursor");
  }
}
