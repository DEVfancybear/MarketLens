/**
 * ToolRegistry — universal DrawingAdapter interface and registry.
 *
 * Every drawing tool implements the DrawingAdapter interface. The renderer,
 * hit-tester, and interaction manager delegate to the adapter via polymorphism.
 * No switch statements. No tool-specific logic outside adapters.
 *
 * Adding a new tool: implement DrawingAdapter, call registerTool(), done.
 */
import type { Drawing, Point } from "@/types";
import type { DrawingTool } from "@/types";
import {
  DRAWING_TOOLS,
  getDrawingToolManifestEntry,
  type DrawingToolManifestEntry,
} from "../../../../types/drawingToolManifest";
import type { HitResult, HitTestProjector } from "../hittest/HitTestEngine";
import type { Projector } from "../drawingRenderer";

// Re-export geometry helpers.
export {
  HANDLE_RADIUS,
  LINE_REACH,
  TOL,
  pointDist,
  distToSegment,
  distToRect,
  distToRectOutline,
  projectPoint,
} from "../geometry/helpers";

// Re-export defaultMovePoints for backward compat.
export { defaultMovePoints as defaultMovePoints } from "../geometry/helpers";

// ---------------------------------------------------------------------------
// DrawingAdapter — universal polymorphic interface
// ---------------------------------------------------------------------------

export interface Anchor {
  /** Adapter-defined handle id. For most tools this is a point index; position
   *  tools use virtual ids for their six TradingView-style handles. */
  index: number;
  x: number | null;
  y: number | null;
  target: HitResult["target"];
}

/** Runtime-only market constraints supplied by the chart interaction root. */
export interface DrawingAdapterInteractionContext {
  tickSize?: number;
  barIntervalSeconds?: number;
  /** Current logical bar width, used for screen-space minimum resize spans. */
  barSpacing?: number;
  candles?: readonly { time: number }[];
  /** Screen projection of the drag, for shapes that keep a size in pixels. */
  projection?: DrawingTransformProjection;
  /** The drawing as it was when the drag began. */
  drawing?: Drawing;
  /** Its points after the last move of this drag, for a tool that goes on from there. */
  live?: readonly Point[];
  /** Where the pointer took hold. */
  dragStart?: Point;
  /** Shift is held: the tools that keep a shape then read it here. */
  constrained?: boolean;
}

/** Screen projection of a drag (canvas px <-> time/price). */
export interface DrawingTransformProjection {
  toX: HitTestProjector;
  toY: HitTestProjector;
  /** Inverse projection of a canvas pixel: between two bars, or `onBar`. */
  fromXY(x: number, y: number, onBar?: boolean): Point | null;
  /** Canvas y where the drawing's pane begins. */
  paneTop: number;
}

/**
 * Optional commit step of a drag: turns the live-preview points into the
 * stored patch (points and any pixel-space fields). Image uses it to store a
 * new centre and CSS-px size after a corner resize.
 */
export type SettleTransform = (
  drawing: Drawing,
  points: Point[],
  projection: DrawingTransformProjection,
) => Partial<Drawing> | null;

/**
 * Handles TradingView shows while a tool is being drawn (2026-12-22):
 * the points placed so far, those and the one under the pointer, all the
 * handles the tool has when selected, or none.
 */
export type PreviewHandles = "placed" | "live" | "own" | "none";

export interface DrawingAdapter {
  readonly tool: DrawingTool;
  /**
   * The renderer reads candle prices or volume from `proj.market.candles`
   * (not only bar times). A live tick changes only the forming bar's values,
   * so drawings repaint on a tick only while a visible drawing sets this;
   * other tools must read nothing but candle times.
   */
  readonly readsCandleValues?: boolean;
  readonly settleTransform?: SettleTransform;
  readonly minPoints: number;
  /** Fixed total point count — the engine auto-commits once reached (e.g. 3 for
   *  triangle/arc, 4 for double curve). Omit for 1/2-point or freeform tools. */
  readonly maxPoints?: number;
  /** Points the live creation preview needs to render the tool; default `minPoints`. */
  readonly previewPoints?: number;
  /**
   * Handles while drawing, by the number of points placed (the last entry
   * repeats); default "placed".
   */
  readonly previewHandles?: readonly PreviewHandles[];
  /** Unbounded click-to-add tool (polyline/path/curve). Finishes on
   *  double-click or right-click. */
  readonly freeform?: boolean;
  /** Pointer-drag freehand tool. Records points on pointermove and commits
   *  on pointerup (TradingView Brush behavior). */
  readonly continuous?: boolean;

