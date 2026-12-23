/**
 * TradingView's Ellipse, Rotated rectangle and Arc are the same three points
 * (measured 2026-12-22): both ends of an axis, then a point whose distance to
 * that axis is half the width. The outline and the handles across the axis are
 * all that differs between them. An Arc stands on one side of its axis.
 */
import type { Drawing, Point } from "@/types";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import type { Projector } from "../../drawingRenderer";
import {
  type Anchor,
  type DrawingToolPlugin,
  type DrawingTransformProjection,
  HANDLE_RADIUS,
  LINE_REACH,
  TOL,
  defaultMoveAnchor,
  defaultMovePoints,
  pointDist,
} from "../ToolRegistry";
import { applyStyle, fillCurrentPath, handle, shapeFill, strokeCurrentPath } from "./shared";
import { attachText, readingAngle, shapeTextPlacement } from "./attachedText";
import { boundsFromPoints, midpoint, projectPoints, strokeReach, type XY } from "./shapeGeometry";

export interface AxisShape {
  readonly a: XY;
  readonly b: XY;
  readonly center: XY;
  /** Unit vector across the axis. */
  readonly normal: XY;
  /** Half the length along the axis. */
  readonly along: number;
  /** Half the width across the axis; null until the third point is placed. */
  readonly across: number | null;
  /** `across` with the side of the third point: negative against the normal. */
  readonly offset: number;
}

interface AxisShapeOptions {
  readonly tool: "ellipse" | "rotatedRect" | "arc";
  readonly previewHandles: DrawingToolPlugin["previewHandles"];
  /** Handles after the two axis ends; each one changes the width. */
  readonly widthHandles: (shape: AxisShape) => XY[];
  /** The outline, from the third point on. */
  readonly trace: (g: CanvasRenderingContext2D, shape: AxisShape) => void;
  readonly outlineDistance: (shape: AxisShape, at: XY) => number;
  /**
   * The same on the circle the outline was stretched from. TradingView's mouse
   * reaches `LINE_REACH` there, so more over a tall Arc than over a flat one.
   */
  readonly circleDistance?: (shape: AxisShape, at: XY) => number;
  /** Whether a point is in the outline: only for a shape that carries text. */
  readonly contains?: (shape: AxisShape, at: XY) => boolean;
  /** Points whose bounding box holds the outline. */
  readonly extremes: (shape: AxisShape) => XY[];
  /** Line width of the axis shown until the third point. */
  readonly axisWidth: (d: Drawing) => number;
  /** Old drawings measured the whole width from the first side. */
  readonly widthFromSide?: (d: Drawing) => boolean;
  /** The third point stays where it was put; else it goes over the middle of the axis. */
  readonly freeSidePoint?: boolean;
  /** Shift gives the width the length of the axis: a circle. */
  readonly roundWithShift?: boolean;
  /**
   * An open line on the side of its third point. TradingView paints its
   * background over the line.
   */
  readonly oneSided?: boolean;
}

/** Signed distance of a point from the axis. */
const offsetAcross = (from: XY, normal: XY, at: XY) =>
  (at.x - from.x) * normal.x + (at.y - from.y) * normal.y;

/** The point `width` away from `at`, across the axis. */
export const acrossFrom = (at: XY, normal: XY, width: number): XY => ({
  x: at.x + normal.x * width,
  y: at.y + normal.y * width,
});

/** A point as distances along the axis, from the centre, and across it. */
export const onAxes = ({ center, normal }: AxisShape, at: XY): XY => {
  const dx = at.x - center.x, dy = at.y - center.y;
  return { x: dx * normal.y - dy * normal.x, y: dx * normal.x + dy * normal.y };
};

function axisNormal(a: XY, b: XY): XY {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
}

export function axisShape(a: XY, b: XY, side: XY | null = null, fromSide = false): AxisShape {
  const normal = axisNormal(a, b);
  const offset = side ? offsetAcross(a, normal, side) : 0;
  const shift = fromSide ? offset / 2 : 0;
  const ends = [acrossFrom(a, normal, shift), acrossFrom(b, normal, shift)] as const;
  return {
    a: ends[0],
    b: ends[1],
    center: midpoint(...ends),
    normal,
    along: Math.hypot(b.x - a.x, b.y - a.y) / 2,
    across: side ? Math.abs(offset) - Math.abs(shift) : null,
    offset,
  };
}

