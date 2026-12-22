/**
 * Cyclic lines (Fib Time Zone lives in FibTimeTools.ts). TradingView, measured
 * 2026-12-22: solid lines over the pane from point 1 in the direction of point
 * 2, plus a grey dashed guide that always joins the two points.
 */
import { tradingViewDashPattern } from "../../../dashPattern";
import { TOL, defaultMovePoints, registerTool, type DrawingToolPlugin } from "../ToolRegistry";
import { paneBottom, paneRight } from "./axisLabels";
import { finiteSegmentBodyHits, fullViewportBounds, projectTwoPoints, twoPointAnchorHits } from "./lineGeometry";
import { repetitionRange } from "./repeatingGeometry";
import { handles, strokePath } from "./shared";

const GUIDE_COLOR = "#808080";

const cyclicLines: DrawingToolPlugin = {
  tool: "cyclicLines",
  minPoints: 2,
  hoverHandles: true,
  render(g, d, proj, selected) {
    const source = projectTwoPoints(d, proj.toX, proj.toY);
    if (!source) return;
    const { a, b } = source;
    const step = b.x - a.x;
    const range = repetitionRange(a.x, step, -d.lineWidth, paneRight(proj) + d.lineWidth);
    g.save();
    if (range) {
      const bottom = paneBottom(proj);
      g.beginPath();
      for (let index = Math.max(0, range.first); index <= range.last; index++) {
        g.moveTo(a.x + step * index, 0);
        g.lineTo(a.x + step * index, bottom);
      }
      g.stroke();
    }
    g.strokeStyle = GUIDE_COLOR;
    g.lineWidth = 1;
    g.setLineDash(tradingViewDashPattern(1, 2));
    strokePath(g, [a, b]);
    if (selected) handles(g, [a, b]);
    g.restore();
  },
  renderHoverOverlay(g, d, proj) {
    const source = projectTwoPoints(d, proj.toX, proj.toY);
    if (source) handles(g, [source.a, source.b]);
  },
  hitTest(d, px, py, toX, toY) {
    const source = projectTwoPoints(d, toX, toY);
    if (!source) return [];
    const hits = [...twoPointAnchorHits(d, source, px, py), ...finiteSegmentBodyHits(d, source, px, py)];
    const step = source.b.x - source.a.x;
    if (Math.abs(step) < 0.5) return hits;
    const index = Math.max(0, Math.round((px - source.a.x) / step));
    const distance = Math.abs(px - (source.a.x + step * index));
    return distance < TOL ? [...hits, { drawing: d, target: "body", distance }] : hits;
  },
  movePoints: defaultMovePoints,
  boundingBox: fullViewportBounds,
};

registerTool(cyclicLines);
