/**
 * Price-level Fibonacci tools (TradingView, measured 2026-12-03 and 2026-12-22):
 *  - Fib Retracement (and the legacy "fib" id): levels between the two points,
 *    0 on the second point, spanning the points' x range.
 *  - Trend-Based Fib Extension: C + (B - A) * level, spanning B.x..C.x.
 *  - Fib Channel: the A-B segment shifted by level * (C - A).
 * A band between two levels takes the higher level's colour, in the channel the lower one's.
 * Labels read "level (price)" and sit Left / Center / Right of each level.
 */
import type { Drawing, DrawingTool } from "@/types";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import type { Projector } from "../../drawingRenderer";
import {
  type DrawingToolPlugin,
  defaultMovePoints,
  HANDLE_RADIUS,
  LINE_REACH,
  TOL,
  distToSegment,
  pointDist,
} from "../ToolRegistry";
import { fillQuad, handle } from "./shared";
import { SHARE_ABOVE, SHARE_ALONG, levelAt, type Share } from "./attachedText";
import { paneEdges } from "./axisLabels";
import { extendInPane, extendSegment, projectPoint, type PaneEdges, type Segment, type XY } from "./lineGeometry";
import { levelTexts, type LevelLine, type LevelTexts } from "./fibLevelTexts";
import {
  enabledFibLevels,
  fibBands,
  fibFillAlpha,
  fibFont,
  fibFontSize,
  fibLabelText,
  fibLevelColor,
  fibLevelPrice,
  strokeFibLevel,
  strokeFibTrendLine,
  usesLogLevels,
  type EnabledFibLevel,
  type FibFamily,
} from "./fibGeometry";

/** Long enough to leave any pane; the canvas clips it. */
const EXTEND_SPAN = 100000;

export type FibPriceLevelKind = FibFamily | "channel";

/** One level between its own ends; `runningSegment` adds the extension. */
interface LevelSegment extends Segment {
  level: EnabledFibLevel;
  price: number;
  color: string;
}

interface PriceLevelGeometry {
  anchors: Array<XY | null>;
  guide: XY[];
  segments: LevelSegment[];
}

const POINTS: Record<FibPriceLevelKind, number> = {
  retracement: 2,
  extension: 3,
  channel: 3,
};

function extendFlags(drawing: Drawing) {
  const extend = resolveDrawingProperty(drawing, "extend") ?? "none";
  return {
    left: extend === "left" || extend === "both",
    right: extend === "right" || extend === "both",
  };
}

/** Where a level runs: to the edge of the given pane, or out of any pane, on the sides that extend. */
function runningSegment(
  drawing: Drawing,
  kind: FibPriceLevelKind,
  { a, b }: Segment,
  pane?: PaneEdges,
): Segment {
  if (kind === "channel") {
    const extension = resolveDrawingProperty(drawing, "extend") ?? "none";
    return pane ? extendInPane({ a, b }, extension, pane) : extendSegment({ a, b }, extension);
  }
  const extend = extendFlags(drawing);
  const left = pane ? Math.min(a.x, 0) : a.x - EXTEND_SPAN;
  const right = pane ? Math.max(b.x, pane.right) : b.x + EXTEND_SPAN;
  return { a: extend.left ? { x: left, y: a.y } : a, b: extend.right ? { x: right, y: b.y } : b };
}

// Price, style and label depend on the immutable drawing and market
// precision. Coordinates still come from the live pane on every paint.
const labelTexts = new WeakMap<Drawing, {
  hasMarket: boolean;
  precision?: number;
  tickSize?: number;
  labels: Map<EnabledFibLevel, { price: number; text: string }>;
}>();

function horizontalSegments(
  drawing: Drawing,
  kind: FibFamily,
  left: number,
  right: number,
  toY: HitTestProjector,
): LevelSegment[] {
  const segments: LevelSegment[] = [];
  for (const level of enabledFibLevels(drawing)) {
    const price = fibLevelPrice(drawing, level.value, kind, toY);
    const y = toY(price);
    if (y == null || !Number.isFinite(y)) continue;
    segments.push({ level, price, color: fibLevelColor(drawing, level), a: { x: left, y }, b: { x: right, y } });
  }
  return segments;
}

function channelSegments(drawing: Drawing, a: XY, b: XY, c: XY): LevelSegment[] {
  const [pa, , pc] = drawing.points;
  return enabledFibLevels(drawing).map((level) => {
    const dx = (c.x - a.x) * level.value;
    const dy = (c.y - a.y) * level.value;
    return {
      level,
      price: pa.price + (pc.price - pa.price) * level.value,
      color: fibLevelColor(drawing, level),
      a: { x: a.x + dx, y: a.y + dy },
      b: { x: b.x + dx, y: b.y + dy },
    };
  });
}

