/**
 * Price range, Date range and Date and price range (TradingView "Measurers"),
 * matched against tradingview.com on 2026-12-03:
 * - Price range: fill between the two prices, horizontal lines at both
 *   prices, a vertical arrow at the centre from point 1 to point 2, optional
 *   left/right extension of lines and fill.
 * - Date range: fill between the two times, vertical edges at both times, a
 *   horizontal arrow at the centre, optional top/bottom extension.
 * - Date and price range: fill, both arrows, no edges, optional border.
 * The info label (enabled `rangeStats`) is a dark rounded box centred on the
 * range, above it when point 2 is above point 1, below otherwise. Custom text
 * sits centred just above the range's middle.
 */
import type { Drawing, DrawingTool, RangeStat } from "@/types";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";
import type { Projector } from "../../drawingRenderer";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import {
  TOL,
  defaultMovePoints,
  distToRect,
  distToRectOutline,
  distToSegment,
  registerTool,
  type DrawingToolPlugin,
} from "../ToolRegistry";
import { paneBottom, paneRight } from "./axisLabels";
import { drawLabelBox, measureLabelBox, rangeStatLines } from "./measureLabels";
import { canvasFont, handle, strokeArrowHead } from "./shared";
import { projectTwoPoints, twoPointAnchors, twoPointAnchorHits } from "./lineGeometry";

type RangeKind = "price" | "date" | "both";
const EXTENDED_RANGE_SPAN = 100_000;
const LABEL_GAP = 8;
/** Shorter ranges, in line widths, have no arrow head. */
const ARROW_MIN_WIDTHS = 15;

