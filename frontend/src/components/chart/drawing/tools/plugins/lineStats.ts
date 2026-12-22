/**
 * TradingView's stats of a line: a grey card beside its left end, middle or right end with up to
 * three rows (measured on the charting library and tradingview.com, 2026-12-22):
 *   price  "−11.83 (−3.40%), −1,183"   difference, percent of the first price, pips
 *   bars   "-33 bars (-6d 22h), distance: 227 px"
 *   angle  "-46.1º"
 * A value without the one before it loses its brackets: "2.03%", "6d 2h".
 */
import type { Drawing, LineStat, LineStatsPosition } from "@/types";
import type { Projector } from "../../drawingRenderer";
import type { Segment } from "./lineGeometry";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";
import {
  formatBars,
  formatPercent,
  formatPips,
  formatPriceDelta,
  formatSignedDuration,
} from "./measureLabels";
import { levelAt, reportPlacedText } from "./attachedText";
import { axisPriceFormat } from "./axisLabels";
import { angleDeg, canvasFont, formatAngle, isLightTheme } from "./shared";

const LEGACY_COMBINED_STATS: readonly LineStat[] = [
  "priceRange",
  "percentChange",
];

export function resolveEnabledLineStats(drawing: Drawing): LineStat[] {
  if (Array.isArray(drawing.lineStats)) return [...new Set(drawing.lineStats)];
  if (drawing.showStats) return [...LEGACY_COMBINED_STATS];
  // Tool default (Info line enables every statistic; the others none).
  return [...(resolveDrawingProperty(drawing, "lineStats") ?? [])];
}

type LineStatRowKind = "price" | "bars" | "angle";

export interface LineStatRow {
  kind: LineStatRowKind;
  text: string;
}

/** "main (detail), rest" of the parts that are shown. */
function statRow(kind: LineStatRowKind, main: string | false, detail: string | false, rest: string | false): LineStatRow[] {
  const lead = main && detail ? `${main} (${detail})` : main || detail;
  const text = [lead, rest].filter(Boolean).join(", ");
  return text ? [{ kind, text }] : [];
}

export function lineStatRows(drawing: Drawing, { a, b }: Segment, proj: Projector): LineStatRow[] {
  const [first, second] = drawing.points;
  if (!first || !second) return [];
  const enabled = new Set(resolveEnabledLineStats(drawing));
  const delta = second.price - first.price;
  const seconds = second.time - first.time;
  return [
    ...statRow(
      "price",
      enabled.has("priceRange") && formatPriceDelta(delta, proj, first.price),
      enabled.has("percentChange") && formatPercent(first.price === 0 ? 0 : (delta / Math.abs(first.price)) * 100),
      enabled.has("pips") && formatPips(delta, proj, first.price),
    ),
    ...statRow(
      "bars",
      enabled.has("barsRange") && formatBars(proj, first.time, second.time),
      enabled.has("dateTimeRange") && seconds !== 0 && formatSignedDuration(seconds),
      enabled.has("distance") && `distance: ${axisPriceFormat(0).format(Math.hypot(b.x - a.x, b.y - a.y))} px`,
    ),
    ...statRow("angle", enabled.has("angle") && formatAngle(angleDeg(a.x, a.y, b.x, b.y)), false, false),
  ];
}

const SHARE = { left: 0, center: 0.5, right: 1, auto: 0.5 } as const satisfies Record<LineStatsPosition, number>;
/** From the point on the line to the card's corner, both ways. */
const ANCHOR_GAP = 12;
const ROW_HEIGHT = 26;
const PADDING_Y = 8;
/** Of the row's icon, from the card's side and from the row's middle. */
const ICON_X = 12;
const ICON_HALF = 9;
const TEXT_X = 42;
/** The card is this much wider than its longest text. */
const WIDTH_BESIDE_TEXT = 55;
const RADIUS = 4;

