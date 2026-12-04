/**
 * Pure layout of a chart snapshot image (Download image / Copy image).
 *
 * Measured from TradingView's own export on 2026-12-04 (dark and light theme,
 * XAUUSD, 1034x819 chart -> 1054x906 PNG): the chart widget (panes + price and
 * time axes, no toolbars) sits in a 1px frame, 9px from the left/right edges,
 * under a 26px header line "Created with <site>, <date> UTC" and above a 59px
 * footer holding the logo. The legend is part of the chart and keeps its
 * on-screen position; its buttons are not exported.
 */

export type SnapshotTheme = "dark" | "light";

export const SNAPSHOT_LAYOUT = {
  /** Gap between the image edge and the frame, left and right. */
  padX: 9,
  /** Header band above the frame. */
  header: 26,
  /** Frame line around the chart content. */
  frame: 1,
  /** Footer band below the frame (logo). */
  footer: 59,
  /** Header text: 13px, baseline 18px from the top, starting at padX. */
  headerFontSize: 13,
  headerBaseline: 18,
  /** Footer logo: 20px tall, 20px below the frame, 2px right of padX. */
  logoSize: 20,
  logoTop: 20,
  logoLeft: 11,
} as const;

export const SNAPSHOT_COLORS: Record<
  SnapshotTheme,
  { background: string; frame: string; text: string }
> = {
  dark: { background: "#131313", frame: "#212121", text: "#b8b8b8" },
  light: { background: "#ffffff", frame: "#f5f5f5", text: "#000000" },
};

export const SNAPSHOT_SITE_NAME = "MarketLens";

export type SnapshotRect = { x: number; y: number; width: number; height: number };

export type SnapshotFrameLayout = {
  /** Whole image, CSS px. */
  width: number;
  height: number;
  /** Chart content area (union of all chart tiles), CSS px in image space. */
  content: SnapshotRect;
  /** Offset to add to a tile's client rect to place it in image space. */
  offsetX: number;
  offsetY: number;
};

/**
 * Place the chart tiles (one per visible chart of the layout, client CSS px)
 * inside the snapshot frame. Tiles keep their relative positions, so a
 * multi-chart layout exports as it is arranged on screen.
 */
export function snapshotFrameLayout(tiles: readonly SnapshotRect[]): SnapshotFrameLayout | null {
  if (tiles.length === 0) return null;
  const left = Math.min(...tiles.map((tile) => tile.x));
  const top = Math.min(...tiles.map((tile) => tile.y));
  const right = Math.max(...tiles.map((tile) => tile.x + tile.width));
  const bottom = Math.max(...tiles.map((tile) => tile.y + tile.height));
  const contentWidth = Math.round(right - left);
  const contentHeight = Math.round(bottom - top);
  if (contentWidth <= 0 || contentHeight <= 0) return null;
  const { padX, header, frame, footer } = SNAPSHOT_LAYOUT;
  const content = {
    x: padX + frame,
    y: header + frame,
    width: contentWidth,
    height: contentHeight,
  };
  return {
    width: padX * 2 + frame * 2 + contentWidth,
    height: header + frame * 2 + contentHeight + footer,
    content,
    offsetX: content.x - left,
    offsetY: content.y - top,
  };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const pad2 = (value: number) => String(value).padStart(2, "0");

/** Header line, e.g. "Created with MarketLens, Dec 04, 2026 08:27 UTC". */
export function snapshotHeaderText(now: Date, site = SNAPSHOT_SITE_NAME): string {
  const date = `${MONTHS[now.getUTCMonth()]} ${pad2(now.getUTCDate())}, ${now.getUTCFullYear()}`;
  const time = `${pad2(now.getUTCHours())}:${pad2(now.getUTCMinutes())}`;
  return `Created with ${site}, ${date} ${time} UTC`;
}

/**
 * Download name, TradingView style: `<symbol>_<local date>_<local time>.png`,
 * e.g. `XAUUSD_2026-12-04_15-26-44.png`.
 */
export function snapshotFileName(symbol: string, now: Date): string {
  const name = symbol.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "") || "chart";
  const date = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  const time = `${pad2(now.getHours())}-${pad2(now.getMinutes())}-${pad2(now.getSeconds())}`;
  return `${name}_${date}_${time}.png`;
}
