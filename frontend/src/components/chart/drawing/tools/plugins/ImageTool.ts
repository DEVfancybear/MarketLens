/**
 * ImageTool - TradingView's Image annotation (measured 2026-12-04).
 *
 * One anchor at the picture centre; the size is in CSS px (`imageSize`,
 * TradingView cssWidth/cssHeight), so zooming moves the picture with its
 * anchor but never scales it. Selected: four corner ring handles, no border.
 * Dragging a corner keeps the aspect ratio with the opposite corner fixed.
 * Transparency is the drawing `opacity`.
 */
import type { Drawing, Point } from "@/types";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import type { Projector } from "../../drawingRenderer";
import {
  registerTool,
  defaultMovePoints,
  type Anchor,
  type DrawingToolPlugin,
  type DrawingTransformProjection,
} from "../ToolRegistry";
import { canvasFont, handle } from "./shared";

/** Size of a picture without a stored size (legacy placeholder boxes). */
export const DEFAULT_IMAGE_SIZE = Object.freeze({ width: 200, height: 100 });
const MIN_IMAGE_SIDE_PX = 8;
const CORNER_HIT_RADIUS_PX = 9;

type XY = { x: number; y: number };
type Rect = { x: number; y: number; w: number; h: number };

interface CachedImage {
  image: HTMLImageElement;
  ready: boolean;
  failed: boolean;
}

const imageCache = new Map<string, CachedImage>();
const loadListeners = new Set<() => void>();

/** Repaint hook: the canvas draws a picture only once it has decoded. */
export function subscribeImageLoads(listener: () => void): () => void {
  loadListeners.add(listener);
  return () => {
    loadListeners.delete(listener);
  };
}

function cachedImage(source: string | undefined): CachedImage | null {
  if (!source || typeof Image === "undefined") return null;
  const cached = imageCache.get(source);
  if (cached) return cached;
  const image = new Image();
  const entry: CachedImage = { image, ready: false, failed: false };
  image.onload = () => {
    entry.ready = true;
    loadListeners.forEach((listener) => listener());
  };
  image.onerror = () => {
    entry.failed = true;
    loadListeners.forEach((listener) => listener());
  };
  image.src = source;
  imageCache.set(source, entry);
  return entry;
}

function imageSource(d: Drawing): string | undefined {
  return d.content?.kind === "image" ? d.content.sourceUrl : undefined;
}

export function imageSizeOf(d: Drawing): { width: number; height: number } {
  return d.imageSize ?? DEFAULT_IMAGE_SIZE;
}

const rectAround = (center: XY, width: number, height: number): Rect => ({
  x: center.x - width / 2,
  y: center.y - height / 2,
  w: width,
  h: height,
});

const cornersOf = (r: Rect): XY[] => [
  { x: r.x, y: r.y },
  { x: r.x + r.w, y: r.y },
  { x: r.x + r.w, y: r.y + r.h },
  { x: r.x, y: r.y + r.h },
];

/**
 * Corner-drag result: the corner farthest from the pointer (the one opposite
 * the grabbed handle) stays put and the size scales uniformly so the picture
 * keeps its aspect ratio, as on tradingview.com.
 */
export function resizedImageRect(original: Rect, pointer: XY): Rect {
  const fixed = cornersOf(original).reduce((best, corner) =>
    Math.hypot(corner.x - pointer.x, corner.y - pointer.y) >
      Math.hypot(best.x - pointer.x, best.y - pointer.y)
      ? corner
      : best,
  );
  const dx = pointer.x - fixed.x;
  const dy = pointer.y - fixed.y;
  const minScale = MIN_IMAGE_SIDE_PX / Math.max(1, Math.min(original.w, original.h));
  const scale = Math.max(
    minScale,
    Math.abs(dx) / Math.max(1, original.w),
    Math.abs(dy) / Math.max(1, original.h),
  );
  const w = original.w * scale;
  const h = original.h * scale;
  const signX = dx < 0 ? -1 : 1;
  const signY = dy < 0 ? -1 : 1;
  return {
    x: signX < 0 ? fixed.x - w : fixed.x,
    y: signY < 0 ? fixed.y - h : fixed.y,
    w,
    h,
  };
}

function project(point: Point | undefined, toX: HitTestProjector, toY: HitTestProjector): XY | null {
  if (!point) return null;
  const x = toX(point.time);
  const y = toY(point.price);
  return x == null || y == null ? null : { x, y };
}

