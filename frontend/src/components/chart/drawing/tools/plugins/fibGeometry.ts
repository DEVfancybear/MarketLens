/**
 * Shared Fibonacci level model and canvas helpers. Every Fib adapter reads its
 * levels, colours, strokes and label switches through these helpers, so the
 * tool defaults live only in the drawing manifest (measured on tradingview.com,
 * 2026-12-03) and old payloads without a field fall back to them.
 */
import type {
  Drawing,
  FibLevelConfig,
  LineStyle,
} from "../../../../../types";
import { DEFAULT_FIB_LEVELS } from "../../../../../types/fibLevels";
import {
  getDrawingToolManifestEntry,
  resolveDrawingProperty,
} from "../../../../../types/drawingToolManifest";
import type { HitTestProjector } from "../../hittest/HitTestEngine";
import type { Projector } from "../../drawingRenderer";
import { barsBetween, drawingMarket } from "../../data/drawingBars";
import { drawLabel, levelAt, type Share } from "./attachedText";
import { axisPriceFormat, formatAxisPrice } from "./axisLabels";
import { extendInPane, raySegment, type PaneEdges, type Segment, type XY } from "./lineGeometry";
import { applyStyle, canvasFont, fillQuad, strokeRunning, strokeSegment } from "./shared";

export type FibFamily = "retracement" | "extension";
export type FibLevelsKey = "fibLevels" | "fibTimeLevels";

export interface ProjectedFibLevel {
  level: FibLevelConfig;
  price: number;
  y: number;
  color: string;
}

function toolDefaultLevels(
  drawing: Drawing,
  key: FibLevelsKey,
): readonly FibLevelConfig[] {
  const defaults = getDrawingToolManifestEntry(drawing.tool)
    .defaultProperties as Readonly<Record<string, unknown>>;
  const levels = defaults[key];
  return Array.isArray(levels) ? (levels as readonly FibLevelConfig[]) : DEFAULT_FIB_LEVELS;
}

/**
 * Before 2026-12-03 the dialog saved the 24 retracement rows for every Fib
 * tool (time zone, circles, ...). Those rows are not the tool's levels, so a
 * tool with its own presets reads that legacy shape as "no custom levels".
 */
function isLegacyRetracementRows(levels: readonly FibLevelConfig[]): boolean {
  return (
    levels.length === DEFAULT_FIB_LEVELS.length &&
    levels.every((level, index) => level?.value === DEFAULT_FIB_LEVELS[index].value)
  );
}

/** The drawing's level rows merged by index over the tool's factory rows. */
export function resolvedFibLevels(
  drawing: Drawing,
  key: FibLevelsKey = "fibLevels",
): FibLevelConfig[] {
  const defaults = toolDefaultLevels(drawing, key);
  const own = drawing[key];
  if (!own?.length || (defaults !== DEFAULT_FIB_LEVELS && isLegacyRetracementRows(own))) {
    return defaults.map((level) => ({ ...level }));
  }
  const rows = own.map((custom, index) => {
    const base = defaults[index];
    return {
      ...base,
      ...custom,
      value: Number.isFinite(custom?.value) ? custom.value : base?.value ?? 0,
      color: custom?.color || base?.color || drawing.color,
      enabled: custom?.enabled ?? base?.enabled ?? true,
    };
  });
  for (let index = own.length; index < defaults.length; index++) {
    rows.push({ ...defaults[index] });
  }
  return rows;
}

// Painting, bounds and hit testing share the immutable drawing snapshot.
// Cache just the resolved rows, never coordinates (the viewport moves).
const enabledRows = new WeakMap<Drawing, readonly EnabledFibLevel[]>();

/** A level that is shown, with its row in the settings. */
export type EnabledFibLevel = FibLevelConfig & { readonly row: number };

export function enabledFibLevels(
  drawing: Drawing,
  key: FibLevelsKey = "fibLevels",
): readonly EnabledFibLevel[] {
  const cached = key === "fibLevels" && enabledRows.get(drawing);
  if (cached) return cached;
  const levels = resolvedFibLevels(drawing, key)
    .map((level, row) => ({ ...level, row }))
    .filter((level) => level.enabled && Number.isFinite(level.value));
  if (key === "fibLevels") enabledRows.set(drawing, levels);
  return levels;
}

