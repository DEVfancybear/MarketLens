/**
 * RectangleTool — renders and hit-tests a two-point rectangle (supply/demand zone).
 */
import type { Drawing } from "@/types";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import type { Projector } from "../../drawingRenderer";
import {
  type DrawingToolPlugin, registerTool, defaultMovePoints,
  TOL, distToRect, distToRectOutline,
} from "../ToolRegistry";
import {
  BOX_CORNER_HANDLE_IDS,
  boxSelectionAnchorHits,
  boxSelectionAnchors,
  moveBoxSelectionAnchor,
} from "../boxSelectionHandles";
import {
  handle,
  shapeFill,
  squareHandle,
  applyStyle,
  fillCurrentPath,
  line,
  lineCapOf,
  onPixels,
} from "./shared";
import { outlineReach } from "./shapeGeometry";
import { squareCorner } from "./lineGeometry";
import { attachText, shapeTextPlacement } from "./attachedText";

const EVERYWHERE = { left: -100000, right: 100000 };

/** Left and right side of the box; an extended one ends at the edge given. */
function projectedHorizontalBounds(d: Drawing, x1: number, x2: number, edges = EVERYWHERE) {
  return {
    left: d.extend === "left" || d.extend === "both" ? edges.left : Math.min(x1, x2),
    right: d.extend === "right" || d.extend === "both" ? edges.right : Math.max(x1, x2),
  };
}

/**
 * The box as TradingView draws it (2026-12-23): on whole pixels, and with an
 * extended side just outside the pane, so that its line does not show.
 */
function boxSides(d: Drawing, { x1, y1, x2, y2 }: Record<"x1" | "y1" | "x2" | "y2", number>, paneWidth: number) {
  const pen = d.lineWidth;
  return {
    ...projectedHorizontalBounds(d, Math.round(x1), Math.round(x2), { left: -pen, right: paneWidth + pen + 2 }),
    top: Math.round(Math.min(y1, y2)),
    bottom: Math.round(Math.max(y1, y2)),
  };
}

function paintBox(g: CanvasRenderingContext2D, d: Drawing, { left, right, top, bottom }: ReturnType<typeof boxSides>) {
  const pen = d.lineWidth, half = pen / 2;
  const [x, y] = [onPixels(left, pen), onPixels(top, pen)];
  const width = right - left, height = bottom - top;
  const dashed = lineCapOf(d.lineStyle) === "butt";
  // The background ends where a solid border begins, and lies under a dashed one.
  const inset = dashed ? -half : half;
  g.save();
  g.beginPath();
  g.rect(x + inset, y + inset, width - 2 * inset, height - 2 * inset);
  fillCurrentPath(g, shapeFill(d), resolveDrawingProperty(d, "opacity") ?? 0.2);
  if (d.showMiddleLine) {
    g.save();
    g.strokeStyle = d.middleLineColor || d.color;
    g.lineWidth = d.middleLineWidth ?? 1;
    applyStyle(g, d.middleLineStyle ?? "dashed");
    const middle = onPixels(Math.floor((top + bottom) / 2), g.lineWidth);
    line(g, left, middle, right, middle);
    g.restore();
  }
  if (dashed) {
    // Each side counts its dashes from its own start.
    line(g, x, y, x + width, y);
    line(g, x, y + height, x + width, y + height);
    line(g, x, y, x, y + height);
    line(g, x + width, y, x + width, y + height);
  } else {
    g.strokeRect(x, y, width, height);
  }
  g.restore();
}

const plugin: DrawingToolPlugin = {
  tool: "rectangle",
  mouseReach: outlineReach,
  previewHandles: ["own"],
  minPoints: 2,
  render(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, selected: boolean) {
    const x1 = proj.toX(d.points[0].time), y1 = proj.toY(d.points[0].price);
    const x2 = proj.toX(d.points[1].time), y2 = proj.toY(d.points[1].price);
    if (x1 == null || y1 == null || x2 == null || y2 == null) return;
    paintBox(g, d, boxSides(d, { x1, y1, x2, y2 }, proj.width));
    const { left, right } = projectedHorizontalBounds(d, x1, x2, { left: 0, right: proj.width });
    attachText(g, d, () => shapeTextPlacement(d, {
      x: (left + right) / 2, y: (y1 + y2) / 2, width: right - left, height: Math.abs(y2 - y1),
    })).paint();
    if (selected) {
      for (const anchor of boxSelectionAnchors(d, proj.toX, proj.toY)) {
        if (anchor.x == null || anchor.y == null) continue;
        if (BOX_CORNER_HANDLE_IDS.has(anchor.index)) {
          handle(g, anchor.x, anchor.y, d.color);
        } else {
          squareHandle(g, anchor.x, anchor.y, d.color);
        }
      }
    }
  },
  hitTest(d: Drawing, px: number, py: number, toX: HitTestProjector, toY: HitTestProjector): HitResult[] {
    const x1 = toX(d.points[0].time), y1 = toY(d.points[0].price);
    const x2 = toX(d.points[1].time), y2 = toY(d.points[1].price);
    if (x1 == null || y1 == null || x2 == null || y2 == null) return [];
    const results = boxSelectionAnchorHits(d, px, py, toX, toY);
    const { left, right } = projectedHorizontalBounds(d, x1, x2);
    const middle = (y1 + y2) / 2;
    const distance = Math.min(
      distToRectOutline(px, py, left, y1, right, y2),
      d.showMiddleLine && px >= left && px <= right ? Math.abs(py - middle) : Infinity,
    );
    if (distance < TOL) results.push({ drawing: d, target: "body", distance });
    return results;
  },
  isInside(d, px, py, toX, toY) {
    const box = plugin.boundingBox(d, toX, toY);
    return !!box && distToRect(px, py, box.x, box.y, box.x + box.w, box.y + box.h) === 0;
  },
  movePoints: defaultMovePoints,
  moveAnchor: moveBoxSelectionAnchor,
  /** A square. */
  shiftPoint: ([corner], pointer, projection) => (corner ? squareCorner(corner, pointer, projection) : null),
  getAnchors: boxSelectionAnchors,
  boundingBox(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
    const x1 = toX(d.points[0].time), y1 = toY(d.points[0].price);
    const x2 = toX(d.points[1].time), y2 = toY(d.points[1].price);
    if (x1 == null || y1 == null || x2 == null || y2 == null) return null;
    const { left, right } = projectedHorizontalBounds(d, x1, x2);
    return {
      x: left,
      y: Math.min(y1, y2),
      w: right - left,
      h: Math.abs(y2 - y1),
    };
  },
};

registerTool(plugin);
