/** Rotated rectangle: the line between two opposite sides, then half their length. */
import { distToSegment, registerTool } from "../ToolRegistry";
import { acrossFrom, createAxisShapeTool, type AxisShape } from "./axisShape";
import type { XY } from "./shapeGeometry";

/** Corners in drawing order: both of the first side, then of the second. */
function corners({ a, b, normal, across }: AxisShape): [XY, XY, XY, XY] {
  const width = across ?? 0;
  return [
    acrossFrom(a, normal, -width),
    acrossFrom(a, normal, width),
    acrossFrom(b, normal, width),
    acrossFrom(b, normal, -width),
  ];
}

registerTool({
  ...createAxisShapeTool({
    tool: "rotatedRect",
    previewHandles: ["live", "own"],
    widthHandles: corners,
    trace(g, shape) {
      const [first, ...rest] = corners(shape);
      g.moveTo(first.x, first.y);
      rest.forEach((corner) => g.lineTo(corner.x, corner.y));
      g.closePath();
    },
    outlineDistance(shape, at) {
      if (shape.across == null) return distToSegment(at.x, at.y, shape.a.x, shape.a.y, shape.b.x, shape.b.y);
      const outline = corners(shape);
      return Math.min(...outline.map((from, index) => {
        const to = outline[(index + 1) % outline.length];
        return distToSegment(at.x, at.y, from.x, from.y, to.x, to.y);
      }));
    },
    extremes: corners,
    axisWidth: () => 1,
    freeSidePoint: true,
    // Drawings saved before 2026-12-22 have no `widthOrigin`.
    widthFromSide: (d) => d.widthOrigin !== "axis",
  }),
  minPoints: 2,
  maxPoints: 3,
});