/**
 * Colour of one level. Drawings saved before 2026-12-14 may carry the old
 * "Use one color" flag (one swatch over every level); TradingView has no such
 * flag, its "Use one color" writes the colour into every level instead
 * (`fibAllLinesColorPatch`), so the flag is only read for those drawings.
 */
export function fibLevelColor(drawing: Drawing, level: FibLevelConfig): string {
  return drawing.fibUseOneColor
    ? drawing.fibLevelLineColor || drawing.color
    : level.color || drawing.color;
}

/** Level rows with the colour they are painted in (legacy one-colour flag applied). */
export function effectiveFibLevels(drawing: Drawing, key: FibLevelsKey = "fibLevels"): FibLevelConfig[] {
  return resolvedFibLevels(drawing, key).map((level) => ({ ...level, color: fibLevelColor(drawing, level) }));
}

type FibGuideLine = "trend" | "grid" | "median" | "spiral";

/**
 * The non-level lines TradingView recolours with "Use one color" and the
 * toolbar colour / width buttons (measured 2026-12-14 with getProperties after
 * each action): the Style tab's trend line, the fan grid, the pitchfan median
 * and the spiral line. The time zone's hidden A-B guide is left alone.
 */
function fibGuideLines(drawing: Drawing): FibGuideLine[] {
  const rows = getDrawingToolManifestEntry(drawing.tool).fibSettings?.rows ?? [];
  const lines: FibGuideLine[] = [];
  if (rows.includes("trend-line")) lines.push("trend");
  if (rows.includes("grid")) lines.push("grid");
  if (rows.includes("median")) lines.push("median");
  if (rows.includes("spiral-line")) lines.push("spiral");
  return lines;
}

function fibLevelKeys(drawing: Drawing): FibLevelsKey[] {
  const rows = getDrawingToolManifestEntry(drawing.tool).fibSettings?.rows ?? [];
  const keys: FibLevelsKey[] = [];
  if (rows.includes("levels")) keys.push("fibLevels");
  if (rows.includes("time-levels")) keys.push("fibTimeLevels");
  return keys;
}

function guideColor(drawing: Drawing, line: FibGuideLine): string | undefined {
  if (line === "trend") return resolveDrawingProperty(drawing, "fibTrendLineColor") ?? "#808080";
  if (line === "grid") return resolveDrawingProperty(drawing, "fibGridColor");
  return drawing.color;
}

function sameColor(a: string | undefined, b: string | undefined): boolean {
  return (a ?? "").replace(/\s+/g, "").toLowerCase() === (b ?? "").replace(/\s+/g, "").toLowerCase();
}

/**
 * The colour shown on the "Use one color" swatch and the toolbar colour
 * button: the shared colour of every level (enabled or not) and guide line,
 * or undefined when they differ (TradingView shows a mixed swatch).
 */
export function fibAllLinesColor(drawing: Drawing): string | undefined {
  const colors = [
    ...fibLevelKeys(drawing).flatMap((key) => effectiveFibLevels(drawing, key).map((level) => level.color)),
    ...fibGuideLines(drawing).map((line) => guideColor(drawing, line)),
  ];
  if (colors.length === 0) return undefined;
  return colors.every((color) => sameColor(color, colors[0])) ? colors[0] : undefined;
}

/** TradingView "Use one color" / toolbar colour: every level row and guide line. */
export function fibAllLinesColorPatch(drawing: Drawing, color: string): Partial<Drawing> {
  const patch: Partial<Drawing> = { fibUseOneColor: false };
  for (const key of fibLevelKeys(drawing)) {
    patch[key] = resolvedFibLevels(drawing, key).map((level) => ({ ...level, color }));
  }
  for (const line of fibGuideLines(drawing)) {
    if (line === "trend") patch.fibTrendLineColor = color;
    else if (line === "grid") patch.fibGridColor = color;
    else patch.color = color;
  }
  return patch;
}

