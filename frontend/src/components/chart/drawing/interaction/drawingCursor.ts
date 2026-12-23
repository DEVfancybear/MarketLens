import { getDrawingToolManifestEntry } from "../../../../types/drawingToolManifest";
import type { HitResult, HitTestProjector } from "../hittest/HitTestEngine";

/**
 * Pointer cursors over drawings, as tradingview.com shows them (measured
 * 2026-12-03 on a Rectangle, a Trend line, Ellipse, Arc, Curve, Path):
 * "pointer" over the body, "default" over a point anchor, a resize arrow over
 * the 8 box handles and over the manifest's `anchorCursors` (Ellipse's and
 * Arc's minor-axis anchor), "grabbing" while the body is being dragged, "text"
 * over text that a click edits, a curved arrow beside a corner that turns.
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

/** Resize arrow closest to a screen direction (y grows downwards). */
export function resizeCursorForDirection(dx: number, dy: number): string {
  const degrees = ((Math.atan2(dy, dx) * 180) / Math.PI + 180) % 180;
  if (degrees < 22.5 || degrees >= 157.5) return "ew-resize";
  if (degrees < 67.5) return "nwse-resize";
  if (degrees < 112.5) return "ns-resize";
  return "nesw-resize";
}

/** An arrow around the corner that points this way (y grows downwards): a drag turns the drawing. */
export function turnCursorForDirection(dx: number, dy: number): string {
  const degrees = Math.round((Math.atan2(dy, dx) * 180) / Math.PI) + 45;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><g transform="rotate(${degrees} 12 12)" fill="#000" stroke="#fff" stroke-linejoin="round"><path d="${TURN_ARROW}"/></g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 12 12, grab`;
}
/** Points at both ends of an arc that bulges to the top right; the size of TradingView's. */
const TURN_ARROW = "M3 8 8.6 3.4 8.6 6A9.4 9.4 0 0 1 18 15.4L20.6 15.4 16 21 11.6 15.4 14 15.4A5.4 5.4 0 0 0 8.6 10L8.6 12.4Z";

/** A click on this part of the drawing, once selected, edits its text on the chart. */
export function editsText(hit: Pick<HitResult, "drawing" | "target" | "onText" | "level">): boolean {
  return hit.onText === true &&
    (hit.level !== undefined || getDrawingToolManifestEntry(hit.drawing.tool).chartText !== undefined);
}

export function drawingHoverCursor(
  hit: Pick<HitResult, "drawing" | "target" | "anchorIndex" | "cursor" | "onText" | "level"> | null | undefined,
  toX?: HitTestProjector,
  toY?: HitTestProjector,
  onlySelected = false,
): string | null {
  if (!hit) return null;
  if (onlySelected && editsText(hit)) return "text";
  if (hit.cursor || hit.target === "body") return hit.cursor ?? "pointer";
  const index = Number(hit.target.slice(1));
  const definition = getDrawingToolManifestEntry(hit.drawing.tool);
  if (definition.handleProfile === "rect-8") return BOX_HANDLE_CURSORS[index] ?? "default";
  const cursor = definition.anchorCursors?.[hit.anchorIndex ?? index] ?? "default";
  if (cursor !== "chord-normal") return cursor;
  const [a, b] = hit.drawing.points;
  if (!a || !b || !toX || !toY) return "default";
  const ax = toX(a.time), ay = toY(a.price), bx = toX(b.time), by = toY(b.price);
  if (ax == null || ay == null || bx == null || by == null) return "default";
  return resizeCursorForDirection(ay - by, bx - ax);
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
): void {
  if (!container) return;
  if (cursor) {
    if (container.dataset.drawingCursor === cursor) return;
    container.dataset.drawingCursor = cursor;
    container.style.setProperty("--drawing-cursor", cursor);
  } else if (container.dataset.drawingCursor !== undefined) {
    delete container.dataset.drawingCursor;
    container.style.removeProperty("--drawing-cursor");
  }
}
