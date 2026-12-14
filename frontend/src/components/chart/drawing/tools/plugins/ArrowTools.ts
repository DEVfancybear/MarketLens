/**
 * Arrow marker and arrow marks (Arrow mark up / down / left / right).
 *
 * Geometry measured on tradingview.com (pixels of `takeClientScreenshot`,
 * 2026-12-14). The Arrow tool itself is a Trendline variant with an arrow end
 * and lives in LineFamilyTools.
 *
 * - Arrow mark: a filled glyph 21 px long whose tip sits 1.5 px from the
 *   anchor (pointing at it): head 19 px wide x 11 px, stem 11 px wide x 10 px.
 *   The label (14 px) sits 2 px past the tail, centred.
 * - Arrow marker: a filled wedge from the first anchor (tail) to the second
 *   (tip). Up to 90 px long it has a fixed head (19 px long, 23 px wide) and
 *   an 11 px shaft at the head; from 96 px on everything scales with the
 *   length L: head 0.26 L long and 0.31 L wide, shaft 0.15 L at the head
 *   (measured at L = 6 ... 380 px; TradingView switches between 90 and 96 px).
 *   The label (16 px bold) is drawn level with the tail, 13 px away on the
 *   side opposite the tip.
 */
import type { Drawing, DrawingTool } from "@/types";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";
import type { HitResult } from "../../hittest/HitTestEngine";
import {
  type DrawingToolPlugin,
  registerTool,
  defaultMovePoints,
  HANDLE_RADIUS,
  pointDist,
} from "../ToolRegistry";
import { canvasFont, handle } from "./shared";

type ArrowMarkTool = Extract<
  DrawingTool,
  "arrowMarkUp" | "arrowMarkDown" | "arrowMarkLeft" | "arrowMarkRight"
>;
type XY = { x: number; y: number };

/** TradingView's arrow mark glyph, CSS px. */
export const ARROW_MARK_GLYPH = Object.freeze({
  gap: 1.5,
  headLength: 11,
  headHalfWidth: 9.5,
  stemLength: 10,
  stemHalfWidth: 5.5,
  labelGap: 2,
});
const MARK_LENGTH = ARROW_MARK_GLYPH.headLength + ARROW_MARK_GLYPH.stemLength;
const MARK_HIT_PAD = 4;

/** TradingView's arrow marker: fixed px below `scaleFrom`, else fractions of L. */
export const ARROW_MARKER_SHAPE = Object.freeze({
  scaleFrom: 92,
  fixed: Object.freeze({ headLength: 19, headHalfWidth: 11.5, shaftHalfWidth: 5.5 }),
  scaled: Object.freeze({ headLength: 0.26, headHalfWidth: 0.155, shaftHalfWidth: 0.075 }),
  tailHalfWidth: 1,
  labelGap: 13,
});

/** Head and shaft sizes in px for a marker `length` px long. */
export function arrowMarkerSize(length: number) {
  const s = ARROW_MARKER_SHAPE;
  if (length < s.scaleFrom) return s.fixed;
  return {
    headLength: s.scaled.headLength * length,
    headHalfWidth: s.scaled.headHalfWidth * length,
    shaftHalfWidth: s.scaled.shaftHalfWidth * length,
  };
}
const LINE_HEIGHT = 1.22;

function markDirection(tool: ArrowMarkTool): XY {
  switch (tool) {
    case "arrowMarkDown":
      return { x: 0, y: 1 };
    case "arrowMarkLeft":
      return { x: -1, y: 0 };
    case "arrowMarkRight":
      return { x: 1, y: 0 };
    case "arrowMarkUp":
    default:
      return { x: 0, y: -1 };
  }
}

const add = (a: XY, v: XY, k: number): XY => ({ x: a.x + v.x * k, y: a.y + v.y * k });

/** Outline of an arrow mark pointing along `v` at `anchor`, plus its tail. */
export function arrowMarkGeometry(anchor: XY, v: XY): { polygon: XY[]; tail: XY } {
  const g = ARROW_MARK_GLYPH;
  const n = { x: -v.y, y: v.x };
  const tip = add(anchor, v, -g.gap);
  const base = add(tip, v, -g.headLength);
  const tail = add(base, v, -g.stemLength);
  return {
    tail,
    polygon: [
      tip,
      add(base, n, g.headHalfWidth),
      add(base, n, g.stemHalfWidth),
      add(tail, n, g.stemHalfWidth),
      add(tail, n, -g.stemHalfWidth),
      add(base, n, -g.stemHalfWidth),
      add(base, n, -g.headHalfWidth),
    ],
  };
}

