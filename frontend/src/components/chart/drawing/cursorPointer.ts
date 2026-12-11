import {
  getDrawingToolManifestEntry,
  type DrawingCursorPointer,
  type DrawingTool,
} from "../../../types/drawingToolManifest";

/** Drawing tools keep the full crosshair under a CSS crosshair pointer. */
const DRAWING_POINTER: DrawingCursorPointer = { lines: "both", labels: "both", image: "crosshair" };
/** Mode tools without their own pointer (Measure): labels only. */
const MODE_POINTER: DrawingCursorPointer = { lines: "none", labels: "both", image: "default" };

/** What the active tool shows over the chart (manifest `pointer`). */
export function resolveCursorPointer(tool: DrawingTool): DrawingCursorPointer {
  const entry = getDrawingToolManifestEntry(tool);
  return entry.pointer ?? (entry.persistent ? DRAWING_POINTER : MODE_POINTER);
}

/** lightweight-charts crosshair line / label visibility for a pointer. */
export function crosshairVisibility(pointer: DrawingCursorPointer) {
  const lineOn = (axis: "horizontal" | "vertical") =>
    pointer.lines === "both" || pointer.lines === axis;
  const labelOn = (axis: "horizontal" | "vertical") =>
    pointer.labels === "both" || pointer.labels === axis;
  return {
    vertLine: { visible: lineOn("vertical"), labelVisible: labelOn("vertical") },
    horzLine: { visible: lineOn("horizontal"), labelVisible: labelOn("horizontal") },
  };
}

function svgCursor(svg: string, hotspot: readonly [number, number] | null, fallback: string): string {
  const url = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  return `${url}${hotspot ? ` ${hotspot[0]} ${hotspot[1]}` : ""}, ${fallback}`;
}

const SHADOW =
  '<defs><filter id="s" x="-50%" y="-50%" width="200%" height="200%" color-interpolation-filters="sRGB">' +
  '<feDropShadow dx="0" dy="1" stdDeviation="1.5" flood-color="#000" flood-opacity="0.4"/></filter></defs>';

/**
 * Pointer images of the cursor modes, drawn after TradingView's (2026-12-11):
 * Horizontal / Vertical = two dark dashes with a soft shadow, hotspot 14 14;
 * Dot = a dark 6px dot, hotspot 11 11; Eraser = a dot at 5 5 with an eraser
 * beside it; Magic = pale-blue wand with an orange star, hotspot 0 0 (the
 * reference gives none). Original artwork, same geometry.
 */
const POINTER_CSS: Record<DrawingCursorPointer["image"], string> = {
  crosshair: "crosshair",
  default: "default",
  horizontal: svgCursor(
    `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">${SHADOW}` +
      '<g filter="url(#s)" stroke="#131722" stroke-width="1.5"><path d="M6 14h6.5M15.5 14H22"/></g></svg>',
    [14, 14],
    "crosshair",
  ),
  vertical: svgCursor(
    `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">${SHADOW}` +
      '<g filter="url(#s)" stroke="#131722" stroke-width="1.5"><path d="M14 6v6.5M14 15.5V22"/></g></svg>',
    [14, 14],
    "crosshair",
  ),
  dot: svgCursor(
    '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 22 22">' +
      '<circle cx="11" cy="11" r="3" fill="#2a2e39"/></svg>',
    [11, 11],
    "default",
  ),
  eraser: svgCursor(
    '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">' +
      '<circle cx="5" cy="5" r="1.5" fill="#2a2e39"/>' +
      '<path d="M11.2 20.3l8.6-8.6 3.6 3.6-6 6a3.2 3.2 0 0 1-4.5 0l-1.7-1a.9.9 0 0 1 0-1.3z" fill="#fff" stroke="#2a2e39" stroke-linejoin="round"/>' +
      '<path d="M19.8 11.7l1.6-1.6a1.4 1.4 0 0 1 2 0l1.6 1.6a1.4 1.4 0 0 1 0 2l-1.6 1.6z" fill="#2a2e39" stroke="#2a2e39" stroke-linejoin="round"/>' +
      '<path d="M14.2 17.3l3.6 3.6" stroke="#2a2e39"/></svg>',
    [5, 5],
    "default",
  ),
  magic: svgCursor(
    '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">' +
      '<path d="M5.4 20.8l10.4-10.4 1.8 1.8L7.2 22.6a1.27 1.27 0 0 1-1.8-1.8z" fill="#bbd9fb" stroke="#131722" stroke-linejoin="round"/>' +
      '<path d="M19.5 3.9L20.73 6.8 23.87 7.08 21.49 9.15 22.2 12.22 19.5 10.6 16.8 12.22 17.51 9.15 15.13 7.08 18.27 6.8z" fill="#ffa726" stroke="#131722" stroke-linejoin="round"/></svg>',
    null,
    "default",
  ),
};

/** CSS `cursor` value of the chart panes for a pointer. */
export function pointerCss(pointer: DrawingCursorPointer): string {
  return POINTER_CSS[pointer.image];
}
