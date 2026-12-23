"use client";
import {
  memo,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { UTCTimestamp } from "lightweight-charts";
import {
  useChartCandles,
  useChartCtx,
  useChartViewportVersionStore,
} from "./ChartContext";
import { createChartValueStore } from "./chartValueStore";
import { priceMarkerSlot } from "./priceMarkerSlot";
import { atom, useAtomValue, useSetAtom, getDefaultStore } from "jotai";
import {
  candlesAtom,
  drawingsAtom,
  activeToolAtom,
  drawColorAtom,
  drawingChartIdAtom,
  drawingLayoutIdAtom,
  drawingToolPreferencesAtom,
  selectedDrawingIdAtom,
  selectedDrawingIdsAtom,
  addDrawingAtom,
  updateDrawingAtom,
  batchUpdateDrawingsAtom,
  selectDrawingAtom,
  toggleSelectDrawingAtom,
  removeDrawingAtom,
  duplicateDrawingAtom,
  setActiveToolAtom,
  setEditingDrawingAtom,
  selectAllAtom,
  symbolAtom,
  setSymbolAtom,
  timeframeAtom,
  setTimeframeAtom,
  resolvedChartTimeZoneAtom,
} from "@/store/chartStore";
import { TF_SECONDS, type Candle, type Drawing, type Point } from "@/types";
import { getDrawingToolManifestEntry, resolveDrawingProperty } from "@/types/drawingToolManifest";
import {
  hiddenChartLayers,
  resolveDrawingCreationDefaults,
} from "./drawing/settings/drawingToolPreferences";
import {
  effectiveMagnetMode,
  snapPointToMagnet,
} from "./drawing/interaction/OhlcMagnetSnap";
import { getDrawingOriginRect } from "./drawing/interaction/FrameRectCache";
import { DrawingContextMenu } from "./DrawingContextMenu";
import { DrawingSettingsToolbar } from "./DrawingSettingsToolbar";
import {
  useDrawingInteractionManager,
  createRenderLoop,
  type RenderLoop,
} from "./drawing/engine/DrawingEngine";
import { useCommandHistory } from "./drawing/history/useCommandHistory";
import {
  CreateDrawingCommand,
  DeleteDrawingCommand,
  PropertyChangeCommand,
} from "./drawing/history/CommandManager";
import { TextEditor } from "./drawing/TextEditor";
import { textEditorFrame, TextBoxEditor } from "./drawing/TextBoxEditor";
import { ownText, type TextPlacement } from "./drawing/tools/plugins/attachedText";
import { layoutTextBox } from "./drawing/tools/plugins/TextTool";
import { ImageUploadDialog } from "./drawing/image/ImageUploadDialog";
import {
  ImageFileRejected,
  imageFileErrorMessage,
  prepareImageFile,
  type PreparedImage,
} from "./drawing/image/imageFile";
import { subscribeImageLoads } from "./drawing/tools/plugins/ImageTool";
import { activeChartSlotAtom } from "@/store/replayLayoutStore";
import { pushToastAtom } from "@/store/toastStore";
import {
  TextEditSession,
  type TextEditOutcome,
} from "./drawing/interaction/TextEditSession";
import type { ClickedText } from "./drawing/interaction/SelectionSession";
import { displayedPoints, getTool } from "./drawing/tools/ToolRegistry";
import { drawingMarketCandles } from "./drawing/renderer/renderMemo";
import {
  positionHitDataCoversEntry,
  resolvePositionHit,
} from "./drawing/tools/positionHitResolution";
import { subscribeChartViewportEvents } from "./chartViewportEvents";
import { setChartInteractionLocked } from "./chartInteractionLock";
import { isChartRemoved } from "./chartLifecycle";
import { uid } from "@/utils/id";
import { runDrawingAdapterContractAudit } from "./drawing/testing/adapterContractAudit";
import type { DrawingInteractionTestHarness } from "./drawing/testing/testHarnessTypes";
import { reconcileDrawingLifecycle } from "./drawing/lifecycle/drawingLifecycle";
import { isDrawingVisibleAtTimeframe } from "./drawing/visibility/drawingIntervalVisibility";
import {
  drawingTimeToCoordinate,
  freehandTimeBetweenBars,
  resolveCandleBarIntervalSeconds,
} from "./drawing/coordinates/drawingCoordinates";
import type { PointerProjectionOptions } from "./drawing/interaction/pointerProjection";
import { mt5SymbolInfoAtom } from "@/store/mt5Store";
import { useMarketSymbol } from "@/store/marketSymbolStore";
import { readsBarValuesAt } from "./drawing/data/drawingBars";
import { useProfileDetail } from "./drawing/data/profileDetail";
import { CursorModeOverlay } from "./drawing/CursorModeOverlay";
import { LongPressValuesTooltip } from "./LongPressValuesTooltip";
import {
  anchorDrawingPatch,
  canvasSizeOf,
  screenAnchoredProjectors,
  unanchorDrawingPatch,
} from "./drawing/coordinates/screenAnchor";
import { incrementChartPerformanceCounter } from "@/services/chartPerformanceProbe";
import { workspaceReadyAtom } from "@/store/authStore";
import {
  positionBarCountForViewport,
  positionDefaultBoxPx,
  positionRiskDistanceForViewport,
  resolvePositionCreationTimeline,
  type PositionDrawingCreationOptions,
} from "./drawing/tools/positionCreation";
import { chartPricePaneIndex } from "./chartRegistry";
import { moveCrosshair } from "./crosshairSynchronization";
import { createChartPaneResolver } from "./drawing/coordinates/chartPaneResolver";
import {
  clampToPane,
  drawingCanvasToY,
  drawingPaneOwner,
  paneCanvasProjector,
  type DrawingPaneSpace,
} from "./drawing/coordinates/drawingPanes";
import type { PaneProjection } from "./drawing/interaction/DrawingInteractionManager";

declare global {
  interface Window {
    __drawingInteractionTest?: DrawingInteractionTestHarness;
  }
}

const STANDALONE_TEXT_EDITOR_WIDTH = 160;
const EMPTY_SELECTED_DRAWING_IDS = new Set<string>();
const coarsePointer = typeof window === "undefined" ? null : window.matchMedia("(pointer: coarse)");
/** Stands in for the legacy candles atom once the chart context exists. */
const NO_CANDLES_ATOM = atom<Candle[]>([]);
const noCandles = (): Candle[] => [];

/**
 * DrawingLayer state read at event/frame time, with `candles` read live from
 * the chart (a getter: the compiler cannot lower one inside a component).
 */
function drawingLayerState<
  T extends {
    barIntervalSeconds: number;
    marketContext: { tickSize?: number; candles: readonly Candle[] };
  },
>(values: T, barSpacing: number | undefined, candles: () => Candle[]) {
  return {
    ...values,
    get candles() {
      return candles();
    },
    adapterContext: {
      tickSize: values.marketContext.tickSize,
      barIntervalSeconds: values.barIntervalSeconds,
      barSpacing,
      candles: values.marketContext.candles,
    },
  };
}

/** A tool placed by a click and written on the chart (Text). */
function placesText(tool: Drawing["tool"]): boolean {
  const { overlayExtension, chartText } = getDrawingToolManifestEntry(tool);
  return overlayExtension === "text-editor" && chartText !== undefined;
}

const samePlacement = (a: TextPlacement | null, b: TextPlacement | null) =>
  a === b || (a !== null && b !== null &&
    (Object.keys({ ...a, ...b }) as (keyof TextPlacement)[]).every((key) => a[key] === b[key]));

/**
 * Size of a new Long / Short position from the zoom, undefined for other tools.
 * `pane` is the drawing's pane: a position can sit in an indicator pane, on its
 * scale, as on TradingView.
 * Outside the component: React Compiler (Rust) skips a whole component when one
 * of its callbacks reassigns a `let` that a nested function reads.
 */
function positionCreationOptions(
  d: Drawing,
  chartContext: ReturnType<typeof useChartCtx>,
  canvasRect: { width: number; height: number } | undefined,
  pane: DrawingPaneSpace | null,
  toX: (time: number) => number | null,
): PositionDrawingCreationOptions | undefined {
  if (!getDrawingToolManifestEntry(d.tool).positionSide || d.points.length !== 1 || !d.points[0]) {
    return undefined;
  }
  const entry = d.points[0].price;
  const entryY = pane ? pane.toLocalY(entry) : chartContext?.candleSeries.priceToCoordinate(entry);
  const barSpacing = chartContext?.chart.timeScale().options().barSpacing;
  const entryX = toX(d.points[0].time);
  const availableRightWidth = canvasRect && entryX != null
    ? Math.max(1, canvasRect.width - entryX - 12)
    : undefined;
  const mainPane = chartContext?.chart.paneSize(chartPricePaneIndex(chartContext.chart));
  const defaultBox = positionDefaultBoxPx(
    mainPane?.width ?? canvasRect?.width,
    pane?.height ?? mainPane?.height ?? canvasRect?.height,
  );
  const barCount = positionBarCountForViewport(
    barSpacing,
    defaultBox.widthPx,
    availableRightWidth,
  );
  const creationBarIntervalSeconds = resolveCandleBarIntervalSeconds(
    chartContext?.candles ?? [],
    TF_SECONDS[getDefaultStore().get(timeframeAtom)],
    60,
  );
  const timeline = resolvePositionCreationTimeline(
    d.points[0].time,
    creationBarIntervalSeconds,
    barCount,
    chartContext?.candles ?? [],
  );
  let riskPriceDistance: number | undefined;
  if (
    chartContext &&
    canvasRect &&
    entryY != null &&
    Number.isFinite(entryY)
  ) {
    const symmetricRoom = Math.max(
      0,
      Math.min(entryY, (pane?.height ?? canvasRect.height) - entryY),
    );
    if (symmetricRoom > 0) {
      const riskHeightPx = Math.max(
        1,
        Math.min(defaultBox.riskHeightPx, symmetricRoom * 0.55),
      );
      const valueAt = (y: number) => pane
        ? pane.valueAtLocalY(y)
        : chartContext.candleSeries.coordinateToPrice(y);
      riskPriceDistance = positionRiskDistanceForViewport(
        entry,
        valueAt(entryY - riskHeightPx),
        valueAt(entryY + riskHeightPx),
      );
    }
  }
  return {
    barCount,
    riskPriceDistance,
    entryTime: timeline.entryTime,
    rightEdgeTime: timeline.rightEdgeTime,
  };
}

export const DrawingLayer = memo(function DrawingLayer({ slot }: { slot?: number }) {
  incrementChartPerformanceCounter("react.DrawingLayer.renders");
  // The drawings canvas repaints from its own viewport subscription (render
  // loop below); React only re-renders per pan frame while a selected or
  // edited drawing places DOM overlays at chart coordinates.
  const ctx = useChartCtx({ viewport: false });
  const viewportVersionStore = useChartViewportVersionStore();
  const activeChartSlot = useAtomValue(activeChartSlotAtom);
  // Layout-wide surfaces (Image dialog, clipboard paste) belong to the active chart.
  const isActiveChart = slot === undefined || slot === activeChartSlot;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawings = useAtomValue(drawingsAtom);
  const activeTool = useAtomValue(activeToolAtom);
  const drawColor = useAtomValue(drawColorAtom);
  const drawingToolPreferences = useAtomValue(drawingToolPreferencesAtom);
  const selectedDrawingId = useAtomValue(selectedDrawingIdAtom);
  const selectedDrawingIds = useAtomValue(selectedDrawingIdsAtom);
  const symbol = useAtomValue(symbolAtom);
  const timeframe = useAtomValue(timeframeAtom);
  const timeZone = useAtomValue(resolvedChartTimeZoneAtom);
  const drawingLayoutId = useAtomValue(drawingLayoutIdAtom);
  const drawingChartId = useAtomValue(drawingChartIdAtom);
  // Toolbar Hide (drawings scope) removes every drawing from paint and hit tests.
  const drawingsHidden = hiddenChartLayers(drawingToolPreferences).drawings;
  const visibleDrawings = useMemo(
    () => drawingsHidden
      ? []
      : drawings.filter((drawing) => isDrawingVisibleAtTimeframe(drawing, timeframe)),
    [drawings, drawingsHidden, timeframe],
  );
  // Repaint drawings on a forming-bar tick only when one of them (or the tool
  // being drawn) reads candle prices/volume; see `drawingMarketCandles`.
  const valueReaders = useMemo(
    () => visibleDrawings.filter((drawing) => getTool(drawing.tool)?.readsCandleValues),
    [visibleDrawings],
  );
  // Mounted inside PriceChart's provider: a forming-bar tick re-renders this
  // layer only when a drawing reads candle values or the bars themselves
  // changed (see `drawingMarketCandles`). The selector keeps the array it
  // returned last, so an unchanged selection is the same array. Before the
  // chart is ready, the legacy candles atom (cleared and refilled on a
  // switch) stands in.
  const marketCandlesRef = useRef<readonly Candle[] | null>(null);
  const selectMarketCandles = useCallback(
    (next: Candle[]) => {
      const last = next.at(-1)?.time ?? 0;
      const readsLastBar = getTool(activeTool as Drawing["tool"])?.readsCandleValues === true ||
        valueReaders.some((drawing) => readsBarValuesAt(drawing, last));
      const selected = drawingMarketCandles(marketCandlesRef.current, next, readsLastBar);
      marketCandlesRef.current = selected;
      return selected;
    },
    [activeTool, valueReaders],
  );
  const chartMarketCandles = useChartCandles(selectMarketCandles);
  const legacyCandles = useAtomValue(ctx ? NO_CANDLES_ATOM : candlesAtom);
  const marketCandles = ctx ? chartMarketCandles : legacyCandles;
  const barIntervalSeconds = useMemo(
    () => resolveCandleBarIntervalSeconds(marketCandles, TF_SECONDS[timeframe], 60),
    [marketCandles, timeframe],
  );
  const mt5SymbolInfo = useAtomValue(mt5SymbolInfoAtom)[symbol];
  const catalog = useMarketSymbol(symbol);
  const profileDetail = useProfileDetail(visibleDrawings, {
    symbol,
    timeframe,
    candles: marketCandles,
    barIntervalSeconds,
  });
  const marketContext = useMemo(() => {
    const tickSize = mt5SymbolInfo?.tickSize ?? mt5SymbolInfo?.point ?? catalog?.tickSize;
    const tickValue = mt5SymbolInfo?.tickValue;
    const pointValue =
      Number.isFinite(tickValue) && Number(tickValue) > 0 &&
      Number.isFinite(tickSize) && Number(tickSize) > 0
        ? Number(tickValue) / Number(tickSize)
        : 1;
    return {
      symbol,
      candles: marketCandles,
      profileDetail,
      timeZone,
      tickSize,
      pricePrecision: catalog?.pricePrecision ?? 2,
      pointValue,
      assetClass: catalog?.assetClass,
    };
  }, [catalog, marketCandles, mt5SymbolInfo, profileDetail, symbol, timeZone]);
  const interactionVisibleDrawingsCacheRef = useRef({
    drawings,
    timeframe,
    visibleDrawings,
  });
  useLayoutEffect(() => {
    interactionVisibleDrawingsCacheRef.current = {
      drawings,
      timeframe,
      visibleDrawings,
    };
  }, [drawings, timeframe, visibleDrawings]);
  const addDrawing = useSetAtom(addDrawingAtom);
  const updateDrawing = useSetAtom(updateDrawingAtom);
  const batchUpdateDrawings = useSetAtom(batchUpdateDrawingsAtom);
  const selectDrawing = useSetAtom(selectDrawingAtom);
  const toggleSelectDrawing = useSetAtom(toggleSelectDrawingAtom);
  const removeDrawing = useSetAtom(removeDrawingAtom);
  const duplicateDrawing = useSetAtom(duplicateDrawingAtom);
  const setActiveTool = useSetAtom(setActiveToolAtom);
  const setSymbol = useSetAtom(setSymbolAtom);
  const setTimeframe = useSetAtom(setTimeframeAtom);
  const setEditingDrawing = useSetAtom(setEditingDrawingAtom);
  const selectAll = useSetAtom(selectAllAtom);
  const pushToast = useSetAtom(pushToastAtom);

  const [textEditSession, setTextEditSession] = useState<TextEditSession | null>(null);

  const { manager: commandManager, commitMoves, undo, redo, execute } = useCommandHistory(
    addDrawing,
    removeDrawing,
    updateDrawing,
    batchUpdateDrawings,
  );
  const ctxRef = useRef(ctx);
  useLayoutEffect(() => {
    ctxRef.current = ctx;
  }, [ctx]);
  /** The chart to paint on; null once it is removed, which can be a frame before this layer unmounts. */
  const paintedCtx = useCallback(() => {
    const current = ctxRef.current;
    return current && !isChartRemoved(current.chart) ? current : null;
  }, []);
  /** The chart's candles now (event time; does not re-render on a tick). */
  const liveCandles = useCallback(
    () => ctxRef.current?.candles ?? getDefaultStore().get(candlesAtom),
    [],
  );
  const textEditingRenderRef = useRef<{ source: Drawing[]; session: TextEditSession; result: Drawing[] } | null>(null);
  const toX = useCallback((time: number) => {
    const chart = ctxRef.current?.chart;
    if (!chart) return null;
    const candles = ctxRef.current?.candles ?? getDefaultStore().get(candlesAtom);
    return drawingTimeToCoordinate(
      chart,
      candles,
      TF_SECONDS[getDefaultStore().get(timeframeAtom)],
      time,
    );
  }, []);
  const toY = useCallback(
    (price: number) =>
      ctxRef.current?.candleSeries.priceToCoordinate(price) ?? null,
    [],
  );
  // Imperatively freeze the chart's pan & zoom. Called synchronously the moment
  // a drag/draw begins (in the pointerdown handler) so the very first
  // pointermove of a *fast* drag can't leak through to the chart's
  // pressedMouseMove handler before React has a chance to run the effect below.
  const freezeChart = useCallback((busy: boolean) => {
    const chart = ctxRef.current?.chart;
    if (chart) setChartInteractionLocked(chart, "drawing-imperative", busy);
  }, []);
  // TradingView keeps the crosshair on the pointer while a drawing is dragged.
  const followPointer = useCallback((point: Point, owner: string | undefined, pointer: MouseEvent) => {
    const c = ctxRef.current;
    if (!c) return;
    // In an indicator pane the crosshair sits on the indicator's scale.
    const series = owner === undefined ? c.candleSeries : c.indicatorScaleSeries?.(owner)?.[0];
    if (!series) return;
    moveCrosshair(c.chart, point.price, point.time as UTCTimestamp, series, pointer);
  }, []);
  // Panes of this chart in canvas coordinates, measured per call (panes move).
  const paneResolver = useCallback(
    () => createChartPaneResolver(paintedCtx(), canvasRef.current),
    [paintedCtx],
  );
  /** Canvas y of a value on the scale of a drawing's pane; null while its indicator is off the chart. */
  const drawingToY = useCallback(
    (drawing: Pick<Drawing, "ownerIndicatorId">) => drawingCanvasToY(drawing, toY, paneResolver()),
    [paneResolver, toY],
  );
  const fromEvent = useCallback((
    e: MouseEvent,
    options?: PointerProjectionOptions,
    /** Project in this pane (owner undefined: price pane), pointer kept inside it. */
    pane?: { owner: string | undefined },
  ): Point | null => {
    const c = ctxRef.current;
    const cv = canvasRef.current;
    if (!c || !cv) return null;
    const r = getDrawingOriginRect(cv);
    // The canvas, the chart container, and the time-scale pane all share the same
    // left edge and CSS-pixel width, so the local X maps 1:1 to a time-scale
    // coordinate. Do NOT rescale by timeScale().width() (which excludes the right
    // price axis) — that compresses every click's X and shifts hit-testing along
    // the line, making endpoint grabs miss and select the body instead. This
    // matches PriceChart's own coordinateToTime(localX) usage.
    const lx = e.clientX - r.left;
    const ly = e.clientY - r.top;
    const ts = c.chart.timeScale();
    let t = ts.coordinateToTime(lx) as number | null;
    const candles = ctxRef.current?.candles ?? getDefaultStore().get(candlesAtom);
    const firstTime = candles[0]?.time;
    const lastTime = candles[candles.length - 1]?.time;
    if (
      t == null ||
      (firstTime != null && lastTime != null && (t < firstTime || t > lastTime))
    ) {
      // Lightweight Charts may return either null or a wall-clock timestamp in
      // whitespace. Canonicalize both forms to timeframe-aligned logical bars
      // so time -> pixel is the exact inverse of this pointer projection.
      const logical = ts.coordinateToLogical(lx);
      if (logical != null && candles.length >= 2) {
        const lastIdx = candles.length - 1;
        const configuredInterval = resolveCandleBarIntervalSeconds(
          candles,
          TF_SECONDS[getDefaultStore().get(timeframeAtom)],
          60,
        );
        const observedInterval = candles[lastIdx].time - candles[lastIdx - 1].time;
        const interval = Number.isFinite(configuredInterval) && configuredInterval > 0
          ? configuredInterval
          : observedInterval;
        // Lightweight Charts logical indices are not guaranteed to start at
        // zero for our active candle slice. Anchor the inverse projection to a
        // candle's actual logical coordinate instead of assuming array index
        // === logical index; otherwise pre-history clicks can reproject far to
        // the left after creation.
        for (let index = lastIdx; index >= 0; index--) {
          const anchorX = ts.timeToCoordinate(candles[index].time as UTCTimestamp);
          if (anchorX == null) continue;
          const anchorLogical = ts.coordinateToLogical(anchorX);
          if (anchorLogical == null) continue;
          // Logical indices are whole numbers; freehand samples take the
          // fraction from pixels so whitespace strokes stay smooth too.
          const barSpacing = ts.options().barSpacing;
          const barDelta = options?.subBarTime && barSpacing > 0
            ? (lx - anchorX) / barSpacing
            : Math.round(logical - anchorLogical);
          t = Math.round(candles[index].time + barDelta * interval);
          break;
        }
      }
    } else if (options?.subBarTime) {
      // coordinateToTime snaps to the nearest bar; freehand samples keep the
      // pointer's fraction between bars so the stroke does not staircase.
      // coordinateToLogical is no help here: LWC 5 returns a whole index
      // (Math.ceil), so the fraction comes from pixels / bar spacing.
      const barX = ts.timeToCoordinate(t as UTCTimestamp);
      const barSpacing = ts.options().barSpacing;
      if (barX != null && barSpacing > 0) {
        t = freehandTimeBetweenBars(
          candles,
          t,
          (lx - barX) / barSpacing,
          resolveCandleBarIntervalSeconds(
            candles,
            TF_SECONDS[getDefaultStore().get(timeframeAtom)],
            60,
          ),
        );
      }
    }
    let p: number | null;
    if (pane) {
      const space = paneResolver()?.space(pane.owner);
      if (!space) return null;
      p = space.valueAtLocalY(clampToPane(ly, space) - space.top);
    } else {
      p = c.candleSeries.coordinateToPrice(ly);
    }
    if (t == null || p == null) return null;
    return { time: t as number, price: p };
  }, [paneResolver]);
  const paneProjection = useCallback((owner: string | undefined): PaneProjection | null => {
    const space = paneResolver()?.space(owner);
    if (!space) return null;
    return {
      fromEvent: (event, options) => fromEvent(event, options, { owner }),
      toY: owner === undefined ? toY : paneCanvasProjector(space),
    };
  }, [fromEvent, paneResolver, toY]);
  // Demonstration strokes swallow pointer moves; keep the crosshair on the pointer like TradingView.
  const followStrokePointer = useCallback((event: PointerEvent) => {
    const point = fromEvent(event);
    if (point) followPointer(point, undefined, event);
  }, [fromEvent, followPointer]);
  // Toolbar "Anchor drawing" (TradingView Text): pin to the screen position, or
  // unpin and move the points to where the drawing is shown.
  const toggleScreenAnchor = useCallback((drawing: Drawing) => {
    const cv = canvasRef.current;
    const size = canvasSizeOf(cv);
    if (!cv || !size) return;
    const frame = getDrawingOriginRect(cv);
    const patch = drawing.anchored
      ? unanchorDrawingPatch(drawing, toX, toY, size, (x, y) => fromEvent(
          new PointerEvent("pointermove", { clientX: frame.left + x, clientY: frame.top + y }),
        ))
      : anchorDrawingPatch(drawing, toX, toY, size);
    if (!patch) return;
    const before = Object.fromEntries(
      Object.keys(patch).map((key) => [key, drawing[key as keyof Drawing]]),
    ) as Partial<Drawing>;
    execute(new PropertyChangeCommand(updateDrawing, drawing.id, patch, before));
  }, [execute, fromEvent, toX, toY, updateDrawing]);
  const indicatorValuesAt = ctx?.indicatorValuesAt;
  const snapPoint = useCallback(
    (point: Point, tool: Drawing["tool"], event: Pick<MouseEvent, "ctrlKey" | "metaKey">, owner?: string): Point => {
      // The magnet snaps to candles; an indicator pane has none.
      if (owner !== undefined || !getDrawingToolManifestEntry(tool).magnetEligible) return point;
      const mode = effectiveMagnetMode(
        drawingToolPreferences.magnetEnabled,
        drawingToolPreferences.magnetMode,
        event.ctrlKey || event.metaKey,
      );
      if (!mode) return point;
      return snapPointToMagnet({
        point,
        candles: liveCandles(),
        mode,
        indicatorValuesAt: drawingToolPreferences.snapToIndicators ? indicatorValuesAt : undefined,
        toX,
        toY,
      });
    },
    [liveCandles, indicatorValuesAt, drawingToolPreferences.magnetEnabled, drawingToolPreferences.magnetMode, drawingToolPreferences.snapToIndicators, toX, toY],
  );

  // Render inputs read by the interaction manager and the render loop at
  // event/frame time; refreshed after each commit, before any effect runs.
  const layerStateValues = {
    drawings,
    visibleDrawings,
    activeTool,
    drawColor,
    drawingToolPreferences,
    symbol,
    timeframe,
    barIntervalSeconds,
    marketContext,
    drawingsLocked: drawingToolPreferences.lockDrawings,
    ctxReady: !!ctx,
    drawingsHidden,
    selectedDrawingId,
    selectedDrawingIds,
  };
  // Live candles are wired in by the layout effect, before any reader runs.
  const stateRef = useRef(drawingLayerState(layerStateValues, undefined, noCandles));
  useLayoutEffect(() => {
    stateRef.current = drawingLayerState(
      layerStateValues,
      ctxRef.current?.chart.timeScale().options().barSpacing,
      liveCandles,
    );
  });

  useEffect(() => {
    if (selectedDrawingId && !visibleDrawings.some((drawing) => drawing.id === selectedDrawingId)) {
      selectDrawing(null);
    }
  }, [selectDrawing, selectedDrawingId, visibleDrawings]);

  const markDirtyRef = useRef<(force?: boolean) => void>(() => {});
  const afterMarketChangeRef = useRef<(() => void) | null>(null);
  const hitBoundsRef = useRef<RenderLoop["hitBounds"] | null>(null);
  const hitBounds = useCallback(() => hitBoundsRef.current?.(), []);
  const priceBadgeTopRef = useRef<RenderLoop["priceBadgeTop"] | null>(null);
  const placedTextsRef = useRef<RenderLoop["placedTexts"] | null>(null);
  const placedTexts = useCallback(() => placedTextsRef.current?.(), []);
  const addDrawingWithHistory = useCallback(
    (d: Drawing) => {
      // `execute()` runs the command immediately (CreateDrawingCommand.execute()
      // calls addDrawing itself) and records it for undo — do NOT also call
      // addDrawing(d) directly here, or every new drawing gets inserted twice
      // under the same id (confirmed via a real repro: two identical entries
      // with an identical id in the persisted drawings array).
      const positionCreation = positionCreationOptions(
        d,
        ctxRef.current,
        canvasRef.current ? getDrawingOriginRect(canvasRef.current) : undefined,
        paneResolver()?.space(drawingPaneOwner(d)) ?? null,
        toX,
      );
      const addForCommand = (drawing: Drawing) => addDrawing(
        positionCreation ? { drawing, positionCreation } : drawing,
      );
      execute(new CreateDrawingCommand(addForCommand, removeDrawing, d));
    },
    [addDrawing, removeDrawing, execute, paneResolver, toX],
  );
  const scheduleRedraw = useCallback(() => {
    markDirtyRef.current();
  }, []);
  const textEditSessionRef = useRef(textEditSession);
  useLayoutEffect(() => {
    textEditSessionRef.current = textEditSession;
  }, [textEditSession]);
  /** A Text left empty on the chart goes when it is deselected (TradingView). */
  const emptyTextRef = useRef<{ id: string; isNew: boolean } | null>(null);
  const applyTextEditOutcome = useCallback(
    (outcome: TextEditOutcome) => {
      if (outcome.kind !== "close") emptyTextRef.current = null;
      if (outcome.kind === "create") {
        removeDrawing(outcome.placeholderId);
        execute(new CreateDrawingCommand(addDrawing, removeDrawing, outcome.drawing));
      } else if (outcome.kind === "update") {
        execute(
          new PropertyChangeCommand(
            updateDrawing,
            outcome.drawingId,
            outcome.after,
            outcome.before,
          ),
        );
        const tool = stateRef.current.drawings.find(({ id }) => id === outcome.drawingId)?.tool;
        if (outcome.after.text === "" && tool && placesText(tool)) {
          emptyTextRef.current = { id: outcome.drawingId, isNew: false };
        }
      } else if (outcome.kind === "cancel-create") {
        removeDrawing(outcome.placeholderId);
      }
      textEditSessionRef.current = null;
      setTextEditSession(null);
      scheduleRedraw();
    },
    [addDrawing, execute, removeDrawing, scheduleRedraw, updateDrawing],
  );
  /** Ends the open edit once, whichever of its listeners comes first. */
  const commitTextEdit = useCallback((text?: string) => {
    const session = textEditSessionRef.current;
    if (!session) return null;
    applyTextEditOutcome(session.finish(text));
    return session;
  }, [applyTextEditOutcome]);
  const commitTextEditRef = useRef(commitTextEdit);
  useLayoutEffect(() => {
    commitTextEditRef.current = commitTextEdit;
  }, [commitTextEdit]);
  const previousSymbolRef = useRef(symbol);
  useEffect(() => {
    if (previousSymbolRef.current !== symbol && textEditSessionRef.current) {
      applyTextEditOutcome(textEditSessionRef.current.cancel());
    }
    previousSymbolRef.current = symbol;
  }, [applyTextEditOutcome, symbol]);
  useEffect(
    () => () => {
      const session = textEditSessionRef.current;
      const unsaved = session?.isNew ? session.drawingId : emptyTextRef.current?.isNew && emptyTextRef.current.id;
      if (unsaved) removeDrawing(unsaved);
    },
    [removeDrawing],
  );
  useEffect(() => {
    const left = emptyTextRef.current;
    if (!left || textEditSession || selectedDrawingIds.has(left.id)) return;
    emptyTextRef.current = null;
    const drawing = stateRef.current.drawings.find(({ id }) => id === left.id);
    // Deleted meanwhile, or given a text in the settings.
    if (!drawing || drawing.text?.trim()) return;
    if (left.isNew) removeDrawing(left.id);
    else execute(new DeleteDrawingCommand(addDrawing, removeDrawing, drawing));
  }, [addDrawing, execute, removeDrawing, selectedDrawingIds, textEditSession]);

  // The text of a line or shape is edited where the canvas paints it: after
  // each paint the editor moves to the place the paint gave the text.
  const [editedTextStore] = useState(() => createChartValueStore<TextPlacement | null>(null, samePlacement));
  const editedTextPlacement = useSyncExternalStore(editedTextStore.subscribe, editedTextStore.get, editedTextStore.get);
  const followEditedText = useCallback(({ drawingId, level }: ClickedText) => {
    editedTextStore.set(ownText(placedTexts()?.get(drawingId), level)?.placement ?? null);
  }, [editedTextStore, placedTexts]);
  const handleTextEdit = useCallback((text: ClickedText) => {
    const drawing = stateRef.current.drawings.find((candidate) => candidate.id === text.drawingId);
    if (!drawing) return;
    followEditedText(text);
    const left = emptyTextRef.current;
    setTextEditSession(left?.isNew && left.id === drawing.id
      ? TextEditSession.placed(drawing)
      : TextEditSession.attached(drawing, text.level));
  }, [followEditedText]);

  // Handle Text tool placement: create an empty drawing and show inline editor.
  const handleTextPlace = useCallback(
    (tool: Drawing["tool"], point: Point, color: string, owner?: string) => {
      const canvas = canvasRef.current;
      if (!canvas || !ctx) return;
      const id = uid("dw");
      const x =
        ctx.chart.timeScale().timeToCoordinate(point.time as UTCTimestamp) ?? 0;
      const ownerField = owner !== undefined ? { ownerIndicatorId: owner } : {};
      const y = drawingToY(ownerField)?.(point.price) ?? 0;
      const drawing: Drawing = {
        ...resolveDrawingCreationDefaults(
          tool,
          drawingToolPreferences.toolDefaults[tool],
          color,
        ),
        id,
        tool,
        points: [point],
        text: "",
        ...ownerField,
      } as Drawing;
      addDrawing(drawing);
      if (!placesText(tool)) {
        setTextEditSession(TextEditSession.standalone(drawing, { x, y }));
        return;
      }
      // The first paint is still to come; a phone opens its keyboard only for a
      // field that has the focus now.
      editedTextStore.set(layoutTextBox(drawing, x, y).placement ?? null);
      emptyTextRef.current = { id, isNew: true };
      setTextEditSession(TextEditSession.placed(drawing));
    },
    [ctx, addDrawing, drawingToY, drawingToolPreferences.toolDefaults, editedTextStore],
  );

  // TradingView Image: Ok (or Ctrl+V) places the picture at the pane centre at
  // its natural CSS size, scaled down only when it would not fit the pane.
  const placeImage = useCallback(
    (image: PreparedImage, opacity: number): boolean => {
      const c = ctxRef.current;
      const cv = canvasRef.current;
      if (!c || !cv) return false;
      const frame = getDrawingOriginRect(cv);
      const paneWidth = c.chart.timeScale().width() || frame.width;
      const paneHeight = c.chart.paneSize(chartPricePaneIndex(c.chart))?.height || frame.height;
      const fit = Math.min(1, (paneWidth * 0.8) / image.width, (paneHeight * 0.8) / image.height);
      const point = fromEvent(
        { clientX: frame.left + paneWidth / 2, clientY: frame.top + paneHeight / 2 } as PointerEvent,
        { subBarTime: true },
      );
      if (!point) return false;
      const drawing = {
        ...resolveDrawingCreationDefaults(
          "image",
          drawingToolPreferences.toolDefaults.image,
          drawColor,
        ),
        id: uid("dw"),
        tool: "image",
        points: [point],
        content: { kind: "image", sourceUrl: image.dataUrl },
        imageSize: {
          width: Math.max(1, Math.round(image.width * fit)),
          height: Math.max(1, Math.round(image.height * fit)),
        },
        opacity,
      } as Drawing;
      execute(new CreateDrawingCommand(addDrawing, removeDrawing, drawing));
      selectDrawing(drawing.id);
      scheduleRedraw();
      return true;
    },
    [addDrawing, drawColor, drawingToolPreferences.toolDefaults, execute, fromEvent, removeDrawing, scheduleRedraw, selectDrawing],
  );
  const imageDialogOpen =
    isActiveChart &&
    getDrawingToolManifestEntry(activeTool).overlayExtension === "image-upload";
  const handleImageDialogOk = useCallback(
    (image: PreparedImage, opacity: number) => {
      if (!placeImage(image, opacity)) return;
      setActiveTool("crosshair");
      pushToast({ title: "Next time you can use Ctrl + V for quick paste", duration: 4000 });
    },
    [placeImage, pushToast, setActiveTool],
  );
  const handleImageDialogCancel = useCallback(() => setActiveTool("crosshair"), [setActiveTool]);
  const handleImagePaste = useCallback(
    (file: File) => {
      if (!isActiveChart) return;
      prepareImageFile(file)
        .then((image) => {
          placeImage(image, 1);
        })
        .catch((reason: unknown) => {
          pushToast({
            title: imageFileErrorMessage(reason instanceof ImageFileRejected ? reason.reason : "decode"),
            variant: "error",
          });
        });
    },
    [isActiveChart, placeImage, pushToast],
  );
  // A picture decodes after its drawing is first painted; repaint once it can.
  useEffect(() => subscribeImageLoads(() => markDirtyRef.current(true)), []);

  // Parent layout effects have scheduled the native candle and scale writes
  // by this point, including when the new interval is already cached.
  useEffect(() => {
    afterMarketChangeRef.current?.();
  }, [symbol, timeframe]);

  // The render loop is dirty-driven: it only repaints when markDirty() is called.
  // Store mutations that bypass the interaction manager — delete (keyboard/menu),
  // undo/redo, color change, lock/hide, selection change — update `drawings` but
  // would otherwise not repaint until the next pan/tick. Force a repaint whenever
  // any render-relevant store state changes so the canvas updates immediately.
  useEffect(() => {
    markDirtyRef.current();
  }, [
    drawings,
    visibleDrawings,
    selectedDrawingId,
    selectedDrawingIds,
    drawColor,
    activeTool,
    symbol,
    timeframe,
    marketContext,
    textEditSession,
  ]);

  useEffect(() => {
    const handleTextEditorCanvasPointerDown = (event: PointerEvent) => {
      if (!textEditSessionRef.current) return;
      const target = event.target as Element | null;
      if (target?.closest?.("[data-inline-text-editor]")) return;
      if (target?.closest?.("[data-chart-ui],[data-drawing-toolbar]")) return;

      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const insideCanvas =
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom;
      if (!insideCanvas) return;

      // A new Text takes the click that ends it. An older text is kept and the
      // click does what it always does (TradingView, 2026-12-23).
      if (commitTextEditRef.current()?.isNew) {
        event.preventDefault();
        event.stopImmediatePropagation();
        event.stopPropagation();
      }
    };
    document.addEventListener(
      "pointerdown",
      handleTextEditorCanvasPointerDown,
      true,
    );
    return () => {
      document.removeEventListener(
        "pointerdown",
        handleTextEditorCanvasPointerDown,
        true,
      );
    };
  }, []);

  const {
    machine,
    cursorStyle,
    ctxMenu,
    setCtxMenu,
    reset,
    machineRef,
    livePointsRef,
    drawingIdRef,
    hoveredIdRef,
    hoveredAnchorRef,
    hoveredLevelRef,
    creationOwnerRef,
  } = useDrawingInteractionManager({
    canvasRef,
    activeTool,
    fromEvent,
    toX,
    toY,
    getState: () => {
      // Toolbar/Jotai writes are synchronous, while the React render that
      // refreshes stateRef may be deferred until after a fast mouse/touch tap.
      // Read creation inputs directly at the pointer boundary so the first
      // chart event after selecting a tool cannot observe the previous tool.
      const store = getDefaultStore();
      const currentTimeframe = store.get(timeframeAtom);
      const currentSymbol = store.get(symbolAtom);
      const currentDrawings = store.get(drawingsAtom);
      const visibleCache = interactionVisibleDrawingsCacheRef.current;
      const currentVisibleDrawings =
        visibleCache.drawings === currentDrawings &&
        visibleCache.timeframe === currentTimeframe
          ? visibleCache.visibleDrawings
          : currentDrawings.filter((drawing) =>
              isDrawingVisibleAtTimeframe(drawing, currentTimeframe),
            );
      if (
        visibleCache.drawings !== currentDrawings ||
        visibleCache.timeframe !== currentTimeframe
      ) {
        interactionVisibleDrawingsCacheRef.current = {
          drawings: currentDrawings,
          timeframe: currentTimeframe,
          visibleDrawings: currentVisibleDrawings,
        };
      }
      return {
        ...stateRef.current,
        activeTool: store.get(activeToolAtom),
        drawColor: store.get(drawColorAtom),
        drawingToolPreferences: store.get(drawingToolPreferencesAtom),
        drawings: stateRef.current.drawingsHidden ? [] : currentVisibleDrawings,
        visibleDrawings: stateRef.current.drawingsHidden ? [] : currentVisibleDrawings,
        selectedDrawingId: store.get(selectedDrawingIdAtom),
        selectedDrawingIds: store.get(selectedDrawingIdsAtom),
        candles: ctxRef.current?.candles ?? store.get(candlesAtom),
        symbol: currentSymbol,
        timeframe: currentTimeframe,
        adapterContext: {
          tickSize: stateRef.current.marketContext.tickSize,
          barIntervalSeconds: resolveCandleBarIntervalSeconds(
            ctxRef.current?.candles ?? store.get(candlesAtom),
            TF_SECONDS[currentTimeframe],
            60,
          ),
          barSpacing: ctxRef.current?.chart.timeScale().options().barSpacing,
          candles: ctxRef.current?.candles ?? store.get(candlesAtom),
        },
      };
    },
    addDrawing: addDrawingWithHistory,
    insertDrawing: addDrawing,
    updateDrawing,
    removeDrawing,
    selectDrawing,
    toggleSelectDrawing,
    setActiveTool,
    scheduleRedraw,
    commitMoves,
    executeCommand: execute,
    undo,
    redo,
    selectAll,
    duplicateDrawing,
    openDrawingSettings: (id) => {
      const drawing = stateRef.current.drawings.find((d) => d.id === id);
      if (drawing) setEditingDrawing(id);
    },
    onTextEdit: handleTextEdit,
    onTextPlace: handleTextPlace,
    onImagePaste: handleImagePaste,
    snapPoint,
    freezeChart,
    followPointer,
    panes: paneResolver,
    hitBounds,
    placedTexts,
    paneProjection,
    cancellationKey: `${symbol}:${drawingLayoutId}:${drawingChartId}`,
  });

  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    window.__drawingInteractionTest = {
      snapshot: () => {
        const rect = canvasRef.current ? getDrawingOriginRect(canvasRef.current) : undefined;
        const store = getDefaultStore();
        const currentDrawings = store.get(drawingsAtom);
        const currentTimeframe = store.get(timeframeAtom);
        const currentVisibleDrawings = currentDrawings.filter((drawing) =>
          isDrawingVisibleAtTimeframe(drawing, currentTimeframe),
        );
        return {
          drawings: structuredClone(currentDrawings),
          activeTool: store.get(activeToolAtom),
          selectedDrawingId: store.get(selectedDrawingIdAtom),
          selectedDrawingIds: [...store.get(selectedDrawingIdsAtom)],
          visibleDrawingIds: currentVisibleDrawings.map((drawing) => drawing.id),
          machineState: machineRef.current?.state ?? "Idle",
          history: {
            canUndo: commandManager.canUndo,
            canRedo: commandManager.canRedo,
            lastUndoLabel: commandManager.lastUndoLabel,
          },
          canvas: rect
            ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
            : { x: 0, y: 0, width: 0, height: 0 },
        };
      },
      auditAdapters: () => {
        const canvas = document.createElement("canvas");
        canvas.width = 800;
        canvas.height = 600;
        return runDrawingAdapterContractAudit(canvas);
      },
      projectDrawing: (id) => {
        const drawing = getDefaultStore()
          .get(drawingsAtom)
          .find((item) => item.id === id);
        if (!drawing) return null;
        const rect = canvasRef.current ? getDrawingOriginRect(canvasRef.current) : undefined;
        if (!rect) return null;
        const shown = screenAnchoredProjectors(drawing, toX, drawingToY(drawing) ?? toY, canvasSizeOf(canvasRef.current));
        const projected = displayedPoints(drawing, shown.toX).map((point) => ({
          x: shown.toX(point.time),
          y: shown.toY(point.price),
        }));
        if (projected.some((point) => point.x == null || point.y == null)) return null;
        return projected.map((point) => ({
          x: point.x! + rect.left,
          y: point.y! + rect.top,
        }));
      },
      placedText: (id, level) => {
        const placed = ownText(placedTexts()?.get(id), level);
        const rect = canvasRef.current ? getDrawingOriginRect(canvasRef.current) : undefined;
        if (!placed || !rect) return null;
        const { block, placement } = placed;
        return {
          x: rect.left + block.left,
          y: rect.top + block.top,
          width: block.width,
          height: block.height,
          angle: placement.angle,
        };
      },
      priceBadgeTop: (id) => {
        const top = priceBadgeTopRef.current?.(id);
        const rect = canvasRef.current ? getDrawingOriginRect(canvasRef.current) : undefined;
        return top === undefined || !rect ? null : rect.top + top;
      },
      inspectClientPoint: (x, y) => {
        const rect = canvasRef.current ? getDrawingOriginRect(canvasRef.current) : undefined;
        const element = document.elementFromPoint(x, y) as HTMLElement | null;
        if (!rect) {
          return {
            insideCanvas: false,
            overDrawingUi: false,
            target: element?.tagName ?? null,
            hits: [],
          };
        }
        const localX = x - rect.left;
        const localY = y - rect.top;
        const canvasSize = canvasSizeOf(canvasRef.current);
        const hits = stateRef.current.visibleDrawings.flatMap((drawing) => {
          const paneToY = drawingToY(drawing);
          if (!paneToY) return [];
          const shown = screenAnchoredProjectors(drawing, toX, paneToY, canvasSize);
          return (getTool(drawing.tool)?.hitTest(
            drawing,
            localX,
            localY,
            shown.toX,
            shown.toY,
          ) ?? []).map((hit) => ({
            id: drawing.id,
            target: hit.target,
            anchorIndex: hit.anchorIndex,
            distance: hit.distance,
          }));
        });
        return {
          insideCanvas:
            x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom,
          overDrawingUi: Boolean(
            element?.closest?.("[data-drawing-toolbar],[data-chart-ui]"),
          ),
          target: element
            ? `${element.tagName.toLowerCase()}.${element.className}`
            : null,
          hits,
        };
      },
      magnetPointsAtClient: (x, y) => {
        const raw = fromEvent(new PointerEvent("pointermove", {
          clientX: x,
          clientY: y,
        }));
        return {
          raw,
          strong: raw
            ? snapPointToMagnet({
              point: raw,
              candles: stateRef.current.candles,
              mode: "strong",
              toX,
              toY,
            })
            : null,
        };
      },
      clear: async () => {
        for (const drawing of getDefaultStore().get(drawingsAtom)) {
          removeDrawing(drawing.id);
        }
        selectDrawing(null);
        reset();
        setActiveTool("crosshair");
        // The harness is a transactional test boundary. Its globals can mount
        // before fixture candles have reached the chart/time scale; clicks in
        // that window project to null and snapshot tools capture empty data.
        // Font/sidebar layout can also shift the canvas after candle hydration,
        // so require a short run of identical paintable frames rather than a
        // fixed sleep.
        await document.fonts?.ready;
        const deadline = performance.now() + 5_000;
        let previousFrameSignature = "";
        let stableFrames = 0;
        let lastReadiness = "";
        while (performance.now() < deadline && stableFrames < 8) {
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          const candles =
            ctxRef.current?.candles ?? getDefaultStore().get(candlesAtom);
          const rect = canvasRef.current ? getDrawingOriginRect(canvasRef.current) : undefined;
          const mainPaneRect =
            ctxRef.current?.chart.panes()[chartPricePaneIndex(ctxRef.current.chart)]?.getHTMLElement()?.getBoundingClientRect();
          const projectedCenter = mainPaneRect
            ? fromEvent(new PointerEvent("pointermove", {
                clientX: mainPaneRect.left + mainPaneRect.width / 2,
                clientY: mainPaneRect.top + mainPaneRect.height / 2,
              }))
            : null;
          const candleSignature = candles.length >= 2
            ? `${candles.length}:${candles[0].time}:${candles[candles.length - 1].time}`
            : "";
          const readiness = {
            workspace: getDefaultStore().get(workspaceReadyAtom),
            chart: !!ctxRef.current,
            canvas: !!rect && rect.width > 0 && rect.height > 0,
            projection: !!projectedCenter,
            candles: candleSignature.length > 0,
          };
          lastReadiness = JSON.stringify(readiness);
          const ready = Object.values(readiness).every(Boolean);
          const frameSignature = ready && rect
            ? [
                candleSignature,
                rect.x.toFixed(1),
                rect.y.toFixed(1),
                rect.width.toFixed(1),
                rect.height.toFixed(1),
                viewportVersionStore?.get() ?? 0,
              ].join(":")
            : "";
          stableFrames = ready && frameSignature === previousFrameSignature
            ? stableFrames + 1
            : 0;
          previousFrameSignature = frameSignature;
        }
        if (stableFrames < 8) {
          const chartSnapshot = window.__chartInteractionTest?.snapshot();
          const currentCandles =
            ctxRef.current?.candles ?? getDefaultStore().get(candlesAtom);
          throw new Error(
            [
              "Drawing interaction fixture did not reach a paintable viewport",
              `candles=${currentCandles.length}`,
              `canvas=${JSON.stringify(canvasRef.current?.getBoundingClientRect().toJSON() ?? null)}`,
              `visibleRange=${JSON.stringify(chartSnapshot?.visibleTimeRange ?? null)}`,
              `logicalRange=${JSON.stringify(chartSnapshot?.viewport.logicalRange ?? null)}`,
              `readiness=${lastReadiness}`,
            ].join("; "),
          );
        }
      },
      changeSymbol: (nextSymbol) => setSymbol(nextSymbol),
      changeTimeframe: (nextTimeframe) => setTimeframe(nextTimeframe),
    };
    return () => {
      delete window.__drawingInteractionTest;
    };
  }, [commandManager, drawingToY, fromEvent, machineRef, placedTexts, removeDrawing, reset, selectDrawing, setActiveTool, setSymbol, setTimeframe, toX, toY, viewportVersionStore]);

  // While a drawing is being created or dragged/resized, freeze the chart's
  // pan & zoom. Otherwise a fast pointer move leaks through to the chart's
  // pressedMouseMove handler and scrolls the view ("view jump"). The freeze is
  // applied *synchronously* at pointerdown via `freezeChart` (see the manager)
  // to win the race against the first leaked pointermove of a fast drag; this
  // effect is the reconciling backstop that restores full pan/zoom the instant
  // the interaction returns to Idle.
  useEffect(() => {
    const chart = ctxRef.current?.chart;
    if (!chart) return;
    const busy = machine.state !== "Idle";
    setChartInteractionLocked(chart, "drawing-state", busy);
    return () => setChartInteractionLocked(chart, "drawing-state", false);
  }, [machine.state]);

  // One render loop per chart: created when the chart context appears, from
  // the stable projectors and refs (an effect event, so it reads the latest
  // render without re-creating the loop on every change).
  const hasCtx = ctx != null;
  const startRenderLoop = useEffectEvent(() => {
    if (!ctx) return;
    const loop = createRenderLoop({
      canvasRef,
      toX,
      toY,
      getData: () => {
        const context = paintedCtx();
        const session = textEditSessionRef.current;
        const source = stateRef.current.visibleDrawings;
        // Rebuild the text-editing list only when its inputs change: the
        // render memo compares drawings by identity, so a fresh copy every
        // frame would force a repaint per frame while an editor is open.
        let renderDrawings = source;
        if (session) {
          const cached = textEditingRenderRef.current;
          if (cached?.source === source && cached.session === session) {
            renderDrawings = cached.result;
          } else {
            // The draft of a line's text sets the gap it leaves in the line.
            const edited = session.editorKind === "attached"
              ? { ...session.patch(session.draftText), _textEditing: true, _textLevel: session.level }
              : { _textEditing: true };
            renderDrawings = source.map((drawing) =>
              drawing.id === session.drawingId ? { ...drawing, ...edited } : drawing,
            );
            textEditingRenderRef.current = { source, session, result: renderDrawings };
          }
        }
        const placingText = session?.editorKind === "standalone";
        return {
          drawings: renderDrawings,
          drawingsHidden: stateRef.current.drawingsHidden,
          // While a new Text is typed its editor is the only affordance: no
          // selection box beneath the input in compact multi panes.
          selectedDrawingId: placingText ? null : stateRef.current.selectedDrawingId,
          selectedDrawingIds: placingText
            ? EMPTY_SELECTED_DRAWING_IDS
            : stateRef.current.selectedDrawingIds,
          drawColor: stateRef.current.drawColor,
          activeTool: stateRef.current.activeTool,
          machine: machineRef.current,
          chartReady: !!context,
          livePoints: livePointsRef.current,
          draggingId: drawingIdRef.current,
          hoveredId: hoveredIdRef.current,
          hoveredAnchor: hoveredAnchorRef.current,
          hoveredLevel: hoveredLevelRef.current,
          barIntervalSeconds: stateRef.current.barIntervalSeconds,
          marketContext: stateRef.current.marketContext,
          priceScaleWidth: context?.chart.priceScale("right").width(),
          timeScaleHeight: context?.chart.timeScale().height(),
          // The canvas starts at the price pane's top; drawings stay inside it.
          paneHeight: context?.chart.paneSize(chartPricePaneIndex(context.chart))?.height,
          priceMarker: priceMarkerSlot(context?.priceMarkerStore?.get()),
          // Drawings of an indicator are painted in its pane, on its scale.
          panes: paneResolver(),
          creationOwner: creationOwnerRef.current,
          toolDefaults: stateRef.current.drawingToolPreferences.toolDefaults,
          touch: coarsePointer?.matches,
        };
      },
      viewportSignature: () => {
        const context = paintedCtx();
        if (!context) return "";
        const range = context.chart.timeScale().getVisibleLogicalRange();
        const series = context.candleSeries;
        return [
          range?.from,
          range?.to,
          context.candles.length,
          context.candles[0]?.time,
          series.priceToCoordinate(1),
          series.priceToCoordinate(2),
        ].join(",");
      },
      onPainted: () => {
        const session = textEditSessionRef.current;
        if (session?.editorKind === "attached") followEditedText(session);
      },
      onVersionChange: (cb, resize, scaled) => {
        const c = ctxRef.current?.chart;
        if (!c) return () => {};
        const unsubscribeViewportEvents = subscribeChartViewportEvents(c, (source) =>
          source === "scale" ? scaled() : cb());
        const ro = new ResizeObserver(resize);
        const el = canvasRef.current?.parentElement;
        if (el) ro.observe(el);
        return () => {
          unsubscribeViewportEvents();
          ro.disconnect();
        };
      },
    });
    markDirtyRef.current = loop.markDirty;
    hitBoundsRef.current = loop.hitBounds;
    priceBadgeTopRef.current = loop.priceBadgeTop;
    placedTextsRef.current = loop.placedTexts;
    const unsubPriceMarker = ctx.priceMarkerStore?.subscribe(loop.priceMarkerMoved);
    afterMarketChangeRef.current = loop.afterMarketChange;
    // Position tools highlight their profit/risk zone once price reaches the
    // target / stop. Price changes don't touch any drawing-data signature, so
    // the render memo would skip the repaint — force one on each candle tick
    // (only when a long/short tool is present, to keep idle charts cheap).
    // Also detect TP/SL hits and persist tradeStatus so hard refreshes keep the
    // first resolved outcome even if the initial candle window is incomplete.
    // This subscription is non-React.
    const store = getDefaultStore();
    const unsubPrice = store.sub(candlesAtom, () => {
      // Both from the store: a symbol switch publishes the new symbol's bars
      // and drawings together, before this component renders the new ones.
      const drawings = store.get(drawingsAtom);
      const candles = store.get(candlesAtom);
      const lifecycle = reconcileDrawingLifecycle({
        drawings,
        samples: candles,
        draggingId: drawingIdRef.current,
        isEligible: (drawing) =>
          !drawing.execution &&
          getDrawingToolManifestEntry(drawing.tool).lifecycleExtension ===
          "position-resolution",
        resolveHit: resolvePositionHit,
        samplesCoverEntry: positionHitDataCoversEntry,
      });
      batchUpdateDrawings(lifecycle.updates);
      if (lifecycle.hasEligible) loop.markDirty(true);
    });
    return () => {
      unsubPrice();
      unsubPriceMarker?.();
      afterMarketChangeRef.current = null;
      hitBoundsRef.current = null;
      priceBadgeTopRef.current = null;
      placedTextsRef.current = null;
      loop.destroy();
    };
  });
  useEffect(() => {
    if (!hasCtx) return;
    return startRenderLoop();
  }, [hasCtx]);

  return (
    <>
      <canvas
        ref={canvasRef}
        data-drawing-canvas
        className="absolute inset-x-0 bottom-0 w-full"
        style={{
          // Reaches up from the price pane over the indicator panes above it
          // (TradingView draws in every pane); coordinates still start at the
          // price pane (`getDrawingOriginRect`).
          top: "calc(-1 * var(--drawing-canvas-above, 0px))",
          height: "calc(100% + var(--drawing-canvas-above, 0px))",
          // Stays shown when an indicator pane is maximized and the price
          // pane frame is hidden: drawings of that pane are still drawn.
          visibility: "visible",
          cursor: cursorStyle,
          pointerEvents: "none",
          zIndex: 5,
        }}
      />
      <CursorModeOverlay
        activeTool={activeTool}
        canvasRef={canvasRef}
        onStrokePointerMove={followStrokePointer}
      />
      <LongPressValuesTooltip
        activeTool={activeTool}
        enabled={drawingToolPreferences.valuesTooltipOnLongPress}
      />
      {textEditSession?.editorKind !== "standalone" && <DrawingSettingsToolbar onToggleScreenAnchor={toggleScreenAnchor} />}
      <ImageUploadDialog
        open={imageDialogOpen}
        onCancelAction={handleImageDialogCancel}
        onOkAction={handleImageDialogOk}
      />
      {ctxMenu && (
        <DrawingContextMenu state={ctxMenu} onClose={() => setCtxMenu(null)} />
      )}
      {textEditSession?.editorKind === "attached" && editedTextPlacement && (
        <TextBoxEditor
          key={textEditSession.drawingId}
          drawing={textEditSession.styled}
          initialText={textEditSession.draftText}
          singleLine={textEditSession.level !== undefined}
          frameOf={(text) => textEditorFrame(textEditSession.styled, editedTextPlacement, text)}
          // The session holds the draft: a click on the chart ends the edit
          // before the editor sees it.
          onDraftChangeAction={(text) => {
            setTextEditSession((current) => current?.withDraft(text) ?? null);
          }}
          onCommitAction={(text) => {
            commitTextEdit(text);
          }}
        />
      )}
      {textEditSession?.editorKind === "standalone" && textEditSession.screenPoint && (
        <TextEditor
          key={textEditSession.drawingId}
          initialText=""
          x={
            textEditSession.screenPoint.x +
            STANDALONE_TEXT_EDITOR_WIDTH / 2
          }
          y={textEditSession.screenPoint.y}
          width={STANDALONE_TEXT_EDITOR_WIDTH}
          fontSize={textEditSession.drawing.fontSize ?? 13}
          fontWeight={textEditSession.drawing.bold ? 700 : 400}
          italic={textEditSession.drawing.italic}
          color={
            textEditSession.drawing.textColor ||
            textEditSession.drawing.color
          }
          textAlign="left"
          onDraftChangeAction={(text) => {
            setTextEditSession((current) => current?.withDraft(text) ?? null);
          }}
          onSaveAction={(text) => {
            commitTextEdit(text);
          }}
          onCancelAction={() => {
            applyTextEditOutcome(textEditSession.cancel());
          }}
        />
      )}
    </>
  );
});
