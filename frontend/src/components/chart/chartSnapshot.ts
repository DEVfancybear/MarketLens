import type { IChartApi } from "lightweight-charts";
import { getMainChart, getRegisteredCharts } from "./chartRegistry";
import {
  SNAPSHOT_COLORS,
  SNAPSHOT_LAYOUT,
  SNAPSHOT_SITE_NAME,
  snapshotFrameLayout,
  snapshotHeaderText,
  type SnapshotTheme,
} from "./chartSnapshotLayout";

/**
 * Chart snapshot (Download image / Copy image), TradingView style.
 *
 * TradingView exports the chart widget of every chart in the layout (panes,
 * price and time axes, legend, drawings) inside a frame with a "Created
 * with ..." header and a logo footer; toolbars, buttons and the crosshair are
 * left out. We build the same image from three layers per chart:
 *   1. `IChartApi.takeScreenshot()` - candles, grid, axes, native price lines;
 *   2. our overlay canvases (drawings, positions, alerts) inside the chart's
 *      `[data-chart-canvas-scope]` root, cropped to the chart bounds;
 *   3. DOM overlays opted in with `data-chart-snapshot` (symbol legend,
 *      indicator legends, last-price label, Pine labels/tables), repainted as
 *      text and boxes. Buttons, inputs, SVG icons and
 *      `[data-chart-snapshot-skip]` subtrees are not exported.
 * Layout and colours live in `chartSnapshotLayout.ts`.
 */

/** Attribute marking a DOM overlay that belongs in the exported image. */
export const CHART_SNAPSHOT_ATTRIBUTE = "data-chart-snapshot";
const SKIP_SELECTOR = "button, input, select, textarea, svg, [data-chart-snapshot-skip]";

type ChartTile = { chart: IChartApi; element: HTMLElement; rect: DOMRect };

export async function captureChart(): Promise<Blob | null> {
  const tiles = visibleChartTiles();
  if (tiles.length === 0) return null;
  let canvas: HTMLCanvasElement | null = null;
  try {
    canvas = composeSnapshot(tiles, new Date());
  } catch {
    canvas = null;
  }
  // If composing fails (or the composed canvas cannot be encoded), still give
  // the user the bare chart rather than nothing.
  return (await canvasToPng(canvas)) ?? canvasToPng(safeScreenshot(tiles[0].chart));
}

/**
 * Charts the user currently sees, one per chart cell. A multi-chart layout
 * keeps a read-only preview chart under the active chart's surface; the
 * active surface wins.
 */
function visibleChartTiles(): ChartTile[] {
  const charts = new Set(getRegisteredCharts());
  const main = getMainChart();
  if (main) charts.add(main);
  const tiles: ChartTile[] = [];
  for (const chart of charts) {
    let element: HTMLElement;
    try {
      element = chart.chartElement();
    } catch {
      continue;
    }
    if (!element.isConnected) continue;
    const rect = element.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) continue;
    const cell = element.closest("[data-chart-slot]");
    if (
      cell &&
      element.closest("[data-chart-preview]") &&
      cell.querySelector("[data-active-chart-surface]")
    ) {
      continue;
    }
    tiles.push({ chart, element, rect });
  }
  return tiles.sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left);
}

function snapshotTheme(): SnapshotTheme {
  return document.documentElement.classList.contains("theme-light") ? "light" : "dark";
}

