/**
 * TradingView's Ellipse and Rotated rectangle are the same three points
 * (measured 2026-12-22): both ends of the middle axis, then a point whose
 * distance to that axis is half the width. The outline and the handles across
 * the axis are all that differs between them.
 */
import type { Drawing, Point } from "@/types";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import type { Projector } from "../../drawingRenderer";
import {
  type Anchor,
  type DrawingToolPlugin,
  HANDLE_RADIUS,
  TOL,
  defaultMoveAnchor,
  defaultMovePoints,
  pointDist,
} from "../ToolRegistry";
import { applyStyle, handle, readingAngle, renderShapeText, shapeFill, shapeTextHits, strokeCurrentPath } from "./shared";
import { boundsFromPoints, projectPoints, type XY } from "./shapeGeometry";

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
}

interface AxisShapeOptions {
  readonly tool: "ellipse" | "rotatedRect";
  readonly previewHandles: DrawingToolPlugin["previewHandles"];
  /** Handles after the two axis ends; each one changes the width. */
  readonly widthHandles: (shape: AxisShape) => XY[];
  /** The closed outline, from the third point on. */
  readonly trace: (g: CanvasRenderingContext2D, shape: AxisShape) => void;
  readonly outlineDistance: (shape: AxisShape, at: XY) => number;
  /** Whether a point is in the outline: only for a shape that carries text. */
  readonly contains?: (shape: AxisShape, at: XY) => boolean;
  /** Points whose bounding box holds the outline. */
  readonly extremes: (shape: AxisShape) => XY[];
  /** Line width of the axis shown until the third point. */
  readonly axisWidth: (d: Drawing) => number;
  /** Old drawings measured the whole width from the first side. */
  readonly widthFromSide?: (d: Drawing) => boolean;
}

/** Signed distance of a point from the axis. */
const offsetAcross = (from: XY, normal: XY, at: XY) =>
  (at.x - from.x) * normal.x + (at.y - from.y) * normal.y;

/** The point `width` away from `at`, across the axis. */
export const acrossFrom = (at: XY, normal: XY, width: number): XY => ({
  x: at.x + normal.x * width,
  y: at.y + normal.y * width,
});

const midpoint = (a: XY, b: XY): XY => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function axisNormal(a: XY, b: XY): XY {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
}

function axisShape(a: XY, b: XY, side: XY | null, fromSide: boolean): AxisShape {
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
  const textBox: DrawingToolPlugin["textBox"] = (d, toX, toY) => {
    const shape = project(d, toX, toY);
    if (!shape || shape.across == null) return null;
    return {
      ...shape.center,
      width: shape.along * 2,
      height: shape.across * 2,
      angle: readingAngle(shape.a, shape.b),
    };
  };

  return {
    tool: options.tool,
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
      } else {
        options.trace(g, shape);
        const fill = shapeFill(d);
        if (fill) {
          g.globalAlpha = d.opacity ?? 0.3;
          g.fillStyle = fill;
          g.fill();
          g.globalAlpha = 1;
        }
      }
      strokeCurrentPath(g, d.lineStyle);
      g.restore();
      const box = textBox(d, proj.toX, proj.toY);
      if (box) renderShapeText(g, d, box);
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
      const distance = options.outlineDistance(shape, { x: px, y: py });
      if (distance < TOL) hits.push({ drawing: d, target: "body", distance });
      const box = textBox(d, toX, toY);
      return box ? [...hits, ...shapeTextHits(d, box, px, py)] : hits;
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
      const width = index > 1 ? Math.abs(offsetAcross(a, normal, at)) : shape.across ?? 0;
      const store = (point: XY, fallback: Point) => projection.fromXY(point.x, point.y) ?? fallback;
      if (drawing && options.widthFromSide?.(drawing)) {
        return [
          store(acrossFrom(a, normal, -width), points[0]),
          store(acrossFrom(b, normal, -width), points[1]),
          store(acrossFrom(b, normal, width), points[2] ?? pointer),
        ];
      }
      if (index > 1) return [points[0], points[1], pointer];
      const ends = points.slice(0, 2).map((point, end) => (end === index ? pointer : point));
      return points[2]
        ? [...ends, store(acrossFrom(midpoint(a, b), normal, width), points[2])]
        : ends;
    },
    getAnchors,
    textBox,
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