/** Outline of an arrow marker from `tail` to `tip`, or null when degenerate. */
export function arrowMarkerGeometry(tail: XY, tip: XY): XY[] | null {
  const length = Math.hypot(tip.x - tail.x, tip.y - tail.y);
  if (length < 1) return null;
  const size = arrowMarkerSize(length);
  const u = { x: (tip.x - tail.x) / length, y: (tip.y - tail.y) / length };
  const n = { x: -u.y, y: u.x };
  const base = add(tip, u, -size.headLength);
  const head = [tip, add(base, n, size.headHalfWidth), add(base, n, -size.headHalfWidth)];
  // Shorter than its head: TradingView still paints the whole head ending at the tip.
  if (length <= size.headLength) return head;
  return [
    tip,
    add(base, n, size.headHalfWidth),
    add(base, n, size.shaftHalfWidth),
    add(tail, n, ARROW_MARKER_SHAPE.tailHalfWidth),
    add(tail, n, -ARROW_MARKER_SHAPE.tailHalfWidth),
    add(base, n, -size.shaftHalfWidth),
    add(base, n, -size.headHalfWidth),
  ];
}

function fillPolygon(g: CanvasRenderingContext2D, polygon: readonly XY[], color: string) {
  g.save();
  g.setLineDash([]);
  g.fillStyle = color;
  g.beginPath();
  polygon.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
  g.closePath();
  g.fill();
  g.restore();
}

