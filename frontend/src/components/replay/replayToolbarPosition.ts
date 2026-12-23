import type { DragOffset } from "@/hooks/useDraggableSurface";

const STORAGE_KEY = "tv:replayToolbarOffset";

/** How far the user dragged the Replay toolbar from its place above the time axis (per browser). */
export function readReplayToolbarOffset(): DragOffset | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const { x, y } = (JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") ?? {}) as Record<string, unknown>;
    return Number.isFinite(x) && Number.isFinite(y) ? { x: x as number, y: y as number } : undefined;
  } catch {
    return undefined;
  }
}

export function writeReplayToolbarOffset({ x, y }: DragOffset) {
  try {
    if (x === 0 && y === 0) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify({ x: Math.round(x), y: Math.round(y) }));
  } catch {
    // Storage is optional; the place then lasts until the toolbar goes.
  }
}
