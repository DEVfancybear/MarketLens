import type { Drawing, Point } from "@/types";
import type {
  HitResult,
  HitTestProjector,
} from "../hittest/HitTestEngine";
import {
  HANDLE_RADIUS,
  type Anchor,
  type DrawingAdapterInteractionContext,
  type DrawingTransformProjection,
} from "./ToolRegistry";
import { squareCorner } from "./plugins/lineGeometry";
import { projectPoints } from "./plugins/shapeGeometry";

/**
 * Virtual selection handles for a two-point axis-aligned box.
 *
 * The drawing continues to persist only its two opposite construction
 * corners. These ids expose TradingView-style edit affordances without
 * changing the saved payload or the Coordinates tab.
 */
export const BOX_HANDLES = {
  TOP_LEFT: 0,
  TOP_CENTER: 1,
  TOP_RIGHT: 2,
  RIGHT_CENTER: 3,
  BOTTOM_RIGHT: 4,
  BOTTOM_CENTER: 5,
  BOTTOM_LEFT: 6,
  LEFT_CENTER: 7,
} as const;

export type BoxHandleIndex =
  (typeof BOX_HANDLES)[keyof typeof BOX_HANDLES];

const BOX_TARGETS: readonly Exclude<HitResult["target"], "body">[] = [
  "p0",
  "p1",
  "p2",
  "p3",
  "p4",
  "p5",
  "p6",
  "p7",
];

export const BOX_CORNER_HANDLE_IDS: ReadonlySet<number> = new Set([
  BOX_HANDLES.TOP_LEFT,
  BOX_HANDLES.TOP_RIGHT,
  BOX_HANDLES.BOTTOM_RIGHT,
  BOX_HANDLES.BOTTOM_LEFT,
]);

function projectedBox(
  drawing: Drawing,
  toX: HitTestProjector,
  toY: HitTestProjector,
): {
  timeMinX: number;
  priceMaxY: number;
  timeMaxX: number;
  priceMinY: number;
} | null {
  const first = drawing.points[0];
  const second = drawing.points[1];
  if (!first || !second) return null;
  const timeMinX = toX(Math.min(first.time, second.time));
  const priceMaxY = toY(Math.max(first.price, second.price));
  const timeMaxX = toX(Math.max(first.time, second.time));
  const priceMinY = toY(Math.min(first.price, second.price));
  if (
    timeMinX == null ||
    priceMaxY == null ||
    timeMaxX == null ||
    priceMinY == null
  ) {
    return null;
  }
  return {
    timeMinX,
    priceMaxY,
    timeMaxX,
    priceMinY,
  };
}

export function boxSelectionAnchors(
  drawing: Drawing,
  toX: HitTestProjector,
  toY: HitTestProjector,
): Anchor[] {
  const box = projectedBox(drawing, toX, toY);
  if (!box) return [];
  const centerX = (box.timeMinX + box.timeMaxX) / 2;
  const centerY = (box.priceMaxY + box.priceMinY) / 2;
  const points = [
    { x: box.timeMinX, y: box.priceMaxY },
    { x: centerX, y: box.priceMaxY },
    { x: box.timeMaxX, y: box.priceMaxY },
    { x: box.timeMaxX, y: centerY },
    { x: box.timeMaxX, y: box.priceMinY },
    { x: centerX, y: box.priceMinY },
    { x: box.timeMinX, y: box.priceMinY },
    { x: box.timeMinX, y: centerY },
  ];
  return points.map((point, index) => ({
    index,
    x: point.x,
    y: point.y,
    target: BOX_TARGETS[index],
  }));
}

export function boxSelectionAnchorHits(
  drawing: Drawing,
  px: number,
  py: number,
  toX: HitTestProjector,
  toY: HitTestProjector,
  anchorIds?: ReadonlySet<number>,
): HitResult[] {
  return boxSelectionAnchors(drawing, toX, toY).flatMap((anchor) => {
    if (
      (anchorIds && !anchorIds.has(anchor.index)) ||
      anchor.x == null ||
      anchor.y == null
    ) {
      return [];
    }
    const distance = Math.hypot(px - anchor.x, py - anchor.y);
    return distance <= HANDLE_RADIUS
      ? [{
          drawing,
          target: anchor.target,
          anchorIndex: anchor.index,
          distance,
        }]
      : [];
  });
}

