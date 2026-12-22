/**
 * DrawingRendererLoop — rAF-based render loop for drawing overlays.
 */
import { anchoredProjector } from "../coordinates/screenAnchor";
import type { Drawing } from "@/types";
import { renderDrawing, withDrawingPane, type Projector } from "../drawingRenderer";
import { drawingCanvasToY, drawingPaneOwner, drawingPaneOwners, type DrawingPaneResolver } from "../coordinates/drawingPanes";
import type { Point } from "@/types";
import type { RefObject } from "react";
import { getTool, previewHandlesAt } from "../tools/ToolRegistry";
import { bindDrawingMarket } from "../data/drawingBars";
import { CoordinateCache } from "./CoordinateCache";
import { SpatialIndex } from "./SpatialIndex";
import { withGeometryFrame } from "./frameGeometry";
import type { HitBounds } from "../hittest/HitTestEngine";
import { PerformanceMonitor } from "./PerformanceMonitor";
import {
  sameRenderMemoState,
  selectedIdsHash,
  type RenderMemoState,
} from "./renderMemo";
import { getDrawingToolManifestEntry } from "../../../../types/drawingToolManifest";
import { drawSelectionAxisMarkers } from "../tools/plugins/axisLabels";
import {
  paintPriceBadges,
  placePriceBadges,
  priceBadgePlacementKey,
  type PlacedPriceBadge,
  type PriceAxisBadge,
  type PriceMarkerSlot,
} from "./priceAxisBadges";
import { collectHandles, handle, paintHandleHalo, paintHandles, setDraggedHandle } from "../tools/plugins/shared";
import { movedText, withPlacedTexts, type PlacedText } from "../tools/plugins/attachedText";
import { textPromptOf } from "./textPrompt";
import { resolveDrawingCreationDefaults } from "../settings/drawingToolPreferences";
import { pointGeometrySignature } from "./pointGeometrySignature";
import { drawingCanvasAbove } from "../interaction/FrameRectCache";
import {
  incrementChartPerformanceCounter,
  recordChartPerformanceDuration,
} from "../../../../services/chartPerformanceProbe";

const VIEWPORT_FOLLOW_MS = 450;
// Two 1080p layers at DPR 2 fit just under this budget (~64 MiB RGBA). Larger
// viewports cache only the more valuable side of the active drawing, or fall
// back to direct painting when even one layer would be too expensive.
const MAX_STATIC_CACHE_PIXELS = 16 * 1024 * 1024;
// Below this, painting the drawings costs no more than copying a full layer.
const MIN_STILL_LAYER_DRAWINGS = 6;

export interface StaticScenePartition {
  firstDynamicIndex: number;
  lastDynamicIndex: number;
}

/**
 * Keep all dynamic drawings in one ordered window. The static prefix/suffix
 * can then be cached independently without moving a dragged drawing above or
 * below neighbours with a different z-index.
 */
export function partitionStaticScene(
  drawings: readonly Pick<Drawing, "id">[],
  dynamicIds: ReadonlySet<string>,
): StaticScenePartition {
  let firstDynamicIndex = drawings.length;
  let lastDynamicIndex = drawings.length - 1;
  for (let i = 0; i < drawings.length; i++) {
    if (!dynamicIds.has(drawings[i].id)) continue;
    if (firstDynamicIndex === drawings.length) firstDynamicIndex = i;
    lastDynamicIndex = i;
  }
  return { firstDynamicIndex, lastDynamicIndex };
}

interface StaticSceneCache {
  drawingsHash: string;
  drawingsHidden: boolean;
  selectedDrawingId: string | null;
  selectedDrawingIdsHash: string;
  canvasW: number;
  canvasH: number;
  cssWidth: number;
  cssHeight: number;
  dpr: number;
  barIntervalSeconds: Projector["barIntervalSeconds"];
  marketContext: Projector["market"];
  firstDynamicIndex: number;
  lastDynamicIndex: number;
  prefixDrawings: Drawing[];
  suffixDrawings: Drawing[];
  prefixSelection: boolean[];
  suffixSelection: boolean[];
  prefixCanvas: HTMLCanvasElement | null;
  suffixCanvas: HTMLCanvasElement | null;
  /** Price badges of the cached layers; the layers themselves hold none. */
  prefixBadges: PriceAxisBadge[];
  suffixBadges: PriceAxisBadge[];
}

interface StaticSceneCacheInput {
  drawingsHash: string;
  drawingsHidden: boolean;
  selectedDrawingId: string | null;
  selectedDrawingIds: Set<string> | undefined;
  selectedDrawingIdsHash: string;
  canvasW: number;
  canvasH: number;
  cssWidth: number;
  cssHeight: number;
  dpr: number;
  barIntervalSeconds: Projector["barIntervalSeconds"];
  marketContext: Projector["market"];
  partition: StaticScenePartition;
  sorted: Drawing[];
  sourceCanvas: HTMLCanvasElement;
  projector: Projector;
}

function isSelected(
  drawing: Drawing,
  selectedDrawingId: string | null,
  selectedDrawingIds: Set<string> | undefined,
): boolean {
  return (
    drawing.id === selectedDrawingId ||
    selectedDrawingIds?.has(drawing.id) === true
  );
}

function paintDrawing(
  g: CanvasRenderingContext2D,
  drawing: Drawing,
  projector: Projector,
  selected: boolean,
): void {
  g.strokeStyle = drawing.color;
  g.fillStyle = drawing.color;
  // A level paints around its editor itself: the other levels keep their texts.
  if (!drawing._textEditing || drawing._textLevel !== undefined) {
    renderDrawing(g, drawing, projector, selected);
    return;
  }

  // The shared DOM editor is deliberately transparent, like TradingView's.
  // Suppress canvas glyphs for only the drawing being edited while preserving
  // its non-text geometry and selection handles. Intercepting the two canvas
  // text primitives keeps this behavior common to every current and future
  // text-capable drawing adapter.
  const fillText = g.fillText;
  const strokeText = g.strokeText;
  g.fillText = () => undefined;
  g.strokeText = () => undefined;
  try {
    renderDrawing(g, drawing, projector, selected);
  } finally {
    g.fillText = fillText;
    g.strokeText = strokeText;
  }
}