/** Width shown on the toolbar width button: that of every line it sets, undefined when they differ. */
export function fibAllLinesWidth(drawing: Drawing): number | undefined {
  const keys = fibLevelKeys(drawing);
  const perLevel = getDrawingToolManifestEntry(drawing.tool).fibSettings?.levelStroke === "line";
  const widths = perLevel
    ? keys.flatMap((key) => resolvedFibLevels(drawing, key).map((level) => level.lineWidth ?? 2))
    : keys.length > 0 ? [resolveDrawingProperty(drawing, "fibLevelLineWidth") ?? drawing.lineWidth ?? 2] : [];
  for (const line of fibGuideLines(drawing)) {
    if (line === "trend") widths.push(resolveDrawingProperty(drawing, "fibTrendLineWidth") ?? 1);
    else if (line === "median" || line === "spiral") widths.push(drawing.lineWidth ?? 2);
  }
  return widths.every((width) => width === widths[0]) ? widths[0] : undefined;
}

/**
 * Toolbar width: TradingView sets the levels and the trend line (Fib
 * retracement: levelsStyle.linewidth and trendline.linewidth both 4 after
 * picking 4px); the pitchfan median and the spiral line follow too.
 */
export function fibAllLinesWidthPatch(drawing: Drawing, width: number): Partial<Drawing> {
  const patch: Partial<Drawing> = {};
  if (getDrawingToolManifestEntry(drawing.tool).fibSettings?.levelStroke === "line") {
    for (const key of fibLevelKeys(drawing)) {
      patch[key] = resolvedFibLevels(drawing, key).map((level) => ({ ...level, lineWidth: width }));
    }
  } else if (fibLevelKeys(drawing).length > 0) {
    patch.fibLevelLineWidth = width;
  }
  for (const line of fibGuideLines(drawing)) {
    if (line === "trend") patch.fibTrendLineWidth = width;
    else if (line === "median" || line === "spiral") patch.lineWidth = width;
  }
  return patch;
}

/** Style shown on the toolbar style button (Fib time zone, speed resistance fan). */
export function fibAllLinesStyle(drawing: Drawing): LineStyle {
  if (getDrawingToolManifestEntry(drawing.tool).fibSettings?.levelStroke === "line") {
    return resolvedFibLevels(drawing).find((level) => level.enabled)?.lineStyle ?? "solid";
  }
  return resolveDrawingProperty(drawing, "fibLevelLineStyle") ?? "solid";
}

export function fibAllLinesStylePatch(drawing: Drawing, style: LineStyle): Partial<Drawing> {
  if (getDrawingToolManifestEntry(drawing.tool).fibSettings?.levelStroke === "line") {
    const patch: Partial<Drawing> = {};
    for (const key of fibLevelKeys(drawing)) {
      patch[key] = resolvedFibLevels(drawing, key).map((level) => ({ ...level, lineStyle: style }));
    }
    return patch;
  }
  return { fibLevelLineStyle: style };
}

/**
 * Stroke of one level: tools whose level rows carry "colour + thickness"
 * (time zone, circles, ...) store it per level, the others share the
 * "Levels line" width and style.
 */
export function fibLevelStroke(
  drawing: Drawing,
  level: FibLevelConfig,
): { width: number; style: LineStyle } {
  if (getDrawingToolManifestEntry(drawing.tool).fibSettings?.levelStroke === "line") {
    return { width: level.lineWidth ?? 2, style: level.lineStyle ?? "solid" };
  }
  return {
    width: resolveDrawingProperty(drawing, "fibLevelLineWidth") ?? drawing.lineWidth ?? 2,
    style: resolveDrawingProperty(drawing, "fibLevelLineStyle") ?? "solid",
  };
}

/** The pen of one level; returns its line style, which also decides the line's ends. */
export function setFibLevelStroke(
  g: CanvasRenderingContext2D,
  drawing: Drawing,
  level: FibLevelConfig,
): LineStyle {
  const stroke = fibLevelStroke(drawing, level);
  g.strokeStyle = fibLevelColor(drawing, level);
  g.lineWidth = stroke.width;
  applyStyle(g, stroke.style);
  return stroke.style;
}

