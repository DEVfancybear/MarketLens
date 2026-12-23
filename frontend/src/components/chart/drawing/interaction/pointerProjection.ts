import type { DrawingToolManifestEntry } from "../../../../types/drawingToolManifest";

/** Where on the time axis a pointer stands: on a bar, or between two. */
export interface PointerProjectionOptions {
  /**
   * Keep the pointer's position between bars instead of snapping to a bar
   * time. New points always stand on bars, those of a freehand stroke too.
   */
  subBarTime?: boolean;
}

/**
 * Between bars, pixel-sized tools move (Image) and resize smoothly, and so do
 * handles that only go up and down: they take a price from the pointer, not a bar.
 */
export function transformPointerProjection(
  definition: Pick<DrawingToolManifestEntry, "pixelSized" | "anchorCursors">,
  anchorIndex = -1,
): PointerProjectionOptions {
  const { pixelSized, anchorCursors } = definition;
  return {
    subBarTime: pixelSized === true || (pixelSized === "handles" && anchorIndex >= 0) ||
      anchorCursors?.[anchorIndex] === "ns-resize",
  };
}