function paintDrawingRange(
  g: CanvasRenderingContext2D,
  drawings: readonly Drawing[],
  start: number,
  end: number,
  projector: Projector,
  selectedDrawingId: string | null,
  selectedDrawingIds: Set<string> | undefined,
): void {
  for (let i = start; i < end; i++) {
    const drawing = drawings[i];
    if (drawing.visible === false) continue;
    paintDrawing(
      g,
      drawing,
      projector,
      isSelected(drawing, selectedDrawingId, selectedDrawingIds),
    );
  }
}

function createStaticLayer(
  sourceCanvas: HTMLCanvasElement,
  canvasW: number,
  canvasH: number,
  dpr: number,
  drawings: readonly Drawing[],
  projector: Projector,
  selectedDrawingId: string | null,
  selectedDrawingIds: Set<string> | undefined,
): HTMLCanvasElement | null {
  try {
    const layer = sourceCanvas.ownerDocument.createElement("canvas");
    layer.width = canvasW;
    layer.height = canvasH;
    const context = layer.getContext("2d");
    if (!context) {
      layer.width = 0;
      layer.height = 0;
      return null;
    }
    // Same origin as the target: the price pane top, below the part above it.
    context.setTransform(dpr, 0, 0, dpr, 0, -(projector.top ?? 0) * dpr);
    paintDrawingRange(
      context,
      drawings,
      0,
      drawings.length,
      projector,
      selectedDrawingId,
      selectedDrawingIds,
    );
    return layer;
  } catch {
    // Canvas allocation can fail on very large surfaces or constrained GPUs.
    // Direct rendering remains the correctness-preserving fallback.
    return null;
  }
}

function buildStaticSceneCache(input: StaticSceneCacheInput): StaticSceneCache {
  const { firstDynamicIndex, lastDynamicIndex } = input.partition;
  const prefixDrawings = input.sorted.slice(0, firstDynamicIndex);
  const suffixDrawings = input.sorted.slice(lastDynamicIndex + 1);
  const prefixSelection = prefixDrawings.map((drawing) =>
    isSelected(
      drawing,
      input.selectedDrawingId,
      input.selectedDrawingIds,
    ),
  );
  const suffixSelection = suffixDrawings.map((drawing) =>
    isSelected(
      drawing,
      input.selectedDrawingId,
      input.selectedDrawingIds,
    ),
  );
  const layerPixels = input.canvasW * input.canvasH;
  let cachePrefix = prefixDrawings.length > 0;
  let cacheSuffix = suffixDrawings.length > 0;
  const prefixBadges: PriceAxisBadge[] = [];
  const suffixBadges: PriceAxisBadge[] = [];

  if (layerPixels <= 0 || layerPixels > MAX_STATIC_CACHE_PIXELS) {
    cachePrefix = false;
    cacheSuffix = false;
  } else if (
    Number(cachePrefix) * layerPixels +
      Number(cacheSuffix) * layerPixels >
    MAX_STATIC_CACHE_PIXELS
  ) {
    // Keep one full-size layer and directly paint the smaller static side.
    cachePrefix = prefixDrawings.length >= suffixDrawings.length;
    cacheSuffix = !cachePrefix;
  }

  return {
    drawingsHash: input.drawingsHash,
    drawingsHidden: input.drawingsHidden,
    selectedDrawingId: input.selectedDrawingId,
    selectedDrawingIdsHash: input.selectedDrawingIdsHash,
    canvasW: input.canvasW,
    canvasH: input.canvasH,
    cssWidth: input.cssWidth,
    cssHeight: input.cssHeight,
    dpr: input.dpr,
    barIntervalSeconds: input.barIntervalSeconds,
    marketContext: input.marketContext,
    firstDynamicIndex,
    lastDynamicIndex,
    prefixDrawings,
    suffixDrawings,
    prefixSelection,
    suffixSelection,
    prefixCanvas: cachePrefix
      ? createStaticLayer(
          input.sourceCanvas,
          input.canvasW,
          input.canvasH,
          input.dpr,
          prefixDrawings,
          { ...input.projector, priceBadges: prefixBadges },
          input.selectedDrawingId,
          input.selectedDrawingIds,
        )
      : null,
    suffixCanvas: cacheSuffix
      ? createStaticLayer(
          input.sourceCanvas,
          input.canvasW,
          input.canvasH,
          input.dpr,
          suffixDrawings,
          { ...input.projector, priceBadges: suffixBadges },
          input.selectedDrawingId,
          input.selectedDrawingIds,
        )
      : null,
    prefixBadges,
    suffixBadges,
  };
}

function sameDrawingRefs(
  cached: readonly Drawing[],
  drawings: readonly Drawing[],
  start: number,
): boolean {
  if (start < 0 || cached.length > drawings.length - start) return false;
  for (let i = 0; i < cached.length; i++) {
    if (cached[i] !== drawings[start + i]) return false;
  }
  return true;
}

function sameSelectionFlags(
  cached: readonly boolean[],
  drawings: readonly Drawing[],
  start: number,
  selectedDrawingId: string | null,
  selectedDrawingIds: Set<string> | undefined,
): boolean {
  if (start < 0 || cached.length > drawings.length - start) return false;
  for (let i = 0; i < cached.length; i++) {
    if (
      cached[i] !==
      isSelected(drawings[start + i], selectedDrawingId, selectedDrawingIds)
    ) {
      return false;
    }
  }
  return true;
}

