import type { Drawing, LineStat, LineStatsPosition } from "@/types";
import type { Projector } from "../../drawingRenderer";
import type { Segment } from "./lineGeometry";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";
import { formatAxisPrice, paneBottom, paneRight } from "./axisLabels";
import { angleDeg, canvasFont } from "./shared";

const LEGACY_COMBINED_STATS: readonly LineStat[] = [
  "priceRange",
  "percentChange",
];

export interface LineStatItem {
  id: LineStat;
  text: string;
}

export function resolveEnabledLineStats(drawing: Drawing): LineStat[] {
  if (Array.isArray(drawing.lineStats)) return [...new Set(drawing.lineStats)];
  if (drawing.showStats) return [...LEGACY_COMBINED_STATS];
  // Tool default (Info line enables every statistic; the others none).
  return [...(resolveDrawingProperty(drawing, "lineStats") ?? [])];
}

function signed(value: number, digits = 2): string {
  return `${value > 0 ? "+" : ""}${value.toLocaleString(undefined, {
    maximumFractionDigits: digits,
  })}`;
}

function duration(seconds: number): string {
  const total = Math.max(0, Math.round(Math.abs(seconds)));
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3_600);
  const minutes = Math.floor((total % 3_600) / 60);
  const secs = total % 60;
  const parts: string[] = [];
  if (days) parts.push(`${days}d`);
  if (hours) parts.push(`${hours}h`);
  if (minutes) parts.push(`${minutes}m`);
  if (secs || parts.length === 0) parts.push(`${secs}s`);
  return parts.join(" ");
}

export function inferredPipSize(proj: Projector, price: number): number {
  const tick = proj.market?.tickSize;
  if (tick && Number.isFinite(tick) && tick > 0) {
    // Fractional-pip FX quotes add exactly one digit to the conventional
    // 4-decimal (non-JPY) or 2-decimal (JPY) pip. Do not multiply ordinary
    // 4/2-decimal ticks: doing so made a 4-digit EURUSD quote report 1/10 of
    // the actual move.
    const normalized = tick.toFixed(12).replace(/0+$/, "");
    const decimalPoint = normalized.indexOf(".");
    const decimals = decimalPoint < 0
      ? 0
      : normalized.length - decimalPoint - 1;
    return decimals === 5 || decimals === 3 ? tick * 10 : tick;
  }
  return Math.abs(price) < 10 ? 0.0001 : 0.01;
}

export function nearestBarIndex(
  candles: readonly { time: number }[],
  time: number,
): number | null {
  if (candles.length === 0) return null;
  let low = 0;
  let high = candles.length - 1;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (candles[mid].time < time) low = mid + 1;
    else high = mid;
  }
  if (low === 0) return 0;
  const before = candles[low - 1];
  const after = candles[low];
  return Math.abs(before.time - time) <= Math.abs(after.time - time)
    ? low - 1
    : low;
}

/**
 * TradingView's Bars range follows logical series bars, not elapsed wall-clock
 * periods. That distinction matters across weekends/session gaps (a Friday to
 * Monday span is one bar on a daily chart, not three 24-hour periods).
 */
export function logicalBarsBetween(
  proj: Projector,
  firstTime: number,
  secondTime: number,
): number {
  const candles = proj.market?.candles ?? [];
  if (
    candles.length > 1 &&
    firstTime >= candles[0].time &&
    firstTime <= candles[candles.length - 1].time &&
    secondTime >= candles[0].time &&
    secondTime <= candles[candles.length - 1].time
  ) {
    const firstIndex = nearestBarIndex(candles, firstTime);
    const secondIndex = nearestBarIndex(candles, secondTime);
    if (firstIndex !== null && secondIndex !== null) {
      return Math.abs(secondIndex - firstIndex);
    }
  }
  const barSeconds = Math.max(1, proj.barIntervalSeconds ?? 60);
  return Math.round(Math.abs(secondTime - firstTime) / barSeconds);
}

export function lineStatItems(
  drawing: Drawing,
  anchors: Segment,
  proj: Projector,
): LineStatItem[] {
  const [first, second] = drawing.points;
  if (!first || !second) return [];
  const delta = second.price - first.price;
  const percent = first.price === 0 ? 0 : (delta / first.price) * 100;
  const elapsed = second.time - first.time;
  const bars = logicalBarsBetween(proj, first.time, second.time);
  const distance = Math.hypot(
    anchors.b.x - anchors.a.x,
    anchors.b.y - anchors.a.y,
  );
  const values: Record<LineStat, string> = {
    priceRange: signed(delta, 8),
    percentChange: `${signed(percent, 2)}%`,
    pips: `${signed(delta / inferredPipSize(proj, first.price), 1)} pips`,
    barsRange: `${bars} bars`,
    dateTimeRange: duration(elapsed),
    distance: `${distance.toFixed(1)} px`,
    angle: `${angleDeg(
      anchors.a.x,
      anchors.a.y,
      anchors.b.x,
      anchors.b.y,
    ).toFixed(2)}°`,
  };
  return resolveEnabledLineStats(drawing).map((id) => ({ id, text: values[id] }));
}

