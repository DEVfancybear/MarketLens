/**
 * Icons group: Emoji, Sticker and Icon. One picture in a square around its
 * point, which its corners make larger or smaller and turn.
 *
 * TradingView (measured 2026-12-23): `iconSize` px from side to side, 72 at
 * first, an odd number of pixels around the middle of the pixel of its point;
 * the frame of a selected one is a ninth wider, at least 8 px. A drag from a corner scales it around its point (20 px at least, no maximum) and
 * turns it over when the pointer leaves the quarter of the screen it began in;
 * a drag from just beside a corner of the selected one turns it. Shift changes
 * nothing. The pictures are glyphs of the device's own emoji font.
 */
import type { Drawing, Point } from "@/types";
import { EMOJI_KINDS, defaultEmojiValue, type EmojiPickerKind } from "../../../../../types/emojiCatalog";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import type { Projector } from "../../drawingRenderer";
import { resizeCursorForDirection, turnCursorForDirection } from "../../interaction/drawingCursor";
import { type Anchor, type DrawingToolPlugin, registerTool, defaultMovePoints } from "../ToolRegistry";
import { canvasFont, fontFamily, handle, selectionFrame } from "./shared";

export const DEFAULT_ICON_SIZE = 72;
const MIN_ICON_SIZE = 20;
/** Between the picture and the frame at least, both sides together. */
const MIN_FRAME_GAP = 8;
const FRAME_SCALE = 10 / 9;
/** A finger takes a corner from here; the engine narrows it for the mouse. */
const CORNER_REACH = 14;
const TURN_REACH = 20;
const CORNERS = 4;

type XY = { readonly x: number; readonly y: number };
interface Placed extends XY { readonly size: number; readonly rotation: number }

const pixelMiddle = (value: number) => Math.round(value) + 0.5;
/** Whole and odd: as many pixels on either side of the middle one. */
const oddPixels = (length: number) => 2 * Math.floor(Math.round(length) / 2) + 1;
const frameSide = (size: number) =>
  Math.max(oddPixels(size) + MIN_FRAME_GAP, oddPixels(size * FRAME_SCALE));
/** From the point to the lines the middles of the handles are on. */
const handleReach = (size: number) => (frameSide(size) + 1) / 2;

const sameQuarter = (a: XY, b: XY) => Math.sign(a.x) === Math.sign(b.x) && Math.sign(a.y) === Math.sign(b.y);

/**
 * The picture on screen. A drag hands over `[point, grabbed, pointer]`, with
 * the point once more at the end when it only turns (see `moveAnchor`).
 */
function placed(d: Drawing, toX: HitTestProjector, toY: HitTestProjector): Placed | null {
  const on = (point: Point | undefined): XY | null => {
    const x = point && toX(point.time);
    const y = point && toY(point.price);
    return x == null || y == null ? null : { x, y };
  };
  const at = on(d.points[0]);
  if (!at) return null;
  const size = d.iconSize ?? DEFAULT_ICON_SIZE;
  const rotation = d.rotation ?? 0;
  const from = on(d.points[1]);
  const to = on(d.points[2]);
  const middle = { x: pixelMiddle(at.x), y: pixelMiddle(at.y) };
  if (!from || !to) return { ...middle, size, rotation };
  const a = { x: from.x - at.x, y: from.y - at.y };
  const b = { x: to.x - at.x, y: to.y - at.y };
  if (d.points.length > 3) {
    return { ...middle, size, rotation: rotation + Math.atan2(b.y, b.x) - Math.atan2(a.y, a.x) };
  }
  return {
    ...middle,
    size: Math.max(MIN_ICON_SIZE, size * Math.hypot(b.x, b.y) / Math.max(1, Math.hypot(a.x, a.y))),
    rotation: sameQuarter(a, b) ? rotation : rotation + Math.PI,
  };
}

/** Clockwise from the top left. */
function cornersOf({ x, y, size, rotation }: Placed) {
  const reach = handleReach(size) * Math.SQRT2;
  return Array.from({ length: CORNERS }, (_, index) => {
    const direction = rotation + (index * 2 - 3) * (Math.PI / 4);
    return { x: x + reach * Math.cos(direction), y: y + reach * Math.sin(direction), direction };
  });
}

/** Every size is this one scaled: a font of its own for each size of a drag costs 4 ms a frame. */
const FONT_PX = 100;
/** The device's colour glyphs, also for signs that a text font has in one colour. */
const glyphFont = (kind: EmojiPickerKind) =>
  kind === "icon"
    ? canvasFont(FONT_PX)
    : `${FONT_PX}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", ${fontFamily()}`;
/** Longest side of the glyph as a share of the size: a sign leaves some room, as TradingView's do. */
const GLYPH_SHARE: Record<EmojiPickerKind, number> = { emoji: 1, sticker: 1, icon: 0.85 };