function composeSnapshot(tiles: ChartTile[], now: Date): HTMLCanvasElement | null {
  const layout = snapshotFrameLayout(
    tiles.map(({ rect }) => ({ x: rect.left, y: rect.top, width: rect.width, height: rect.height })),
  );
  if (!layout) return null;
  const shots = tiles.map((tile) => safeScreenshot(tile.chart));
  // Keep the chart's own resolution (devicePixelRatio) so the export is as
  // sharp as the screen.
  const scale = Math.max(
    1,
    ...shots.map((shot, index) => (shot ? shot.width / tiles[index].rect.width : 1)),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(layout.width * scale);
  canvas.height = Math.round(layout.height * scale);
  const g = canvas.getContext("2d");
  if (!g) return null;

  const colors = SNAPSHOT_COLORS[snapshotTheme()];
  const fontFamily = getComputedStyle(document.body).fontFamily || "sans-serif";
  const { padX, header, frame, headerBaseline, headerFontSize } = SNAPSHOT_LAYOUT;

  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.fillStyle = colors.background;
  g.fillRect(0, 0, layout.width, layout.height);
  // Frame, also visible as the gap between the cells of a multi-chart layout.
  g.fillStyle = colors.frame;
  g.fillRect(padX, header, layout.content.width + frame * 2, layout.content.height + frame * 2);

  g.fillStyle = colors.text;
  g.font = `400 ${headerFontSize}px ${fontFamily}`;
  g.textBaseline = "alphabetic";
  g.fillText(snapshotHeaderText(now), padX, headerBaseline);

  // Chart cells of a multi-chart layout can differ in chart height (only the
  // active cell has the date-range bar under its chart): fill each cell with
  // its own background so only the 1px gaps between cells show the frame.
  g.save();
  g.beginPath();
  g.rect(layout.content.x, layout.content.y, layout.content.width, layout.content.height);
  g.clip();
  for (const tile of tiles) {
    const cell = tile.element.closest("[data-chart-slot]");
    if (!cell) continue;
    const background = getComputedStyle(cell).backgroundColor;
    if (transparent(background)) continue;
    const rect = cell.getBoundingClientRect();
    g.fillStyle = background;
    g.fillRect(rect.left + layout.offsetX, rect.top + layout.offsetY, rect.width, rect.height);
  }
  g.restore();

  tiles.forEach((tile, index) => {
    const shot = shots[index];
    const x = tile.rect.left + layout.offsetX;
    const y = tile.rect.top + layout.offsetY;
    g.save();
    g.beginPath();
    g.rect(x, y, tile.rect.width, tile.rect.height);
    g.clip();
    if (shot) g.drawImage(shot, x, y, tile.rect.width, tile.rect.height);
    // From here on draw in client coordinates of the page.
    g.translate(layout.offsetX, layout.offsetY);
    paintOverlayCanvases(g, tile);
    paintDomOverlays(g, tile);
    g.restore();
  });

  paintFooterLogo(g, layout.height - SNAPSHOT_LAYOUT.footer, colors, fontFamily);
  return canvas;
}

function safeScreenshot(chart: IChartApi): HTMLCanvasElement | null {
  try {
    return chart.takeScreenshot();
  } catch {
    return null;
  }
}

function canvasToPng(canvas: HTMLCanvasElement | null): Promise<Blob | null> {
  if (!canvas) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), "image/png");
    } catch {
      resolve(null);
    }
  });
}

function hiddenByStyle(style: CSSStyleDeclaration): boolean {
  return style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0;
}

/**
 * Drawings, positions and alerts are canvases stacked over the chart inside
 * PriceChart's root. Paint them in z-order at their on-screen rects (the tile
 * clip crops full-pane layers that reach past the chart).
 */
function paintOverlayCanvases(g: CanvasRenderingContext2D, tile: ChartTile) {
  const scope = tile.element.closest("[data-chart-canvas-scope]") ?? tile.element.parentElement;
  if (!scope) return;
  Array.from(scope.querySelectorAll("canvas"))
    .filter((canvas) => !tile.element.contains(canvas) && canvas.width > 0 && canvas.height > 0)
    .filter((canvas) => !canvas.closest("[data-chart-snapshot-skip]"))
    .map((canvas) => ({ canvas, style: getComputedStyle(canvas) }))
    .filter(({ style }) => !hiddenByStyle(style))
    .map((entry) => ({ ...entry, z: Number(entry.style.zIndex) || 0 }))
    .sort((a, b) => a.z - b.z)
    .forEach(({ canvas }) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      g.drawImage(canvas, rect.left, rect.top, rect.width, rect.height);
    });
}