export function lineStatsAnchor(
  anchors: Segment,
  position: LineStatsPosition | undefined,
  viewportWidth: number,
): { x: number; y: number } {
  let ratio = position === "left" ? 0 : position === "center" ? 0.5 : 1;
  if (position === "auto") {
    ratio = anchors.b.x + 140 < viewportWidth ? 1 : anchors.a.x > 140 ? 0 : 0.5;
  }
  return {
    x: anchors.a.x + (anchors.b.x - anchors.a.x) * ratio + 6,
    y: anchors.a.y + (anchors.b.y - anchors.a.y) * ratio + 5,
  };
}

// ---------------------------------------------------------------------------
// TradingView stats panel (shared by every two-point line tool)
// ---------------------------------------------------------------------------

export type LineStatRowKind = "price" | "bars" | "angle";

export interface LineStatRow {
  kind: LineStatRowKind;
  text: string;
}

/** Measured on tradingview.com: neutral grey card, white text. */
export const STATS_PANEL_BACKGROUND = "rgba(72, 72, 72, 0.9)";
const PANEL_ROW_HEIGHT = 26;
const PANEL_PADDING_Y = 8;
const PANEL_ICON_X = 12;
const PANEL_TEXT_X = 42;
const PANEL_RIGHT_PADDING = 14;
const PANEL_ANCHOR_GAP = 10;
const PANEL_EDGE_PADDING = 6;

function compactDuration(seconds: number): string {
  const totalMinutes = Math.max(0, Math.round(Math.abs(seconds) / 60));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  const parts: string[] = [];
  if (days) parts.push(`${days}d`);
  if (hours) parts.push(`${hours}h`);
  if (minutes || parts.length === 0) parts.push(`${minutes}m`);
  return parts.join(" ");
}

/**
 * Group the enabled statistics into TradingView's three panel rows:
 * `0.00010 (0.01%), 1.0` / `5 bars (25m), distance: 196 px` / `30.6°`.
 */
export function lineStatRows(
  drawing: Drawing,
  anchors: Segment,
  proj: Projector,
): LineStatRow[] {
  const [first, second] = drawing.points;
  if (!first || !second) return [];
  const enabled = new Set(resolveEnabledLineStats(drawing));
  if (enabled.size === 0) return [];
  const delta = second.price - first.price;
  const rows: LineStatRow[] = [];
  const join = (lead: string[], tail: string[]) =>
    [lead.join(" "), ...tail].filter(Boolean).join(", ");

  const priceLead: string[] = [];
  if (enabled.has("priceRange")) priceLead.push(formatAxisPrice(delta, proj));
  if (enabled.has("percentChange")) {
    const percent = first.price === 0 ? 0 : (delta / first.price) * 100;
    priceLead.push(`(${percent.toFixed(2)}%)`);
  }
  const priceTail = enabled.has("pips")
    ? [(delta / inferredPipSize(proj, first.price)).toFixed(1)]
    : [];
  if (priceLead.length || priceTail.length) {
    rows.push({ kind: "price", text: join(priceLead, priceTail) });
  }

  const barsLead: string[] = [];
  if (enabled.has("barsRange")) {
    barsLead.push(`${logicalBarsBetween(proj, first.time, second.time)} bars`);
  }
  if (enabled.has("dateTimeRange")) {
    barsLead.push(`(${compactDuration(second.time - first.time)})`);
  }
  const barsTail = enabled.has("distance")
    ? [`distance: ${Math.round(Math.hypot(anchors.b.x - anchors.a.x, anchors.b.y - anchors.a.y))} px`]
    : [];
  if (barsLead.length || barsTail.length) {
    rows.push({ kind: "bars", text: join(barsLead, barsTail) });
  }

  if (enabled.has("angle")) {
    const angle = angleDeg(anchors.a.x, anchors.a.y, anchors.b.x, anchors.b.y);
    rows.push({ kind: "angle", text: `${angle.toFixed(1)}°` });
  }
  return rows;
}

