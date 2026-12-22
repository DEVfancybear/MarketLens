/** Ellipse: one axis from end to end, then half the length of the other. */
import { registerTool } from "../ToolRegistry";
import { acrossFrom, createAxisShapeTool, type AxisShape } from "./axisShape";
import { ellipseDistance, type XY } from "./shapeGeometry";

/** A point as distances along and across the axis, from the centre. */
const onAxes = ({ center, normal }: AxisShape, at: XY): XY => {
  const dx = at.x - center.x, dy = at.y - center.y;
  return { x: dx * normal.y - dy * normal.x, y: dx * normal.x + dy * normal.y };
};

/** Direction of the axis on screen (its normal is a quarter turn from it). */
const axisAngle = ({ normal }: AxisShape) => Math.atan2(-normal.x, normal.y);

registerTool({
  ...createAxisShapeTool({
    tool: "ellipse",
    previewHandles: ["placed", "own"],
    widthHandles: ({ center, normal, across }) => [
      acrossFrom(center, normal, across ?? 0),
      acrossFrom(center, normal, -(across ?? 0)),
    ],
    trace(g, shape) {
      g.ellipse(shape.center.x, shape.center.y, shape.along, shape.across ?? 0, axisAngle(shape), 0, Math.PI * 2);
    },
    outlineDistance(shape, at) {
      const { x, y } = onAxes(shape, at);
      return ellipseDistance(x, y, shape.along, shape.across ?? 0);
    },
    contains(shape, at) {
      const { x, y } = onAxes(shape, at);
      return !!shape.across && Math.hypot(x / shape.along, y / shape.across) <= 1;
    },
    extremes({ center, normal, along, across }) {
      const reach: XY = {
        x: Math.hypot(along * normal.y, (across ?? 0) * normal.x),
        y: Math.hypot(along * normal.x, (across ?? 0) * normal.y),
      };
      return [
        { x: center.x - reach.x, y: center.y - reach.y },
        { x: center.x + reach.x, y: center.y + reach.y },
      ];
    },
    axisWidth: (d) => d.lineWidth,
  }),
  minPoints: 3,
  maxPoints: 3,
  previewPoints: 2,
});
