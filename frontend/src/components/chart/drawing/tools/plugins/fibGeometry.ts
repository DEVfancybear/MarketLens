/**
 * Shared Fibonacci level model and canvas helpers. Every Fib adapter reads its
 * levels, colours, strokes and label switches through these helpers, so the
 * tool defaults live only in the drawing manifest (measured on tradingview.com,
 * 2026-12-03) and old payloads without a field fall back to them.
 */
import type {
  Drawing,
  FibAlignH,
  FibAlignV,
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
import { formatAxisPrice } from "./axisLabels";
import { applyStyle, canvasFont } from "./shared";

export const FIB_EDGE_PAD = 4;
export const FIB_LABEL_PAD = 6;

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
const enabledRows = new WeakMap<Drawing, readonly FibLevelConfig[]>();

export function enabledFibLevels(
  drawing: Drawing,
  key: FibLevelsKey = "fibLevels",
): readonly FibLevelConfig[] {
  const cached = key === "fibLevels" && enabledRows.get(drawing);
  if (cached) return cached;
  const levels = resolvedFibLevels(drawing, key).filter(
    (level) => level.enabled && Number.isFinite(level.value),
  );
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

/** Width shown on the toolbar width button (the levels' stroke). */
export function fibAllLinesWidth(drawing: Drawing): number {
  if (getDrawingToolManifestEntry(drawing.tool).fibSettings?.levelStroke === "line") {
    const levels = resolvedFibLevels(drawing).filter((level) => level.enabled);
    if (levels.length > 0) return levels[0].lineWidth ?? 2;
    return drawing.lineWidth ?? 2;
  }
  return resolveDrawingProperty(drawing, "fibLevelLineWidth") ?? drawing.lineWidth ?? 2;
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

export function setFibLevelStroke(
  g: CanvasRenderingContext2D,
  drawing: Drawing,
  level: FibLevelConfig,
): string {
  const color = fibLevelColor(drawing, level);
  const stroke = fibLevelStroke(drawing, level);
  g.strokeStyle = color;
  g.lineWidth = stroke.width;
  applyStyle(g, stroke.style);
  return color;
}

/** Background fill alpha, or 0 when "Background" is off. */
export function fibFillAlpha(drawing: Drawing): number {
  if (!resolveDrawingProperty(drawing, "fibBackground")) return 0;
  const opacity = resolveDrawingProperty(drawing, "opacity");
  return Math.max(0, Math.min(1, opacity ?? 0.2));
}

/** The guide line (A-B, A-B-C or the wedge edges), or null when hidden. */
export function setFibTrendStroke(
  g: CanvasRenderingContext2D,
  drawing: Drawing,
): boolean {
  if (!resolveDrawingProperty(drawing, "fibTrendLine")) return false;
  g.strokeStyle = resolveDrawingProperty(drawing, "fibTrendLineColor") || "#808080";
  g.lineWidth = resolveDrawingProperty(drawing, "fibTrendLineWidth") ?? 1;
  applyStyle(g, resolveDrawingProperty(drawing, "fibTrendLineStyle") ?? "dashed");
  return true;
}

export function fibFont(drawing: Drawing): string {
  return canvasFont(resolveDrawingProperty(drawing, "fontSize") ?? 12);
}

export function fibProjectionOrigin(drawing: Drawing) {
  return drawing.points[2] ?? drawing.points[1];
}

/**
 * TradingView price of a level.
 * Retracement: 0 sits on the second point and 1 on the first
 * (price = P2 + (P1 - P2) * level); "Reverse" swaps the two points and
 * "Fib levels based on log scale" interpolates log(price).
 * Extension: C + (B - A) * level.
 */
export function fibLevelPrice(
  drawing: Drawing,
  level: number,
  family: FibFamily,
): number {
  if (family === "extension") {
    const a = drawing.points[0];
    const b = drawing.points[1];
    const c = fibProjectionOrigin(drawing);
    return c.price + (b.price - a.price) * level;
  }
  const reverse = !!resolveDrawingProperty(drawing, "fibReverse");
  const zero = reverse ? drawing.points[0].price : drawing.points[1].price;
  const one = reverse ? drawing.points[1].price : drawing.points[0].price;
  if (resolveDrawingProperty(drawing, "fibLogScale") && zero > 0 && one > 0) {
    return Math.exp(Math.log(zero) + (Math.log(one) - Math.log(zero)) * level);
  }
  return zero + (one - zero) * level;
}

export function projectFibLevels(
  drawing: Drawing,
  toY: HitTestProjector,
  family: FibFamily,
): ProjectedFibLevel[] {
  const levels: ProjectedFibLevel[] = [];
  for (const level of enabledFibLevels(drawing)) {
    const price = fibLevelPrice(drawing, level.value, family);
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
  return price.toLocaleString("en-US", {
    minimumFractionDigits: priceDecimals(price),
    maximumFractionDigits: priceDecimals(price),
  });
}

export function formatFibLevel(level: number, percent: boolean): string {
  if (percent) {
    const value = level * 100;
    return `${Number(value.toFixed(1))}%`;
  }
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
  // Level text from older dialogs is still shown next to its label, behind
  // the Style tab "Text" checkbox (TradingView showText, on by default).
  if (level.text?.trim() && resolveDrawingProperty(drawing, "fibShowText") !== false) parts.push(level.text.trim());
  return parts.join("  ");
}

/**
 * Label beside a horizontal level drawn from `left` to `right`: Left puts it
 * before the line, Right after it, Center over it; Top/Middle/Bottom place it
 * above, on or below the line. Labels stay inside the pane.
 */
export function drawHorizontalFibLabel(
  g: CanvasRenderingContext2D,
  text: string,
  left: number,
  right: number,
  y: number,
  hAlign: FibAlignH,
  vAlign: FibAlignV,
  paneRightEdge: number,
) {
  const width = g.measureText(text).width;
  const preferred =
    hAlign === "center"
      ? (left + right) / 2 - width / 2
      : hAlign === "right"
        ? right + FIB_LABEL_PAD
        : left - FIB_LABEL_PAD - width;
  const x = Math.max(FIB_EDGE_PAD, Math.min(paneRightEdge - width - FIB_EDGE_PAD, preferred));
  g.textAlign = "left";
  g.textBaseline = vAlign === "top" ? "bottom" : vAlign === "bottom" ? "top" : "middle";
  g.fillText(text, x, vAlign === "top" ? y - 2 : vAlign === "bottom" ? y + 2 : y);
}

/**
 * Label of a vertical (time) level: Left/Center/Right relative to the line,
 * Top/Middle/Bottom of the pane.
 */
export function drawVerticalFibLabel(
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  hAlign: FibAlignH,
  vAlign: FibAlignV,
  paneBottomEdge: number,
) {
  g.textAlign = hAlign === "left" ? "right" : hAlign === "center" ? "center" : "left";
  g.textBaseline = vAlign === "top" ? "top" : vAlign === "bottom" ? "bottom" : "middle";
  const tx = hAlign === "left" ? x - FIB_LABEL_PAD : hAlign === "center" ? x : x + FIB_LABEL_PAD;
  const ty = vAlign === "top" ? FIB_EDGE_PAD : vAlign === "bottom" ? paneBottomEdge - FIB_EDGE_PAD : paneBottomEdge / 2;
  g.fillText(text, tx, ty);
}

/**
 * Consecutive levels sorted by value: TradingView fills the band between two
 * levels with the colour of the higher one.
 */
export function fibBands<T extends { level: FibLevelConfig }>(levels: readonly T[]): Array<[T, T]> {
  const sorted = [...levels].sort((a, b) => a.level.value - b.level.value);
  const bands: Array<[T, T]> = [];
  for (let index = 0; index < sorted.length - 1; index++) {
    bands.push([sorted[index], sorted[index + 1]]);
  }
  return bands;
}

/** Labels outside the pane are skipped; the lines themselves still render. */
export function visibleFibLabels<T extends { y: number }>(
  levels: readonly T[],
  height: number,
  fontSize: number,
): T[] {
  const gap = Math.max(8, fontSize + 2);
  return levels.filter((level) => level.y >= -gap && level.y <= height + gap);
}