function drawStatIcon(
  g: CanvasRenderingContext2D,
  kind: LineStatRowKind,
  x: number,
  centerY: number,
) {
  g.beginPath();
  if (kind === "price") {
    // vertical double arrow between two ticks
    g.moveTo(x + 2, centerY - 7); g.lineTo(x + 14, centerY - 7);
    g.moveTo(x + 2, centerY + 7); g.lineTo(x + 14, centerY + 7);
    g.moveTo(x + 8, centerY - 4); g.lineTo(x + 8, centerY + 4);
    g.moveTo(x + 5.5, centerY - 1.5); g.lineTo(x + 8, centerY - 4); g.lineTo(x + 10.5, centerY - 1.5);
    g.moveTo(x + 5.5, centerY + 1.5); g.lineTo(x + 8, centerY + 4); g.lineTo(x + 10.5, centerY + 1.5);
  } else if (kind === "bars") {
    // horizontal double arrow between two ticks
    g.moveTo(x + 1, centerY - 6); g.lineTo(x + 1, centerY + 6);
    g.moveTo(x + 15, centerY - 6); g.lineTo(x + 15, centerY + 6);
    g.moveTo(x + 4, centerY); g.lineTo(x + 12, centerY);
    g.moveTo(x + 6.5, centerY - 2.5); g.lineTo(x + 4, centerY); g.lineTo(x + 6.5, centerY + 2.5);
    g.moveTo(x + 9.5, centerY - 2.5); g.lineTo(x + 12, centerY); g.lineTo(x + 9.5, centerY + 2.5);
  } else {
    g.moveTo(x + 13, centerY - 6); g.lineTo(x + 2, centerY + 6); g.lineTo(x + 15, centerY + 6);
    g.moveTo(x + 9.5, centerY + 6);
    g.arc(x + 2, centerY + 6, 7.5, 0, -0.83, true);
  }
  g.stroke();
}

function fitText(g: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (g.measureText(text).width <= maxWidth) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (g.measureText(`${text.slice(0, mid)}...`).width <= maxWidth) low = mid;
    else high = mid - 1;
  }
  return low > 0 ? `${text.slice(0, low)}...` : "";
}

/** Paint the stats panel beside the requested anchor, clamped to the pane. */
export function renderLineStatsPanel(
  g: CanvasRenderingContext2D,
  drawing: Drawing,
  anchors: Segment,
  proj: Projector,
): void {
  const rows = lineStatRows(drawing, anchors, proj);
  if (rows.length === 0) return;
  g.save();
  g.setLineDash([]);
  g.globalAlpha = 1;
  g.font = canvasFont(12, { weight: 500 });
  const textWidth = Math.max(...rows.map((row) => g.measureText(row.text).width));
  const maxWidth = Math.max(PANEL_TEXT_X + PANEL_RIGHT_PADDING, paneRight(proj) - PANEL_EDGE_PADDING * 2);
  const width = Math.min(maxWidth, Math.ceil(PANEL_TEXT_X + textWidth + PANEL_RIGHT_PADDING));
  const textRoom = width - PANEL_TEXT_X - PANEL_RIGHT_PADDING;
  const height = rows.length * PANEL_ROW_HEIGHT + PANEL_PADDING_Y * 2;
  const origin = lineStatsAnchor(
    anchors,
    resolveDrawingProperty(drawing, "lineStatsPosition") ?? "right",
    paneRight(proj),
  );
  const maxX = Math.max(PANEL_EDGE_PADDING, paneRight(proj) - width - PANEL_EDGE_PADDING);
  const maxY = Math.max(PANEL_EDGE_PADDING, paneBottom(proj) - height - PANEL_EDGE_PADDING);
  const x = Math.max(PANEL_EDGE_PADDING, Math.min(origin.x + PANEL_ANCHOR_GAP - 6, maxX));
  const y = Math.max(PANEL_EDGE_PADDING, Math.min(origin.y + PANEL_ANCHOR_GAP - 5, maxY));

  const radius = 4;
  g.beginPath();
  g.moveTo(x + radius, y);
  g.arcTo(x + width, y, x + width, y + height, radius);
  g.arcTo(x + width, y + height, x, y + height, radius);
  g.arcTo(x, y + height, x, y, radius);
  g.arcTo(x, y, x + width, y, radius);
  g.closePath();
  g.fillStyle = STATS_PANEL_BACKGROUND;
  g.fill();

  g.strokeStyle = "#ffffff";
  g.fillStyle = "#ffffff";
  g.lineWidth = 1;
  g.lineCap = "round";
  g.lineJoin = "round";
  g.textAlign = "left";
  g.textBaseline = "middle";
  rows.forEach((row, index) => {
    const centerY = y + PANEL_PADDING_Y + PANEL_ROW_HEIGHT / 2 + index * PANEL_ROW_HEIGHT;
    drawStatIcon(g, row.kind, x + PANEL_ICON_X, centerY);
    g.fillText(fitText(g, row.text, textRoom), x + PANEL_TEXT_X, centerY);
  });
  g.restore();
}
