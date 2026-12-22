/**
 * Time cycles (TradingView, measured 2026-12-22): filled semicircles of the
 * two-point width, repeated in both directions over the whole pane. Both
 * points sit on the baseline and share one price.
 */
import type { Drawing } from "@/types";
import { tradingViewDashPattern } from "../../../dashPattern";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";
import type { HitTestProjector } from "../../hittest/HitTestEngine";
import { TOL, defaultMovePoints, registerTool, type DrawingToolPlugin } from "../ToolRegistry";
import { paneRight } from "./axisLabels";
import { fullViewportBounds, projectTwoPoints, twoPointAnchorHits, type Segment } from "./lineGeometry";
import { repetitionRange } from "./repeatingGeometry";
import { fillCurrentPath, handles, shapeBackground } from "./shared";

/** The first cycle: both handles on the baseline of point 1. */
function firstCycle(d: Drawing, toX: HitTestProjector, toY: HitTestProjector): Segment | null {
  const projected = projectTwoPoints(d, toX, toY);
  return projected && { a: projected.a, b: { x: projected.b.x, y: projected.a.y } };
}

const LINE_STYLES = { solid: 0, dotted: 1, dashed: 2 } as const;

const timeCycles: DrawingToolPlugin = {
  tool: "timeCycles",
  minPoints: 2,
  previewHidesLiveHandle: true,
  hoverHandles: true,
  render(g, d, proj, selected) {
    const cycle = firstCycle(d, proj.toX, proj.toY);
    if (!cycle) return;
    const { a, b } = cycle;
    const width = Math.abs(b.x - a.x);
    const left = Math.min(a.x, b.x);
    const range = repetitionRange(left, width, -width, paneRight(proj));
    g.save();
    if (range) {
      g.beginPath();
      for (let index = range.first; index <= range.last; index++) {
        const x = left + index * width;
        g.moveTo(x, a.y);
        g.arc(x + width / 2, a.y, width / 2, Math.PI, 0);
      }
      fillCurrentPath(g, shapeBackground(d), resolveDrawingProperty(d, "opacity"));
      g.setLineDash(tradingViewDashPattern(g.lineWidth, LINE_STYLES[d.lineStyle ?? "solid"]));
      g.stroke();
    }
    if (selected) handles(g, [a, b]);
    g.restore();
  },
  renderHoverOverlay(g, d, proj) {
    const cycle = firstCycle(d, proj.toX, proj.toY);
    if (cycle) handles(g, [cycle.a, cycle.b]);
  },
  hitTest(d, px, py, toX, toY) {
    const cycle = firstCycle(d, toX, toY);
    if (!cycle) return [];
    const { a, b } = cycle;
    const anchors = twoPointAnchorHits(d, cycle, px, py);
    const width = Math.abs(b.x - a.x);
    if (width < 0.5 || py > a.y + TOL) return anchors;
    // Only the arc is clickable: neither the fill nor the open baseline is.
    const left = Math.min(a.x, b.x);
    const center = left + (Math.floor((px - left) / width) + 0.5) * width;
    const distance = Math.abs(Math.hypot(px - center, Math.min(0, py - a.y)) - width / 2);
    return distance < TOL ? [...anchors, { drawing: d, target: "body", distance }] : anchors;
  },
  getAnchors(d, toX, toY) {
    const cycle = firstCycle(d, toX, toY);
    if (!cycle) return [];
    return [
      { index: 0, ...cycle.a, target: "p1" },
      { index: 1, ...cycle.b, target: "p2" },
    ];
  },
  // Either handle carries the baseline: both points keep one price.
  moveAnchor: (points, index, pointer) => points.map((point, at) => ({
    time: at === index ? pointer.time : point.time,
    price: pointer.price,
  })),
  movePoints: defaultMovePoints,
  boundingBox: fullViewportBounds,
};

registerTool(timeCycles);