/** Top left corner of the card. */
export function lineStatsAnchor({ a, b }: Segment, position: LineStatsPosition): { x: number; y: number } {
  const share = SHARE[position];
  return {
    x: a.x + (b.x - a.x) * share + ANCHOR_GAP,
    y: Math.floor(a.y + (b.y - a.y) * share + ANCHOR_GAP),
  };
}

/** Card, text and icon colours by theme. */
const COLORS = {
  dark: { card: "rgba(70, 70, 70, 0.9)", text: "#ffffff", icon: "#f9f9f9" },
  light: { card: "rgba(242, 242, 242, 0.9)", text: "#0f0f0f", icon: "#222222" },
} as const;

type Polyline = readonly (readonly [number, number])[];

/** Lines of the row icons on their 18px square. */
const ICONS: Record<LineStatRowKind, readonly Polyline[]> = {
  price: [
    [[3, 2.5], [14, 2.5]],
    [[3, 15.5], [14, 15.5]],
    [[8.5, 4.5], [8.5, 13.5]],
    [[6, 7], [8.5, 4.5], [11, 7]],
    [[6, 11], [8.5, 13.5], [11, 11]],
  ],
  bars: [
    [[1.5, 5.5], [3.5, 5.5], [3.5, 13.5], [1.5, 13.5], [1.5, 5]],
    [[2.5, 3], [2.5, 5]],
    [[2.5, 14], [2.5, 16]],
    [[14.5, 5.5], [16.5, 5.5], [16.5, 13.5], [14.5, 13.5], [14.5, 5]],
    [[15.5, 3], [15.5, 5]],
    [[15.5, 14], [15.5, 16]],
    [[5.5, 9.5], [12.5, 9.5]],
    [[8, 7], [5.5, 9.5], [8, 12]],
    [[10, 7], [12.5, 9.5], [10, 12]],
  ],
  angle: [[[8.5, 2.5], [3.5, 14.5], [15, 14.5]]],
};

function drawStatIcon(g: CanvasRenderingContext2D, kind: LineStatRowKind, x: number, y: number) {
  g.beginPath();
  for (const polyline of ICONS[kind]) {
    polyline.forEach(([dx, dy], index) => (index ? g.lineTo(x + dx, y + dy) : g.moveTo(x + dx, y + dy)));
  }
  if (kind === "angle") {
    g.moveTo(x + 10.5, y + 14.5);
    g.arc(x + 3.5, y + 14.5, 7, 0, Math.atan2(-12, 5), true);
  }
  g.stroke();
}

/** Paint the stats card; it runs out of the pane rather than leave its line. */
export function renderLineStatsPanel(
  g: CanvasRenderingContext2D,
  drawing: Drawing,
  anchors: Segment,
  proj: Projector,
): void {
  const rows = lineStatRows(drawing, anchors, proj);
  if (rows.length === 0) return;
  const { x, y } = lineStatsAnchor(anchors, resolveDrawingProperty(drawing, "lineStatsPosition") ?? "right");
  const colors = COLORS[isLightTheme() ? "light" : "dark"];
  g.save();
  g.setLineDash([]);
  g.globalAlpha = 1;
  g.font = canvasFont(12);
  const textWidth = Math.max(...rows.map((row) => g.measureText(row.text).width));
  g.fillStyle = colors.card;
  g.beginPath();
  const width = Math.round(textWidth) + WIDTH_BESIDE_TEXT;
  const height = rows.length * ROW_HEIGHT + 2 * PADDING_Y;
  g.roundRect(x, y, width, height, RADIUS);
  g.fill();
  reportPlacedText({ placement: levelAt(x, y, 0, 0), block: { left: x, top: y, width, height }, label: true });

  g.strokeStyle = colors.icon;
  g.fillStyle = colors.text;
  g.lineWidth = 1;
  g.lineCap = "butt";
  g.textAlign = "left";
  g.textBaseline = "middle";
  rows.forEach((row, index) => {
    const middle = y + PADDING_Y + ROW_HEIGHT * (index + 0.5);
    drawStatIcon(g, row.kind, x + ICON_X, middle - ICON_HALF);
    g.fillText(row.text, x + TEXT_X, middle);
  });
  g.restore();
}