/**
 * Screen rectangle of the picture. During a corner drag the transform session
 * hands the renderer `[centre, pointer]` (see `moveAnchor`).
 */
export function imageRect(d: Drawing, toX: HitTestProjector, toY: HitTestProjector): Rect | null {
  const center = project(d.points[0], toX, toY);
  if (!center) return null;
  const { width, height } = imageSizeOf(d);
  const rect = rectAround(center, width, height);
  if (d.points.length < 2) return rect;
  const pointer = project(d.points[1], toX, toY);
  return pointer ? resizedImageRect(rect, pointer) : rect;
}

function anchorsOf(rect: Rect | null): Anchor[] {
  if (!rect) return [];
  return cornersOf(rect).map((corner, index) => ({
    index,
    x: corner.x,
    y: corner.y,
    target: `p${index + 1}` as HitResult["target"],
  }));
}

function drawPlaceholder(g: CanvasRenderingContext2D, r: Rect, failed: boolean) {
  g.fillStyle = "rgba(120, 123, 134, 0.12)";
  g.fillRect(r.x, r.y, r.w, r.h);
  g.strokeStyle = "rgba(120, 123, 134, 0.6)";
  g.lineWidth = 1;
  g.setLineDash([4, 3]);
  g.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
  g.setLineDash([]);
  g.fillStyle = "rgba(120, 123, 134, 0.9)";
  g.font = canvasFont(12);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(failed ? "Image unavailable" : "Image", r.x + r.w / 2, r.y + r.h / 2, Math.max(1, r.w - 8));
}

const plugin: DrawingToolPlugin = {
  tool: "image",
  minPoints: 1,
  render(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, selected: boolean) {
    const rect = imageRect(d, proj.toX, proj.toY);
    if (!rect) return;
    const cached = cachedImage(imageSource(d));
    g.save();
    g.globalAlpha = Math.max(0, Math.min(1, d.opacity ?? 1));
    if (cached?.ready) {
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = "high";
      g.drawImage(cached.image, rect.x, rect.y, rect.w, rect.h);
    } else {
      drawPlaceholder(g, rect, cached?.failed === true);
    }
    g.globalAlpha = 1;
    if (selected) {
      for (const anchor of anchorsOf(rect)) {
        if (anchor.x != null && anchor.y != null) handle(g, anchor.x, anchor.y);
      }
    }
    g.restore();
  },
  hitTest(d: Drawing, px: number, py: number, toX: HitTestProjector, toY: HitTestProjector): HitResult[] {
    const rect = imageRect(d, toX, toY);
    if (!rect) return [];
    const hits: HitResult[] = [];
    for (const anchor of anchorsOf(rect)) {
      if (anchor.x == null || anchor.y == null) continue;
      const distance = Math.hypot(px - anchor.x, py - anchor.y);
      if (distance <= CORNER_HIT_RADIUS_PX) {
        hits.push({ drawing: d, target: anchor.target, anchorIndex: anchor.index, distance });
      }
    }
    if (px >= rect.x && px <= rect.x + rect.w && py >= rect.y && py <= rect.y + rect.h) {
      hits.push({ drawing: d, target: "body", distance: 1 });
    }
    return hits;
  },
  movePoints: defaultMovePoints,
  // Live preview only: the renderer resolves the new rectangle from the
  // pointer; `settleTransform` turns it into a centre and a pixel size.
  moveAnchor(origPoints: Point[], _index: number, pointer: Point): Point[] {
    return [{ ...origPoints[0] }, { time: pointer.time, price: pointer.price }];
  },
  getAnchors(d: Drawing, toX: HitTestProjector, toY: HitTestProjector): Anchor[] {
    return anchorsOf(imageRect(d, toX, toY));
  },
  settleTransform(d: Drawing, points: Point[], projection: DrawingTransformProjection) {
    if (points.length < 2) return null;
    const rect = imageRect({ ...d, points }, projection.toX, projection.toY);
    if (!rect) return null;
    const center = projection.fromXY(rect.x + rect.w / 2, rect.y + rect.h / 2);
    if (!center) return null;
    return {
      points: [center],
      imageSize: { width: Math.round(rect.w), height: Math.round(rect.h) },
    };
  },
  boundingBox(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
    const rect = imageRect(d, toX, toY);
    return rect ? { x: rect.x - 2, y: rect.y - 2, w: rect.w + 4, h: rect.h + 4 } : null;
  },
};

registerTool(plugin);