export function fibPriceLevelGeometry(
  drawing: Drawing,
  kind: FibPriceLevelKind,
  toX: HitTestProjector,
  toY: HitTestProjector,
): PriceLevelGeometry | null {
  const anchors = drawing.points
    .slice(0, POINTS[kind])
    .map((point) => projectPoint(point, toX, toY));
  const [a, b, c] = anchors;
  if (!a || !b) return null;
  if (kind === "channel") {
    if (!c) return { anchors, guide: [a, b], segments: [] };
    return { anchors, guide: [], segments: channelSegments(drawing, a, b, c) };
  }
  if (kind === "extension") {
    // Until C is placed there is only the line to it.
    if (!c && drawing._creation) return { anchors, guide: [a, b], segments: [] };
    // Levels run between B and C; a saved drawing without C uses A-B.
    const from = c ? b : a;
    const to = c ?? b;
    return {
      anchors,
      guide: c ? [a, b, c] : [a, b],
      segments: horizontalSegments(drawing, kind, Math.min(from.x, to.x), Math.max(from.x, to.x), toY),
    };
  }
  return {
    anchors,
    guide: [a, b],
    segments: horizontalSegments(drawing, kind, Math.min(a.x, b.x), Math.max(a.x, b.x), toY),
  };
}

/** Room between a level's end and its label. */
const LABEL_GAP = 4;

/** Label of every level; it changes with the drawing and the symbol's precision only. */
function labelText(drawing: Drawing, { level, price }: LevelSegment, proj: Projector): string {
  const { pricePrecision: precision, tickSize } = proj.market ?? {};
  const hasMarket = !!proj.market;
  let cache = labelTexts.get(drawing);
  if (!cache || cache.hasMarket !== hasMarket || cache.precision !== precision || cache.tickSize !== tickSize) {
    cache = { hasMarket, precision, tickSize, labels: new Map() };
    labelTexts.set(drawing, cache);
  }
  let saved = cache.labels.get(level);
  if (saved?.price !== price) {
    saved = { price, text: fibLabelText(drawing, level, price, proj) };
    cache.labels.set(level, saved);
  }
  return saved!.text;
}

/**
 * Where the texts of a level go. They follow an extended price level to the pane's edge; those of
 * a channel stay at its ends.
 */
function levelLine(
  drawing: Drawing,
  kind: FibPriceLevelKind,
  segment: LevelSegment,
  proj: Projector,
  pane: PaneEdges,
): LevelLine {
  const { a, b, level, color } = segment;
  const fontSize = fibFontSize(drawing);
  const channel = kind === "channel";
  const extended = extendFlags(drawing);
  const inside = channel ? { left: false, right: false } : extended;
  return {
    level,
    color,
    label: labelText(drawing, segment, proj),
    place(h, v) {
      const share = SHARE_ALONG[h];
      const across = SHARE_ABOVE[v];
      const from = inside.left ? 0 : a.x;
      const to = inside.right ? pane.right : b.x;
      // Beside the end of the level; inside the pane where the level runs out of it.
      const along = (h === "center" ? 0.5 : inside[h] ? share : 1 - share) as Share;
      return levelAt(
        from + (to - from) * share + (1 - 2 * along) * LABEL_GAP,
        a.y + (b.y - a.y) * share + (channel ? 0 : ((1 - 2 * across) * fontSize) / 6),
        along,
        across,
      );
    },
    // There is room for a level line above, below and beside its texts; a sloping one may run through any.
    crosses: (h, v) => channel || (v === "middle" && (h === "center" || extended[h])),
  };
}

const NO_TEXTS: LevelTexts = { strokeAround: (stroke) => stroke(), paint: () => undefined };