/** The sides each handle moves. */
const HANDLE_SIDES: Readonly<Record<BoxHandleIndex, { x?: "left" | "right"; y?: "top" | "bottom" }>> = {
  [BOX_HANDLES.TOP_LEFT]: { x: "left", y: "top" },
  [BOX_HANDLES.TOP_CENTER]: { y: "top" },
  [BOX_HANDLES.TOP_RIGHT]: { x: "right", y: "top" },
  [BOX_HANDLES.RIGHT_CENTER]: { x: "right" },
  [BOX_HANDLES.BOTTOM_RIGHT]: { x: "right", y: "bottom" },
  [BOX_HANDLES.BOTTOM_CENTER]: { y: "bottom" },
  [BOX_HANDLES.BOTTOM_LEFT]: { x: "left", y: "bottom" },
  [BOX_HANDLES.LEFT_CENTER]: { x: "left" },
};

/**
 * Resize a two-point box through one of its eight handles: a corner moves two
 * of its sides, a middle one. Each point keeps the sides it had when the drag
 * began (TradingView, 2026-12-23), also when a side crosses the one opposite.
 * With `context.live` the box goes on from where the last move left it: what
 * it grew with Shift stays when the key is released.
 */
export function moveBoxSelectionAnchor(
  originalPoints: Point[],
  anchorIndex: number,
  pointer: Point,
  context?: DrawingAdapterInteractionContext,
): Point[] {
  const [first, second] = originalPoints;
  const sides = HANDLE_SIDES[anchorIndex as BoxHandleIndex];
  const live = context?.live ?? originalPoints;
  const points = live.map((point) => ({ ...point }));
  if (!first || !second || !sides || !Number.isFinite(pointer.time) || !Number.isFinite(pointer.price)) return points;
  // Which of the two points lies on the side that moves; the other one is opposite.
  const x = sides.x && ((sides.x === "left") === (first.time <= second.time) ? 0 : 1);
  const y = sides.y && ((sides.y === "top") === (first.price >= second.price) ? 0 : 1);
  const projection = context?.constrained ? context.projection : undefined;
  const isCorner = x !== undefined && y !== undefined;
  if (projection && !isCorner) {
    const grown = growAcross(points, pointer, x !== undefined ? { axis: "x", index: x } : { axis: "y", index: y! }, projection, context?.barSpacing);
    if (grown) return grown;
  }
  const at = projection && isCorner
    ? squareCorner({ time: points[1 - x].time, price: points[1 - y].price }, pointer, projection) ?? pointer
    : pointer;
  if (x !== undefined) points[x].time = at.time;
  if (y !== undefined) points[y].price = at.price;
  return points;
}

/**
 * Shift on a middle handle: the box also grows the other way, to both sides.
 * TradingView adds what each move of the pointer changes. Sideways the box
 * gets as much higher as it gets wider. Up and down the side goes in steps of
 * a bar, and both ends move out by as many bars. A box pressed flat turns
 * over and grows again.
 */
function growAcross(
  points: readonly Point[],
  pointer: Point,
  { axis, index }: { axis: "x" | "y"; index: 0 | 1 },
  { toX, toY, fromXY }: DrawingTransformProjection,
  barSpacing = 1,
): Point[] | null {
  const [a, b, at] = projectPoints([points[0], points[1], pointer], toX, toY);
  if (!a || !b || !at) return null;
  const now = [a, b] as const;
  /** Which way a point goes when the box grows. */
  const outward = (own: 0 | 1, along: "x" | "y") =>
    Math.sign(now[own][along] - now[1 - own][along]) || (own ? -1 : 1);
  const moved = at[axis] - now[index][axis];
  const next = points.map((point) => ({ ...point }));
  if (axis === "x") {
    next[index].time = pointer.time;
    const by = (moved * outward(index, "x")) / 2;
    for (const own of [0, 1] as const) {
      const level = fromXY(now[own].x, now[own].y + outward(own, "y") * by);
      if (level) next[own].price = level.price;
    }
    return next;
  }
  const step = Math.trunc(moved / barSpacing) * barSpacing;
  const side = fromXY(now[index].x, now[index].y + step);
  if (side) next[index].price = side.price;
  for (const own of [0, 1] as const) {
    const bar = fromXY(now[own].x + outward(own, "x") * step * outward(index, "y"), now[own].y, true);
    if (bar) next[own].time = bar.time;
  }
  return next;
}
