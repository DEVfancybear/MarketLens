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
import {
  ANGLE_RADIUS,
  angleDeg,
  canvasFont,
  formatAngle,
  handle,
  pathEnds,
  strokeAngle,
  strokeLineEnds,
  smallHandle,
  strokeRunning,
} from "./shared";
import { attachText, drawLabel, levelAt, lineTextPlacement } from "./attachedText";
import { drawPriceAxisValueLabel, paneEdges } from "./axisLabels";
import { renderLineStatsPanel } from "./lineStats";
import {
  type Segment,
  extendInPane,
  extendSegment,
  finiteSegmentBodyHits,
  fullViewportBounds,
  projectTwoPoints,
  twoPointAnchorHits,
  twoPointAnchors,
  twoPointBounds,
} from "./lineGeometry";

type LineExtension = NonNullable<Drawing["extend"]>;

/** Room between the angle's arc and its label. */
const ANGLE_GAP = 5;

function lineExtension(d: Drawing): LineExtension {
  return resolveDrawingProperty(d, "extend") ?? "none";
}

/** Trend angle: the dotted corner at the first point and the angle beside it. */
function renderAngle(g: CanvasRenderingContext2D, d: Drawing, { a, b }: Segment) {
  const font = { size: resolveDrawingProperty(d, "fontSize") ?? 12, bold: d.bold, italic: d.italic };
  strokeAngle(g, a, b, d.color);
  g.save();
  g.fillStyle = d.color;
  g.font = canvasFont(font.size, font);
  drawLabel(g, formatAngle(angleDeg(a.x, a.y, b.x, b.y)), font, levelAt(a.x + ANGLE_RADIUS + ANGLE_GAP, a.y, 0, 0.5));
  g.restore();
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
      const rendered = extendInPane(anchors, lineExtension(d), paneEdges(proj));
      const text = attachText(g, d, () => lineTextPlacement(d, anchors.a, anchors.b));
      g.save();
      text.strokeAround(() => strokeRunning(g, rendered, anchors.a, d.lineStyle));
      g.restore();
      // The ends stay on the anchors when the line is extended past them.
      strokeLineEnds(g, d, pathEnds([anchors.a, anchors.b]), d.lineWidth || 2);
      if (decoration === "angle") renderAngle(g, d, anchors);
      text.paint();

      if (resolveDrawingProperty(d, "showPriceLabels")) {
        drawPriceAxisValueLabel(g, d, d.points[0].price, d.color, proj, anchors.a.y);
        drawPriceAxisValueLabel(g, d, d.points[1].price, d.color, proj, anchors.b.y);
      }
      const alwaysShowStats =
        resolveDrawingProperty(d, "alwaysShowLineStats") ?? d.showStats === true;
      if (selected || alwaysShowStats) renderLineStatsPanel(g, d, anchors, proj);
      if (selected) {
        if (resolveDrawingProperty(d, "showMidpoint") === true) {
          smallHandle(g, (anchors.a.x + anchors.b.x) / 2, (anchors.a.y + anchors.b.y) / 2);
        }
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