/** Opted-in DOM overlays of this chart cell, outermost only. */
function snapshotRoots(tile: ChartTile): HTMLElement[] {
  const scope =
    tile.element.closest("[data-chart-slot]") ??
    tile.element.closest(".chart-workspace") ??
    tile.element.closest("[data-chart-canvas-scope]");
  if (!scope) return [];
  const previewChart = Boolean(tile.element.closest("[data-chart-preview]"));
  return Array.from(scope.querySelectorAll<HTMLElement>(`[${CHART_SNAPSHOT_ATTRIBUTE}]`)).filter(
    (root) =>
      !root.parentElement?.closest(`[${CHART_SNAPSHOT_ATTRIBUTE}]`) &&
      // A preview chart owns only its own overlays; the active chart owns
      // everything else in the cell.
      Boolean(root.closest("[data-chart-preview]")) === previewChart &&
      intersects(root.getBoundingClientRect(), tile.rect),
  );
}

function intersects(a: DOMRect, b: DOMRect): boolean {
  return a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
}

function paintDomOverlays(g: CanvasRenderingContext2D, tile: ChartTile) {
  for (const root of snapshotRoots(tile)) paintElement(g, root);
}

function transparent(color: string): boolean {
  const value = color.trim().toLowerCase();
  return (
    value === "" ||
    value === "transparent" ||
    /,\s*0(\.0+)?\s*\)$/.test(value) ||
    /\/\s*0(\.0+)?\s*\)$/.test(value)
  );
}

function px(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function boxPath(g: CanvasRenderingContext2D, rect: DOMRect, radius: number, inset = 0) {
  const x = rect.left + inset;
  const y = rect.top + inset;
  const width = rect.width - inset * 2;
  const height = rect.height - inset * 2;
  g.beginPath();
  if (radius > 0) g.roundRect(x, y, width, height, Math.min(radius, width / 2, height / 2));
  else g.rect(x, y, width, height);
}

function paintElement(g: CanvasRenderingContext2D, element: Element) {
  if (element.matches(SKIP_SELECTOR)) return;
  const style = getComputedStyle(element);
  if (hiddenByStyle(style)) return;
  const rect = element.getBoundingClientRect();
  g.save();
  g.globalAlpha *= Number(style.opacity) || 1;
  const radius = px(style.borderTopLeftRadius);
  // A hover highlight is pointer state, not chart content.
  if (!transparent(style.backgroundColor) && !element.matches(":hover")) {
    g.fillStyle = style.backgroundColor;
    boxPath(g, rect, radius);
    g.fill();
  }
  const border = px(style.borderTopWidth);
  if (border > 0 && style.borderTopStyle !== "none" && !transparent(style.borderTopColor)) {
    g.strokeStyle = style.borderTopColor;
    g.lineWidth = border;
    boxPath(g, rect, radius, border / 2);
    g.stroke();
  }
  if (style.overflowX !== "visible" || style.overflowY !== "visible") {
    boxPath(g, rect, radius);
    g.clip();
  }
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) paintText(g, child as Text, style);
    else if (child.nodeType === Node.ELEMENT_NODE) paintElement(g, child as Element);
  }
  g.restore();
}

function transformText(text: string, transform: string): string {
  if (transform === "uppercase") return text.toUpperCase();
  if (transform === "lowercase") return text.toLowerCase();
  return text;
}

type TextLine = { text: string; left: number; top: number; width: number; height: number };

