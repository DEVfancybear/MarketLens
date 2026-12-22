/**
 * Two-point line family: Trendline, Ray, Info line, Extended line, Trend angle
 * and Arrow (a Trendline whose right end is an arrow, tradingview.com 2026-12-14).
 *
 * TradingView implements these as ONE tool whose variants differ only by
 * default properties (extension, statistics) and an optional decoration. The
 * same holds here: the manifest declares each variant's defaults and this
 * factory reads the effective properties, so no behaviour is keyed on a tool id.
 */
import type { Drawing, DrawingTool } from "@/types";
import {
  getDrawingToolManifestEntry,
  resolveDrawingProperty,
} from "../../../../../types/drawingToolManifest";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import type { Projector } from "../../drawingRenderer";
import {
  type DrawingToolPlugin,
  registerTool,
  defaultMovePoints,
} from "../ToolRegistry";
import { angleArc, handle, lineCapOf, paneBackground, pathEnds, strokeLineEnds, strokePath } from "./shared";
import { attachText, lineTextPlacement } from "./attachedText";
import { drawPriceAxisValueLabel } from "./axisLabels";
import { renderLineStatsPanel } from "./lineStats";
import {
  type Segment,
  finiteSegmentBodyHits,
  fullViewportBounds,
  projectTwoPoints,
  raySegment,
  twoPointAnchorHits,
  twoPointAnchors,
  twoPointBounds,
} from "./lineGeometry";

type LineExtension = NonNullable<Drawing["extend"]>;

/** Stretch a segment past its anchors on the requested side(s). */
export function extendSegment(
  segment: Segment,
  extension: LineExtension,
  span?: number,
): Segment {
  if (extension === "none") return segment;
  const forward = extension === "left" ? segment.b : raySegment(segment, span).b;
  const backward = extension === "right"
    ? segment.a
    : raySegment({ a: segment.b, b: segment.a }, span).b;
  return { a: backward, b: forward };
}

function lineExtension(d: Drawing): LineExtension {
  return resolveDrawingProperty(d, "extend") ?? "none";
}

function viewportSpan(segment: Segment, proj: Projector): number {
  return Math.max(
    proj.width,
    proj.height,
    Math.abs(segment.a.x),
    Math.abs(segment.a.y),
    Math.abs(segment.b.x),
    Math.abs(segment.b.y),
  ) + 2000;
}

function createLineTool(tool: DrawingTool): DrawingToolPlugin {
  const decoration = getDrawingToolManifestEntry(tool).lineDecoration;
  return {
    tool,
    minPoints: 2,
    // Trend angle alone shows a handle under the pointer while it is drawn.
    previewHandles: decoration === "angle" ? ["live"] : ["placed"],
    render(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, selected: boolean) {
      const anchors = projectTwoPoints(d, proj.toX, proj.toY);
      if (!anchors) return;
      const rendered = extendSegment(anchors, lineExtension(d), viewportSpan(anchors, proj));
      const text = attachText(g, d, () => lineTextPlacement(d, anchors.a, anchors.b));
      g.save();
      g.lineCap = lineCapOf(d.lineStyle);
      text.strokeAround(() => strokePath(g, [rendered.a, rendered.b]));
      g.restore();
      // The ends stay on the anchors when the line is extended past them.
      strokeLineEnds(g, d, pathEnds([anchors.a, anchors.b]), d.lineWidth || 2);
      if (decoration === "angle") {
        angleArc(g, anchors.a.x, anchors.a.y, anchors.b.x, anchors.b.y, d.color);
      }
      text.paint();

      if (resolveDrawingProperty(d, "showMidpoint") === true) {
        g.save();
        g.setLineDash([]);
        g.fillStyle = paneBackground();
        g.beginPath();
        g.arc((anchors.a.x + anchors.b.x) / 2, (anchors.a.y + anchors.b.y) / 2, 4, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        g.restore();
      }
      if (resolveDrawingProperty(d, "showPriceLabels")) {
        drawPriceAxisValueLabel(g, d, d.points[0].price, d.color, proj, anchors.a.y);
        drawPriceAxisValueLabel(g, d, d.points[1].price, d.color, proj, anchors.b.y);
      }
      const alwaysShowStats =
        resolveDrawingProperty(d, "alwaysShowLineStats") ?? d.showStats === true;
      if (selected || alwaysShowStats) renderLineStatsPanel(g, d, anchors, proj);
      if (selected) {
        handle(g, anchors.a.x, anchors.a.y);
        handle(g, anchors.b.x, anchors.b.y);
      }
    },
    hitTest(
      d: Drawing,
      px: number,
      py: number,
      toX: HitTestProjector,
      toY: HitTestProjector,
    ): HitResult[] {
      const anchors = projectTwoPoints(d, toX, toY);
      if (!anchors) return [];
      return [
        ...twoPointAnchorHits(d, anchors, px, py),
        ...finiteSegmentBodyHits(d, extendSegment(anchors, lineExtension(d)), px, py),
      ];
    },
    getAnchors: twoPointAnchors,
    movePoints: defaultMovePoints,
    boundingBox(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
      // Statistics/angle decorations paint beside the segment, so only a bare
      // finite segment may use its tight box for viewport culling.
      const bare =
        lineExtension(d) === "none" &&
        !decoration &&
        !resolveDrawingProperty(d, "alwaysShowLineStats");
      return bare
        ? twoPointBounds(projectTwoPoints(d, toX, toY))
        : fullViewportBounds();
    },
  };
}

for (const tool of ["trendline", "ray", "infoLine", "extendedLine", "trendAngle", "arrow"] as const) {
  registerTool(createLineTool(tool));
}
