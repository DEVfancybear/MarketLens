/**
 * Price-level Fibonacci tools (TradingView, measured 2026-12-03):
 *  - Fib Retracement (and the legacy "fib" id): levels between the two points,
 *    0 on the second point, spanning the points' x range.
 *  - Trend-Based Fib Extension: C + (B - A) * level, spanning B.x..C.x.
 *  - Fib Channel: the A-B segment shifted by level * (C - A).
 * Bands between consecutive levels take the higher level's colour; labels
 * read "level (price)" and sit Left / Center / Right of each level.
 */
import type { Drawing, DrawingTool, FibLevelConfig } from "@/types";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import type { Projector } from "../../drawingRenderer";
import {
  type DrawingToolPlugin,
  defaultMovePoints,
  HANDLE_RADIUS,
  TOL,
  distToSegment,
  pointDist,
} from "../ToolRegistry";
import { handle } from "./shared";
import { paneBottom, paneRight } from "./axisLabels";
import { projectPoint, type XY } from "./lineGeometry";
import { pointInPolygon } from "./shapeGeometry";
import {
  drawHorizontalFibLabel,
  enabledFibLevels,
  fibBands,
  fibFillAlpha,
  fibFont,
  fibLabelText,
  fibLevelColor,
  fibLevelStroke,
  fibLevelPrice,
  setFibLevelStroke,
  setFibTrendStroke,
  type FibFamily,
} from "./fibGeometry";

/** Long enough to leave any pane; the canvas clips it. */
const EXTEND_SPAN = 100000;

export type FibPriceLevelKind = FibFamily | "channel";

