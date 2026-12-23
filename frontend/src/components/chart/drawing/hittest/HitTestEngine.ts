/**
 * DrawingHitTest — TradingView-style pure hit-testing for drawing objects.
 *
 * Priority:
 *   1. Inside of a selected shape that carries text (`isInside`).
 *   2. Deliberate handle hit on an already-selected drawing.
 *   3. Body hit — topmost drawing wins, then closest distance.
 *   4. No hit — returns null.
 *
 * Delegates to per-tool adapters via getTool(). No switch statements.
 * Adapters report how far the pointer is from what they paint, within TOL for
 * a body and HANDLE_RADIUS for a handle: a finger's reach. The mouse and the
 * pen are held to TradingView's own, here (measured 2026-12-22).
 */
import type { Drawing, Point } from "@/types";
import { getTool, HANDLE_RADIUS, LINE_REACH } from "../tools/ToolRegistry";
import { hitPriorityScore } from "./hitPriority";
import { screenAnchoredProjectors, type DrawingCanvasSize } from "../coordinates/screenAnchor";
import { drawingCanvasToY, isInDrawingPane, type DrawingPaneResolver } from "../coordinates/drawingPanes";
import { drawingSpansPanes } from "../../../../types/drawingToolManifest";
import { isOnText, type PlacedText } from "../tools/plugins/attachedText";

// Import adapters to trigger registration.
import "../tools/adapters";

// Extra margin added on top of each adapter's own boundingBox() padding before
// the cheap pre-filter below (see hitTest()) rejects a drawing. Adapters pad
// inconsistently (some by TOL, some less, e.g. TextTool), so this uses the
// largest tolerance constant in the codebase to guarantee the pre-filter can
// never reject a drawing that a full hitTest() would have hit.
const BBOX_MARGIN = HANDLE_RADIUS;

export type HitTestProjector = (v: number) => number | null;

/**
 * Bounding boxes of drawings already projected for the scene on screen
 * (`RenderLoop.hitBounds`). A new map means the chart or a drawing's pixels
 * may have moved.
 */
export type HitBounds = WeakMap<Drawing, ReturnType<NonNullable<ReturnType<typeof getTool>>["boundingBox"]>>;

/** Part of the drawing that was hit + pixel distance from pointer. */
export type HitResult = {
  /** Pointer over this part; default "pointer" on the body, the manifest's on a handle. */
  cursor?: string;
  drawing: Drawing;
  /** "body" for line/area hit, or anchor label for handle hit. */
  target: "body" | `p${number}`;
  /** Adapter-defined anchor id for anchor hits, -1 for body. */
  anchorIndex?: number;
  /** Pixel distance from the pointer to the hit target. */
  distance: number;
  /** The mouse hits this part up to here; default the adapter's `mouseReach` or that of a handle. */
  reach?: number;
  /** This part is there only while the drawing is selected. */
  onlySelected?: true;
  /** The pointer is on a text of the drawing, or on "+ Add text" in its place. */
  onText?: true;
  /** Row of the Fibonacci level under the pointer. */
  level?: number;
};

export interface HitTestOptions {
  /** Anchors are resize affordances only after their drawing is selected. */
  selectedDrawingIds?: ReadonlySet<string>;
  /** Pointer-aware precision keeps touch usable without swallowing compact bodies. */
  pointerType?: string;
  /** Drawing canvas size; places "Anchor drawing" drawings at their screen position. */
  canvasSize?: DrawingCanvasSize;
  /**
   * Chart panes. With them an indicator's drawing is hit in its own pane, on
   * its scale, and every drawing only inside its pane (TradingView).
   */
  panes?: DrawingPaneResolver;
  /** Reuse the boxes of the scene on screen: the pointer moves far more often than the chart. */
  bounds?: HitBounds;
  /** Where the last paint put each drawing's texts (`RenderLoop.placedTexts`): they are part of it. */
  texts?: ReadonlyMap<string, readonly PlacedText[]>;
}

const PRECISE_ANCHOR_RADIUS = {
  // TradingView: hit at 7.6px, not at 8 (2026-12-23).
  mouse: 7.7,
  pen: 10,
  touch: 14,
} as const;

// Shared handles render as a 4 px radius circle (Position uses a comparable
// 7 px square). When two expanded hit discs overlap, only a hit this close to
// one visible handle is unambiguous enough to resize.
const VISUAL_HANDLE_SLOP = 6;
const EQUAL_DISTANCE_EPSILON = 2;

function pointerAnchorRadius(pointerType: string | undefined): number {
  if (pointerType === "touch") return PRECISE_ANCHOR_RADIUS.touch;
  if (pointerType === "pen") return PRECISE_ANCHOR_RADIUS.pen;
  return PRECISE_ANCHOR_RADIUS.mouse;
}

const isPrecise = (pointerType: string | undefined) => pointerType === "mouse" || pointerType === "pen";

function isWithinReach(hit: HitResult, pointerType: string | undefined): boolean {
  if (!isPrecise(pointerType)) return true;
  return hit.target === "body"
    ? hit.distance <= (hit.reach ?? getTool(hit.drawing.tool)?.mouseReach?.(hit.drawing) ?? LINE_REACH + (hit.drawing.lineWidth || 0) / 2)
    : hit.distance <= (hit.reach ?? pointerAnchorRadius(pointerType));
}

