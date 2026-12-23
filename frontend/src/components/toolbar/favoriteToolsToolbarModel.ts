import type { DialogPosition } from "@/hooks/useDraggableDialog";

/** Width of one tool button in the floating favorites toolbar (px). */
export const FAVORITE_TOOL_WIDTH = 38;
/** Height of the toolbar, and its distance to the edge of the window or of an open bottom panel (px). */
export const FAVORITES_TOOLBAR_HEIGHT = 38;
export const FAVORITES_TOOLBAR_MARGIN = 8;
/** Pointer travel before a press on a tool becomes a reorder drag (px). */
export const FAVORITE_REORDER_THRESHOLD = 4;

const POSITION_STORAGE_KEY = "tv:favToolsPosition";
const HIDDEN_STORAGE_KEY = "tv:favToolsHidden";

/** TradingView's "Show Favorite Drawing Tools Toolbar" toggle (left rail star). */
export function readFavoritesToolbarVisible(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(HIDDEN_STORAGE_KEY) !== "1";
  } catch {
    return true;
  }
}

export function writeFavoritesToolbarVisible(visible: boolean) {
  try {
    if (visible) localStorage.removeItem(HIDDEN_STORAGE_KEY);
    else localStorage.setItem(HIDDEN_STORAGE_KEY, "1");
  } catch {
    // Storage is optional.
  }
}

export const DEFAULT_FAVORITES_TOOLBAR_POSITION: DialogPosition = { left: 64, top: 76 };

/** Last position the user dragged the favorites toolbar to (per browser, like TradingView). */
export function readFavoritesToolbarPosition(): DialogPosition | null {
  if (typeof window === "undefined") return null;
  try {
    const parsed = JSON.parse(localStorage.getItem(POSITION_STORAGE_KEY) || "null") as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const { left, top } = parsed as Record<string, unknown>;
    if (typeof left !== "number" || typeof top !== "number") return null;
    if (!Number.isFinite(left) || !Number.isFinite(top)) return null;
    return { left, top };
  } catch {
    return null;
  }
}

export function writeFavoritesToolbarPosition(position: DialogPosition) {
  try {
    localStorage.setItem(
      POSITION_STORAGE_KEY,
      JSON.stringify({ left: Math.round(position.left), top: Math.round(position.top) }),
    );
  } catch {
    // Storage can be unavailable in private browsing; the position then lasts
    // for the current page only.
  }
}

/** Index the dragged tool lands on after moving `dx` pixels from slot `from`. */
export function favoriteDropIndex(from: number, dx: number, count: number): number {
  const target = Math.round(from + dx / FAVORITE_TOOL_WIDTH);
  return Math.min(Math.max(target, 0), Math.max(count - 1, 0));
}

/** Horizontal shift of tool `index` while tool `from` is dragged `dx` pixels. */
export function favoriteItemOffset(index: number, from: number, dx: number, count: number): number {
  if (index === from) {
    const min = -from * FAVORITE_TOOL_WIDTH;
    const max = (count - 1 - from) * FAVORITE_TOOL_WIDTH;
    return Math.min(Math.max(dx, min), max) || 0; // no -0
  }
  const to = favoriteDropIndex(from, dx, count);
  if (from < index && index <= to) return -FAVORITE_TOOL_WIDTH;
  if (to <= index && index < from) return FAVORITE_TOOL_WIDTH;
  return 0;
}

/** `items` with the element at `from` moved to `to`. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  const [moved] = next.splice(from, 1);
  if (moved === undefined) return next;
  next.splice(to, 0, moved);
  return next;
}
