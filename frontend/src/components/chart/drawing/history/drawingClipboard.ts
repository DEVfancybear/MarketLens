import type { Drawing } from "@/types";

/**
 * In-app drawing clipboard shared by Ctrl/Cmd+C, Ctrl/Cmd+V and the drawing
 * context menu's "Copy". One copied drawing at a time, like TradingView.
 */
let copiedDrawing: Drawing | null = null;

export function copyDrawingToClipboard(drawing: Drawing | null): void {
  copiedDrawing = drawing;
}

export function drawingClipboard(): Drawing | null {
  return copiedDrawing;
}
