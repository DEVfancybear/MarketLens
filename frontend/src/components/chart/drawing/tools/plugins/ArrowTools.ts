/**
 * Arrow marker and arrow marks (Arrow mark up / down / left / right).
 *
 * Shapes, labels and handles are the canvas calls TradingView makes, recorded
 * for markers 4 ... 560 px long and text 10 ... 40 px (2026-12-22). The Arrow
 * tool itself is a Trendline variant with an arrow end: see LineFamilyTools.
 */
import type { Drawing, DrawingTool } from "@/types";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";
import type { HitResult } from "../../hittest/HitTestEngine";
import {
  type DrawingToolPlugin,
  registerTool,
  defaultMovePoints,
  HANDLE_RADIUS,
  pointDist,
} from "../ToolRegistry";
import {
  labelBlockHeight,
  labelBoxWidth,
  labelPadding,
  labelTextOffset,
  labelWidth,
  measureLabel,
  setLabelFont,
  type LabelBox,
  type LabelFont,
} from "./labelBox";
import { projectOnePoint, projectTwoPoints } from "./lineGeometry";
import { fillPolygons, handles, smallHandle } from "./shared";
import { boundsFromPoints, pointInPolygon, type XY } from "./shapeGeometry";

type ArrowMarkTool = Extract<
  DrawingTool,
  "arrowMarkUp" | "arrowMarkDown" | "arrowMarkLeft" | "arrowMarkRight"
>;

/** Pointing direction of each mark, in screen axes. */
const MARK_DIRECTIONS: Record<ArrowMarkTool, XY> = {
  arrowMarkUp: { x: 0, y: -1 },
  arrowMarkDown: { x: 0, y: 1 },
  arrowMarkLeft: { x: -1, y: 0 },
  arrowMarkRight: { x: 1, y: 0 },
};

/** The mark glyph, CSS px from its tip, which sits on the anchor. */
export const ARROW_MARK_GLYPH = Object.freeze({
  headLength: 12,
  length: 22,
  headHalfWidth: 10.5,
  stemHalfWidth: 5.5,
  /** Anchor to label box: above/below the glyph, then beside it. */
  labelGap: Object.freeze({ x: 22, y: 20 }),
});
const MARK_HIT_PAD = 2;

/** The marker, CSS px. Its head has one size below `scaleFrom` and grows with the length from there. */
const MARKER = Object.freeze({
  minLength: 22,
  scaleFrom: 92,
  labelGap: 10,
});

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const add = (a: XY, v: XY, k: number): XY => ({ x: a.x + v.x * k, y: a.y + v.y * k });

/** Head sizes and outline width in px for a marker `length` px long. */
export function arrowMarkerSize(length: number) {
  const barbLength = length < MARKER.scaleFrom ? 18 : Math.min(length * 0.25, 106);
  const barbHalfWidth = barbLength * 0.61;
  return {
    /** Tip to barbs, along the marker. */
    barbLength,
    barbHalfWidth,
    /** Tip to where the shaft meets the head: the barbs sweep back past it. */
    neckLength: length < 35 ? barbLength : barbLength * 0.9,
    neckHalfWidth: barbHalfWidth / 2,
    strokeWidth: clamp(Math.round(length * 0.02), 2, 5),
  };
}

/** Outline of a marker (tail, neck, barb, tip, barb, neck), or null when degenerate. */
export function arrowMarkerGeometry(tail: XY, tip: XY): { polygon: XY[]; strokeWidth: number } | null {
  const distance = Math.hypot(tip.x - tail.x, tip.y - tail.y);
  if (distance < 1) return null;
  const length = Math.max(distance, MARKER.minLength);
  const size = arrowMarkerSize(length);
  const u = { x: (tip.x - tail.x) / distance, y: (tip.y - tail.y) / distance };
  const n = { x: -u.y, y: u.x };
  const neck = add(tip, u, -size.neckLength);
  const barb = add(tip, u, -size.barbLength);
  return {
    strokeWidth: size.strokeWidth,
    polygon: [
      add(tip, u, -length),
      add(neck, n, size.neckHalfWidth),
      add(barb, n, size.barbHalfWidth),
      tip,
      add(barb, n, -size.barbHalfWidth),
      add(neck, n, -size.neckHalfWidth),
    ],
  };
}