export function renderFibPriceLevels(
  g: CanvasRenderingContext2D,
  drawing: Drawing,
  kind: FibPriceLevelKind,
  proj: Projector,
  selected: boolean,
) {
  const geometry = fibPriceLevelGeometry(drawing, kind, proj.toX, proj.toY);
  if (!geometry) return;
  const { segments, guide } = geometry;
  const pane = paneEdges(proj);
  const alpha = fibFillAlpha(drawing);
  const lines = resolveDrawingProperty(drawing, "fibLevelsLine") !== false;
  const run = (segment: Segment) => runningSegment(drawing, kind, segment, pane);
  const strokeLevel = (segment: LevelSegment, texts: LevelTexts) => {
    if (lines) texts.strokeAround(() => strokeFibLevel(g, drawing, segment.level, run(segment), segment.a));
  };
  const reach = 2 * fibFontSize(drawing);
  const textsOf = (segment: LevelSegment) => {
    const top = Math.min(segment.a.y, segment.b.y), bottom = Math.max(segment.a.y, segment.b.y);
    return bottom < -reach || top > pane.bottom + reach
      ? NO_TEXTS
      : levelTexts(g, drawing, levelLine(drawing, kind, segment, proj, pane));
  };
  g.save();
  g.beginPath();
  g.rect(0, 0, pane.right, pane.bottom);
  g.clip();
  g.font = fibFont(drawing);

  if (kind === "channel") {
    const next = new Map(fibBands(segments));
    for (const segment of segments) {
      const texts = textsOf(segment);
      texts.paint();
      const upper = next.get(segment);
      if (upper && alpha > 0) {
        g.globalAlpha = alpha;
        g.fillStyle = segment.color;
        fillQuad(g, runningSegment(drawing, kind, segment), runningSegment(drawing, kind, upper), pane);
        g.globalAlpha = 1;
      }
      strokeLevel(segment, texts);
    }
  } else {
    // An extension's first leg lies under its levels, the last one over them.
    const legs = guide.slice(1).map((to, index) => [guide[index], to] as const);
    if (legs.length > 1) strokeFibTrendLine(g, drawing, ...legs.shift()!);
    if (alpha > 0) {
      g.globalAlpha = alpha;
      for (const [lower, upper] of fibBands(segments)) {
        const { a, b } = run(lower);
        const x = Math.round(a.x);
        const top = Math.round(Math.min(lower.a.y, upper.a.y));
        g.fillStyle = upper.color;
        g.fillRect(x, top, Math.round(b.x) - x + 1, Math.round(Math.max(lower.a.y, upper.a.y)) - top);
      }
      g.globalAlpha = 1;
    }
    const texts = segments.map(textsOf);
    segments.forEach((segment, index) => strokeLevel(segment, texts[index]));
    for (const [from, to] of legs) strokeFibTrendLine(g, drawing, from, to);
    for (const text of texts) text.paint();
  }
  g.restore();

  if (selected) {
    for (const anchor of geometry.anchors) {
      if (anchor) handle(g, anchor.x, anchor.y, drawing.color);
    }
  }
}

export function hitTestFibPriceLevels(
  drawing: Drawing,
  kind: FibPriceLevelKind,
  px: number,
  py: number,
  toX: HitTestProjector,
  toY: HitTestProjector,
): HitResult[] {
  const geometry = fibPriceLevelGeometry(drawing, kind, toX, toY);
  if (!geometry) return [];
  const results: HitResult[] = [];
  geometry.anchors.forEach((anchor, index) => {
    if (!anchor) return;
    const distance = pointDist(px, py, anchor.x, anchor.y);
    if (distance <= HANDLE_RADIUS) {
      results.push({
        drawing,
        target: index === 0 ? "p1" : index === 1 ? "p2" : "p3",
        anchorIndex: index,
        distance,
      });
    }
  });
  let body = Infinity;
  let level: number | undefined;
  let reach: number | undefined;
  const lines = geometry.segments.map((segment) => ({ ...segment, ...runningSegment(drawing, kind, segment) }));
  for (const { a, b, level: { row, lineWidth } } of lines) {
    const distance = distToSegment(px, py, a.x, a.y, b.x, b.y);
    if (distance >= body) continue;
    [body, level] = [distance, row];
    // Measured: a level across the chart is a little easier to hit than a line, a sloping one harder.
    reach = kind === "channel" ? LINE_REACH : LINE_REACH + 1 + (lineWidth ?? drawing.lineWidth ?? 2) / 2;
  }
  for (let index = 1; index < geometry.guide.length; index++) {
    const from = geometry.guide[index - 1];
    const to = geometry.guide[index];
    const distance = distToSegment(px, py, from.x, from.y, to.x, to.y);
    // The guide lies over the levels.
    if (distance <= LINE_REACH + 1) level = reach = undefined;
    body = Math.min(body, distance);
  }
  // Both ends of a filled price band are part of the object, its inside is not (TradingView).
  if (kind !== "channel" && fibFillAlpha(drawing) > 0) {
    for (const [lower, upper] of fibBands(lines)) {
      body = Math.min(
        body,
        distToSegment(px, py, lower.b.x, lower.b.y, upper.b.x, upper.b.y),
        distToSegment(px, py, lower.a.x, lower.a.y, upper.a.x, upper.a.y),
      );
    }
  }
  if (body < TOL) results.push({ drawing, target: "body", distance: body, level, reach });
  return results;
}

