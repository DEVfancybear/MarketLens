/**
 * Arc: two ends and how high it stands over the middle between them. Its
 * outline is a sixth of a circle, stretched to that height (TradingView,
 * 2026-12-23).
 */
import { registerTool } from "../ToolRegistry";
import { acrossFrom, createAxisShapeTool, onAxes, type AxisShape } from "./axisShape";
import { distanceToLines, type XY } from "./shapeGeometry";

/** Half the angle the arc spans on its circle, whose radius is the distance between the ends. */
const HALF_ANGLE = Math.PI / 6;
const STEPS = 48;

/** Radius across the axis of the ellipse the arc is part of, towards its third point. */
const reach = ({ offset }: AxisShape) => offset / (1 - Math.cos(HALF_ANGLE));

const outline = (shape: AxisShape): XY[] => Array.from({ length: STEPS + 1 }, (_, step) => {
  const angle = HALF_ANGLE * ((2 * step) / STEPS - 1);
  const along = 2 * shape.along * Math.sin(angle);
  const base = { x: shape.center.x + shape.normal.y * along, y: shape.center.y - shape.normal.x * along };
  return acrossFrom(base, shape.normal, reach(shape) * (Math.cos(angle) - Math.cos(HALF_ANGLE)));
});

registerTool({
  ...createAxisShapeTool({
    tool: "arc",
    oneSided: true,
    previewHandles: ["placed", "own"],
    widthHandles: ({ center, normal, offset }) => [acrossFrom(center, normal, offset)],
    trace(g, shape) {
      const center = acrossFrom(shape.center, shape.normal, -reach(shape) * Math.cos(HALF_ANGLE));
      const side = shape.offset < 0 ? -1 : 1;
      const top = Math.atan2(side * shape.normal.y, side * shape.normal.x);
      g.ellipse(
        center.x, center.y, Math.abs(reach(shape)), 2 * shape.along, top, -HALF_ANGLE, HALF_ANGLE,
      );
    },
    outlineDistance: (shape, at) =>
      distanceToLines(shape.across == null ? [shape.a, shape.b] : outline(shape), at.x, at.y),
    circleDistance(shape, at) {
      const { x, y } = onAxes(shape, at);
      const radius = 2 * shape.along;
      const height = y / ((reach(shape) || 1) / radius) + radius * Math.cos(HALF_ANGLE);
      return Math.abs(x) <= shape.along ? Math.abs(Math.hypot(x, height) - radius) : Infinity;
    },
    extremes: outline,
    axisWidth: (d) => d.lineWidth,
  }),
  minPoints: 2,
  maxPoints: 3,
});