/** Outline of an arrow mark pointing along `v` at `anchor`, on whole pixels. */
export function arrowMarkGeometry(anchor: XY, v: XY): XY[] {
  const g = ARROW_MARK_GLYPH;
  const n = { x: -v.y, y: v.x };
  const tip = {
    x: Math.round(anchor.x) + 0.5,
    y: Math.round(anchor.y) + (v.y === 0 ? 0.5 : 0),
  };
  const back = (distance: number): XY => {
    const p = add(tip, v, -distance);
    return v.y === 0 ? { x: Math.round(p.x), y: p.y } : p;
  };
  const base = back(g.headLength);
  const tail = back(g.length);
  return [
    tip,
    add(base, n, g.headHalfWidth),
    add(base, n, g.stemHalfWidth),
    add(tail, n, g.stemHalfWidth),
    add(tail, n, -g.stemHalfWidth),
    add(base, n, -g.stemHalfWidth),
    add(base, n, -g.headHalfWidth),
  ];
}

interface LabelText {
  readonly lines: readonly string[];
  readonly font: LabelFont;
}

function labelTextOf(d: Drawing): LabelText | null {
  const text = d.text?.trim();
  if (!text) return null;
  return {
    lines: text.split(/\r?\n/),
    font: {
      size: resolveDrawingProperty(d, "fontSize") ?? 14,
      bold: resolveDrawingProperty(d, "bold") === true,
      italic: resolveDrawingProperty(d, "italic") === true,
    },
  };
}

/** Where a label sits: `gap` px from `at` on `side`, centred on the other axis. */
interface LabelPlace {
  readonly at: XY;
  readonly side: XY;
  readonly gap: number;
}

/** The label's box. It has no background, but its edges are whole pixels. */
export function arrowLabelBox(
  { at, side, gap }: LabelPlace,
  textWidth: number,
  { lines, font }: LabelText,
): LabelBox {
  const w = labelBoxWidth(textWidth, font);
  const h = labelBlockHeight(font, lines.length);
  const start = (center: number, direction: number, extent: number) =>
    Math.round(direction === 0
      ? center - extent / 2
      : center + direction * gap - (direction < 0 ? extent : 0));
  return { x: start(at.x, side.x, w), y: start(at.y, side.y, h), w, h };
}

function drawLabel(
  g: CanvasRenderingContext2D,
  d: Drawing,
  place: LabelPlace,
  align: "left" | "center" | "right",
) {
  const label = labelTextOf(d);
  if (!label) return;
  const { lines, font } = label;
  g.save();
  setLabelFont(g, font);
  g.textAlign = align;
  g.fillStyle = resolveDrawingProperty(d, "textColor") ?? d.color;
  const box = arrowLabelBox(place, Math.max(...lines.map((line) => measureLabel(g, line, font))), label);
  const x = align === "center"
    ? box.x + box.w / 2
    : Math.round(place.at.x + place.side.x * (place.gap + labelPadding(font)));
  lines.forEach((line, i) => g.fillText(line, x, box.y + labelTextOffset(font) + i * font.size));
  g.restore();
}

/** Corners of the label's box, to keep it inside the culling box. */
function labelCorners(d: Drawing, place: LabelPlace): XY[] {
  const label = labelTextOf(d);
  if (!label) return [];
  const width = Math.max(...label.lines.map((line) => labelWidth(line, label.font)));
  const box = arrowLabelBox(place, width, label);
  return [{ x: box.x, y: box.y }, { x: box.x + box.w, y: box.y + box.h }];
}

const arrowColor = (d: Drawing): string => resolveDrawingProperty(d, "color") ?? d.color;

/** Beside the tail, away from the tip; above or below a mostly vertical marker. */
function markerLabelPlace(tail: XY, tip: XY): LabelPlace {
  const dx = tip.x - tail.x;
  const dy = tip.y - tail.y;
  const side = Math.abs(dx) >= Math.abs(dy)
    ? { x: dx >= 0 ? -1 : 1, y: 0 }
    : { x: 0, y: dy > 0 ? -1 : 1 };
  return { at: tail, side, gap: MARKER.labelGap };
}