const NO_TEXTS: readonly PlacedText[] = [];

export function hitTest(
  drawings: Drawing[],
  p: Point,
  toX: HitTestProjector,
  toY: HitTestProjector,
  options?: HitTestOptions,
): HitResult | null {
  const px = toX(p.time);
  const py = toY(p.price);
  if (px == null || py == null) return null;

  let best: HitResult | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;

  const pointerToX = toX;
  const pointerToY = toY;
  for (const d of drawings) {
    if (d.visible === false) continue;
    const adapter = getTool(d.tool);
    if (!adapter) continue;
    const paneToY = drawingCanvasToY(d, pointerToY, options?.panes);
    if (!paneToY) continue;
    if (options?.panes && !drawingSpansPanes(d) && !isInDrawingPane(d, py, options.panes)) continue;
    const { toX, toY } = d.anchored
      ? screenAnchoredProjectors(d, pointerToX, paneToY, options?.canvasSize)
      : { toX: pointerToX, toY: paneToY };

    const texts = options?.texts?.get(d.id) ?? NO_TEXTS;
    const text = texts.findLast((placed) => isOnText(placed, px, py));

    // Cheap reject before the (potentially per-tool-expensive) full hitTest:
    // skip drawings whose bounding box, padded by a safety margin, can't
    // possibly contain the click. `null` means "can't compute right now" —
    // fall through to the full test rather than risk a false reject.
    // An anchored drawing is placed by the canvas size, not only by the scene.
    const bounds = d.anchored ? undefined : options?.bounds;
    let box = bounds?.get(d);
    if (box === undefined) {
      box = adapter.boundingBox(d, toX, toY);
      bounds?.set(d, box);
    }
    if (box && !text) {
      const left = box.x - BBOX_MARGIN;
      const top = box.y - BBOX_MARGIN;
      const right = box.x + box.w + BBOX_MARGIN;
      const bottom = box.y + box.h + BBOX_MARGIN;
      if (px < left || px > right || py < top || py > bottom) continue;
    }

    const isSelected = !!options?.selectedDrawingIds?.has(d.id);
    const held = isSelected && !!adapter.isInside?.(d, px, py, toX, toY);
    const painted = adapter.hitTest(d, px, py, toX, toY).filter(
      (candidate) => isWithinReach(candidate, options?.pointerType) && (isSelected || !candidate.onlySelected) &&
        !(candidate.target === adapter.handleUnderText && texts.some(({ label }) => !label)),
    );
    if (held || text) painted.push({ drawing: d, target: "body", distance: 0 });
    const candidates = painted.map((c) => {
      // Resolve anchor index from the adapter.
      const isAnchor = c.target !== "body";
      let anchorIdx = c.anchorIndex ?? -1;
      if (isAnchor) {
        if (anchorIdx < 0) {
          const anchors = adapter.getAnchors(d, toX, toY);
          const found = anchors.find((a) => a.target === c.target);
          anchorIdx = found
            ? found.index
            : c.target === "p1"
              ? 0
              : c.target === "p2"
                ? 1
                : -1;
        }
      }

      const on = text && !isAnchor && { level: text.level, ...(text.label ? {} : { onText: true as const }) };
      return { ...c, anchorIndex: anchorIdx, ...on };
    });

    let interactionCandidates = candidates;
    if (options) {
      const bodyCandidates = candidates.filter(
        (candidate) => candidate.target === "body",
      );
      const anchorCandidates = candidates
        .filter((candidate) => candidate.target !== "body")
        .sort((a, b) => a.distance - b.distance);
      // The handles a hovering pointer sees are as live as a selected
      // drawing's: it is over the drawing when it hits one.
      const selected = isSelected ||
        isPrecise(options.pointerType) ||
        adapter.hoverHandles === true;

      if (!selected) {
        // The first drag on an unselected object moves the whole object. If an
        // adapter exposes anchors only, normalize the closest hit to a body hit
        // instead of unexpectedly resizing before selection is established.
        interactionCandidates = bodyCandidates.length > 0
          ? bodyCandidates
          : anchorCandidates.length > 0
            ? [{ ...anchorCandidates[0], target: "body", anchorIndex: -1 }]
            : [];
      } else if (bodyCandidates.length > 0) {
        const radius = pointerAnchorRadius(options.pointerType);
        const closeAnchors = anchorCandidates.filter(
          (candidate) => candidate.distance <= radius,
        );
        const first = closeAnchors[0];
        const second = closeAnchors[1];
        const ambiguousOverlap = !!first && !!second &&
          first.distance > VISUAL_HANDLE_SLOP &&
          Math.abs(second.distance - first.distance) <= EQUAL_DISTANCE_EPSILON;

        // Adapter radii remain generous for touch discovery, but compact body
        // interiors stay draggable where left/right or corner discs overlap.
        // Exact and near-handle hits retain normal resize priority.
        interactionCandidates = first && !ambiguousOverlap
          ? [...bodyCandidates, ...closeAnchors]
          : bodyCandidates;
      }
    }

    for (const hit of interactionCandidates) {
      const score = hitPriorityScore(hit, d.zIndex ?? 0, held);
      if (score > bestScore) {
        best = hit;
        bestScore = score;
      }
    }
  }

  return best;
}