// Hover tests every drawing, including off-screen ones. All supported price
// scales are monotone. Cache price extrema on the immutable drawing only,
// then project them afresh for each zoom, pan or inverted scale.
const levelRanges = new WeakMap<Drawing, { kind: FibFamily; log: boolean; low: number; high: number }>();

function horizontalBounds(
  drawing: Drawing, kind: FibFamily, toX: HitTestProjector, toY: HitTestProjector,
) {
  const [first, second, third] = drawing.points;
  if (!first || !second) return null;
  const a = projectPoint(first, toX, toY);
  const b = projectPoint(second, toX, toY);
  if (!a || !b) return null;
  const c = kind === "extension" && third ? projectPoint(third, toX, toY) : null;
  let range = levelRanges.get(drawing);
  const log = usesLogLevels(drawing, toY);
  if (range?.kind !== kind || range.log !== log) {
    let low = Infinity, high = -Infinity;
    for (const level of enabledFibLevels(drawing)) {
      const price = fibLevelPrice(drawing, level.value, kind, toY);
      low = Math.min(low, price);
      high = Math.max(high, price);
    }
    range = { kind, log, low, high };
    levelRanges.set(drawing, range);
  }
  const end = c ?? b;
  let left = Math.min(a.x, b.x, end.x);
  let right = Math.max(a.x, b.x, end.x);
  let top = Math.min(a.y, b.y, end.y);
  let bottom = Math.max(a.y, b.y, end.y);
  if (range.low <= range.high) {
    const lo = toY(range.low), hi = toY(range.high);
    // A projector can reject out-of-domain prices. Use exact segments then.
    if (lo == null || hi == null || !Number.isFinite(lo) || !Number.isFinite(hi)) return null;
    const extend = extendFlags(drawing);
    const start = c ? b : a;
    if (extend.left) left = Math.min(left, Math.min(start.x, end.x) - EXTEND_SPAN);
    if (extend.right) right = Math.max(right, Math.max(start.x, end.x) + EXTEND_SPAN);
    top = Math.min(top, lo, hi);
    bottom = Math.max(bottom, lo, hi);
  }
  return paddedBounds(left, top, right, bottom);
}

export function fibPriceLevelBounds(
  drawing: Drawing,
  kind: FibPriceLevelKind,
  toX: HitTestProjector,
  toY: HitTestProjector,
) {
  if (kind !== "channel") {
    const bounds = horizontalBounds(drawing, kind, toX, toY);
    if (bounds) return bounds;
  }
  const geometry = fibPriceLevelGeometry(drawing, kind, toX, toY);
  if (!geometry) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const include = ({ x, y }: XY) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };
  for (const point of geometry.anchors) if (point) include(point);
  for (const segment of geometry.segments) {
    const { a, b } = runningSegment(drawing, kind, segment);
    include(a);
    include(b);
  }
  return minX === Infinity ? null : paddedBounds(minX, minY, maxX, maxY);
}

function paddedBounds(minX: number, minY: number, maxX: number, maxY: number) {
  // Labels sit up to ~150px beside the levels.
  const labelPad = 150;
  return {
    x: minX - TOL - labelPad,
    y: minY - TOL,
    w: maxX - minX + TOL * 2 + labelPad * 2,
    h: maxY - minY + TOL * 2,
  };
}

export function createFibPriceLevelPlugin(
  tool: DrawingTool,
  kind: FibPriceLevelKind,
): DrawingToolPlugin {
  return {
    tool,
    minPoints: kind === "channel" ? 3 : 2,
    maxPoints: kind === "retracement" ? undefined : 3,
    render(g, drawing, proj, selected) {
      renderFibPriceLevels(g, drawing, kind, proj, selected);
    },
    hitTest(drawing, px, py, toX, toY) {
      return hitTestFibPriceLevels(drawing, kind, px, py, toX, toY);
    },
    movePoints: defaultMovePoints,
    boundingBox(drawing, toX, toY) {
      return fibPriceLevelBounds(drawing, kind, toX, toY);
    },
    getAnchors(drawing, toX, toY) {
      return drawing.points.slice(0, POINTS[kind]).map((point, index) => ({
        index,
        x: toX(point.time),
        y: toY(point.price),
        target: index === 0 ? "p1" : index === 1 ? "p2" : "p3",
      }));
    },
  };
}

export function createFibRetracementPlugin(
  tool: Extract<DrawingTool, "fib" | "fibRetracement">,
): DrawingToolPlugin {
  return createFibPriceLevelPlugin(tool, "retracement");
}