const arrowMarker: DrawingToolPlugin = {
  tool: "arrowMarker",
  minPoints: 2,
  render(g, d, proj, selected) {
    const ends = projectTwoPoints(d, proj.toX, proj.toY);
    if (!ends) return;
    const geometry = arrowMarkerGeometry(ends.a, ends.b);
    if (geometry) {
      g.save();
      g.setLineDash([]);
      g.lineCap = "round";
      g.lineJoin = "round";
      g.lineWidth = geometry.strokeWidth;
      g.strokeStyle = arrowColor(d);
      fillPolygons(g, [geometry.polygon], arrowColor(d));
      g.stroke();
      g.restore();
    }
    drawLabel(g, d, markerLabelPlace(ends.a, ends.b), "center");
    if (selected) handles(g, [ends.a, ends.b]);
  },
  hitTest(d, px, py, toX, toY): HitResult[] {
    const ends = projectTwoPoints(d, toX, toY);
    if (!ends) return [];
    const results: HitResult[] = [];
    const d1 = pointDist(px, py, ends.a.x, ends.a.y);
    const d2 = pointDist(px, py, ends.b.x, ends.b.y);
    if (d1 <= HANDLE_RADIUS) results.push({ drawing: d, target: "p1", anchorIndex: 0, distance: d1 });
    if (d2 <= HANDLE_RADIUS) results.push({ drawing: d, target: "p2", anchorIndex: 1, distance: d2 });
    const geometry = arrowMarkerGeometry(ends.a, ends.b);
    if (geometry && pointInPolygon(px, py, geometry.polygon)) {
      results.push({ drawing: d, target: "body", distance: 0 });
    }
    return results;
  },
  movePoints: defaultMovePoints,
  boundingBox(d, toX, toY) {
    const ends = projectTwoPoints(d, toX, toY);
    if (!ends) return null;
    return boundsFromPoints([
      ends.a,
      ...(arrowMarkerGeometry(ends.a, ends.b)?.polygon ?? [ends.b]),
      ...labelCorners(d, markerLabelPlace(ends.a, ends.b)),
    ], HANDLE_RADIUS);
  },
};

function makeArrowMark(tool: ArrowMarkTool): DrawingToolPlugin {
  const v = MARK_DIRECTIONS[tool];
  const side = { x: 0 - v.x, y: 0 - v.y };
  const align = v.x > 0 ? "right" : v.x < 0 ? "left" : "center";
  const labelPlace = (at: XY): LabelPlace => ({
    at,
    side,
    gap: v.y === 0 ? ARROW_MARK_GLYPH.labelGap.x : ARROW_MARK_GLYPH.labelGap.y,
  });
  return {
    tool,
    minPoints: 1,
    render(g, d, proj, selected) {
      const anchor = projectOnePoint(d, proj.toX, proj.toY);
      if (!anchor) return;
      g.save();
      fillPolygons(g, [arrowMarkGeometry(anchor, v)], arrowColor(d));
      g.restore();
      drawLabel(g, d, labelPlace(anchor), align);
      if (selected) smallHandle(g, anchor.x, anchor.y);
    },
    hitTest(d, px, py, toX, toY): HitResult[] {
      const anchor = projectOnePoint(d, toX, toY);
      if (!anchor) return [];
      const distance = pointDist(px, py, anchor.x, anchor.y);
      const box = boundsFromPoints(arrowMarkGeometry(anchor, v), MARK_HIT_PAD);
      const onGlyph = box !== null
        && px >= box.x && px <= box.x + box.w && py >= box.y && py <= box.y + box.h;
      return [
        ...(distance <= HANDLE_RADIUS
          ? [{ drawing: d, target: "p1" as const, anchorIndex: 0, distance }]
          : []),
        ...(onGlyph ? [{ drawing: d, target: "body" as const, distance: 0 }] : []),
      ];
    },
    movePoints: defaultMovePoints,
    boundingBox(d, toX, toY) {
      const anchor = projectOnePoint(d, toX, toY);
      if (!anchor) return null;
      return boundsFromPoints(
        [...arrowMarkGeometry(anchor, v), ...labelCorners(d, labelPlace(anchor))],
        HANDLE_RADIUS,
      );
    },
  };
}

registerTool(arrowMarker);
for (const tool of Object.keys(MARK_DIRECTIONS) as ArrowMarkTool[]) {
  registerTool(makeArrowMark(tool));
}