/** Background fill alpha, or 0 when "Background" is off. */
export function fibFillAlpha(drawing: Drawing): number {
  if (!resolveDrawingProperty(drawing, "fibBackground")) return 0;
  const opacity = resolveDrawingProperty(drawing, "opacity");
  return Math.max(0, Math.min(1, opacity ?? 0.2));
}

/** The guide line (A-B, B-C or a wedge edge), unless it is hidden. */
export function strokeFibTrendLine(g: CanvasRenderingContext2D, drawing: Drawing, from: XY, to: XY) {
  if (!resolveDrawingProperty(drawing, "fibTrendLine")) return;
  const style = resolveDrawingProperty(drawing, "fibTrendLineStyle") ?? "dashed";
  g.strokeStyle = resolveDrawingProperty(drawing, "fibTrendLineColor") || "#808080";
  g.lineWidth = resolveDrawingProperty(drawing, "fibTrendLineWidth") ?? 1;
  applyStyle(g, style);
  strokeSegment(g, from, to, style);
}

/** A level or fan ray in its own pen; its dashes count from `from`. */
export function strokeFibLevel(
  g: CanvasRenderingContext2D,
  drawing: Drawing,
  level: FibLevelConfig,
  running: Segment,
  from = running.a,
) {
  strokeRunning(g, running, from, setFibLevelStroke(g, drawing, level));
}

export const fibFontSize = (drawing: Drawing) => resolveDrawingProperty(drawing, "fontSize") ?? 12;

export function fibFont(drawing: Drawing): string {
  return canvasFont(fibFontSize(drawing));
}

/** Label of a level at (x, y) in `fibFont`; see `levelAt`. */
export function drawFibLabel(
  g: CanvasRenderingContext2D,
  drawing: Drawing,
  item: { text: string; color: string },
  x: number,
  y: number,
  along: Share,
  across: Share,
) {
  if (!item.text) return;
  g.fillStyle = item.color;
  drawLabel(g, item.text, { size: fibFontSize(drawing) }, levelAt(x, y, along, across));
}

/**
 * Screen x at a share of the way from the first point to the second, counted from `originX`.
 * TradingView's time levels stand on bars; without the chart's bars it is the exact place.
 */
export function timeLevelScale(drawing: Drawing, a: XY, b: XY, toX: HitTestProjector) {
  const step = b.x - a.x;
  const bars = barsBetween(drawingMarket(toX), drawing.points[0].time, drawing.points[1].time);
  return (originX: number, share: number) =>
    originX + (bars ? (step / bars) * Math.round(bars * share) : step * share);
}

/** Rays of a fan from inside out: each band, in its outer ray's colour, then that ray. */
export function paintFanRays(
  g: CanvasRenderingContext2D,
  drawing: Drawing,
  apex: XY,
  rays: readonly { level: FibLevelConfig; color: string; through: XY }[],
  pane: PaneEdges,
  inner?: XY,
) {
  const alpha = fibFillAlpha(drawing);
  let previous = inner;
  for (const { level, color, through } of rays) {
    if (previous && alpha > 0) {
      g.globalAlpha = alpha;
      g.fillStyle = color;
      fillQuad(g, raySegment({ a: apex, b: previous }), raySegment({ a: apex, b: through }), pane);
      g.globalAlpha = 1;
    }
    strokeFibLevel(g, drawing, level, extendInPane({ a: apex, b: through }, "right", pane));
    previous = through;
  }
}

export function fibProjectionOrigin(drawing: Drawing) {
  return drawing.points[2] ?? drawing.points[1];
}

/**
 * Whether the levels count in log(price): the option is on and so is a logarithmic scale, where the
 * middle price is not halfway. MarketLens has no such scale yet, so its dialog keeps the option disabled.
 */