/** Split a text node into its rendered lines (wrapping or `pre` newlines). */
function textLines(node: Text, preserveSpaces: boolean): TextLine[] {
  const range = document.createRange();
  range.selectNodeContents(node);
  const rects = Array.from(range.getClientRects()).filter((rect) => rect.width > 0 && rect.height > 0);
  const collapse = (text: string) => (preserveSpaces ? text : text.replace(/\s+/g, " ").trim());
  if (rects.length === 0) return [];
  if (rects.length === 1) {
    const text = collapse(node.data);
    if (!text) return [];
    // Measure from the first to the last visible character: a leading space
    // (" H " between JSX values) is laid out but must not shift the text.
    if (!preserveSpaces) {
      const start = node.data.search(/\S/);
      const end = node.data.length - (node.data.match(/\s*$/)?.[0].length ?? 0);
      range.setStart(node, start);
      range.setEnd(node, end);
    }
    const rect = range.getBoundingClientRect();
    return [{ text, left: rect.left, top: rect.top, width: rect.width, height: rect.height }];
  }
  const lines: Array<TextLine & { key: number }> = [];
  for (let index = 0; index < node.data.length; index += 1) {
    const char = node.data[index];
    if (char === "\n") continue;
    range.setStart(node, index);
    range.setEnd(node, index + 1);
    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    const key = Math.round(rect.top);
    let line = lines.find((candidate) => Math.abs(candidate.key - key) <= 1);
    if (!line) {
      line = { key, text: "", left: Number.POSITIVE_INFINITY, top: rect.top, width: 0, height: rect.height };
      lines.push(line);
    }
    line.text += char;
    // Only visible characters place the line (see the single-rect case).
    if (preserveSpaces || /\S/.test(char)) {
      const right = Number.isFinite(line.left) ? line.left + line.width : rect.right;
      line.left = Math.min(line.left, rect.left);
      line.width = Math.max(right, rect.right) - line.left;
    }
  }
  return lines
    .map(({ key: _key, ...line }) => ({ ...line, text: collapse(line.text) }))
    .filter((line) => line.text.length > 0);
}

function paintText(g: CanvasRenderingContext2D, node: Text, style: CSSStyleDeclaration) {
  if (!node.data.trim()) return;
  const lines = textLines(node, /^pre/.test(style.whiteSpace) || style.whiteSpace === "break-spaces");
  if (lines.length === 0) return;
  g.save();
  g.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  g.fillStyle = style.color;
  g.textBaseline = "alphabetic";
  g.textAlign = "left";
  if ("letterSpacing" in g) {
    (g as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing =
      style.letterSpacing === "normal" ? "0px" : style.letterSpacing;
  }
  // `truncate` cuts the text at the box edge with an ellipsis. Ask the DOM
  // whether it overflows: canvas and DOM widths differ by a fraction of a
  // pixel (synthetic bold), which must not add an ellipsis on its own.
  const parent = node.parentElement;
  const clipRight =
    style.textOverflow === "ellipsis" && parent && parent.scrollWidth > parent.clientWidth
      ? parent.getBoundingClientRect().right - px(style.paddingRight) - px(style.borderRightWidth)
      : null;
  for (const line of lines) {
    let text = transformText(line.text, style.textTransform);
    if (clipRight != null) {
      const room = clipRight - line.left;
      while (text.length > 1 && g.measureText(`${text}…`).width > room) text = text.slice(0, -1);
      text = `${text.trimEnd()}…`;
    }
    const metrics = g.measureText(text);
    const ascent = metrics.fontBoundingBoxAscent;
    const descent = metrics.fontBoundingBoxDescent;
    const baseline = line.top + (line.height - (ascent + descent)) / 2 + ascent;
    g.fillText(text, line.left, baseline);
  }
  g.restore();
}

/** MarketLens mark (app icon geometry) + wordmark, in the theme text colour. */
const LOGO_MARK = "M2 32C10 18 20 11 32 11s22 7 30 21c-8 14-18 21-30 21S10 46 2 32zM30.5 18h3v6H37v16h-3.5v6h-3v-6H27V24h3.5z";

function paintFooterLogo(
  g: CanvasRenderingContext2D,
  footerTop: number,
  colors: { background: string; text: string },
  fontFamily: string,
) {
  const { logoLeft, logoTop, logoSize } = SNAPSHOT_LAYOUT;
  const top = footerTop + logoTop;
  g.save();
  g.translate(logoLeft, top);
  g.scale(logoSize / 64, logoSize / 64);
  g.fillStyle = colors.text;
  g.beginPath();
  g.roundRect(0, 0, 64, 64, 14);
  g.fill();
  g.fillStyle = colors.background;
  g.translate(6, 6);
  g.scale(0.8125, 0.8125);
  g.fill(new Path2D(LOGO_MARK), "evenodd");
  g.restore();

  g.save();
  g.fillStyle = colors.text;
  g.font = `700 20px ${fontFamily}`;
  g.textBaseline = "middle";
  g.fillText(SNAPSHOT_SITE_NAME, logoLeft + logoSize + 7, top + logoSize / 2 + 1);
  g.restore();
}