// During repeated creation the previous selection becomes a normal drawing.
// Bake it into the existing prefix, leaving handles and the preview live.
// As with drag caches, forced viewport/asset paints discard the whole layer.
function extendCreationPrefix(cache: StaticSceneCache, input: StaticSceneCacheInput): boolean {
  const end = input.partition.firstDynamicIndex;
  if (!cache.prefixCanvas || cache.suffixDrawings.length ||
      cache.prefixDrawings.length > end || cache.prefixSelection.some(Boolean) ||
      cache.canvasW !== input.canvasW || cache.canvasH !== input.canvasH ||
      cache.cssWidth !== input.cssWidth || cache.cssHeight !== input.cssHeight ||
      cache.dpr !== input.dpr || cache.marketContext !== input.marketContext ||
      cache.barIntervalSeconds !== input.barIntervalSeconds ||
      !sameDrawingRefs(cache.prefixDrawings, input.sorted, 0)) return false;
  const ctx = cache.prefixCanvas.getContext("2d");
  if (!ctx) return false;
  const projector = { ...input.projector, priceBadges: cache.prefixBadges };
  paintDrawingRange(ctx, input.sorted, cache.prefixDrawings.length, end, projector, null, undefined);
  for (let i = cache.prefixDrawings.length; i < end; i++) {
    cache.prefixDrawings.push(input.sorted[i]);
    cache.prefixSelection.push(false);
  }
  cache.firstDynamicIndex = end;
  cache.lastDynamicIndex = input.sorted.length - 1;
  return true;
}

function canReuseStaticSceneCache(
  cache: StaticSceneCache,
  input: StaticSceneCacheInput,
): boolean {
  const { firstDynamicIndex, lastDynamicIndex } = input.partition;
  return (
    cache.drawingsHash === input.drawingsHash &&
    cache.drawingsHidden === input.drawingsHidden &&
    cache.selectedDrawingId === input.selectedDrawingId &&
    cache.selectedDrawingIdsHash === input.selectedDrawingIdsHash &&
    cache.canvasW === input.canvasW &&
    cache.canvasH === input.canvasH &&
    cache.cssWidth === input.cssWidth &&
    cache.cssHeight === input.cssHeight &&
    cache.dpr === input.dpr &&
    cache.barIntervalSeconds === input.barIntervalSeconds &&
    cache.marketContext === input.marketContext &&
    cache.firstDynamicIndex === firstDynamicIndex &&
    cache.lastDynamicIndex === lastDynamicIndex &&
    cache.prefixDrawings.length === firstDynamicIndex &&
    cache.suffixDrawings.length ===
      input.sorted.length - (lastDynamicIndex + 1) &&
    sameDrawingRefs(cache.prefixDrawings, input.sorted, 0) &&
    sameSelectionFlags(
      cache.prefixSelection,
      input.sorted,
      0,
      input.selectedDrawingId,
      input.selectedDrawingIds,
    ) &&
    sameDrawingRefs(
      cache.suffixDrawings,
      input.sorted,
      lastDynamicIndex + 1,
    ) &&
    sameSelectionFlags(
      cache.suffixSelection,
      input.sorted,
      lastDynamicIndex + 1,
      input.selectedDrawingId,
      input.selectedDrawingIds,
    )
  );
}

function compositeStaticLayer(
  target: CanvasRenderingContext2D,
  layer: HTMLCanvasElement,
): void {
  target.save();
  // Both canvases already contain DPR-scaled pixels. Copy in device space to
  // avoid a second scale/filter pass while retaining the target's CSS transform.
  target.setTransform(1, 0, 0, 1, 0, 0);
  target.drawImage(layer, 0, 0);
  target.restore();
}

/**
 * The last idle paint. Moving the pointer onto another drawing changes only
 * the highlight, so those paints keep the drawings of this scene and, from the
 * second one on, copy them from `layer` instead of drawing each again.
 */
interface StillScene {
  /** Everything besides the memo state that places a drawing on the canvas. */
  geometry: string;
  sorted: Drawing[];
  layer: HTMLCanvasElement | null;
  /** Price badges of these drawings; `layer` holds none. */
  badges: PriceAxisBadge[];
}

function disposeStillScene(scene: StillScene | null): void {
  if (!scene?.layer) return;
  scene.layer.width = 0;
  scene.layer.height = 0;
}

function disposeStaticSceneCache(cache: StaticSceneCache | null): void {
  if (!cache) return;
  if (cache.prefixCanvas) {
    cache.prefixCanvas.width = 0;
    cache.prefixCanvas.height = 0;
  }
  if (cache.suffixCanvas) {
    cache.suffixCanvas.width = 0;
    cache.suffixCanvas.height = 0;
  }
}

type RenderMachine = {
  state: string;
  anchors: Point[];
  /** The last anchor follows the pointer; it is not placed yet. */
  liveAnchor?: boolean;
  /** Index of the handle being dragged while `ResizingHandle`. */
  dragAnchor?: number;
  drawingTool: Drawing["tool"] | null;
};

