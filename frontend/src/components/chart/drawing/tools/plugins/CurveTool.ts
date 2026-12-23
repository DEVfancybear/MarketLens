/**
 * Curve: a parabola. Its third point lies on it, 15% of the chord off the
 * middle, turned clockwise on screen (TradingView, 2026-12-03). Curves drawn
 * before that kept every click and only lean on the ones between their ends.
 */
import { registerTool } from "../ToolRegistry";
import { createOpenCurveTool } from "./openCurve";
import { curveAlong, curveThrough } from "./shapeGeometry";

registerTool(createOpenCurveTool({
  tool: "curve",
  between: (a, b) => [{
    x: (a.x + b.x) / 2 - 0.15 * (b.y - a.y),
    y: (a.y + b.y) / 2 + 0.15 * (b.x - a.x),
  }],
  legacyCurve: (points) => (points.length === 3 ? curveThrough(points) : curveAlong(points)),
}));