interface Ink { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
const inks = new Map<string, Ink>();

/** What a glyph covers, from its origin. Fonts differ in how much of their square they fill. */
function inkOf(g: CanvasRenderingContext2D, kind: EmojiPickerKind, glyph: string): Ink {
  const key = `${kind}:${glyph}`;
  let ink = inks.get(key);
  if (!ink) {
    g.save();
    g.font = glyphFont(kind);
    g.textAlign = "left";
    g.textBaseline = "alphabetic";
    const m = g.measureText(glyph);
    g.restore();
    const left = m.actualBoundingBoxLeft ?? 0;
    const top = m.actualBoundingBoxAscent ?? FONT_PX;
    ink = {
      x: -left,
      y: -top,
      w: Math.max(1, left + (m.actualBoundingBoxRight ?? m.width)),
      h: Math.max(1, top + (m.actualBoundingBoxDescent ?? 0)),
    };
    inks.set(key, ink);
  }
  return ink;
}

function drawGlyph(g: CanvasRenderingContext2D, kind: EmojiPickerKind, d: Drawing, at: Placed) {
  const glyph = d.text || defaultEmojiValue(kind);
  const ink = inkOf(g, kind, glyph);
  const scale = (oddPixels(at.size) * GLYPH_SHARE[kind]) / Math.max(ink.w, ink.h);
  g.save();
  g.translate(at.x, at.y);
  g.rotate(at.rotation);
  g.scale(scale, scale);
  g.font = glyphFont(kind);
  g.fillStyle = d.color;
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.fillText(glyph, -(ink.x + ink.w / 2), -(ink.y + ink.h / 2));
  g.restore();
}

/** The pointer in the picture's own, upright, coordinates. */
function toUpright({ x, y, rotation }: Placed, px: number, py: number): XY {
  const cos = Math.cos(rotation), sin = Math.sin(rotation);
  return { x: (px - x) * cos + (py - y) * sin, y: (py - y) * cos - (px - x) * sin };
}

const FULL_TURN = 2 * Math.PI;

function iconTool(kind: EmojiPickerKind): DrawingToolPlugin {
  return {
    tool: kind,
    minPoints: 1,
    render(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, selected: boolean) {
      const at = placed(d, proj.toX, proj.toY);
      if (!at) return;
      drawGlyph(g, kind, d, at);
      if (!selected) return;
      const side = frameSide(at.size);
      selectionFrame(g, { x: at.x - side / 2, y: at.y - side / 2, w: side, h: side, turn: at.rotation });
      for (const corner of cornersOf(at)) handle(g, corner.x, corner.y);
    },
    hitTest(d: Drawing, px: number, py: number, toX: HitTestProjector, toY: HitTestProjector): HitResult[] {
      const at = placed(d, toX, toY);
      if (!at) return [];
      const hits: HitResult[] = [];
      const own = toUpright(at, px, py);
      const half = handleReach(at.size);
      const inside = Math.abs(own.x) <= half && Math.abs(own.y) <= half;
      for (const [index, corner] of cornersOf(at).entries()) {
        const distance = Math.hypot(px - corner.x, py - corner.y);
        const direction = [Math.cos(corner.direction), Math.sin(corner.direction)] as const;
        if (distance <= CORNER_REACH) {
          hits.push({
            drawing: d, target: `p${index + 1}`, anchorIndex: index, distance,
            cursor: resizeCursorForDirection(...direction),
          });
        }
        if (!inside && distance <= TURN_REACH) {
          hits.push({
            drawing: d, target: `p${CORNERS + index + 1}`, anchorIndex: CORNERS + index, distance,
            reach: TURN_REACH, onlySelected: true, cursor: turnCursorForDirection(...direction),
          });
        }
      }
      if (inside) hits.push({ drawing: d, target: "body", distance: 0 });
      return hits;
    },
    movePoints: defaultMovePoints,
    // Live preview only: `settleTransform` turns it into a size and an angle.
    moveAnchor(points, index, pointer, context) {
      const live = [points[0], context?.dragStart ?? pointer, pointer];
      return (index < CORNERS ? live : [...live, points[0]]).map(({ time, price }) => ({ time, price }));
    },
    settleTransform(d, points, projection) {
      if (points.length < 3) return null;
      const at = placed({ ...d, points }, projection.toX, projection.toY);
      return at && {
        points: [points[0]],
        iconSize: Math.round(at.size * 100) / 100,
        rotation: Math.round((((at.rotation % FULL_TURN) + FULL_TURN) % FULL_TURN) * 1e4) / 1e4,
      };
    },
    getAnchors(d: Drawing, toX: HitTestProjector, toY: HitTestProjector): Anchor[] {
      const at = placed(d, toX, toY);
      return at
        ? cornersOf(at).map(({ x, y }, index) => ({ index, x, y, target: `p${index + 1}` as HitResult["target"] }))
        : [];
    },
    boundingBox(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
      const at = placed(d, toX, toY);
      if (!at) return null;
      const reach = handleReach(at.size) * Math.SQRT2 + TURN_REACH;
      return { x: at.x - reach, y: at.y - reach, w: 2 * reach, h: 2 * reach };
    },
  };
}

for (const kind of EMOJI_KINDS) registerTool(iconTool(kind));