export interface RenderLoopDeps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  toX: (time: number) => number | null;
  toY: (price: number) => number | null;
  getData: () => {
    drawings: Drawing[];
    drawingsHidden: boolean;
    selectedDrawingId: string | null;
    selectedDrawingIds?: Set<string>;
    drawColor: string;
    activeTool: Drawing["tool"];
    machine: RenderMachine | null;
    chartReady: boolean;
    /** Map of drawing ID → live points during drag. */
    livePoints: Map<string, Point[]> | null;
    draggingId: string | null;
    hoveredId: string | null;
    /** Index of the hovered drawing's handle under the pointer; -1 on its body. */
    hoveredAnchor?: number;
    /** Row of the Fibonacci level under the pointer. */
    hoveredLevel?: number;
    barIntervalSeconds?: number;
    marketContext?: Projector["market"];
    /** Measured scale sizes inside the canvas (see Projector). */
    priceScaleWidth?: number;
    timeScaleHeight?: number;
    paneHeight?: number;
    /** The last-price label on the price scale; price badges are kept off it. */
    priceMarker?: PriceMarkerSlot | null;
    /** Chart panes: drawings of an indicator are painted in its pane. */
    panes?: DrawingPaneResolver;
    /** Indicator the drawing being created belongs to (pane of its first click). */
    creationOwner?: string;
    /** Stored per-tool creation defaults, applied to the live preview. */
    toolDefaults?: Partial<Record<Drawing["tool"], Partial<Drawing>>>;
    /** The device has no hovering pointer ("+ Add text" shows on the selection). */
    touch?: boolean;
  };
  onVersionChange?: (cb: () => void, resize: () => void, scaled: () => void) => () => void;
  /**
   * Changes whenever the time or price to pixel mapping changes. While a
   * viewport change settles, follow frames repaint only when it changed; without
   * it every frame for VIEWPORT_FOLLOW_MS cleared and repainted the full canvas,
   * drawings or not (~27 frames after each interval switch).
   */
  viewportSignature?: () => string;
  /** After each paint that put drawings on the canvas. */
  onPainted?: () => void;
}

export interface RenderLoop {
  markDirty: (force?: boolean, followViewport?: boolean) => void;
  afterMarketChange: () => void;
  /**
   * Bounding boxes shared by the hit tests of one painted scene. Undefined
   * without a `viewportSignature`: nothing would say when they go stale.
   */
  hitBounds: () => HitBounds | undefined;
  /** The last-price label moved: repaint when that moves a price badge. */
  priceMarkerMoved: () => void;
  /** Where the last paint put the top of a drawing's (first) price badge. */
  priceBadgeTop: (drawingId: string) => number | undefined;
  /** Where the last paint put each drawing's text, or "+ Add text" in its place. */
  placedTexts: () => ReadonlyMap<string, readonly PlacedText[]>;
  destroy: () => void;
}

const paneOwnersCache = new WeakMap<Drawing[], Set<string>>();

/** Place and scale of the panes the drawings belong to; "" without indicator drawings. */
function panesSignatureOf(drawings: Drawing[], panes: DrawingPaneResolver | undefined): string {
  if (!panes) return "";
  let owners = paneOwnersCache.get(drawings);
  if (!owners) {
    owners = drawingPaneOwners(drawings);
    paneOwnersCache.set(drawings, owners);
  }
  return owners.size > 0 ? panes.signature(owners) : "";
}

const drawingIdentities = new WeakMap<Drawing, number>();
let nextDrawingIdentity = 1;

/** Stable per-object token; a changed drawing is a new object, hence a new token. */
function drawingIdentity(drawing: Drawing): number {
  let identity = drawingIdentities.get(drawing);
  if (identity === undefined) {
    identity = nextDrawingIdentity++;
    drawingIdentities.set(drawing, identity);
  }
  return identity;
}