interface RangeViewport {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function bounds(d: Drawing, toX: HitTestProjector, toY: HitTestProjector, kind: RangeKind, viewport?: RangeViewport) {
  const segment = projectTwoPoints(d, toX, toY);
  if (!segment) return null;
  const left = Math.min(segment.a.x, segment.b.x);
  const right = Math.max(segment.a.x, segment.b.x);
  const top = Math.min(segment.a.y, segment.b.y);
  const bottom = Math.max(segment.a.y, segment.b.y);
  // Extended edges (Price range left/right, Date range top/bottom).
  let fillLeft = left;
  let fillRight = right;
  let fillTop = top;
  let fillBottom = bottom;
  if (kind === "price") {
    const extend = resolveDrawingProperty(d, "extend") ?? "none";
    if (extend === "left" || extend === "both") fillLeft = viewport?.left ?? -EXTENDED_RANGE_SPAN;
    if (extend === "right" || extend === "both") fillRight = viewport?.right ?? EXTENDED_RANGE_SPAN;
  } else if (kind === "date") {
    const extend = resolveDrawingProperty(d, "rangeExtendVertical") ?? "none";
    if (extend === "top" || extend === "both") fillTop = viewport?.top ?? -EXTENDED_RANGE_SPAN;
    if (extend === "bottom" || extend === "both") fillBottom = viewport?.bottom ?? EXTENDED_RANGE_SPAN;
  }
  return { segment, left, right, top, bottom, fillLeft, fillRight, fillTop, fillBottom };
}

function hasBackground(d: Drawing): boolean {
  // Payloads saved before 2026-12-03 used a transparent fill to switch it off.
  return resolveDrawingProperty(d, "rangeBackground") !== false && d.fillColor !== "transparent";
}

function enabledStats(d: Drawing): readonly RangeStat[] {
  if (d.rangeStats === undefined && d.showStats === false) return [];
  return resolveDrawingProperty(d, "rangeStats") ?? [];
}

function strokeArrow(g: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, width: number) {
  const length = Math.hypot(x2 - x1, y2 - y1);
  if (length < 1) return;
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
  g.stroke();
  if (length > ARROW_MIN_WIDTHS * width) strokeArrowHead(g, { x: x1, y: y1 }, { x: x2, y: y2 }, width);
}

function renderCustomText(g: CanvasRenderingContext2D, d: Drawing, centerX: number, centerY: number) {
  const text = d.text?.trim();
  if (!text) return;
  const fontSize = resolveDrawingProperty(d, "fontSize") ?? 12;
  const lines = text.split("\n");
  const lineHeight = Math.round(fontSize * 1.3);
  g.save();
  g.font = canvasFont(fontSize, {
    bold: resolveDrawingProperty(d, "bold"),
    italic: resolveDrawingProperty(d, "italic"),
  });
  g.fillStyle = resolveDrawingProperty(d, "textColor") ?? d.color;
  g.textAlign = "center";
  g.textBaseline = "bottom";
  lines.forEach((value, index) => {
    g.fillText(value, centerX, centerY - 3 - (lines.length - 1 - index) * lineHeight);
  });
  g.restore();
}

/** Size of the info box painted last: its text needs the market, which hit tests do not have. */
const paintedLabels = new WeakMap<Drawing, { width: number; height: number }>();

type LabelSide = Pick<NonNullable<ReturnType<typeof bounds>>, "segment" | "top" | "bottom">;

const labelTop = ({ segment, top, bottom }: LabelSide, height: number) =>
  segment.b.y < segment.a.y ? top - LABEL_GAP - height : bottom + LABEL_GAP;

function createRangeTool(tool: DrawingTool, kind: RangeKind): DrawingToolPlugin {
  return {
    tool,
    readsCandleValues: true, // range stats sum live bar volume
    minPoints: 2,
    render(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, selected: boolean) {
      const box = bounds(d, proj.toX, proj.toY, kind, {
        left: 0,
        right: paneRight(proj),
        top: 0,
        bottom: paneBottom(proj),
      });
      if (!box) return;
      const { segment, left, right, top, bottom, fillLeft, fillRight, fillTop, fillBottom } = box;
      const color = resolveDrawingProperty(d, "color") ?? d.color;
      const lineWidth = resolveDrawingProperty(d, "lineWidth") ?? d.lineWidth;
      const centerX = (left + right) / 2;
      const centerY = (top + bottom) / 2;

      g.save();
      g.setLineDash([]);
      if (hasBackground(d)) {
        g.fillStyle = resolveDrawingProperty(d, "fillColor") ?? color;
        g.globalAlpha = resolveDrawingProperty(d, "opacity") ?? 0.15;
        g.fillRect(fillLeft, fillTop, Math.max(1, fillRight - fillLeft), Math.max(1, fillBottom - fillTop));
        g.globalAlpha = 1;
      }

      if (kind === "both" && resolveDrawingProperty(d, "rangeBorder")) {
        g.strokeStyle = resolveDrawingProperty(d, "rangeBorderColor") ?? color;
        g.lineWidth = resolveDrawingProperty(d, "rangeBorderWidth") ?? 1;
        g.strokeRect(left, top, right - left, bottom - top);
      }

      g.strokeStyle = color;
      g.lineWidth = lineWidth;
      g.lineCap = "round";
      if (kind === "price") {
        g.beginPath();
        g.moveTo(fillLeft, segment.a.y); g.lineTo(fillRight, segment.a.y);
        g.moveTo(fillLeft, segment.b.y); g.lineTo(fillRight, segment.b.y);
        g.stroke();
      } else if (kind === "date") {
        g.beginPath();
        g.moveTo(segment.a.x, fillTop); g.lineTo(segment.a.x, fillBottom);
        g.moveTo(segment.b.x, fillTop); g.lineTo(segment.b.x, fillBottom);
        g.stroke();
      }
      if (kind !== "date") strokeArrow(g, centerX, segment.a.y, centerX, segment.b.y, lineWidth);
      if (kind !== "price") strokeArrow(g, segment.a.x, centerY, segment.b.x, centerY, lineWidth);

      renderCustomText(g, d, centerX, centerY);

      const lines = rangeStatLines(d, enabledStats(d), proj);
      if (lines.length) {
        const fontSize = resolveDrawingProperty(d, "rangeLabelFontSize") ?? 12;
        const metrics = measureLabelBox(g, lines, fontSize);
        paintedLabels.set(d, metrics);
        drawLabelBox(g, lines, centerX - metrics.width / 2, labelTop(box, metrics.height), {
          fontSize,
          textColor: resolveDrawingProperty(d, "rangeLabelColor") ?? "#ffffff",
          background: resolveDrawingProperty(d, "rangeLabelBackground") === false
            ? null
            : resolveDrawingProperty(d, "rangeLabelBackgroundColor") ?? "#222222",
          shadow: true,
        }, metrics);
      }

      if (selected) {
        handle(g, segment.a.x, segment.a.y, color);
        handle(g, segment.b.x, segment.b.y, color);
      }
      g.restore();
    },
    hitTest(d, px, py, toX, toY): HitResult[] {
      const box = bounds(d, toX, toY, kind);
      if (!box) return [];
      const anchors = twoPointAnchorHits(d, box.segment, px, py);
      const centerX = (box.left + box.right) / 2;
      const centerY = (box.top + box.bottom) / 2;
      const label = paintedLabels.get(d);
      if (label) {
        const y = labelTop(box, label.height);
        const outside = distToRect(px, py, centerX - label.width / 2, y, centerX + label.width / 2, y + label.height);
        if (outside === 0) return [...anchors, { drawing: d, target: "body", distance: 0 }];
      }
      const distances: number[] = hasBackground(d)
        ? [distToRectOutline(px, py, box.fillLeft, box.fillTop, box.fillRight, box.fillBottom)]
        : [];
      if (kind === "price") {
        distances.push(
          distToSegment(px, py, box.fillLeft, box.segment.a.y, box.fillRight, box.segment.a.y),
          distToSegment(px, py, box.fillLeft, box.segment.b.y, box.fillRight, box.segment.b.y),
        );
      }
      if (kind === "date") {
        distances.push(
          distToSegment(px, py, box.segment.a.x, box.fillTop, box.segment.a.x, box.fillBottom),
          distToSegment(px, py, box.segment.b.x, box.fillTop, box.segment.b.x, box.fillBottom),
        );
      }
      if (kind !== "date") distances.push(distToSegment(px, py, centerX, box.top, centerX, box.bottom));
      if (kind !== "price") distances.push(distToSegment(px, py, box.left, centerY, box.right, centerY));
      if (kind === "both" && resolveDrawingProperty(d, "rangeBorder")) {
        distances.push(distToRectOutline(px, py, box.left, box.top, box.right, box.bottom));
      }
      const strokeDistance = Math.min(...distances);
      return strokeDistance <= TOL
        ? [...anchors, { drawing: d, target: "body", distance: strokeDistance }]
        : anchors;
    },
    movePoints: defaultMovePoints,
    getAnchors: twoPointAnchors,
    boundingBox(d, toX, toY) {
      const box = bounds(d, toX, toY, kind);
      if (!box) return null;
      // The info label sits outside the range; keep it inside the culling box.
      const margin = 80;
      const left = Math.min(box.left - margin, box.fillLeft);
      const right = Math.max(box.right + margin, box.fillRight);
      const top = Math.min(box.top - margin, box.fillTop);
      const bottom = Math.max(box.bottom + margin, box.fillBottom);
      return { x: left, y: top, w: right - left, h: bottom - top };
    },
  };
}

registerTool(createRangeTool("priceRange", "price"));
registerTool(createRangeTool("dateRange", "date"));
registerTool(createRangeTool("datePriceRange", "both"));