export function createAxisShapeTool(options: AxisShapeOptions): Omit<DrawingToolPlugin, "minPoints" | "maxPoints"> {
  const project = (d: Drawing, toX: HitTestProjector, toY: HitTestProjector): AxisShape | null => {
    const [a, b, side] = projectPoints(d.points.slice(0, 3), toX, toY);
    return a && b ? axisShape(a, b, side ?? null, options.widthFromSide?.(d) ?? false) : null;
  };
  const handlesOf = (shape: AxisShape): XY[] => [
    shape.a,
    shape.b,
    ...(shape.across == null ? [] : options.widthHandles(shape)),
  ];
  const getAnchors = (d: Drawing, toX: HitTestProjector, toY: HitTestProjector): Anchor[] => {
    const shape = project(d, toX, toY);
    return shape
      ? handlesOf(shape).map((at, index) => ({ index, x: at.x, y: at.y, target: `p${index}` as const }))
      : [];
  };

  return {
    tool: options.tool,
    mouseReach: strokeReach,
    ...(options.roundWithShift ? {
      shiftPoint(placed: readonly Point[], _pointer: Point, { toX, toY, fromXY }: DrawingTransformProjection) {
        const [a, b] = projectPoints(placed, toX, toY);
        if (!a || !b) return null;
        const { center, normal, along } = axisShape(a, b);
        const at = acrossFrom(center, normal, along);
        return fromXY(at.x, at.y);
      },
    } : {}),
    previewHandles: options.previewHandles,
    render(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, selected: boolean) {
      const shape = project(d, proj.toX, proj.toY);
      if (!shape) return;
      g.save();
      applyStyle(g, d.lineStyle);
      g.beginPath();
      if (shape.across == null) {
        g.lineWidth = options.axisWidth(d);
        g.moveTo(shape.a.x, shape.a.y);
        g.lineTo(shape.b.x, shape.b.y);
        strokeCurrentPath(g, d.lineStyle);
      } else {
        const fill = () => fillCurrentPath(g, shapeFill(d), resolveDrawingProperty(d, "opacity") ?? 0.2);
        options.trace(g, shape);
        if (!options.oneSided) fill();
        strokeCurrentPath(g, d.lineStyle, options.oneSided ? "butt" : undefined);
        if (options.oneSided) fill();
      }
      g.restore();
      const { across } = shape;
      if (across != null) {
        attachText(g, d, () => shapeTextPlacement(d, {
          ...shape.center,
          width: shape.along * 2,
          height: across * 2,
          angle: readingAngle(shape.a, shape.b),
        })).paint();
      }
      if (selected) handlesOf(shape).forEach((at) => handle(g, at.x, at.y));
    },
    hitTest(d, px, py, toX, toY): HitResult[] {
      const shape = project(d, toX, toY);
      if (!shape) return [];
      const hits: HitResult[] = handlesOf(shape).flatMap((at, index) => {
        const distance = pointDist(px, py, at.x, at.y);
        return distance <= HANDLE_RADIUS
          ? [{ drawing: d, target: `p${index}` as const, anchorIndex: index, distance }]
          : [];
      });
      const at = { x: px, y: py };
      const distance = options.outlineDistance(shape, at);
      const round = shape.across == null ? undefined : options.circleDistance?.(shape, at);
      // On the line itself it is always hit, however flat the shape.
      const reach = round === undefined ? undefined : round <= LINE_REACH ? distance : 1;
      if (distance < TOL || reach === distance) hits.push({ drawing: d, target: "body", distance, reach });
      return hits;
    },
    isInside(d, px, py, toX, toY) {
      const shape = options.contains && project(d, toX, toY);
      return !!shape && options.contains!(shape, { x: px, y: py });
    },
    movePoints: defaultMovePoints,
    /**
     * An axis end keeps the width it has on screen; every other handle sets
     * the width to its distance from the axis. Both are pixel distances, so
     * they need the projection the drag runs on.
     */
    moveAnchor(points, index, pointer, context): Point[] {
      const { projection, drawing } = context ?? {};
      const at = projection && projectPoints([pointer], projection.toX, projection.toY)[0];
      const shape = projection && project({ ...drawing, points } as Drawing, projection.toX, projection.toY);
      if (!at || !shape) return defaultMoveAnchor(points, Math.min(index, 2), pointer);
      const a = index === 0 ? at : shape.a;
      const b = index === 1 ? at : shape.b;
      const normal = axisNormal(a, b);
      const reach = index > 1 ? offsetAcross(a, normal, at) : shape.offset;
      const isRound = options.roundWithShift && index < 2 && context?.constrained;
      const width = isRound
        ? axisShape(a, b).along
        : options.oneSided ? reach : index > 1 ? Math.abs(reach) : shape.across ?? 0;
      const store = (point: XY, fallback: Point) => projection.fromXY(point.x, point.y) ?? fallback;
      if (drawing && options.widthFromSide?.(drawing)) {
        return [
          store(acrossFrom(a, normal, -width), points[0]),
          store(acrossFrom(b, normal, -width), points[1]),
          store(acrossFrom(b, normal, width), points[2] ?? pointer),
        ];
      }
      if (index > 1 && options.freeSidePoint) return [points[0], points[1], pointer];
      const ends = points.slice(0, 2).map((point, end) => (end === index ? pointer : point));
      if (!points[2]) return ends;
      if (!options.freeSidePoint) return [...ends, store(acrossFrom(midpoint(a, b), normal, width), points[2])];
      // TradingView lays the free point beside the first one, on its bar.
      const side = acrossFrom(a, normal, -width);
      return [...ends, projection.fromXY(side.x, side.y, true) ?? points[2]];
    },
    getAnchors,
    boundingBox(d, toX, toY) {
      const shape = project(d, toX, toY);
      return shape
        ? boundsFromPoints(
            shape.across == null ? [shape.a, shape.b] : options.extremes(shape),
            Math.max(1, d.lineWidth / 2),
          )
        : null;
    },
  };
}
