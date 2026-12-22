import type { DrawingToolManifestEntry } from "../../../../types/drawingToolManifest";

/** Where on the time axis a pointer stands: on a bar, or between two. */
export interface PointerProjectionOptions {
  /**
   * Keep the pointer's position between bars instead of snapping to a bar
   * time. Freehand strokes need this to follow the pointer like TradingView.
   */
  subBarTime?: boolean;
}

/** Projection options a tool's creation gesture needs, read from its manifest. */
export function creationPointerProjection(
  definition: Pick<DrawingToolManifestEntry, "creationMode">,
): PointerProjectionOptions {
  return { subBarTime: definition.creationMode === "pointer-continuous" };
}

/**
 * Between bars, pixel-sized tools (Image) move and resize smoothly, and so do
 * handles that only go up and down: they take a price from the pointer, not a bar.
 */
export function transformPointerProjection(
  definition: Pick<DrawingToolManifestEntry, "pixelSized" | "anchorCursors">,
  anchorIndex = -1,
): PointerProjectionOptions {
  return { subBarTime: definition.pixelSized === true || definition.anchorCursors?.[anchorIndex] === "ns-resize" };
}
