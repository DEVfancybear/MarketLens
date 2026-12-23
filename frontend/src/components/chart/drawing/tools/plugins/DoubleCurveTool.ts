/**
 * Double curve: an S through two points between its ends. TradingView weighs
 * the chord's middle 0.66 and 1.34 from the corner of the pane, so the same
 * two clicks bend a little differently elsewhere on the chart (2026-12-23).
 * Until then the tool took four clicks for a cubic with two control points.
 */
import { registerTool } from "../ToolRegistry";
import { createOpenCurveTool } from "./openCurve";
import { curveThrough, midpoint, type Bezier } from "./shapeGeometry";

registerTool(createOpenCurveTool({
  tool: "doubleCurve",
  between(a, b) {
    const middle = midpoint(a, b);
    const aside = { x: -0.15 * (b.y - a.y), y: 0.15 * (b.x - a.x) };
    return [
      { x: 0.66 * middle.x + aside.x, y: 0.66 * middle.y + aside.y },
      { x: 1.34 * middle.x - aside.x, y: 1.34 * middle.y - aside.y },
    ];
  },
  legacyCurve: (points) => (points.length === 4 ? [points as unknown as Bezier] : curveThrough(points)),
}));