  render(
    g: CanvasRenderingContext2D,
    d: Drawing,
    proj: Projector,
    selected: boolean,
  ): void;
  /**
   * Painted above every drawing while the pointer is over an unselected one,
   * in place of the thin handles every tool shows on hover (Position adds its
   * stats, Elliott waves their first label).
   */
  renderHoverOverlay?(
    g: CanvasRenderingContext2D,
    d: Drawing,
    proj: Projector,
  ): void;
  /**
   * A finger, which cannot hover, may also resize this tool from its handles
   * without selecting it first. The mouse can on every tool: TradingView shows
   * the handles on hover and they work at once (2026-12-22).
   */
  hoverHandles?: boolean;
  /** Handle that is not there while the drawing's text or "+ Add text" stands in its place (Circle's centre). */
  readonly handleUnderText?: HitResult["target"];
  /** How far from the line the mouse still takes the drawing; default `LINE_REACH` past its edge. */
  mouseReach?(d: Drawing): number;
  hitTest(
    d: Drawing,
    px: number,
    py: number,
    toX: HitTestProjector,
    toY: HitTestProjector,
  ): HitResult[];
  movePoints(
    origPoints: Point[],
    pointer: Point,
    dragTarget: "p1" | "p2" | "body",
    dragStart: Point,
  ): Point[];
  boundingBox(
    d: Drawing,
    toX: HitTestProjector,
    toY: HitTestProjector,
  ): { x: number; y: number; w: number; h: number } | null;

  /** Translate all points by the delta from dragStart to pointer. */
  move(
    origPoints: Point[],
    pointer: Point,
    dragStart: Point,
    context?: DrawingAdapterInteractionContext,
  ): Point[];
  /** Move a single anchor point to a new position. */
  moveAnchor(
    origPoints: Point[],
    index: number,
    pointer: Point,
    context?: DrawingAdapterInteractionContext,
  ): Point[];
  /** The points of a new drawing as the tool keeps them: some lay the last one on a line of their own. */
  placePoints?(points: Point[], projection: DrawingTransformProjection): Point[];
  /** The points of a finished drawing: some tools add more to the ones that were clicked. */
  completePoints?(points: Point[], projection: DrawingTransformProjection): Point[];
  /** Where the next point goes with Shift held, on tools that do not turn in steps there (`angleAnchors`). */
  shiftPoint?(placed: readonly Point[], pointer: Point, projection: DrawingTransformProjection): Point | null;
  /**
   * Shapes that carry text: once selected, all of their inside is clickable
   * and drags them (TradingView). Unselected, only their lines and text are.
   */
  isInside?(d: Drawing, px: number, py: number, toX: HitTestProjector, toY: HitTestProjector): boolean;
  /**
   * Tools computed from chart bars: where their points are shown, on the bars
   * and prices the data gives them. Read it through `displayedPoints`.
   */
  displayPoints?(d: Drawing, toX: HitTestProjector): readonly Point[];
  /** Return all interactive handle positions. */
  getAnchors(
    d: Drawing,
    toX: HitTestProjector,
    toY: HitTestProjector,
  ): Anchor[];
}

/** Runtime registration record: catalog metadata plus the geometry adapter. */
export interface DrawingToolDefinition<TProps = Record<string, unknown>>
  extends DrawingToolManifestEntry<TProps> {
  readonly adapter: DrawingAdapter;
}

export function previewHandlesAt(
  adapter: Pick<DrawingAdapter, "previewHandles"> | undefined,
  placedPoints: number,
): PreviewHandles {
  const modes = adapter?.previewHandles;
  return modes?.[Math.min(placedPoints, modes.length) - 1] ?? "placed";
}

// ---------------------------------------------------------------------------
// Default implementations (derived from movePoints)
// ---------------------------------------------------------------------------

export function defaultMove(
  origPoints: Point[],
  pointer: Point,
  dragStart: Point,
  context?: DrawingAdapterInteractionContext,
): Point[] {
  const dt = pointer.time - dragStart.time;
  const dp = pointer.price - dragStart.price;
  const candles = context?.candles ?? [];
  const interval = context?.barIntervalSeconds;
  if (
    candles.length < 2 ||
    !Number.isFinite(interval) ||
    Number(interval) <= 0
  ) {
    return origPoints.map((pt) => ({ time: pt.time + dt, price: pt.price + dp }));
  }

  const step = Number(interval);
  const logicalIndex = (time: number): number => {
    const first = candles[0].time;
    const lastIndex = candles.length - 1;
    const last = candles[lastIndex].time;
    if (time <= first) return (time - first) / step;
    if (time >= last) return lastIndex + (time - last) / step;

    let low = 0;
    let high = lastIndex;
    while (low + 1 < high) {
      const mid = (low + high) >>> 1;
      if (candles[mid].time <= time) low = mid;
      else high = mid;
    }
    const span = candles[high].time - candles[low].time;
    return span > 0
      ? low + (time - candles[low].time) / span
      : low;
  };
  const timeAtLogicalIndex = (logical: number): number => {
    if (logical <= 0) return candles[0].time + logical * step;
    const lastIndex = candles.length - 1;
    if (logical >= lastIndex) {
      return candles[lastIndex].time + (logical - lastIndex) * step;
    }
    const left = Math.floor(logical);
    const fraction = logical - left;
    return candles[left].time +
      fraction * (candles[left + 1].time - candles[left].time);
  };

  // Translate in logical-bar space. Timestamp addition changes an object's
  // screen width when it crosses a session/weekend/data gap; applying one
  // logical delta to every anchor preserves its rendered geometry.
  const logicalDelta = logicalIndex(pointer.time) - logicalIndex(dragStart.time);
  return origPoints.map((pt) => ({
    time: timeAtLogicalIndex(logicalIndex(pt.time) + logicalDelta),
    price: pt.price + dp,
  }));
}

