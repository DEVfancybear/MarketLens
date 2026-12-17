/**
 * One-point axis line family: Horizontal line, Horizontal ray, Vertical line,
 * Crossline. The manifest's `axisLine` entry declares which axes a tool spans;
 * rendering, hit testing, movement and handles all derive from it.
 */
import type { Drawing, DrawingTool, Point } from "@/types";
import {
  drawingSpansPanes,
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
import { canvasFont, handle, line, renderLineText, squareHandle } from "./shared";
import {
  drawPriceAxisLabel,
  drawTimeAxisLabel,
  paneBottom,
  paneRight,
  timeScaleTop,
} from "./axisLabels";
import {
  fullViewportBounds,
  horizontalBounds,
  horizontalLineBodyHits,
  horizontalRayBodyHits,
  horizontalRayBounds,
  onePointAnchorHits,
  onePointAnchors,
  projectOnePoint,
  verticalBounds,
  verticalLineBodyHits,
} from "./lineGeometry";

/** TradingView parks a full-length line's handle at 90% of the pane. */
const FULL_LINE_HANDLE_RATIO = 0.9;

function renderVerticalText(
  g: CanvasRenderingContext2D,
  d: Drawing,
  x: number,
  proj: Projector,
) {
  const text = d.text?.trim();
  if (!text) return;
  if (d.textOrientation === "horizontal") {
    // Upright text beside the line: vertical alignment picks the height,
    // horizontal alignment the side of the line.
    const bottom = paneBottom(proj);
    const vAlign = resolveDrawingProperty(d, "textVAlign") ?? "middle";
    const hAlign = resolveDrawingProperty(d, "textHAlign") ?? "center";
    g.save();
    g.setLineDash([]);
    g.font = canvasFont(resolveDrawingProperty(d, "fontSize") ?? 14, { bold: d.bold, italic: d.italic });
    g.fillStyle = d.textColor || d.color;
    g.textAlign = hAlign === "left" ? "right" : hAlign === "right" ? "left" : "center";
    g.textBaseline = vAlign === "top" ? "top" : vAlign === "bottom" ? "bottom" : "middle";
    const textX = hAlign === "left" ? x - 6 : hAlign === "right" ? x + 6 : x;
    const textY = vAlign === "top" ? 8 : vAlign === "bottom" ? bottom - 8 : bottom / 2;
    g.fillText(text, textX, textY);
    g.restore();
    return;
  }
  renderLineText(g, d, x, paneBottom(proj), x, 0, false);
}

function createAxisLineTool(tool: DrawingTool): DrawingToolPlugin {
  const axes = getDrawingToolManifestEntry(tool).axisLine ?? {};
  const horizontal = axes.horizontal;
  const vertical = axes.vertical === true;
  // A full-length line has no meaningful anchor on the axis it spans, so only
  // the perpendicular coordinate moves and the handle is purely visual.
  const priceOnly = horizontal === "full" && !vertical;
  const timeOnly = vertical && !horizontal;
  // A vertical line exposes no anchor (manifest handle profile "none"); the
  // others keep their stored point as the anchor for keyboard/coordinate edits.
  const anchored = !timeOnly;
  const crossed = vertical && !!horizontal;

  const constrain = (orig: Point[], next: Point[]): Point[] =>
    next.map((point, index) => ({
      ...point,
      time: priceOnly ? orig[index].time : point.time,
      price: timeOnly ? orig[index].price : point.price,
    }));

  return {
    tool,
    minPoints: 1,
    render(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, selected: boolean) {
      const anchor = projectOnePoint(d, proj.toX, proj.toY);
      const x = anchor?.x ?? proj.toX(d.points[0].time);
      const y = anchor?.y ?? proj.toY(d.points[0].price);
      const right = paneRight(proj);
      const bottom = paneBottom(proj);
      if (horizontal && y != null) {
        const left = horizontal === "ray" ? (x ?? 0) : 0;
        if (horizontal === "full" || x != null) {
          line(g, left, y, right, y);
          if (!crossed) renderLineText(g, d, left, y, right, y, selected);
          if (d.showPriceLabels !== false) drawPriceAxisLabel(g, d, proj, y);
        }
      }
      if (vertical && x != null) {
        // A vertical line runs through every pane, the ones above this one too.
        const spans = drawingSpansPanes(d);
        line(g, x, spans ? proj.top ?? 0 : 0, x, spans ? timeScaleTop(proj) : bottom);
        if (!horizontal) renderVerticalText(g, d, x, proj);
        if (d.showTimeLabel !== false) drawTimeAxisLabel(g, d, proj, x);
      }
      if (!selected) return;
      if (priceOnly && y != null) squareHandle(g, right * FULL_LINE_HANDLE_RATIO, y);
      else if (timeOnly && x != null) squareHandle(g, x, bottom * FULL_LINE_HANDLE_RATIO);
      else if (anchor) handle(g, anchor.x, anchor.y);
    },
    hitTest(
      d: Drawing,
      px: number,
      py: number,
      toX: HitTestProjector,
      toY: HitTestProjector,
    ): HitResult[] {
      const anchor = projectOnePoint(d, toX, toY);
      const x = toX(d.points[0].time);
      const y = toY(d.points[0].price);
      return [
        ...(anchored ? onePointAnchorHits(d, anchor, px, py) : []),
        ...(vertical ? verticalLineBodyHits(d, x, px) : []),
        ...(horizontal === "full" ? horizontalLineBodyHits(d, y, py) : []),
        ...(horizontal === "ray" ? horizontalRayBodyHits(d, anchor, px, py) : []),
      ];
    },
    getAnchors: anchored ? onePointAnchors : () => [],
    movePoints: defaultMovePoints,
    // Point-anchored variants keep the registry's gap-aware default translation.
    ...(!priceOnly && !timeOnly
      ? {}
      : {
          move: (orig: Point[], pointer: Point, dragStart: Point) =>
            constrain(
              orig,
              orig.map((point) => ({
                ...point,
                time: point.time + (pointer.time - dragStart.time),
                price: point.price + (pointer.price - dragStart.price),
              })),
            ),
          moveAnchor: (orig: Point[], _index: number, pointer: Point) =>
            constrain(
              orig,
              orig.map((point) => ({ ...point, time: pointer.time, price: pointer.price })),
            ),
        }),
    boundingBox(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
      if (priceOnly) return horizontalBounds(toY(d.points[0].price));
      if (timeOnly) return verticalBounds(toX(d.points[0].time));
      if (horizontal === "ray" && !vertical) {
        return horizontalRayBounds(projectOnePoint(d, toX, toY));
      }
      return fullViewportBounds();
    },
  };
}

for (const tool of ["horizontal", "horizRay", "vertical", "crossLine"] as const) {
  registerTool(createAxisLineTool(tool));
}