interface LevelSegment {
  level: FibLevelConfig;
  price: number;
  color: string;
  a: XY;
  b: XY;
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

function extensionPrice(drawing: Drawing, value: number): number {
  const price = fibLevelPrice(drawing, value, "extension");
  if (!resolveDrawingProperty(drawing, "fibReverse")) return price;
  // Reverse projects the A-B move the other way from C.
  const c = drawing.points[2] ?? drawing.points[1];
  return c.price - (price - c.price);
}

// Price, style and label depend on the immutable drawing and market
// precision. Coordinates still come from the live pane on every paint.
const horizontalLabels = new WeakMap<Drawing, {
  hasMarket: boolean;
  precision?: number;
  tickSize?: number;
  labels: Map<FibLevelConfig, { price: number; text: string }>;
}>();

function horizontalSegments(
  drawing: Drawing,
  kind: FibFamily,
  left: number,
  right: number,
  toY: HitTestProjector,
): LevelSegment[] {
  const extend = extendFlags(drawing);
  const x0 = extend.left ? left - EXTEND_SPAN : left;
  const x1 = extend.right ? right + EXTEND_SPAN : right;
  const segments: LevelSegment[] = [];
  for (const level of enabledFibLevels(drawing)) {
    const price = kind === "extension"
      ? extensionPrice(drawing, level.value)
      : fibLevelPrice(drawing, level.value, kind);
    const y = toY(price);
    if (y == null || !Number.isFinite(y)) continue;
    segments.push({
      level,
      price,
      color: fibLevelColor(drawing, level),
      a: { x: x0, y },
      b: { x: x1, y },
    });
  }
  return segments;
}

function channelSegments(
  drawing: Drawing,
  a: XY,
  b: XY,
  c: XY,
): LevelSegment[] {
  const extend = extendFlags(drawing);
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const ux = (b.x - a.x) / length;
  const uy = (b.y - a.y) / length;
  const [pa, , pc] = drawing.points;
  return enabledFibLevels(drawing).map((level) => {
    const dx = (c.x - a.x) * level.value;
    const dy = (c.y - a.y) * level.value;
    const start = { x: a.x + dx, y: a.y + dy };
    const end = { x: b.x + dx, y: b.y + dy };
    return {
      level,
      price: pa.price + (pc.price - pa.price) * level.value,
      color: fibLevelColor(drawing, level),
      a: extend.left ? { x: start.x - ux * EXTEND_SPAN, y: start.y - uy * EXTEND_SPAN } : start,
      b: extend.right ? { x: end.x + ux * EXTEND_SPAN, y: end.y + uy * EXTEND_SPAN } : end,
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
    // Levels run between B and C; a two-point (preview or legacy) drawing uses A-B.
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

function bandPolygon(lower: LevelSegment, upper: LevelSegment): XY[] {
  return [lower.a, lower.b, upper.b, upper.a];
}

function strokePolyline(g: CanvasRenderingContext2D, points: readonly XY[]) {
  if (points.length < 2) return;
  g.beginPath();
  g.moveTo(points[0].x, points[0].y);
  for (let index = 1; index < points.length; index++) g.lineTo(points[index].x, points[index].y);
  g.stroke();
}

/** The part of a segment inside the pane, so labels follow the visible line. */
function visibleSpan(segment: LevelSegment, right: number) {
  const left = Math.max(Math.min(segment.a.x, segment.b.x), 0);
  const visibleRight = Math.min(Math.max(segment.a.x, segment.b.x), right);
  const yAt = (x: number) => {
    const dx = segment.b.x - segment.a.x;
    return Math.abs(dx) < 1e-9 ? segment.a.y : segment.a.y + ((x - segment.a.x) / dx) * (segment.b.y - segment.a.y);
  };
  return { left, right: visibleRight, yAt };
}

export function renderFibPriceLevels(
  g: CanvasRenderingContext2D,
  drawing: Drawing,
  kind: FibPriceLevelKind,
  proj: Projector,
  selected: boolean,
) {
  const geometry = fibPriceLevelGeometry(drawing, kind, proj.toX, proj.toY);
  if (!geometry) return;
  const right = paneRight(proj);
  g.save();
  g.beginPath();
  g.rect(0, 0, right, paneBottom(proj));
  g.clip();

  const alpha = fibFillAlpha(drawing);
  if (alpha > 0) {
    g.globalAlpha = alpha;
    for (const [lower, upper] of fibBands(geometry.segments)) {
      g.fillStyle = upper.color;
      if (kind !== "channel") {
        // The horizontal tools share both x bounds. Submit one clipped
        // rectangle per band instead of sending four edges to the rasterizer.
        const x = Math.max(0, lower.a.x);
        const width = Math.min(right, lower.b.x) - x;
        if (width > 0) g.fillRect(x, lower.a.y, width, upper.a.y - lower.a.y);
        continue;
      }
      g.beginPath();
      const polygon = bandPolygon(lower, upper);
      g.moveTo(polygon[0].x, polygon[0].y);
      for (const point of polygon.slice(1)) g.lineTo(point.x, point.y);
      g.closePath();
      g.fill();
    }
    g.globalAlpha = 1;
  }

  if (geometry.guide.length > 1 && setFibTrendStroke(g, drawing)) {
    strokePolyline(g, geometry.guide);
  }

  if (resolveDrawingProperty(drawing, "fibLevelsLine") !== false) {
    // A solid horizontal stroke with butt caps has rectangular coverage.
    // Clip long extensions before handing them to the canvas. Dashed or
    // rounded strokes and channels need the original path and dash phase.
    const horizontal = kind !== "channel" && g.lineCap === "butt";
    for (const segment of geometry.segments) {
      if (horizontal) {
        const { width, style } = fibLevelStroke(drawing, segment.level);
        if (style === "solid" && width > 0 && Number.isFinite(width)) {
          const start = Math.max(0, segment.a.x);
          const length = Math.min(right, segment.b.x) - start;
          if (length > 0) {
            g.fillStyle = segment.color;
            g.fillRect(start, segment.a.y - width / 2, length, width);
          }
          continue;
        }
      }
      setFibLevelStroke(g, drawing, segment.level);
      strokePolyline(g, [segment.a, segment.b]);
    }
  }
  g.setLineDash([]);

  g.font = fibFont(drawing);
  const hAlign = resolveDrawingProperty(drawing, "fibLabelsHAlign") ?? "left";
  const vAlign = resolveDrawingProperty(drawing, "fibLabelsVAlign") ?? "middle";
  const hasMarket = !!proj.market;
  const precision = proj.market?.pricePrecision;
  const tickSize = proj.market?.tickSize;
  let cache = kind === "channel" ? undefined : horizontalLabels.get(drawing);
  if (kind !== "channel" && (!cache || cache.hasMarket !== hasMarket ||
      cache.precision !== precision || cache.tickSize !== tickSize)) {
    cache = { hasMarket, precision, tickSize, labels: new Map() };
    horizontalLabels.set(drawing, cache);
  }
  for (const segment of geometry.segments) {
    const span = visibleSpan(segment, right);
    if (span.right < span.left && hAlign === "center") continue;
    const anchorX = hAlign === "right" ? span.right : hAlign === "center" ? (span.left + span.right) / 2 : span.left;
    const y = span.yAt(anchorX);
    if (y < -20 || y > proj.height + 20) continue;
    const saved = cache?.labels.get(segment.level);
    let text: string;
    if (saved?.price === segment.price) text = saved.text;
    else {
      text = fibLabelText(drawing, segment.level, segment.price, proj);
      cache?.labels.set(segment.level, { price: segment.price, text });
    }
    if (!text) continue;
    g.fillStyle = segment.color;
    drawHorizontalFibLabel(g, text, span.left, span.right, y, hAlign, vAlign, right);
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
  for (const segment of geometry.segments) {
    body = Math.min(body, distToSegment(px, py, segment.a.x, segment.a.y, segment.b.x, segment.b.y));
  }
  for (let index = 1; index < geometry.guide.length; index++) {
    const from = geometry.guide[index - 1];
    const to = geometry.guide[index];
    body = Math.min(body, distToSegment(px, py, from.x, from.y, to.x, to.y));
  }
  // Both ends of a filled band are part of the object, its inside is not (TradingView).
  if (fibFillAlpha(drawing) > 0) {
    for (const [lower, upper] of fibBands(geometry.segments)) {
      const [a, b, c, e] = bandPolygon(lower, upper);
      body = Math.min(body, distToSegment(px, py, b.x, b.y, c.x, c.y), distToSegment(px, py, e.x, e.y, a.x, a.y));
    }
  }
  if (body < TOL) results.push({ drawing, target: "body", distance: body });
  return results;
}

// Hover tests every drawing, including off-screen ones. All supported price
// scales are monotone. Cache price extrema on the immutable drawing only,
// then project them afresh for each zoom, pan or inverted scale.
const levelRanges = new WeakMap<Drawing, { kind: FibFamily; low: number; high: number }>();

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
  if (range?.kind !== kind) {
    let low = Infinity, high = -Infinity;
    for (const level of enabledFibLevels(drawing)) {
      const price = kind === "extension"
        ? extensionPrice(drawing, level.value)
        : fibLevelPrice(drawing, level.value, kind);
      low = Math.min(low, price);
      high = Math.max(high, price);
    }
    range = { kind, low, high };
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
    include(segment.a);
    include(segment.b);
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