export function defaultMoveAnchor(
  origPoints: Point[],
  index: number,
  pointer: Point,
): Point[] {
  const next = origPoints.map((pt) => ({ ...pt }));
  if (index >= 0 && index < next.length) {
    next[index] = { time: pointer.time, price: pointer.price };
  }
  return next;
}

/** While its bars are being chosen or moved a data tool shows only the range. */
export const isChoosingRange = (d: Drawing): boolean => !!d._creation || !!d._dragging;

/** The points as the user sees them: under the pointer while it moves them, else on the data. */
export function displayedPoints(
  d: Drawing,
  toX: HitTestProjector,
  adapter: Pick<DrawingAdapter, "displayPoints"> | undefined = getTool(d.tool),
): readonly Point[] {
  return adapter?.displayPoints && !isChoosingRange(d) ? adapter.displayPoints(d, toX) : d.points;
}

export function defaultGetAnchors(
  points: readonly Point[],
  toX: HitTestProjector,
  toY: HitTestProjector,
): Anchor[] {
  return points.map((pt, i) => {
    const x = toX(pt.time);
    const y = toY(pt.price);
    return {
      index: i,
      x,
      y,
      // `anchorIndex` is authoritative for 3+ point tools; p0 is the shared
      // visual label for additional vertices and must never be classified as
      // body movement.
      target: i === 0 ? "p1" : i === 1 ? "p2" : "p0",
    };
  });
}

// ---------------------------------------------------------------------------
// createAdapter — wraps a simple tool object into a full DrawingAdapter
// ---------------------------------------------------------------------------

/** An adapter whose move and anchor behaviour may be left to the defaults. */
export type SimpleTool =
  Omit<DrawingAdapter, "move" | "moveAnchor" | "getAnchors"> &
  Partial<Pick<DrawingAdapter, "move" | "moveAnchor" | "getAnchors">>;

export function createAdapter(t: SimpleTool): DrawingAdapter {
  return {
    ...t,
    move: t.move ?? ((orig, ptr, start, context) =>
      defaultMove(orig, ptr, start, context)),
    moveAnchor:
      t.moveAnchor ?? ((orig, idx, ptr) => defaultMoveAnchor(orig, idx, ptr)),
    getAnchors:
      t.getAnchors ?? ((d, toX, toY) => defaultGetAnchors(displayedPoints(d, toX, t), toX, toY)),
  };
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

const registry = new Map<DrawingTool, DrawingToolDefinition>();

/** Register a tool. Automatically wraps simple tools with defaults. */
export function registerTool(t: DrawingAdapter | SimpleTool): void {
  const adapter: DrawingAdapter = 'move' in t && 'moveAnchor' in t && 'getAnchors' in t
    ? t as DrawingAdapter
    : createAdapter(t as SimpleTool);
  if (registry.has(adapter.tool)) {
    throw new Error(`Duplicate drawing adapter registration: ${adapter.tool}`);
  }
  const metadata = getDrawingToolManifestEntry(adapter.tool);
  const expectedFreeform = metadata.creationMode === "click-freeform";
  const expectedContinuous = metadata.creationMode === "pointer-continuous";
  if (
    !metadata.persistent ||
    metadata.minPoints !== adapter.minPoints ||
    metadata.maxPoints !== adapter.maxPoints ||
    expectedFreeform !== !!adapter.freeform ||
    expectedContinuous !== !!adapter.continuous
  ) {
    throw new Error(`Drawing adapter creation contract disagrees with manifest: ${adapter.tool}`);
  }
  registry.set(adapter.tool, { ...metadata, adapter });
}
export function getTool(tool: DrawingTool): DrawingAdapter | undefined {
  return registry.get(tool)?.adapter;
}

export function allTools(): DrawingAdapter[] {
  return [...registry.values()].map((definition) => definition.adapter);
}

export function getToolDefinition(tool: DrawingTool): DrawingToolDefinition | undefined {
  return registry.get(tool);
}

/** Development/test bootstrap gate. Call after adapters.ts has loaded. */
export function assertDrawingToolRegistryComplete(): void {
  const missing = DRAWING_TOOLS.filter((tool) => !registry.has(tool));
  if (missing.length > 0) {
    throw new Error(`Missing drawing adapter registrations: ${missing.join(", ")}`);
  }
}

// Backward-compat alias.
/** @deprecated Use DrawingAdapter instead. */
export type DrawingToolPlugin = SimpleTool;