export function usesLogLevels(drawing: Drawing, toY?: HitTestProjector): boolean {
  if (!resolveDrawingProperty(drawing, "fibLogScale")) return false;
  const [a, b] = drawing.points;
  const ya = toY?.(a.price), yb = toY?.(b.price), middle = toY?.((a.price + b.price) / 2);
  return ya != null && yb != null && middle != null && Math.abs(middle - (ya + yb) / 2) > 0.001;
}

/**
 * TradingView price of a level.
 * Retracement: 0 sits on the second point and 1 on the first
 * (price = P2 + (P1 - P2) * level); "Reverse" swaps the two points.
 * Extension: C + (B - A) * level; "Reverse" goes the other way from C.
 * "Fib levels based on log scale" counts in log(price), on a logarithmic scale only.
 */
export function fibLevelPrice(
  drawing: Drawing,
  level: number,
  family: FibFamily,
  toY?: HitTestProjector,
): number {
  const [a, b] = drawing.points;
  const reverse = !!resolveDrawingProperty(drawing, "fibReverse");
  const extension = family === "extension";
  const from = extension ? fibProjectionOrigin(drawing).price : (reverse ? a : b).price;
  const [start, end] = extension !== reverse ? [a.price, b.price] : [b.price, a.price];
  if (usesLogLevels(drawing, toY) && from > 0 && start > 0 && end > 0) return from * (end / start) ** level;
  return from + (end - start) * level;
}

export function projectFibLevels(
  drawing: Drawing,
  toY: HitTestProjector,
  family: FibFamily,
): ProjectedFibLevel[] {
  const levels: ProjectedFibLevel[] = [];
  for (const level of enabledFibLevels(drawing)) {
    const price = fibLevelPrice(drawing, level.value, family, toY);
    const y = toY(price);
    if (y == null || !Number.isFinite(y)) continue;
    levels.push({ level, price, y, color: fibLevelColor(drawing, level) });
  }
  return levels;
}

function priceDecimals(price: number): number {
  const abs = Math.abs(price);
  if (abs >= 1000) return 2;
  if (abs >= 1) return 4;
  return 6;
}

export function formatFibPrice(price: number, proj?: Pick<Projector, "market">): string {
  if (proj?.market) return formatAxisPrice(price, proj);
  return axisPriceFormat(priceDecimals(price)).format(price);
}

export function formatFibLevel(level: number, percent: boolean): string {
  if (percent) return `${(level * 100).toFixed(2)}%`;
  return String(Number(level.toFixed(3)));
}

/** "0.236 (346.94)": level (Levels row) and price (Prices row). */
export function fibLabelText(
  drawing: Drawing,
  level: FibLevelConfig,
  price: number | null,
  proj?: Pick<Projector, "market">,
): string {
  const percent =
    resolveDrawingProperty(drawing, "fibLevelsFormat") === "percent" ||
    !!resolveDrawingProperty(drawing, "fibCoeffsAsPercents");
  const levelLabel = resolveDrawingProperty(drawing, "fibShowLevels") !== false
    ? formatFibLevel(level.value, percent)
    : "";
  const priceLabel = price != null && resolveDrawingProperty(drawing, "fibShowPrices")
    ? formatFibPrice(price, proj)
    : "";
  const parts: string[] = [];
  if (levelLabel && priceLabel) parts.push(`${levelLabel} (${priceLabel})`);
  else if (levelLabel) parts.push(levelLabel);
  else if (priceLabel) parts.push(`(${priceLabel})`);
  // Older dialogs gave the levels of every tool a text. Where the tool has no place for one it stands here.
  const { fibSettings } = getDrawingToolManifestEntry(drawing.tool);
  if (level.text?.trim() && !fibSettings?.rows.includes("text-align")) parts.push(level.text.trim());
  return parts.join("  ");
}

/** Neighbouring levels, sorted by value: the band between them takes the colour of one. */
export function fibBands<T extends { level: FibLevelConfig }>(levels: readonly T[]): Array<[T, T]> {
  const sorted = [...levels].sort((a, b) => a.level.value - b.level.value);
  const bands: Array<[T, T]> = [];
  for (let index = 0; index < sorted.length - 1; index++) {
    bands.push([sorted[index], sorted[index + 1]]);
  }
  return bands;
}
