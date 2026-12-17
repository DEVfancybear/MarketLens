/**
 * Browser layout is stable for the duration of a display frame. Pointer input,
 * hit arbitration and rendering can otherwise read the same canvas rect several
 * times and accidentally force repeated layout work in one frame.
 */
let rects = new WeakMap<Element, DOMRect>();
let clearFrame: number | null = null;

export function getFrameClientRect(element: Element): DOMRect {
  const cached = rects.get(element);
  if (cached) return cached;

  const rect = element.getBoundingClientRect();
  rects.set(element, rect);
  if (clearFrame == null && typeof globalThis.requestAnimationFrame === "function") {
    clearFrame = globalThis.requestAnimationFrame(() => {
      rects = new WeakMap<Element, DOMRect>();
      clearFrame = null;
    });
  }
  return rect;
}

/**
 * Pixels the drawing canvas reaches above its frame. The frame starts at the
 * price pane's top and drawing coordinates are measured from there; the
 * canvas reaches up over indicator panes placed above the price pane, which
 * get negative coordinates (TradingView draws in every pane).
 */
export function drawingCanvasAbove(canvas: Element | null | undefined): number {
  // Duck-typed: unit tests paint into plain canvas stand-ins.
  const offsetTop = (canvas as { offsetTop?: unknown } | null | undefined)?.offsetTop;
  return typeof offsetTop === "number" && Number.isFinite(offsetTop) ? Math.max(0, -offsetTop) : 0;
}

let origins = new WeakMap<Element, DOMRect>();
let clearOrigins: number | null = null;

/**
 * Client rect of the drawing coordinate space: the canvas without the part
 * above the price pane. Pointer y is `clientY - top` (negative above the
 * price pane); width/height are the frame's (screen anchors, overlays).
 */
export function getDrawingOriginRect(canvas: Element): DOMRect {
  const cached = origins.get(canvas);
  if (cached) return cached;
  const rect = getFrameClientRect(canvas);
  const above = drawingCanvasAbove(canvas);
  const origin = above > 0
    ? new DOMRect(rect.left, rect.top + above, rect.width, Math.max(0, rect.height - above))
    : rect;
  origins.set(canvas, origin);
  if (clearOrigins == null && typeof globalThis.requestAnimationFrame === "function") {
    clearOrigins = globalThis.requestAnimationFrame(() => {
      origins = new WeakMap<Element, DOMRect>();
      clearOrigins = null;
    });
  }
  return origin;
}