function insidePolygon(polygon: readonly XY[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

function polygonBounds(polygon: readonly XY[], pad: number) {
  const xs = polygon.map((p) => p.x);
  const ys = polygon.map((p) => p.y);
  const x = Math.min(...xs) - pad;
  const y = Math.min(...ys) - pad;
  return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y };
}

/**
 * Multi-line label starting at `at`: `along` is the direction the block grows
 * away from the drawing (y: -1 up, 1 down, 0 vertically centred).
 */
function drawLabel(
  g: CanvasRenderingContext2D,
  d: Drawing,
  at: XY,
  align: CanvasTextAlign,
  along: -1 | 0 | 1,
) {
  const text = d.text?.trim() ?? "";
  if (!text) return;
  const fontSize = resolveDrawingProperty(d, "fontSize") ?? 14;
  const bold = resolveDrawingProperty(d, "bold") === true;
  const italic = resolveDrawingProperty(d, "italic") === true;
  const lines = text.split(/\r?\n/);
  const lineHeight = fontSize * LINE_HEIGHT;
  const block = lineHeight * lines.length;
  const top = along > 0 ? at.y : along < 0 ? at.y - block : at.y - block / 2;
  g.save();
  g.setLineDash([]);
  g.font = canvasFont(fontSize, { bold, italic });
  g.fillStyle = resolveDrawingProperty(d, "textColor") ?? d.color;
  g.textAlign = align;
  g.textBaseline = "middle";
  lines.forEach((line, index) => g.fillText(line, at.x, top + lineHeight * (index + 0.5)));
  g.restore();
}

function markerColor(d: Drawing): string {
  return resolveDrawingProperty(d, "color") ?? d.color;
}

const arrowMarker: DrawingToolPlugin = {
  tool: "arrowMarker",
  minPoints: 2,
  render(g, d, proj, selected) {
    const [a, b] = d.points;
    const x1 = proj.toX(a.time);
    const y1 = proj.toY(a.price);
    const x2 = b ? proj.toX(b.time) : null;
    const y2 = b ? proj.toY(b.price) : null;
    if (x1 == null || y1 == null || x2 == null || y2 == null) return;
    const polygon = arrowMarkerGeometry({ x: x1, y: y1 }, { x: x2, y: y2 });
    if (polygon) fillPolygon(g, polygon, markerColor(d));
    const side = x2 >= x1 ? -1 : 1;
    drawLabel(
      g,
      d,
      { x: x1 + side * ARROW_MARKER_SHAPE.labelGap, y: y1 },
      side < 0 ? "right" : "left",
      0,
    );
    if (selected) {
      handle(g, x1, y1);
      handle(g, x2, y2);
    }
  },
  hitTest(d, px, py, toX, toY): HitResult[] {
    const [a, b] = d.points;
    const x1 = toX(a.time);
    const y1 = toY(a.price);
    const x2 = b ? toX(b.time) : null;
    const y2 = b ? toY(b.price) : null;
    if (x1 == null || y1 == null || x2 == null || y2 == null) return [];
    const results: HitResult[] = [];
    const d1 = pointDist(px, py, x1, y1);
    const d2 = pointDist(px, py, x2, y2);
    if (d1 <= HANDLE_RADIUS) results.push({ drawing: d, target: "p1", anchorIndex: 0, distance: d1 });
    if (d2 <= HANDLE_RADIUS) results.push({ drawing: d, target: "p2", anchorIndex: 1, distance: d2 });
    const polygon = arrowMarkerGeometry({ x: x1, y: y1 }, { x: x2, y: y2 });
    if (polygon && insidePolygon(polygon, px, py)) {
      results.push({ drawing: d, target: "body", distance: 0 });
    }
    return results;
  },
  movePoints: defaultMovePoints,
  boundingBox(d, toX, toY) {
    const [a, b] = d.points;
    const x1 = toX(a.time);
    const y1 = toY(a.price);
    const x2 = b ? toX(b.time) : null;
    const y2 = b ? toY(b.price) : null;
    if (x1 == null || y1 == null || x2 == null || y2 == null) return null;
    const polygon = arrowMarkerGeometry({ x: x1, y: y1 }, { x: x2, y: y2 })
      ?? [{ x: x1, y: y1 }, { x: x2, y: y2 }];
    // The label sits beside the tail: keep it inside the culling box.
    const label = labelExtent(d);
    return polygonBounds(
      [...polygon, { x: x1 - label.width - ARROW_MARKER_SHAPE.labelGap, y: y1 - label.height / 2 },
        { x: x1 + label.width + ARROW_MARKER_SHAPE.labelGap, y: y1 + label.height / 2 }],
      HANDLE_RADIUS,
    );
  },
};

function labelExtent(d: Drawing): { width: number; height: number } {
  const text = d.text?.trim() ?? "";
  if (!text) return { width: 0, height: 0 };
  const fontSize = resolveDrawingProperty(d, "fontSize") ?? 14;
  const lines = text.split(/\r?\n/);
  const longest = Math.max(...lines.map((line) => line.length));
  return { width: longest * fontSize * 0.7, height: lines.length * fontSize * LINE_HEIGHT };
}

function makeArrowMark(tool: ArrowMarkTool): DrawingToolPlugin {
  const v = markDirection(tool);
  const project = (d: Drawing, toX: (t: number) => number | null, toY: (p: number) => number | null) => {
    const x = toX(d.points[0].time);
    const y = toY(d.points[0].price);
    return x == null || y == null ? null : { x, y };
  };
  return {
    tool,
    minPoints: 1,
    render(g, d, proj, selected) {
      const anchor = project(d, proj.toX, proj.toY);
      if (!anchor) return;
      const { polygon, tail } = arrowMarkGeometry(anchor, v);
      fillPolygon(g, polygon, markerColor(d));
      const at = add(tail, v, -ARROW_MARK_GLYPH.labelGap);
      drawLabel(
        g,
        d,
        at,
        v.x > 0 ? "right" : v.x < 0 ? "left" : "center",
        v.y < 0 ? 1 : v.y > 0 ? -1 : 0,
      );
      if (selected) handle(g, anchor.x, anchor.y);
    },
    hitTest(d, px, py, toX, toY): HitResult[] {
      const anchor = project(d, toX, toY);
      if (!anchor) return [];
      const distance = pointDist(px, py, anchor.x, anchor.y);
      if (distance <= HANDLE_RADIUS) {
        return [{ drawing: d, target: "p1", anchorIndex: 0, distance }];
      }
      const box = polygonBounds(arrowMarkGeometry(anchor, v).polygon, MARK_HIT_PAD);
      if (px >= box.x && px <= box.x + box.w && py >= box.y && py <= box.y + box.h) {
        return [{ drawing: d, target: "p1", anchorIndex: 0, distance }];
      }
      return [];
    },
    movePoints: defaultMovePoints,
    boundingBox(d, toX, toY) {
      const anchor = project(d, toX, toY);
      if (!anchor) return null;
      const label = labelExtent(d);
      const reach = MARK_LENGTH + ARROW_MARK_GLYPH.gap + ARROW_MARK_GLYPH.labelGap + label.height;
      const halfWidth = Math.max(ARROW_MARK_GLYPH.headHalfWidth, label.width / 2) + HANDLE_RADIUS;
      return polygonBounds(
        [
          { x: anchor.x - halfWidth, y: anchor.y - halfWidth },
          { x: anchor.x + halfWidth, y: anchor.y + halfWidth },
          add(anchor, v, -reach - label.width),
        ],
        HANDLE_RADIUS,
      );
    },
  };
}

registerTool(arrowMarker);
registerTool(makeArrowMark("arrowMarkUp"));
registerTool(makeArrowMark("arrowMarkDown"));
registerTool(makeArrowMark("arrowMarkLeft"));
registerTool(makeArrowMark("arrowMarkRight"));