export function createRenderLoop(deps: RenderLoopDeps): RenderLoop {
  const {
    canvasRef,
    toX: rawToX,
    toY: rawToY,
    getData,
    onVersionChange,
    viewportSignature,
    onPainted,
  } = deps;

  const coordCache = new CoordinateCache();
  const spatialIndex = new SpatialIndex();
  const perf = PerformanceMonitor.get();

  const toX = (time: number) => coordCache.timeToX(time, rawToX);
  const toY = (price: number) => coordCache.priceToY(price, rawToY);

  // Forces the next render to bypass the data-only memo guard. Set when the chart
  // viewport changes (pan/zoom/resize) — the drawing data is unchanged but every
  // (time,price)→pixel mapping has shifted, so the canvas MUST be repainted.
  let forceNext = true;
  // LWC can settle wheel zoom/autoscale across multiple frames. A single forced
  // repaint can sample an intermediate mapping and leave drawings visibly
  // detached until another event happens, so viewport changes keep forcing
  // redraws for a short burst.
  let viewportFollowUntil = 0;
  // A follow frame is due: repaint if the mapping moved since the last paint.
  let followPending = false;
  let lastViewportSignature: string | null = null;
  let rafId: number | null = null;
  // A redraw asked for after the teardown (a tool that ends late) must not start
  // the loop again: its chart is removed, and every frame of a viewport follow threw.
  let destroyed = false;
  let lastMemoState: RenderMemoState | null = null;
  let lastDrawingsRef: Drawing[] | null = null;
  let lastDrawingsHash = "";
  let lastSelectedIdsRef: Set<string> | undefined;
  let lastSelectedIdsHash = "-";
  let spatialDrawingsRef: Drawing[] | null = null;
  let spatialCanvasW = -1;
  let spatialCanvasH = -1;
  let spatialHidden = false;
  let spatialInvalidated = true;
  let staticSceneCache: StaticSceneCache | null = null;
  let stillScene: StillScene | null = null;
  // Counts the paints that may have changed a drawing's pixels (all but a
  // changed highlight): tools keep state from their last paint, e.g. the live
  // VWAP, that their bounding box reads.
  let sceneRevision = 0;
  let hitBoundsKey = "";
  let sceneHitBounds: HitBounds = new WeakMap();
  let creationGeometry: string | undefined;
  let clearedCanvas: HTMLCanvasElement | null = null;
  let clearedDpr = 0;
  // The price badges of the last paint, to tell whether a moved last price
  // pushes one of them elsewhere.
  let paintedBadges: PlacedPriceBadge[] = [];
  let paintedBadgesKey = "";
  let paintedCanvasTop = 0;
  let badgesMoved = false;
  const texts = new Map<string, readonly PlacedText[]>();
  let textPanes: DrawingPaneResolver | undefined;
  /** Tools place their texts in the drawing's pane, the pointer is on the canvas. */
  const recordTexts = (drawing: Drawing, placed: readonly PlacedText[]) => {
    const owner = drawingPaneOwner(drawing);
    const top = owner === undefined ? 0 : textPanes?.space(owner)?.top ?? 0;
    texts.set(drawing.id, top ? placed.map((text) => movedText(text, top)) : placed);
  };

  function drawingsHash(ds: Drawing[]): string {
    if (ds === lastDrawingsRef) return lastDrawingsHash;
    // The drawing store is immutable: every edit (geometry, style, text,
    // z-order, remote sync) produces a new object. Hashing object identity
    // therefore catches every visual change without listing each property,
    // so a newly added setting can never be silently skipped by the memo.
    let h = String(ds.length);
    for (let i = 0; i < ds.length; i++) h += "," + drawingIdentity(ds[i]);
    lastDrawingsRef = ds;
    lastDrawingsHash = h;
    return h;
  }

  function liveHash(pts: Map<string, Point[]> | null): string {
    if (!pts || pts.size === 0) return "-";
    let h = String(pts.size);
    for (const arr of pts.values()) {
      for (const pt of arr)
        h += "," + pointGeometrySignature(pt);
    }
    return h;
  }

  function render() {
    rafId = null;
    try {
      withGeometryFrame(toX, toY, () => withPlacedTexts(recordTexts, paint));
    } finally {
      setDraggedHandle(null);
      if (viewportFollowUntil > performance.now()) {
        followPending = true;
        schedule();
      }
    }
  }

  function paint() {
    const canvas = canvasRef.current;
    const data = getData();
    if (!canvas || !data.chartReady) return;
    textPanes = data.panes;
    const dpr = window.devicePixelRatio || 1;
    const empty = data.drawings.length === 0 && data.machine?.state !== "Drawing" &&
      !data.livePoints?.size && !data.draggingId;
    if (empty) {
      // No geometry can follow a settling scale. Clear the last drawing
      // once, then avoid a synchronous layout read after each market swap.
      viewportFollowUntil = 0;
      followPending = false;
      paintedBadges = [];
      paintedBadgesKey = "";
      badgesMoved = false;
      if (clearedCanvas === canvas && clearedDpr === dpr) return;
    }
    clearedCanvas = null;
    const t0 = performance.now();
    coordCache.nextFrame();
    const canvasRect = canvas.getBoundingClientRect();
    const cw = Math.round(canvasRect.width * dpr),
      ch = Math.round(canvasRect.height * dpr);
    // Drawing coordinates start at the price pane; the canvas reaches `above`
    // px higher over the indicator panes placed above it.
    const above = drawingCanvasAbove(canvas);
    const rect = { width: canvasRect.width, height: canvasRect.height - above };
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    const m = data.machine;
    const machineState = m?.state ?? "";
    // Signature of the in-progress (rubber-band) anchors. Must include their
    // POSITIONS, not just the count — otherwise the live preview freezes after the
    // first move because the anchor count stops changing while the pointer moves.
    let machineAnchorsSig = "-";
    if (m && m.anchors.length > 0) {
      // Placing a point does not move it, but its label and handle appear.
      machineAnchorsSig = `${m.anchors.length}${m.liveAnchor ? "~" : ""}`;
      for (const a of m.anchors)
        machineAnchorsSig += "," + pointGeometrySignature(a);
    }
    const drawHash = drawingsHash(data.drawings);
    const liveH = liveHash(data.livePoints);
    let selectedHash = lastSelectedIdsHash;
    if (data.selectedDrawingIds !== lastSelectedIdsRef) {
      selectedHash = selectedIdsHash(data.selectedDrawingIds);
      lastSelectedIdsRef = data.selectedDrawingIds;
      lastSelectedIdsHash = selectedHash;
    }
    const prompted = data.drawingsHidden ? null : textPromptOf(data);
    const memoState: RenderMemoState = {
      drawingsHash: drawHash,
      selectedDrawingId: data.selectedDrawingId,
      selectedDrawingIdsHash: selectedHash,
      drawingsHidden: data.drawingsHidden,
      machineState,
      machineAnchorsSig,
      activeTool: data.activeTool,
      drawColor: data.drawColor,
      liveHash: liveH,
      hoveredId: data.hoveredId && `${data.hoveredId}#${data.hoveredAnchor ?? -1}`,
      textPromptId: prompted && `${prompted.drawing.id}#${prompted.level ?? ""}`,
      canvasW: cw,
      canvasH: ch,
      paneHeight: data.paneHeight ?? 0,
      panesSignature: panesSignatureOf(data.drawings, data.panes),
      barIntervalSeconds: data.barIntervalSeconds ?? 60,
      marketContext: data.marketContext,
    };

    const signature = viewportSignature?.() ?? null;
    const forcedRender = forceNext ||
      (followPending && (signature === null || signature !== lastViewportSignature));
    followPending = false;
    const badgesDirty = badgesMoved;
    badgesMoved = false;
    if (
      !forcedRender &&
      !badgesDirty &&
      lastMemoState &&
      sameRenderMemoState(memoState, lastMemoState)
    ) {
      incrementChartPerformanceCounter("drawing.paint.skipped");
      return;
    }

    const sceneGeometry = signature === null
      ? null
      : JSON.stringify([signature, above, rect.width, rect.height, dpr, data.priceScaleWidth, data.timeScaleHeight]);
    const interactionActive =
      data.draggingId !== null ||
      (data.livePoints?.size ?? 0) > 0 ||
      (m?.state === "Drawing" && m.anchors.length > 0);
    const highlightOnly = !forcedRender && !interactionActive && stillScene !== null &&
      stillScene.geometry === sceneGeometry && lastMemoState !== null &&
      sameRenderMemoState({ ...memoState, hoveredId: lastMemoState.hoveredId }, lastMemoState);
    if (!highlightOnly) {
      disposeStillScene(stillScene);
      stillScene = null;
      sceneRevision += 1;
    }

    forceNext = false;
    lastViewportSignature = signature;
    if (forcedRender) {
      disposeStaticSceneCache(staticSceneCache);
      staticSceneCache = null;
    }
    lastMemoState = memoState;
    const g = canvas.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, above * dpr);
    g.clearRect(0, -above, rect.width, canvasRect.height);
    if (empty) {
      clearedCanvas = canvas;
      clearedDpr = dpr;
    }

    let storeDrawings: Drawing[] = data.drawingsHidden ? [] : data.drawings;
    if (data.livePoints && data.livePoints.size > 0) {
      let copied = false;
      for (let i = 0; i < storeDrawings.length; i++) {
        const pts = data.livePoints.get(storeDrawings[i].id);
        if (pts) {
          if (!copied) {
            storeDrawings = [...storeDrawings];
            copied = true;
          }
          storeDrawings[i] = { ...storeDrawings[i], points: pts, _dragging: true };
        }
      }
    }

    const projector: Projector = {
      toX,
      toY,
      width: rect.width,
      height: rect.height,
      top: -above,
      priceScaleWidth: data.priceScaleWidth,
      timeScaleHeight: data.timeScaleHeight,
      paneHeight: data.paneHeight,
      barIntervalSeconds: data.barIntervalSeconds,
      market: data.marketContext,
      panes: data.panes,
      priceBadges: [],
    };
    // Hit tests bring the raw projector, the paint its cached one.
    bindDrawingMarket([rawToX, toX], data.marketContext && {
      ...data.marketContext,
      barIntervalSeconds: data.barIntervalSeconds,
    });
    const priceBadges = projector.priceBadges!;
    const pr =
      m?.state === "Drawing" && m.anchors.length > 0 ? m.anchors : null;
    const tool =
      m?.state === "Drawing" ? (m.drawingTool ?? data.activeTool) : null;
    // The preview is the drawing that will be committed: same manifest and
    // user defaults, so colour/width/extension never jump on the last click.
    const pendingStyle =
      pr && tool
        ? resolveDrawingCreationDefaults(tool, data.toolDefaults?.[tool], data.drawColor)
        : null;
    const creationAdapter = tool ? getTool(tool) : undefined;
    const pendingDrawing =
      pr && tool && pendingStyle &&
      pr.length >= (creationAdapter?.previewPoints ?? creationAdapter?.minPoints ?? 2)
        ? ({
            ...pendingStyle,
            id: "__pending",
            tool,
            points: pr,
            visible: true,
            _creation: m?.liveAnchor ? "live" : "placed",
            ...(data.creationOwner ? { ownerIndicatorId: data.creationOwner } : {}),
          } as Drawing)
        : null;
    const all = pendingDrawing
      ? [...storeDrawings, pendingDrawing]
      : storeDrawings;

    const liveOverrides = new Map<string, Drawing>();
    if (data.livePoints && data.livePoints.size > 0) {
      for (const drawing of storeDrawings) {
        if (data.livePoints.has(drawing.id)) {
          liveOverrides.set(drawing.id, drawing);
        }
      }
    }
    // Pending creation geometry is transient just like drag geometry. Keep the
    // committed scene index stable and inject the one preview object at query
    // time instead of rebuilding every tool's bounds on every pointer sample.
    if (pendingDrawing) liveOverrides.set(pendingDrawing.id, pendingDrawing);
    const canReuseSpatialIndex =
      liveOverrides.size > 0 &&
      !spatialInvalidated &&
      spatialDrawingsRef === data.drawings &&
      spatialCanvasW === cw &&
      spatialCanvasH === ch &&
      spatialHidden === data.drawingsHidden;
    let viewport: Drawing[];
    if (highlightOnly && stillScene) {
      viewport = stillScene.sorted;
    } else if (canReuseSpatialIndex) {
      viewport = spatialIndex.queryViewportWithOverrides(
        0,
        -above,
        rect.width,
        canvasRect.height,
        liveOverrides,
      );
    } else {
      // Index only committed drawings. Transient overrides are added by
      // queryViewportWithOverrides above, so their changing geometry cannot
      // invalidate the static scene index.
      spatialIndex.rebuild(storeDrawings, toX, toY, { width: rect.width, height: rect.height }, data.panes);
      viewport = liveOverrides.size > 0
        ? spatialIndex.queryViewportWithOverrides(
            0,
            -above,
            rect.width,
            canvasRect.height,
            liveOverrides,
          )
        : spatialIndex.queryViewport(0, -above, rect.width, canvasRect.height);
      spatialDrawingsRef = data.drawings;
      spatialCanvasW = cw;
      spatialCanvasH = ch;
      spatialHidden = data.drawingsHidden;
      spatialInvalidated = false;
    }
    // Projected tools can opt out when future-space coordinates collapse their
    // spatial bounds because the current time scale cannot represent them.
    const viewportIds = new Set(viewport.map((drawing) => drawing.id));
    for (const d of storeDrawings) {
      if (
        d.visible !== false &&
        getDrawingToolManifestEntry(d.tool).viewportCulling === "always-render" &&
        !viewportIds.has(d.id)
      ) {
        viewport.push(d);
        viewportIds.add(d.id);
      }
    }
    const sorted = viewport
      .map((drawing) => (drawing.id === prompted?.drawing.id
        ? { ...drawing, _textPrompt: true, _textLevel: prompted.level }
        : drawing))
      .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));

    const handleAt = (drawing: Drawing | undefined, index = -1) => {
      if (!drawing || index < 0) return null;
      const paneToY = drawingCanvasToY(drawing, toY, data.panes) ?? toY;
      const placed = anchoredProjector(drawing, { ...projector, toY: paneToY });
      const anchor = getTool(drawing.tool)?.getAnchors(drawing, placed.toX, placed.toY)
        .find((candidate) => candidate.index === index);
      return anchor?.x != null && anchor.y != null ? { x: anchor.x, y: anchor.y } : null;
    };
    if (m?.state === "ResizingHandle") {
      setDraggedHandle(handleAt(sorted.find(({ id }) => id === data.draggingId), m.dragAnchor));
    }

    const dynamicIds = new Set<string>();
    if (data.draggingId) dynamicIds.add(data.draggingId);
    if (data.livePoints) {
      for (const id of data.livePoints.keys()) dynamicIds.add(id);
    }
    if (pendingDrawing) dynamicIds.add(pendingDrawing.id);
    const partition = partitionStaticScene(sorted, dynamicIds);
    const viewportIsFollowing = viewportFollowUntil > performance.now();
    let frameCache: StaticSceneCache | null = null;
    const creatingLevels = data.activeTool === "fibRetracement" && sorted.length >= 12 &&
      !data.draggingId && !data.livePoints?.size && !data.drawingsHidden &&
      signature !== null && cw * ch <= MAX_STATIC_CACHE_PIXELS;
    const geometry = creatingLevels
      ? JSON.stringify([signature, memoState.panesSignature, above, data.paneHeight, data.priceScaleWidth, data.timeScaleHeight])
      : undefined;
    if (geometry !== creationGeometry) {
      disposeStaticSceneCache(staticSceneCache);
      staticSceneCache = null;
      creationGeometry = geometry;
    }
    if ((interactionActive || creatingLevels) && !viewportIsFollowing) {
      if (creatingLevels) {
        const selected = sorted.findIndex(d => isSelected(d, data.selectedDrawingId, data.selectedDrawingIds));
        if (selected >= 0) partition.firstDynamicIndex = Math.min(partition.firstDynamicIndex, selected);
        partition.lastDynamicIndex = sorted.length - 1;
      }
      const cacheInput: StaticSceneCacheInput = {
        drawingsHash: drawHash,
        drawingsHidden: data.drawingsHidden,
        selectedDrawingId: data.selectedDrawingId,
        selectedDrawingIds: data.selectedDrawingIds,
        selectedDrawingIdsHash: selectedHash,
        canvasW: cw,
        canvasH: ch,
        cssWidth: rect.width,
        cssHeight: rect.height,
        dpr,
        // Keep the raw projector value in the cache key. The render memo uses
        // a 60-second fallback for cheap equality, but adapters may distinguish
        // an explicit interval from an omitted one during an active drag.
        barIntervalSeconds: data.barIntervalSeconds,
        marketContext: data.marketContext,
        partition,
        sorted,
        sourceCanvas: canvas,
        projector,
      };
      if (
        !staticSceneCache ||
        !(creatingLevels
          ? extendCreationPrefix(staticSceneCache, cacheInput)
          : canReuseStaticSceneCache(staticSceneCache, cacheInput))
      ) {
        disposeStaticSceneCache(staticSceneCache);
        texts.clear();
        staticSceneCache = buildStaticSceneCache(cacheInput);
      }
      frameCache = staticSceneCache;
    } else {
      disposeStaticSceneCache(staticSceneCache);
      staticSceneCache = null;
      if (!highlightOnly) texts.clear();
    }

    if (highlightOnly && stillScene && !frameCache) {
      if (!stillScene.layer && sorted.length >= MIN_STILL_LAYER_DRAWINGS && cw * ch <= MAX_STATIC_CACHE_PIXELS) {
        stillScene.layer = createStaticLayer(
          canvas,
          cw,
          ch,
          dpr,
          sorted,
          // The badges are known from the paint that made this scene.
          { ...projector, priceBadges: [] },
          data.selectedDrawingId,
          data.selectedDrawingIds,
        );
      }
    } else if (!interactionActive && !creatingLevels && sceneGeometry !== null) {
      stillScene = { geometry: sceneGeometry, sorted, layer: null, badges: [] };
    }

    let drawn = 0;
    for (const drawing of sorted) {
      if (drawing.visible !== false) drawn++;
    }
    const hovered = data.hoveredId
      ? sorted.find((d) => d.id === data.hoveredId && d.visible !== false)
      : null;
    if (frameCache) {
      const middleStart = frameCache.firstDynamicIndex;
      const middleEnd = frameCache.lastDynamicIndex + 1;
      if (frameCache.prefixCanvas) {
        compositeStaticLayer(g, frameCache.prefixCanvas);
        priceBadges.push(...frameCache.prefixBadges);
      } else {
        paintDrawingRange(
          g,
          sorted,
          0,
          middleStart,
          projector,
          data.selectedDrawingId,
          data.selectedDrawingIds,
        );
      }
      paintDrawingRange(
        g,
        sorted,
        middleStart,
        middleEnd,
        projector,
        data.selectedDrawingId,
        data.selectedDrawingIds,
      );
      if (frameCache.suffixCanvas) {
        compositeStaticLayer(g, frameCache.suffixCanvas);
        priceBadges.push(...frameCache.suffixBadges);
      } else {
        paintDrawingRange(
          g,
          sorted,
          middleEnd,
          sorted.length,
          projector,
          data.selectedDrawingId,
          data.selectedDrawingIds,
        );
      }
    } else if (stillScene?.layer) {
      compositeStaticLayer(g, stillScene.layer);
      priceBadges.push(...stillScene.badges);
    } else {
      paintDrawingRange(
        g,
        sorted,
        0,
        sorted.length,
        projector,
        data.selectedDrawingId,
        data.selectedDrawingIds,
      );
      // Before the badges of the selection and the preview join the frame.
      if (stillScene) stillScene.badges = [...priceBadges];
    }

    if (hovered && !data.drawingsHidden) {
      const grip = m?.state === "Idle" ? handleAt(hovered, data.hoveredAnchor) : null;
      const selected = isSelected(hovered, data.selectedDrawingId, data.selectedDrawingIds);
      const overlay = selected ? undefined : getTool(hovered.tool)?.renderHoverOverlay;
      withDrawingPane(g, hovered, projector, (paneProjector) => {
        if (overlay) {
          g.save();
          overlay(g, hovered, anchoredProjector(hovered, paneProjector));
          g.restore();
        }
        const thin = !selected && !overlay;
        if (!thin && !grip) return;
        const handles = collectHandles(g, () => renderDrawing(g, hovered, { ...paneProjector, priceBadges: [] }, true));
        if (thin) paintHandles(g, handles, 1);
        if (grip) paintHandleHalo(g, handles, grip);
      });
    }

    // Selection/creation chrome sits above every drawing, as in TradingView.
    if (!data.drawingsHidden) {
      const selected = data.selectedDrawingId
        ? sorted.find((d) => d.id === data.selectedDrawingId && d.visible !== false)
        : null;
      if (selected) {
        withDrawingPane(g, selected, projector, (paneProjector) =>
          drawSelectionAxisMarkers(g, selected, anchoredProjector(selected, paneProjector)));
      }
      if (
        pr &&
        tool &&
        getDrawingToolManifestEntry(tool).creationMode !== "pointer-continuous"
      ) {
        const creating = {
          ...pendingStyle,
          id: "__pending",
          tool,
          points: pr,
          ...(data.creationOwner ? { ownerIndicatorId: data.creationOwner } : {}),
        } as Drawing;
        const creatingToY = drawingCanvasToY(creating, toY, data.panes) ?? toY;
        // Multi-anchor tools cannot render their shape until every anchor
        // exists; like TradingView, show the anchors placed so far joined by
        // the first leg(s) so the user sees what the next click will build.
        if (!pendingDrawing && pr.length >= 2) {
          g.save();
          g.strokeStyle = creating.color;
          g.lineWidth = creating.lineWidth || 2;
          g.setLineDash([]);
          g.beginPath();
          pr.forEach((point, index) => {
            const x = toX(point.time);
            const y = creatingToY(point.price);
            if (x == null || y == null) return;
            if (index === 0) g.moveTo(x, y);
            else g.lineTo(x, y);
          });
          g.stroke();
          g.restore();
        }
        withDrawingPane(g, creating, projector, (paneProjector) =>
          drawSelectionAxisMarkers(g, creating, paneProjector));
        const placed = m?.liveAnchor ? pr.slice(0, -1) : pr;
        const mode = previewHandlesAt(creationAdapter, placed.length);
        if (mode === "own" && pendingDrawing) {
          withDrawingPane(g, pendingDrawing, projector, (paneProjector) => paintHandles(g, collectHandles(g, () =>
            renderDrawing(g, pendingDrawing, { ...paneProjector, priceBadges: [] }, true)), 2));
        } else if (mode !== "none") {
          for (const point of mode === "live" ? pr : placed) {
            const x = toX(point.time);
            const y = creatingToY(point.price);
            if (x != null && y != null) handle(g, x, y);
          }
        }
      }
    }

    paintedCanvasTop = -above;
    paintedBadges = placePriceBadges(priceBadges, paintedCanvasTop, data.priceMarker ?? null);
    paintPriceBadges(g, paintedBadges, paintedCanvasTop, rect.width);
    paintedBadgesKey = priceBadgePlacementKey(paintedBadges);
    onPainted?.();

    const renderMs = performance.now() - t0;
    perf.recordFrame(renderMs, 0, drawn, all.length - drawn, all.length);
    incrementChartPerformanceCounter("drawing.paint.frames");
    recordChartPerformanceDuration("drawing.paint", renderMs);
  }

  function schedule() {
    if (destroyed || rafId !== null) return;
    rafId = requestAnimationFrame(() => render());
  }
  function markDirty(force = false, followViewport = false) {
    if (force) {
      forceNext = true;
      spatialInvalidated = true;
    }
    if (followViewport) {
      viewportFollowUntil = Math.max(
        viewportFollowUntil,
        performance.now() + VIEWPORT_FOLLOW_MS,
      );
    }
    schedule();
  }
  let unsubVersion: (() => void) | undefined;
  // Viewport changes (pan/zoom/resize) keep the drawing data identical but shift
  // every pixel mapping, so force a repaint that bypasses the data-only guard.
  if (onVersionChange) {
    unsubVersion = onVersionChange(() => markDirty(true, true), () => {
      clearedCanvas = null;
      markDirty(true, true);
    }, () => {
      // The chart has just painted another price scale: move in the same
      // frame, unless a paint of this frame already used that scale.
      if (rafId !== null) cancelAnimationFrame(rafId);
      followPending = true;
      spatialInvalidated = true;
      render();
    });
  }
  schedule();
  return {
    markDirty,
    afterMarketChange: () => {
      // A follow frame from the previous interval may be queued before
      // the chart's paint. Move it behind the pending time-scale reset
      // in this same frame so we never project onto the old range first.
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = null;
      markDirty(true, true);
    },
    hitBounds: () => {
      if (!viewportSignature) return undefined;
      const { drawings, panes } = getData();
      const key = `${sceneRevision}|${viewportSignature()}|${panesSignatureOf(drawings, panes)}`;
      if (key !== hitBoundsKey) {
        hitBoundsKey = key;
        sceneHitBounds = new WeakMap();
      }
      return sceneHitBounds;
    },
    priceMarkerMoved: () => {
      if (paintedBadges.length === 0 || badgesMoved) return;
      const placed = placePriceBadges(
        paintedBadges.map(({ badge }) => badge),
        paintedCanvasTop,
        getData().priceMarker ?? null,
      );
      if (priceBadgePlacementKey(placed) === paintedBadgesKey) return;
      badgesMoved = true;
      schedule();
    },
    priceBadgeTop: (drawingId) => {
      const placed = paintedBadges.find(({ badge }) => badge.drawingId === drawingId);
      return placed && placed.top + paintedCanvasTop - placed.badge.canvasTop;
    },
    placedTexts: () => texts,
    destroy: () => {
      destroyed = true;
      unsubVersion?.();
      disposeStaticSceneCache(staticSceneCache);
      staticSceneCache = null;
      disposeStillScene(stillScene);
      stillScene = null;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    },
  };
}
