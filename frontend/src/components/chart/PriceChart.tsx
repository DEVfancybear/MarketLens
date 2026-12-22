"use client";
import { forgetDrawingPaneScale, keepDrawingPaneScale } from "./drawing/coordinates/chartPaneResolver";
import {
  memo,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  createChartEx,
  defaultHorzScaleBehavior,
  HistogramSeries,
  LineSeries,
  type AutoscaleInfo,
  type AutoscaleInfoProvider,
  type CandlestickData,
  type IChartApi,
  type ISeriesApi,
  type LineWidth,
  type Logical,
  type LogicalRange,
  type UTCTimestamp,
} from "lightweight-charts";
import {
  createZonedTimeScaleBehavior,
  type ZonedTimeScaleBehavior,
} from "./zonedTimeScaleBehavior";
import type {
  Candle,
  IndicatorConfig,
  IndicatorResult,
  IndicatorSeries,
  LoadMoreHistoryResult,
  Timeframe,
} from "@/types";
import { atom, useAtomValue, useSetAtom, useStore } from "jotai";
import { assignIndicatorSeries, seriesOrderMoves, type ReusableSeries } from "./indicatorSeriesReuse";
import { holdCrosshairDuringWrites, trackChartPointer } from "./chartCrosshairBatch";
import {
  barColorsOf,
  changedBarColors,
  NO_BAR_COLORS,
  paintedCandle,
  paintedCandles,
  type BarColors,
} from "./barColors";
import { renderedIndicatorSeries, type RenderedIndicatorSeries } from "./indicatorOutputMerge";
import { PineBackgroundPrimitive } from "./pineBackgroundPrimitive";
import { batchPriceDrawings, type ChartOutput } from "./indicatorDrawingBatch";
import { optionsContain } from "./plainDataEqual";
import { createChartValueStore, createPreviousValueCell } from "./chartValueStore";
import {
  symbolAtom,
  timeframeAtom,
  activeIndicatorsAtom,
  setCrosshairAtom,
  updateIndicatorAtom,
  removeIndicatorAtom,
  moveIndicatorPaneAtom,
  moveIndicatorToPaneAtom,
  setIndicatorPaneCollapsedAtom,
  setEditingIndicatorAtom,
  loadPineScriptAtom,
  pineEditorScriptIdAtom,
  pineEditorSourceAtom,
  pineEditorTitleAtom,
  activeToolAtom,
  hiddenChartLayersAtom,
} from "@/store/chartStore";
import {
  setBottomTabAtom,
  themeAtom,
  gridVisibleAtom,
  sessionBreaksStyleAtom,
  sessionBreaksVisibleAtom,
  type Theme,
} from "@/store/uiStore";
import { useReplayClientProjection } from "@/store/replayClientStore";
import { useMarketSymbol } from "@/store/marketSymbolStore";
import {
  continuesPastItsBars,
  indicatorSeriesDataForCandles,
  indicatorSeriesDataThroughCutoff,
  projectIndicatorPoints,
  type ProjectedIndicatorPoint,
} from "@/services/indicatorSeriesProjection";
import { TF_SECONDS } from "@/types/market";
import { closedBars } from "@/services/formingBar";
import { chartColors, makeTimeFormatter, timeFormatterForBars } from "./chartTheme";
import {
  INDICATOR_PANE_STRETCH,
  paneHeightFactors,
  paneStretchFactors,
  RIGHT_OFFSET_BARS,
  candlestickOptions,
  currentPriceMarkerIsUp,
  crosshairOptions,
  gridOptions,
  indicatorSeriesPriceFormatOptions,
  layoutOptions,
  mainPriceScaleOptions,
  panePriceScaleOptions,
  timeScaleDefaults,
  timeScaleOptions,
  timeScaleRuntimeOptions,
  volumeAutoscaleInfo,
  volumeScaleCeiling,
} from "./chartVisualProfile";
import {
  computeIndicator,
  ensureIndicatorRuntimeResult,
  getCachedIndicatorRuntimeResult,
  invalidateIndicatorHistoryContext,
  retainIndicatorRuntimeScopes,
  subscribeIndicatorRuntimeCache,
} from "@/services/indicatorRuntimeCache";
import type {
  IndicatorRuntimeContext,
  IndicatorRuntimeScopeSnapshot,
} from "@/services/indicatorRuntimePolicy";
import {
  liveIndicatorRuntimeContext,
  replayCutoffFromVisibleThrough,
  resolveIndicatorRuntimeScopeSnapshot,
} from "@/services/indicatorRuntimePolicy";
import { candlePriceCorrections, resolveRealtimeSeriesUpdatePlan } from "@/services/market-data/candleSeries";
import { INTERVAL_REVALIDATION_QUIET_MS } from "@/services/market-data/historyPolicy";
import { marketLastPriceAtom } from "@/store/marketDataStore";
import { offHoursPricesAtom } from "@/store/marketStatusStore";
import { PRICE_MARKER_ROW_HEIGHT } from "./priceMarkerSlot";
import { showSessionPriceLines } from "./sessionPriceLines";
import {
  ChartContextObj,
  ChartViewportVersionContext,
  createChartCandlesStore,
  useChartBaseContext,
} from "./ChartContext";
import { createChartViewportVersionStore } from "./chartViewportVersion";
import {
  CurrentPriceMarker,
  EXTENDED_PRICE_COLORS,
  sameCurrentPriceMarker,
  type CurrentPriceMarkerState,
} from "./CurrentPriceMarker";
import {
  EMPTY_DASHBOARDS,
  EMPTY_LABELS,
  IndicatorPaneOverlays,
  samePaneDashboards,
  sameProjectedLabels,
  type PaneDashboard,
  type ProjectedIndicatorLabel,
} from "./IndicatorPaneOverlays";
import {
  registerChartInstance,
  chartPlotLeft,
  setChartPriceSeries,
  setMainChart,
  setMainChartDefaultViewport,
} from "./chartRegistry";
import { ChartContextMenu, type ContextMenuState } from "./ChartContextMenu";
import { createHoveredPaneStore, IndicatorLegend, IndicatorStatusProvider } from "./IndicatorLegend";
import { IndicatorPaneChrome } from "./IndicatorPaneChrome";
import {
  PRICE_PANE_ID,
  chartPaneGroups,
  chartPaneOrder,
  drawnCollapsedPanes,
  indicatorPaneKey,
  indicatorPriceScaleIds,
  paneMoveTargetsForLayout,
  type PaneMoveTarget,
} from "./indicators/indicatorPaneLayout";
import { indicatorResultForTheme } from "./indicators/indicatorThemeColors";
import { runUndoablePaneAction } from "./indicators/paneLayoutHistory";
import { subscribeChartViewportEvents } from "./chartViewportEvents";
import { priceScalesSignature, watchPriceScales } from "./priceScaleEvents";
import { installChartViewportController, type ChartViewportController } from "./chartViewportController";
import {
  initialReplayLogicalRange,
  latestReplayLogicalRange,
  shouldInitializeReplayViewport,
  shouldRealignReplayViewport,
} from "./replayViewport";
import { decideAutoFitCandleWindow } from "./chartAutoFitPolicy";
import { paintsWholeGuideLine, ReferenceExtensionPrimitive, referenceExtensionFor } from "./referenceExtensionPrimitive";
import { PineDrawingPrimitive, pineDrawingShapeFor, usesPineDrawingRenderer } from "./pineDrawingPrimitive";
import {
  PinePlotLinePrimitive,
  usesPinePlotLineRenderer,
  type PinePlotLineStyle,
} from "./pinePlotLinePrimitive";
import { PineBandFillPrimitive, usesPineBandFillRenderer } from "./pineBandFillPrimitive";
import { ChartNavigationControls } from "./ChartNavigationControls";
import { useTerminalPlatform } from "@/hooks/useTerminalPlatform";
import {
  interpolateReplayCandle,
  presentedReplayCandles,
  replayBurstClock,
  replayPendingCandles,
  replayCandleAnimationDuration,
  replayBurstMs,
  replayBurstStepWeights,
  nextReplayBatchInterval,
  replayCandleAnimationStart,
  replayCandlesEqual,
  replayFollowPosition,
  replayFollowStart,
  replayIndicatorCutoff,
  snapReplayEdge,
  replayAnimates,
  shouldFinishReplayCandleAnimation,
} from "./replayCandlePresentation";
import {
  incrementChartPerformanceCounter,
  isChartPerformanceProbeEnabled,
  measureChartPerformance,
  measureChartSeriesWrite,
} from "@/services/chartPerformanceProbe";
import { installChartBenchmarkHarness } from "@/services/chartBenchmarkHarness";
import { installChartInteractionTestHarness } from "./chartInteractionTestHarness";
import { createResizeScheduler } from "./chartResizeScheduler";
import { maximizedPaneExtraHeight, showMaximizedPaneRows } from "./chartMaximizedPane";
import { measureChartPaneMetrics, plotPixelWidth } from "./chartPaneMetrics";
import {
  paneLegendTopsEqual,
  resolvePaneLegendTops,
} from "./paneLegendLayout";
import { candleForCrosshair } from "./valuesTooltip";
import { crosshairTimeToTimestamp, subscribeCrosshair, type CrosshairBar } from "./crosshairSynchronization";
import { removeChartAfterCurrentStack } from "./chartLifecycle";
import {
  beginPriceScalePan,
  continuePriceScalePan,
  endPriceScalePan,
  restoreAutoScale,
} from "./chartPriceScalePan";
import { applyResponsiveMaxBarSpacing } from "./chartZoomLimits";
import {
  candleTimesUnchanged,
  resolveIndicatorSeriesWrite,
  reuseIndicatorResultEntries,
  shouldInitializeIndicatorPaneAutoScale,
  type IndicatorResultEntry as RuntimeResultEntry,
} from "@/services/indicatorSeriesWritePlan";
import { overlayValuesAt } from "./drawing/interaction/OhlcMagnetSnap";
import { getDrawingToolManifestEntry } from "@/types/drawingToolManifest";
import { crosshairVisibility, resolveCursorPointer } from "./drawing/cursorPointer";
import { isCandleDataWindowReset, viewportAfterDataReplacement } from "./chartDataWindowPolicy";
import { cancelAfterCommit, scheduleAfterCommit } from "./afterCommit";
import { flushSync } from "react-dom";
import {
  sessionBreakSessionFor,
  sessionBreaksApply,
  sessionBreakTimes,
} from "@/services/market-data/sessionBreaks";
import { dailySessionFor, tradingSessionFor } from "@/services/market-data/dailyChange";
import { extendedHoursSpans } from "@/services/market-data/extendedHours";
import { syncExtendedHoursPrimitives } from "./extendedHoursPrimitive";
import { syncSessionBreakPrimitives } from "./sessionBreaksPrimitive";

const NO_SESSION_BREAKS: readonly number[] = [];

// DrawingLayer owns the pointer image. Switching between tools with the same
// full crosshair must not reapply chart layout, time scale and grid options.
const crosshairToolAtom = atom(get => {
  const tool = get(activeToolAtom);
  const pointer = resolveCursorPointer(tool);
  return pointer.lines === "both" && pointer.labels === "both" ? "crosshair" : tool;
});

/** Crosshair lines / labels of the active cursor mode (manifest `pointer`). */
function drawingCursorCrosshairOptions(
  theme: Parameters<typeof crosshairOptions>[0],
  tool: ReturnType<typeof getDrawingToolManifestEntry>["id"],
) {
  const base = crosshairOptions(theme);
  const visibility = crosshairVisibility(resolveCursorPointer(tool));
  return {
    ...base,
    vertLine: { ...base.vertLine, ...visibility.vertLine },
    horzLine: { ...base.horzLine, ...visibility.horzLine },
  };
}

/**
 * Most bars one Replay burst animates. A tab that ran no frames for a while
 * (hidden, throttled) shows the older backlog at once instead of replaying
 * minutes of it; a 10x tick reveals at most 10 bars.
 */
const REPLAY_MAX_ANIMATED_BARS = 20;

/**
 * How a playing Replay follows its newest candle: the right edge sits `gap`
 * logical bars past it, the view is `span` bars wide, and `token` is the
 * viewport revision of the last write (any other write ends the follow).
 * `edge` is the right edge `followTo` last wrote. The library applies that
 * write at its next paint, so reading the range back when a batch interrupts a
 * step can return the frame before and start the next step behind the screen.
 */
type ReplayFollow = { gap: number; span: number; token: number; edge?: number };

function keepLatestBarInView(chart: IChartApi, viewport: ChartViewportController, dataLength: number) {
  const timeScale = chart.timeScale();
  const next = latestReplayLogicalRange(dataLength, timeScale.getVisibleLogicalRange(), RIGHT_OFFSET_BARS);
  if (next) viewport.setLogicalRange(next, "replay-realign");
}

function initializeReplaySessionViewport(viewport: ChartViewportController, dataLength: number) {
  const next = initialReplayLogicalRange(dataLength, RIGHT_OFFSET_BARS);
  if (next) viewport.setLogicalRange(next, "replay-realign");
}

const LEFT_HISTORY_PREFETCH_BARS = 120;
const HISTORY_PREFETCH_INTERVAL_MS = 50;

type IndicatorSeriesApi =
  | ISeriesApi<"Line">
  | ISeriesApi<"Histogram">
  | ISeriesApi<"Baseline">
  | ISeriesApi<"Candlestick">
  | ISeriesApi<"Bar">;

/** The chart's row for a candle, in the colour a script gives its bar. */
function candleRow(candle: Candle, colors: BarColors): CandlestickData<UTCTimestamp> {
  const { time, open, high, low, close } = candle;
  return paintedCandle({ time: time as UTCTimestamp, open, high, low, close }, colors);
}

function writeCandle(series: ISeriesApi<"Candlestick">, candle: Candle, colors: BarColors, historical: boolean) {
  measureChartSeriesWrite("candle", "update", 1, () => series.update(candleRow(candle, colors), historical));
}

/** Writes candles the chart already shows once more. */
function writeCandles(series: ISeriesApi<"Candlestick">, candles: readonly Candle[], colors: BarColors) {
  const data = candles.map((candle) => candleRow(candle, colors));
  measureChartSeriesWrite("candle", "setData", data.length, () => series.setData(data));
}

function indicatorSeriesAutoscaleOptions(
  series: IndicatorSeries,
  getVolumeCeiling: () => number | undefined,
) {
  if (series.autoscale === false) {
    // A Pine plot shown neither on the pane nor on the price scale
    // (display.none, display.status_line) does not move the scale on tradingview.com.
    const autoscaleInfoProvider: AutoscaleInfoProvider = () => null;
    return { autoscaleInfoProvider };
  }
  if (series.plot && series.paneVisible !== false && (series.plotStyle === "histogram" || series.plotStyle === "area")) {
    // tradingview.com draws histogram and area plots from 0 and keeps 0 in
    // the pane autoscale (measured on an oscillator pane: the scale runs down to 0.00).
    const autoscaleInfoProvider: AutoscaleInfoProvider = (original) =>
      autoscaleInfoWithBase(original(), 0);
    return { autoscaleInfoProvider };
  }
  if (series.type !== "histogram" || series.valueFormat !== "volume") return {};
  const autoscaleInfoProvider: AutoscaleInfoProvider = (original) =>
    volumeAutoscaleInfo(original(), getVolumeCeiling());
  return { autoscaleInfoProvider };
}

type IndicatorResultEntry = RuntimeResultEntry<IndicatorConfig, IndicatorResult>;

/**
 * Lightweight Charts series type an output is drawn with (see the creation
 * branches in the indicator effect): a series is reused only for its kind.
 */
function indicatorSeriesKind(series: IndicatorSeries): string {
  if (isPaintedByPrimitive(series)) return "band";
  if (series.type === "baselineFill") return "baseline";
  return series.type ?? "line";
}

/** fill(plot1, plot2) and bgcolor(): an invisible line carries the points and a primitive paints them. */
function isPaintedByPrimitive(series: IndicatorSeries): boolean {
  return series.type === "background" || usesPineBandFillRenderer(series);
}

/** Colours of plotcandle() and plotbar() bars: the script's, not up and down. */
function plottedBarOptions(series: RenderedIndicatorSeries) {
  const body = { upColor: series.color, downColor: series.color, visible: series.paneVisible !== false };
  return series.type === "bars" ? body : {
    ...body,
    borderUpColor: series.borderColor,
    borderDownColor: series.borderColor,
    wickUpColor: series.wickColor,
    wickDownColor: series.wickColor,
  };
}

const EMPTY_INDEX_SET: ReadonlySet<number> = new Set();

function indicatorStructureSignature(series: readonly IndicatorSeries[]) {
  return series.map((item) => `${item.key}:${item.type ?? "line"}${item.band ? ":band" : ""}`).join("|");
}

function autoscaleInfoWithBase(info: AutoscaleInfo | null, base: number): AutoscaleInfo | null {
  if (!info?.priceRange) return info;
  return {
    ...info,
    priceRange: {
      minValue: Math.min(info.priceRange.minValue, base),
      maxValue: Math.max(info.priceRange.maxValue, base),
    },
  };
}

/** Plot-renderer style for a series: its plot type, or only its price line (columns). */
function pinePlotLineStyleFor(series: IndicatorSeries): PinePlotLineStyle | null {
  if (series.paneVisible === false) return null;
  const base = {
    color: series.color,
    lineWidth: series.lineWidth ?? 2,
    lineStyle: series.lineStyle ?? 0,
    priceLine: series.priceLineVisible === true,
  };
  if (usesPinePlotLineRenderer(series)) return { ...base, plotStyle: series.plotStyle };
  if (series.plot && series.priceLineVisible) return { ...base, plotStyle: "none" };
  return null;
}

function indicatorStyleSignature(series: RenderedIndicatorSeries) {
  return [
    series.color,
    series.borderColor ?? "",
    series.wickColor ?? "",
    series.plotStyle ?? "",
    series.priceLineVisible ?? "",
    series.lineWidth ?? "",
    series.lineStyle ?? "",
    series.baseValue ?? "",
    series.fillBelowBase ?? "",
    series.bandEndColor ?? "",
    series.lineVisible ?? "",
    series.plot ?? "",
    series.extendToVisibleRange ?? "",
    series.drawing ?? "",
    series.lastValueVisible ?? "",
    series.paneVisible ?? "",
    series.autoscale ?? "",
    series.precision ?? "",
    series.valueFormat ?? "",
  ].join(":");
}

/**
 * Main candlestick chart. Plots the supplied (replay-aware) candles, overlays
 * non-pane indicators, reports the crosshair, and exposes an imperative
 * ChartContext so overlay layers (drawings, positions) can convert price/time to
 * pixel coordinates and repaint in lock-step with pan/zoom.
 */
export const PriceChart = memo(function PriceChart({
  candles,
  indicatorsOverride,
  children,
  onLoadMoreHistory,
  onReady,
  timeZone,
  symbolOverride,
  timeframeOverride,
  replayTrackSlot = 0,
  interactive = true,
  registerAsMain = true,
  decorationsVisible = true,
}: {
  candles: Candle[];
  indicatorsOverride?: IndicatorConfig[];
  children?: React.ReactNode;
  onLoadMoreHistory?: () => Promise<LoadMoreHistoryResult | void> | LoadMoreHistoryResult | void;
  onReady?: (chart: IChartApi | null) => void;
  timeZone?: string;
  symbolOverride?: string;
  timeframeOverride?: Timeframe;
  replayTrackSlot?: number;
  interactive?: boolean;
  registerAsMain?: boolean;
  decorationsVisible?: boolean;
}) {
  incrementChartPerformanceCounter("react.PriceChart.renders");
  const containerRef = useRef<HTMLDivElement>(null);
  const activeDrawingTool = useAtomValue(crosshairToolAtom);
  const chartRef = useRef<IChartApi | null>(null);
  const timeScaleBehaviorRef = useRef<ZonedTimeScaleBehavior | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const desktop = useTerminalPlatform() === "desktop";
  const viewportControllerRef = useRef<ChartViewportController | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const indSeriesRef = useRef<Map<string, IndicatorSeriesApi[]>>(new Map());
  const indStructureRef = useRef<Map<string, string>>(new Map());
  /** Pane and scale of each indicator's series; a change re-creates them. */
  const indPlacementRef = useRef<Map<string, string>>(new Map());
  /** Kind of every indicator series (`indicatorSeriesKind`). */
  const indSeriesKindRef = useRef(new WeakMap<IndicatorSeriesApi, string>());
  /** Emptied series an indicator no longer uses, reused before adding new ones. */
  const indSpareRef = useRef<Map<string, Array<ReusableSeries<IndicatorSeriesApi>>>>(new Map());
  const indStyleRef = useRef<Map<string, string>>(new Map());
  const indDataRef = useRef<Map<string, ProjectedIndicatorPoint[]>>(new Map());
  // Inputs of each entry in indDataRef, to reuse a projection across ticks.
  const indProjectionSourceRef = useRef<Map<string, {
    data: IndicatorSeries["data"];
    type: IndicatorSeries["type"];
    extendToVisibleRange: IndicatorSeries["extendToVisibleRange"];
    runStarts?: ReadonlySet<number>;
    cutoff: number | undefined;
    candles: readonly Candle[];
  }>>(new Map());
  // hline()/fill() whitespace painters, keyed by the series they extend.
  const referencePrimitivesRef = useRef(new WeakMap<IndicatorSeriesApi, ReferenceExtensionPrimitive>());
  const plotLinePrimitivesRef = useRef(new WeakMap<IndicatorSeriesApi, PinePlotLinePrimitive>());
  const bandFillPrimitivesRef = useRef(new WeakMap<IndicatorSeriesApi, PineBandFillPrimitive>());
  const backgroundPrimitivesRef = useRef(new WeakMap<IndicatorSeriesApi, PineBackgroundPrimitive>());
  const drawingPrimitivesRef = useRef(new WeakMap<IndicatorSeriesApi, PineDrawingPrimitive>());
  const indVolumeCeilingRef = useRef<Map<string, number>>(new Map());
  const paneLayoutSignatureRef = useRef("");
  const fittedRef = useRef(false);
  const lastAutoFitLengthRef = useRef(0);
  const pendingMarketViewportResetRef = useRef(true);
  const initializedReplaySessionRef = useRef<string | null>(null);
  const activeReplaySessionRef = useRef<string | null>(null);
  const activeMarketSeriesKeyRef = useRef("");
  const appliedMarketSeriesKeyRef = useRef<string | null>(null);
  const prevCandlesRef = useRef<Candle[]>([]);
  const crosshairCandlesRef = useRef<readonly Candle[]>([]);
  const prevThemeRef = useRef<string>("");
  const appliedTimeframeRef = useRef<Timeframe | null>(null);
  const bumpRafRef = useRef<number | null>(null);
  const candleAnimationRafRef = useRef<number | null>(null);
  /** Draws the running Replay candle animation at its end (a pause does not wait for it). */
  const finishCandleAnimationRef = useRef<(() => void) | null>(null);
  const replayFollowRef = useRef<ReplayFollow | null>(null);
  /** Arrival of the last Replay batch with new bars and the smoothed gap between batches. */
  const replayBatchClockRef = useRef<{ at: number | null; latest: number | null; interval: number | null }>({
    at: null,
    latest: null,
    interval: null,
  });
  /** Whether the candles last written were a Replay track's bars. */
  const plottedReplayRef = useRef(false);
  const autoFitTaskRef = useRef<number | null>(null);
  const replayViewportInitRafRef = useRef<number | null>(null);
  const historyPrependViewportRafRef = useRef<number | null>(null);
  const historyPrefetchTimerRef = useRef<number | null>(null);
  const renderedLatestCandleRef = useRef<Candle | null>(null);
  /** barcolor() colours: the newest ones, and those of the last write of all bars. */
  const barColorsRef = useRef(NO_BAR_COLORS);
  const writtenBarColorsRef = useRef(NO_BAR_COLORS);
  const renderedCandleCountRef = useRef(0);
  const candlesRef = useRef<Candle[]>(candles);
  const loadMoreHistoryRef = useRef(onLoadMoreHistory);
  const loadMoreInFlightRef = useRef(false);
  const loadMoreGenerationRef = useRef(0);
  const lastLoadMoreFirstTimeRef = useRef<number | null>(null);
  const visibleLogicalRangeRef = useRef<LogicalRange | null>(null);
  const lastCrosshairTimeRef = useRef<number | null>(null);
  const crosshairRafRef = useRef<number | null>(null);
  const pendingCrosshairRef = useRef<{
    value: { time: number; candle: Candle | null } | null;
  } | null>(null);
  const [paneLegendLayout, setPaneLegendLayout] = useState<{
    signature: string;
    /** Legend / pane-button top of each shown pane, keyed by pane id. */
    tops: Record<string, number>;
    /** Right price scale width: pane buttons sit just left of it. */
    rightInset: number;
    /** Top of the price pane; the price-pane overlays are offset by it. */
    priceTop: number;
    /** Top and height of every pane (Pine labels and tables are drawn in their pane). */
    paneTops: Record<string, number>;
    paneHeights: Record<string, number>;
    /** Width of the left price axis (0 without one); overlays start after it. */
    leftInset: number;
  }>({ signature: "", tops: {}, rightInset: 0, priceTop: 0, paneTops: {}, paneHeights: {}, leftInset: 0 });
  /** Pane under the pointer (pane id); its pane buttons are shown. */
  const [hoveredPane] = useState(createHoveredPaneStore);
  /** TradingView "Maximize pane": a view state, not saved and not undoable. */
  const [maximizedPaneState, setMaximizedPaneState] = useState<string | null>(null);
  /** Each pane's normal share (what the user sized), keyed by pane id. */
  const paneShareRef = useRef(new Map<string, number>());
  /** Collapse / maximize layout last applied ("" = Lightweight Charts owns the sizes). */
  const paneModeRef = useRef("");
  const paneRebuiltRef = useRef(false);
  /** Height added to the chart while a pane is maximized (`maximizedPaneExtraHeight`). */
  const paneExtraHeightRef = useRef(0);
  /** Chart pane index of the maximized pane, for resizes (`showMaximizedPaneRows`). */
  const maximizedPaneIndexRef = useRef<number | null>(null);

  const theme = useAtomValue(themeAtom);
  const gridVisible = useAtomValue(gridVisibleAtom);
  const sessionBreaksVisible = useAtomValue(sessionBreaksVisibleAtom);
  const sessionBreaksStyle = useAtomValue(sessionBreaksStyleAtom);
  const replayProjection = useReplayClientProjection();
  const replaySnapshot = replayProjection.snapshot;
  const replayTrack = replaySnapshot?.tracks.find(
    (track) => track.slot === replayTrackSlot,
  );
  const replaySessionId = replayTrack ? replaySnapshot?.id ?? null : null;
  const replayActive = Boolean(replayTrack);
  const replayPlaying = replayActive && replaySnapshot?.status === "playing";
  const replayCompleted = replayActive && replaySnapshot?.status === "completed";
  const storedSymbol = useAtomValue(symbolAtom);
  const storedTimeframe = useAtomValue(timeframeAtom);
  const symbol = symbolOverride ?? storedSymbol;
  const timeframe = timeframeOverride ?? storedTimeframe;
  const marketSeriesKey = `${symbol}:${timeframe}`;
  // Rendered values read by rAF callbacks and chart listeners; refreshed
  // after the commit, before this component's other effects run.
  useLayoutEffect(() => {
    activeReplaySessionRef.current = replaySessionId;
    activeMarketSeriesKeyRef.current = marketSeriesKey;
  }, [marketSeriesKey, replaySessionId]);
  const marketSymbol = useMarketSymbol(symbol);
  const indicatorRuntimeContext = useMemo<IndicatorRuntimeContext>(() => {
    const context = liveIndicatorRuntimeContext(symbol, timeframe, {
      assetClass: marketSymbol?.assetClass,
      tickSize: marketSymbol?.tickSize,
    });
    if (!replayActive || !replaySessionId) return context;
    const replayCutoff = replayCutoffFromVisibleThrough(
      replayTrack?.visibleThrough,
    );
    return replayCutoff == null
      ? { ...context, replaySessionId }
      : { ...context, replaySessionId, replayCutoff };
  }, [
    marketSymbol?.assetClass,
    marketSymbol?.tickSize,
    replayActive,
    replaySessionId,
    replayTrack?.visibleThrough,
    symbol,
    timeframe,
  ]);
  const indicatorRuntimeContextRef = useRef(indicatorRuntimeContext);
  useLayoutEffect(() => {
    indicatorRuntimeContextRef.current = indicatorRuntimeContext;
  }, [indicatorRuntimeContext]);
  const storedIndicators = useAtomValue(activeIndicatorsAtom);
  const sourceIndicators = indicatorsOverride ?? storedIndicators;
  // Toolbar Hide (indicators scope) hides plots without editing the indicators.
  const indicatorsHidden = useAtomValue(hiddenChartLayersAtom).indicators;
  const indicators = useMemo(
    () => indicatorsHidden
      ? sourceIndicators.map((indicator) =>
          indicator.visible === false ? indicator : { ...indicator, visible: false })
      : sourceIndicators,
    [indicatorsHidden, sourceIndicators],
  );
  const setCrosshair = useSetAtom(setCrosshairAtom);
  const updateIndicator = useSetAtom(updateIndicatorAtom);
  const removeIndicator = useSetAtom(removeIndicatorAtom);
  const moveIndicatorPane = useSetAtom(moveIndicatorPaneAtom);
  const setIndicatorPaneCollapsed = useSetAtom(setIndicatorPaneCollapsedAtom);
  const moveIndicatorToPane = useSetAtom(moveIndicatorToPaneAtom);
  const setEditingIndicator = useSetAtom(setEditingIndicatorAtom);
  const loadPineScript = useSetAtom(loadPineScriptAtom);
  const setPineEditorScriptId = useSetAtom(pineEditorScriptIdAtom);
  const setPineEditorTitle = useSetAtom(pineEditorTitleAtom);
  const setPineEditorSource = useSetAtom(pineEditorSourceAtom);
  const setBottomTab = useSetAtom(setBottomTabAtom);

  /** The chart and its candle series once created (the chart context is built from them). */
  const [chartHandles, setChartHandles] = useState<{
    chart: IChartApi;
    candleSeries: ISeriesApi<"Candlestick">;
  } | null>(null);
  const ready = chartHandles != null;
  const [viewportVersion] = useState(createChartViewportVersionStore);
  const [priceMarkerStore] = useState(() =>
    createChartValueStore<CurrentPriceMarkerState | null>(null, sameCurrentPriceMarker));
  // Pine labels and tables are projected on every viewport frame; the pane
  // overlays read them from these stores (no PriceChart render per frame).
  const [indicatorLabelsStore] = useState(() =>
    createChartValueStore<ProjectedIndicatorLabel[]>([], sameProjectedLabels));
  const [indicatorDashboardsStore] = useState(() =>
    createChartValueStore<PaneDashboard[]>([], samePaneDashboards));
  // Time of the newest candle a Replay burst has drawn so far (null outside a
  // burst): indicators stop there instead of at the end of the revealed batch.
  const [replayPresentedThrough, setReplayPresentedThrough] = useState<number | null>(null);
  const [pineRuntimeVersion, setPineRuntimeVersion] = useState(0);
  const marketStore = useStore();
  const precision = marketSymbol?.pricePrecision ?? 2;

  const projectedScalesRef = useRef("");
  const projectOverlays = useCallback(() => {
    incrementChartPerformanceCounter("viewport.frames");
    bumpRafRef.current = null;
    const activeChart = chartRef.current;
    visibleLogicalRangeRef.current = activeChart?.timeScale().getVisibleLogicalRange() ?? null;
    projectedScalesRef.current = activeChart ? priceScalesSignature(activeChart) : "";
    if (activeChart && isChartPerformanceProbeEnabled()) {
      const paneMetrics = measureChartPaneMetrics(activeChart);
      incrementChartPerformanceCounter("pane.width.samples");
      if (paneMetrics.widthDrift > 1) {
        incrementChartPerformanceCounter("pane.width.mismatches");
      }
    }
    // Commit the overlays that follow chart coordinates (price marker,
    // drawing text buttons, navigation buttons) inside this frame. A plain
    // state update from requestAnimationFrame renders in a later task, after
    // the browser has painted the canvas: the HTML price label then trailed
    // the canvas price line by one frame on every pan/zoom step and showed
    // the previous symbol's scale for one frame after a symbol switch.
    flushSync(() => viewportVersion.bump());
  }, [viewportVersion]);

  const scheduleVersionBump = useCallback(() => {
    incrementChartPerformanceCounter("viewport.notifications");
    if (bumpRafRef.current !== null) {
      incrementChartPerformanceCounter("viewport.coalesced");
      return;
    }
    const expectedMarketSeriesKey = activeMarketSeriesKeyRef.current;
    bumpRafRef.current = requestAnimationFrame(() => {
      bumpRafRef.current = null;
      if (activeMarketSeriesKeyRef.current === expectedMarketSeriesKey) projectOverlays();
    });
  }, [projectOverlays]);

  // The chart has just painted another price scale (a tick made a new high, an
  // overlay was hidden). Nothing to do for overlays that are on it already, as
  // after a pan; else project now, in place of the frame that may be waiting.
  const followPriceScale = useCallback(() => {
    const activeChart = chartRef.current;
    if (!activeChart || priceScalesSignature(activeChart) === projectedScalesRef.current) return;
    if (bumpRafRef.current !== null) cancelAnimationFrame(bumpRafRef.current);
    projectOverlays();
  }, [projectOverlays]);

  useLayoutEffect(() => {
    loadMoreGenerationRef.current += 1;
    loadMoreInFlightRef.current = false;
    lastLoadMoreFirstTimeRef.current = null;
    visibleLogicalRangeRef.current = null;
    fittedRef.current = false;
    lastAutoFitLengthRef.current = 0;
    pendingMarketViewportResetRef.current = true;
    if (bumpRafRef.current !== null) {
      cancelAnimationFrame(bumpRafRef.current);
      bumpRafRef.current = null;
    }
    if (crosshairRafRef.current !== null) {
      cancelAnimationFrame(crosshairRafRef.current);
      crosshairRafRef.current = null;
    }
    pendingCrosshairRef.current = null;
    setCrosshair(null);
    const chart = chartRef.current;
    // Cancel an in-flight gesture without re-enabling autoscale against the
    // previous market. The deferred controller reset below owns the one price
    // and time viewport transaction after candles and indicators reconcile.
    if (chart) endPriceScalePan(chart);
    if (autoFitTaskRef.current !== null) {
      cancelAfterCommit(autoFitTaskRef.current);
      autoFitTaskRef.current = null;
    }
    if (historyPrependViewportRafRef.current !== null) {
      cancelAnimationFrame(historyPrependViewportRafRef.current);
      historyPrependViewportRafRef.current = null;
    }
    if (historyPrefetchTimerRef.current !== null) {
      window.clearTimeout(historyPrefetchTimerRef.current);
      historyPrefetchTimerRef.current = null;
    }
  }, [setCrosshair, symbol, timeframe]);

  useLayoutEffect(() => {
    candlesRef.current = candles;
  }, [candles]);

  // The overlays read the candles live; a tick re-renders only the ones that
  // subscribe (`useChartCandles`), not every chart context consumer.
  // The store reads the committed candles: this layout effect refreshes them
  // (before the chart effects below) and notifies the subscribers.
  const [plottedCandles] = useState(() => createChartValueStore(candles));
  const [candlesStore] = useState(() => createChartCandlesStore(plottedCandles.get));
  useLayoutEffect(() => {
    plottedCandles.set(candles);
    candlesStore.notify();
  }, [candles, candlesStore, plottedCandles]);

  useEffect(() => {
    loadMoreHistoryRef.current = onLoadMoreHistory;
  }, [onLoadMoreHistory]);

  // ---- Create chart once ----
  // An effect event: the chart is built from the first commit's props and
  // closures (later changes go through their own effects below).
  const createChartOnce = useEffectEvent(() => {
    if (!containerRef.current) return;
    const chartContainer = containerRef.current;
    const initialBounds = chartContainer.getBoundingClientRect();
    const defaultViewport = timeScaleDefaults(timeframe);
    if (registerAsMain) setMainChartDefaultViewport(defaultViewport);
    appliedTimeframeRef.current = timeframe;
    // Day/month marks follow the chart time zone, not UTC (createChart's own
    // behavior); dateFormat is the default createChart would apply.
    const timeScaleBehavior = createZonedTimeScaleBehavior(defaultHorzScaleBehavior(), timeZone);
    timeScaleBehaviorRef.current = timeScaleBehavior;
    const chart: IChartApi = createChartEx(chartContainer, timeScaleBehavior, {
      autoSize: false,
      width: Math.max(1, Math.floor(initialBounds.width)),
      height: Math.max(1, Math.floor(initialBounds.height)),
      layout: {
        ...layoutOptions(theme),
        panes: {
          separatorColor: chartColors(theme).border,
          separatorHoverColor: chartColors(theme).crosshair,
          enableResize: true,
        },
      },
      grid: gridOptions(theme, gridVisible),
      rightPriceScale: mainPriceScaleOptions(theme),
      leftPriceScale: { visible: false },
      timeScale: timeScaleOptions(theme, timeframe, timeZone),
      localization: {
        dateFormat: "dd MMM 'yy",
        // Floating crosshair time tooltip — HH:mm intraday, date for daily.
        timeFormatter: makeTimeFormatter(timeframe, timeZone),
      },
      crosshair: drawingCursorCrosshairOptions(theme, activeDrawingTool),
      handleScroll: {
        mouseWheel: interactive,
        pressedMouseMove: interactive,
        horzTouchDrag: interactive,
        vertTouchDrag: interactive,
      },
      handleScale: {
        mouseWheel: interactive,
        pinch: interactive,
        // Own price-axis scaling in Pointer Events so a release lost during
        // blur/cancel cannot strand Lightweight Charts' private scale snapshot.
        axisPressedMouseMove: {
          time: interactive,
          price: false,
        },
        axisDoubleClickReset: interactive,
      },
      kineticScroll: {
        // TradingView desktop pan stops when the mouse is released. Keep touch
        // inertia for mobile, but do not let a mouse drag coast across candles.
        mouse: false,
        touch: true,
      },
    });
    applyResponsiveMaxBarSpacing(chart);

    const candleSeries = chart.addSeries(CandlestickSeries, candlestickOptions(theme, precision));

    chartRef.current = chart;
    const viewportController = installChartViewportController(chart);
    viewportControllerRef.current = viewportController;
    candleSeriesRef.current = candleSeries;
    setChartPriceSeries(chart, candleSeries);
    setChartHandles({ chart, candleSeries });
    if (registerAsMain) setMainChart(chart);
    const unregisterChartInstance = registerChartInstance(chart);
    const untrackChartPointer = trackChartPointer(chart, chart.chartElement());
    onReady?.(chart);

    let disposed = false;
    const resizeScheduler = createResizeScheduler((width, height) => {
      if (disposed || chartRef.current !== chart) return;
      // Coalesce ResizeObserver bursts so Lightweight Charts performs one
      // layout/canvas transaction per frame using the latest settled size.
      chart.resize(width, height + paneExtraHeightRef.current, true);
      showMaximizedPaneRows(chart, maximizedPaneIndexRef.current);
      applyResponsiveMaxBarSpacing(chart);
      scheduleVersionBump();
    });
    const unsubscribeViewportEvents = subscribeChartViewportEvents(chart, (source) => {
      if (disposed) return;
      if (source === "scale") {
        followPriceScale();
        return;
      }
      if (source === "input") viewportController.beginUserInteraction();
      scheduleVersionBump();
    });
    const handlePriceScalePanStart = (event: PointerEvent) => {
      if (interactive) beginPriceScalePan(chart, event);
    };
    const handlePriceScalePanMove = (event: PointerEvent) => {
      if (
        interactive &&
        continuePriceScalePan(chart, event) !== null
      ) {
        scheduleVersionBump();
      }
    };
    const handlePriceScalePanEnd = (event: PointerEvent) => {
      if (interactive) endPriceScalePan(chart, event);
    };
    const handlePriceScalePanBlur = () => endPriceScalePan(chart);
    const handlePriceScalePanVisibilityChange = () => {
      if (document.visibilityState !== "visible") endPriceScalePan(chart);
    };
    // TradingView wheel zoom keeps the right edge fixed; Ctrl/Cmd + wheel (and
    // trackpad pinch, which browsers report with ctrlKey) zooms around the
    // cursor. Lightweight Charts reads `rightBarStaysOnScroll` while handling
    // the wheel, so set it in the capture phase, before its own listener.
    const handleWheelAnchor = (event: WheelEvent) => {
      const anchorAtCursor = event.ctrlKey || event.metaKey;
      if (chart.timeScale().options().rightBarStaysOnScroll === !anchorAtCursor) return;
      chart.applyOptions({ timeScale: { rightBarStaysOnScroll: !anchorAtCursor } });
    };
    chartContainer.addEventListener("wheel", handleWheelAnchor, { capture: true, passive: true });
    chartContainer.addEventListener("pointerdown", handlePriceScalePanStart, true);
    window.addEventListener("pointermove", handlePriceScalePanMove, true);
    window.addEventListener("pointerup", handlePriceScalePanEnd, true);
    window.addEventListener("pointercancel", handlePriceScalePanEnd, true);
    chartContainer.addEventListener(
      "lostpointercapture",
      handlePriceScalePanEnd,
      true,
    );
    window.addEventListener("blur", handlePriceScalePanBlur);
    document.addEventListener(
      "visibilitychange",
      handlePriceScalePanVisibilityChange,
    );
    const uninstallBenchmarkHarness = interactive
      ? installChartBenchmarkHarness(chart, () => candlesRef.current.length)
      : () => undefined;
    const uninstallInteractionHarness = interactive
      ? installChartInteractionTestHarness({
          chart,
          viewport: viewportController,
          candleCount: () => candlesRef.current.length,
          firstCandleTime: () => candlesRef.current[0]?.time ?? null,
          lastCrosshairTime: () => lastCrosshairTimeRef.current,
          invalidateIndicatorHistory: () => {
            const context = indicatorRuntimeContextRef.current;
            if (context.symbol && context.timeframe) {
              invalidateIndicatorHistoryContext(context.symbol, context.timeframe);
            }
          },
        })
      : () => undefined;

    const handleCrosshairMove = (at: CrosshairBar) => {
      if (disposed) return;
      const timestamp = crosshairTimeToTimestamp(at.time);
      lastCrosshairTimeRef.current = timestamp;
      const value = timestamp == null
        ? null
        : (() => {
            const data = at.bar as Candle | undefined;
            const sourceCandle = data
              ? candleForCrosshair(crosshairCandlesRef.current, timestamp, at.logical)
              : undefined;
            return {
              time: timestamp,
              candle: data
                ? {
                    ...(sourceCandle ?? data),
                    ...data,
                    volume: sourceCandle?.volume ?? 0,
                  }
                : null,
            };
          })();
      pendingCrosshairRef.current = { value };
      if (crosshairRafRef.current !== null) return;
      const frame = requestAnimationFrame(() => {
        if (crosshairRafRef.current !== frame) return;
        crosshairRafRef.current = null;
        const pending = pendingCrosshairRef.current;
        pendingCrosshairRef.current = null;
        if (pending) setCrosshair(pending.value);
      });
      crosshairRafRef.current = frame;
    };

    const ro = new ResizeObserver((entries) => {
      if (disposed || chartRef.current !== chart) return;
      const bounds = entries[0]?.contentRect;
      if (!bounds || bounds.width <= 0 || bounds.height <= 0) return;
      resizeScheduler.schedule(
        Math.floor(bounds.width),
        Math.floor(bounds.height),
      );
    });
    const unsubscribeCrosshair = interactive
      ? subscribeCrosshair(chart, candleSeries, handleCrosshairMove)
      : () => undefined;
    ro.observe(chartContainer);

    const indStore = indSeriesRef.current;
    const indStructureStore = indStructureRef.current;
    const indStyleStore = indStyleRef.current;
    const indDataStore = indDataRef.current;
    const indVolumeCeilingStore = indVolumeCeilingRef.current;
    return () => {
      disposed = true;
      ro.disconnect();
      resizeScheduler.cancel();
      uninstallInteractionHarness();
      uninstallBenchmarkHarness();
      unsubscribeViewportEvents();
      chartContainer.removeEventListener("wheel", handleWheelAnchor, { capture: true });
      chartContainer.removeEventListener("pointerdown", handlePriceScalePanStart, true);
      window.removeEventListener("pointermove", handlePriceScalePanMove, true);
      window.removeEventListener("pointerup", handlePriceScalePanEnd, true);
      window.removeEventListener("pointercancel", handlePriceScalePanEnd, true);
      chartContainer.removeEventListener(
        "lostpointercapture",
        handlePriceScalePanEnd,
        true,
      );
      window.removeEventListener("blur", handlePriceScalePanBlur);
      document.removeEventListener(
        "visibilitychange",
        handlePriceScalePanVisibilityChange,
      );
      endPriceScalePan(chart);
      unsubscribeCrosshair();
      if (bumpRafRef.current !== null) {
        cancelAnimationFrame(bumpRafRef.current);
        bumpRafRef.current = null;
      }
      if (crosshairRafRef.current !== null) {
        cancelAnimationFrame(crosshairRafRef.current);
        crosshairRafRef.current = null;
      }
      pendingCrosshairRef.current = null;
      if (candleAnimationRafRef.current !== null) {
        cancelAnimationFrame(candleAnimationRafRef.current);
        candleAnimationRafRef.current = null;
      }
      if (autoFitTaskRef.current !== null) {
        cancelAfterCommit(autoFitTaskRef.current);
        autoFitTaskRef.current = null;
      }
      if (replayViewportInitRafRef.current !== null) {
        cancelAnimationFrame(replayViewportInitRafRef.current);
        replayViewportInitRafRef.current = null;
      }
      if (historyPrependViewportRafRef.current !== null) {
        cancelAnimationFrame(historyPrependViewportRafRef.current);
        historyPrependViewportRafRef.current = null;
      }
      chartRef.current = null;
      candleSeriesRef.current = null;
      setChartPriceSeries(chart, null);
      if (registerAsMain) setMainChart(null);
      unregisterChartInstance();
      untrackChartPointer();
      onReady?.(null);
      viewportController.destroy();
      viewportControllerRef.current = null;
      indStore.clear();
      indStructureStore.clear();
      indStyleStore.clear();
      indDataStore.clear();
      indVolumeCeilingStore.clear();
      setChartHandles(null);
      removeChartAfterCurrentStack(chart);
    };
  });
  useEffect(() => createChartOnce(), []);

  // A persistent multi-chart preview is covered by the interactive chart while
  // its pane is active. When that cover is removed, repaint immediately even
  // when the pane kept the same CSS dimensions and ResizeObserver has no new
  // entry to deliver. This also gives newly mounted active charts a synchronous
  // first paint after their series and container are ready.
  useLayoutEffect(() => {
    const chart = chartRef.current;
    const container = containerRef.current;
    const candleSeries = candleSeriesRef.current;
    if (!chart || !container || !candleSeries || !ready) return;
    const bounds = container.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;
    const visibleRange = chart.timeScale().getVisibleLogicalRange();
    chart.resize(
      Math.floor(bounds.width),
      Math.floor(bounds.height) + paneExtraHeightRef.current,
      true,
    );
    showMaximizedPaneRows(chart, maximizedPaneIndexRef.current);
    // Only what the series holds: a running Replay burst has not drawn the
    // whole batch yet, and its next update() must stay newer than this data.
    const renderedCandles = prevCandlesRef.current.length > 0
      ? presentedReplayCandles(
          prevCandlesRef.current,
          renderedCandleCountRef.current,
          renderedLatestCandleRef.current,
        )
      : candlesRef.current;
    if (decorationsVisible && renderedCandles.length > 0) {
      writeCandles(candleSeries, renderedCandles, barColorsRef.current);
      writtenBarColorsRef.current = barColorsRef.current;
      if (visibleRange) chart.timeScale().setVisibleLogicalRange(visibleRange);
    }
    scheduleVersionBump();
  }, [decorationsVisible, ready, scheduleVersionBump]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !ready) return;

    const maybeLoadOlderHistory = () => {
      if (pendingMarketViewportResetRef.current) return;
      const loadMore = loadMoreHistoryRef.current;
      if (!loadMore || loadMoreInFlightRef.current) return;
      // Sample the latest range while dragging. Restarting a trailing timer
      // on each frame postpones pagination until the pointer stops moving.
      if (historyPrefetchTimerRef.current !== null) return;
      historyPrefetchTimerRef.current = window.setTimeout(() => {
        historyPrefetchTimerRef.current = null;
        if (
          pendingMarketViewportResetRef.current ||
          loadMoreInFlightRef.current ||
          // The shortcut owns its history. A near-left-edge fit is not
          // a pan. Fetching here immediately invalidates every warm plot.
          // beginUserInteraction restores normal paging on the next gesture.
          viewportControllerRef.current?.snapshot().cause === "date-range"
        ) {
          return;
        }
        const range = chart.timeScale().getVisibleLogicalRange();
        const first = candlesRef.current[0];
        if (!range || !first) return;
        const candleSeries = candleSeriesRef.current;
        const barsInfo = candleSeries?.barsInLogicalRange(range);
        const barsBefore = barsInfo?.barsBefore ?? range.from;
        // When zoomed out, leave up to half a screen for the request to finish.
        const prefetchBars = Math.max(
          LEFT_HISTORY_PREFETCH_BARS,
          Math.min(500, (range.to - range.from) / 2),
        );
        if (barsBefore > prefetchBars) return;
        if (lastLoadMoreFirstTimeRef.current === first.time) return;

        const generation = loadMoreGenerationRef.current;
        lastLoadMoreFirstTimeRef.current = first.time;
        loadMoreInFlightRef.current = true;
        // Start in a microtask so synchronous callback throws are also handled.
        Promise.resolve()
          .then(() => loadMore())
          .then((result) => {
            if (generation !== loadMoreGenerationRef.current) return;
            if (result?.status !== "exhausted") {
              // `retry` (including a not-ready/no-op response) must allow the
              // same cursor to be attempted again on the next range notification.
              lastLoadMoreFirstTimeRef.current = null;
            }
          })
          .catch(() => {
            if (generation === loadMoreGenerationRef.current) {
              lastLoadMoreFirstTimeRef.current = null;
            }
          })
          .finally(() => {
            if (generation === loadMoreGenerationRef.current) {
              loadMoreInFlightRef.current = false;
            }
          });
      }, HISTORY_PREFETCH_INTERVAL_MS);
    };

    const timeScale = chart.timeScale();
    timeScale.subscribeVisibleLogicalRangeChange(maybeLoadOlderHistory);
    maybeLoadOlderHistory();
    return () => {
      timeScale.unsubscribeVisibleLogicalRangeChange(maybeLoadOlderHistory);
      if (historyPrefetchTimerRef.current !== null) {
        window.clearTimeout(historyPrefetchTimerRef.current);
        historyPrefetchTimerRef.current = null;
      }
    };
  }, [candles.length, onLoadMoreHistory, ready, symbol, timeframe]);

  // A market change updates viewport defaults even when the time label
  // format stays the same. Avoid resetting chart options on every switch.
  useLayoutEffect(() => {
    if (!chartRef.current || appliedTimeframeRef.current === timeframe) return;
    if (registerAsMain) setMainChartDefaultViewport(timeScaleDefaults(timeframe));
    appliedTimeframeRef.current = timeframe;
  }, [registerAsMain, timeframe]);

  const intraday = TF_SECONDS[timeframe] < 86400;
  useLayoutEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const c = chartColors(theme);
    // Before applyOptions: the new tickMarkFormatter clears the label cache.
    timeScaleBehaviorRef.current?.setTimeZone(timeZone);
    chart.applyOptions({
      layout: {
        ...layoutOptions(theme),
        panes: {
          separatorColor: c.border,
          separatorHoverColor: c.crosshair,
          enableResize: true,
        },
      },
      grid: gridOptions(theme, gridVisible),
      rightPriceScale: mainPriceScaleOptions(theme),
      // Never write viewport defaults from an option-refresh effect. The
      // controller applies spacing, offset, realtime alignment, and price
      // autoscale together after the new market series has reconciled.
      timeScale: timeScaleRuntimeOptions(theme, timeZone),
      localization: { timeFormatter: timeFormatterForBars(intraday, timeZone) },
      crosshair: drawingCursorCrosshairOptions(theme, activeDrawingTool),
    });
  }, [activeDrawingTool, gridVisible, intraday, theme, timeZone]);

  useLayoutEffect(() => {
    candleSeriesRef.current?.applyOptions(candlestickOptions(theme, precision));
  }, [theme, precision]);

  // ---- Indicator results (backend runtime) ----
  const overlayIndicators = useMemo(
    () => indicators.filter((i) => i.visible !== false && !i.separatePane),
    [indicators],
  );
  const visiblePaneIndicators = useMemo(
    () => indicators.filter((i) => i.separatePane && i.visible !== false),
    [indicators],
  );
  // A tick changes `candles` but rarely the runtime results; keep the previous
  // arrays when every entry is unchanged so legends, magnet points and labels
  // do not rebuild on every tick.
  // The runtime cache is read at revision `pineRuntimeVersion` (an argument,
  // so the compiler keys the memo on it).
  const [overlayResultsCell] = useState(() => createPreviousValueCell<IndicatorResultEntry[]>([]));
  const overlayResults = useMemo(
    () => overlayResultsCell.update((previous) => reuseIndicatorResultEntries(
      previous,
      indicatorResultEntries(overlayIndicators, candles, indicatorRuntimeContext, pineRuntimeVersion, theme),
    )),
    [overlayIndicators, overlayResultsCell, candles, indicatorRuntimeContext, pineRuntimeVersion, theme],
  );
  const [paneResultsCell] = useState(() => createPreviousValueCell<IndicatorResultEntry[]>([]));
  const paneResults = useMemo(
    () => paneResultsCell.update((previous) => reuseIndicatorResultEntries(
      previous,
      indicatorResultEntries(visiblePaneIndicators, candles, indicatorRuntimeContext, pineRuntimeVersion, theme),
    )),
    [visiblePaneIndicators, paneResultsCell, candles, indicatorRuntimeContext, pineRuntimeVersion, theme],
  );
  const chartIndicatorResults = useMemo(() => [...overlayResults, ...paneResults], [overlayResults, paneResults]);
  // barcolor() outputs colour the chart's own bars, whichever pane the script is in.
  // Before the candle write below, so bars are written once in their colours.
  const [barColorsCell] = useState(() => createPreviousValueCell(NO_BAR_COLORS));
  const barColors = useMemo(
    () => barColorsCell.update((previous) => barColorsOf(chartIndicatorResults, previous)),
    [barColorsCell, chartIndicatorResults],
  );
  useLayoutEffect(() => {
    barColorsRef.current = barColors;
  }, [barColors]);

  // ---- Push candle data ----
  useLayoutEffect(() => {
    const cs = candleSeriesRef.current;
    if (!cs) return;
    const setCandleData = (source: readonly Candle[]) => {
      const colors = barColorsRef.current;
      const prefix = paintedCandles(closedBars(source), colors);
      const tail = prefix.length - 1;
      const data = measureChartPerformance(
        "candle.projection",
        () => {
          // Numeric bulk setData reads OHLC directly. Only the array needs
          // to be private for the market hint and the current forming bar.
          // update() below still receives its own mutable object.
          const rows = prefix.slice() as (Candle & { time: UTCTimestamp })[];
          if (tail >= 0 && prefix !== source) rows[tail] = paintedCandle(source[tail], colors) as typeof rows[number];
          return rows;
        },
        { candles: source.length },
      );
      const chart = chartRef.current;
      if (chart) holdCrosshairDuringWrites(chart);
      // All other native series are derived from this market. Drop their
      // old timeline in one pass instead of indexing both markets at once.
      const reset = { applied: false, base: prefix };
      if (marketSeriesChanged && !replayActive && !replayEnded && Math.max(prev.length, data.length) >= 500) {
        Object.defineProperty(data, Symbol.for("marketlens.replaceMarket"), { value: reset });
      } else if (!replayActive && !replayEnded && data.length > prev.length &&
          (!prev.length || (!marketSeriesChanged && data[0].time < prev[0].time))) {
        Object.defineProperty(data, Symbol.for("marketlens.prependHistory"), { value: prefix });
      }
      measureChartSeriesWrite("candle", "setData", data.length, () => cs.setData(data));
      writtenBarColorsRef.current = colors;
      // A stock library ignores the hint and still needs the old diff base.
      if (reset.applied) {
        indDataRef.current.clear();
        indProjectionSourceRef.current.clear();
        indVolumeCeilingRef.current.clear();
      }
    };
    const updateCandle = (candle: Candle, historical = false) =>
      writeCandle(cs, candle, barColorsRef.current, historical);
    const animationWasRunning = candleAnimationRafRef.current !== null;
    if (candleAnimationRafRef.current !== null) {
      cancelAnimationFrame(candleAnimationRafRef.current);
      candleAnimationRafRef.current = null;
    }
    const finishCandleAnimation = finishCandleAnimationRef.current;
    finishCandleAnimationRef.current = null;

    const replayAnimating = replayAnimates({
      playing: replayPlaying,
      completed: replayCompleted,
      animationWasRunning,
    });

    // Pause stops the motion on the bars the backend has revealed: the running
    // animation is drawn to its end in this frame.
    if (shouldFinishReplayCandleAnimation({
      replayActive,
      replayPlaying: replayAnimating,
      animationWasRunning,
      activeSessionId: replaySessionId,
      renderedSessionId: initializedReplaySessionRef.current,
      candles,
      renderedCandles: prevCandlesRef.current,
    })) {
      finishCandleAnimation?.();
      setReplayPresentedThrough(null);
      prevThemeRef.current = theme;
      scheduleVersionBump();
      return;
    }
    // Empty series => symbol/timeframe changed or a Replay track is between its
    // reset and hydration events. The next non-empty Replay window must get its
    // stable logical span again, even when the backend keeps the same session id.
    if (candles.length === 0) {
      fittedRef.current = false;
      lastAutoFitLengthRef.current = 0;
      initializedReplaySessionRef.current = null;
      if (replayViewportInitRafRef.current !== null) {
        cancelAnimationFrame(replayViewportInitRafRef.current);
        replayViewportInitRafRef.current = null;
      }
    }
    const c = chartColors(theme);

    const prev = prevCandlesRef.current;
    const last = candles[candles.length - 1];
    // This chart stops showing Replay (exit, or the session moved to another
    // chart of the layout): its live series uses other indices than the
    // Replay window the view was following.
    const replayEnded = plottedReplayRef.current && !replayActive;
    plottedReplayRef.current = replayActive;
    if (replayEnded) replayFollowRef.current = null;
    const marketSeriesChanged =
      appliedMarketSeriesKeyRef.current !== marketSeriesKey;

    // Realtime fast path: a forming-bar tick (same length, same last time) or a
    // single appended bar → series.update() instead of a full setData. Smooth
    // O(1) updates (TradingView-style). Anything else (symbol/timeframe change,
    // history load, replay slice, theme change) → setData.
    const sameTheme = prevThemeRef.current === theme;
    const updatePlan = resolveRealtimeSeriesUpdatePlan(prev, candles, sameTheme);
    const replayPending = replayAnimating && sameTheme
      ? replayPendingCandles(prev, candles, renderedCandleCountRef.current)
      : null;
    const replayBurst = replayPending?.candles ?? null;
    // Index of the first burst bar: after `prev` for new bars, or where an
    // interrupted burst stopped when the same bars come back (re-render).
    const burstBase = replayPending?.base ?? prev.length;
    const corrections = updatePlan === "replace" && sameTheme && !marketSeriesChanged &&
      !replayActive && !replayEnded && !chartRef.current?.timeScale().options().enableConflation
      ? candlePriceCorrections(prev, candles)
      : null;
    const structuralDataWindowChange = !corrections && sameTheme && prev.length > 0 && candles.length > 0 && updatePlan === "replace";
    const dataWindowReset = isCandleDataWindowReset({
      previous: prev,
      next: candles,
      structuralDataWindowChange,
      marketSeriesChanged,
    });
    const visibleRangeBeforeReplace =
      structuralDataWindowChange && !dataWindowReset && fittedRef.current
        ? chartRef.current?.timeScale().getVisibleLogicalRange()
        : null;
    const scrollPositionBeforeReplace = visibleRangeBeforeReplace
      ? chartRef.current?.timeScale().scrollPosition() ?? null
      : null;
    crosshairCandlesRef.current = candles;

    // Indicators reach the whole series unless a burst below is still drawing it.
    if (!replayBurst) setReplayPresentedThrough(null);
    if (replayActive && !replayAnimating && renderedCandleCountRef.current !== candles.length) {
      setCandleData(candles);
      renderedLatestCandleRef.current = last ?? null;
      renderedCandleCountRef.current = candles.length;
    } else if (replayBurst) {
      // A backend clock commit finalizes the overlapping forming bar, then
      // appends one or more newly revealed bars. Present only those new bars
      // at the selected updates-per-second rate.
      const renderedCount = renderedCandleCountRef.current;
      const renderedLatest = renderedLatestCandleRef.current;
      const chartHoldsPrefix = renderedCount >= 1 &&
        renderedCount <= burstBase &&
        renderedLatest?.time === candles[renderedCount - 1]?.time;
      // One shared clock for the whole burst: finish the half-drawn bar that is
      // on screen, then grow every bar the chart does not show yet. A batch that
      // lands before the previous burst ended (frame rounding, network jitter)
      // continues from the screen; snapping that bar to its final shape and
      // popping the missing bars in at once jerked the chart every second.
      type BurstStep = {
        from: Candle;
        target: Candle;
        candleIndex: number;
        append: boolean;
        /** Right-edge logical index at progress 0 and at the end of the step. */
        edgeFrom: number;
        edgeTo: number;
      };
      const steps: BurstStep[] = [];
      const viewport = viewportControllerRef.current;
      const timeScale = chartRef.current?.timeScale();
      let firstPending = burstBase;
      let unfinished: Candle | null = null;
      if (chartHoldsPrefix && renderedLatest && candles.length - renderedCount <= REPLAY_MAX_ANIMATED_BARS) {
        if (!replayCandlesEqual(renderedLatest, candles[renderedCount - 1]!)) {
          unfinished = candles[renderedCount - 1]!;
        }
        firstPending = renderedCount;
      } else {
        const shown = Math.max(burstBase, candles.length - REPLAY_MAX_ANIMATED_BARS);
        setCandleData(candles.slice(0, shown));
        renderedLatestCandleRef.current = candles[shown - 1]!;
        renderedCandleCountRef.current = shown;
        firstPending = shown;
      }
      // Follow the newest candle while it is on screen, by LOGICAL index and
      // from the burst clock, in the same frame as each append. Indicators are
      // computed from the whole batch, so the time scale already reaches the
      // batch's last bar: an append does not shift it, and offset-based
      // compensation (scrollPosition is relative to that last point) threw the
      // view back one bar per candle and ten bars per batch.
      let follow = replayFollowRef.current;
      if (!viewport || !timeScale) {
        follow = null;
      } else if (!follow || viewport.mutationToken() !== follow.token) {
        const range = timeScale.getVisibleLogicalRange();
        const newestIndex = firstPending - 1;
        follow = range && range.from <= newestIndex && range.to >= newestIndex
          ? { gap: range.to - newestIndex, span: range.to - range.from, token: viewport.mutationToken() }
          : null;
      }
      replayFollowRef.current = follow;
      const gap = follow?.gap ?? 0;
      if (unfinished && renderedLatest) {
        const index = renderedCount - 1;
        const current = follow?.edge ?? timeScale?.getVisibleLogicalRange()?.to ?? index + gap;
        steps.push({
          from: renderedLatest,
          target: unfinished,
          candleIndex: index,
          append: false,
          edgeFrom: replayFollowStart(current, index + gap),
          edgeTo: index + gap,
        });
      }
      for (let index = firstPending; index < candles.length; index += 1) {
        const target = candles[index]!;
        steps.push({
          from: replayCandleAnimationStart(null, target),
          target,
          candleIndex: index,
          append: true,
          edgeFrom: index - 1 + gap,
          edgeTo: index + gap,
        });
      }
      const batchClock = replayBatchClockRef.current;
      const newestTime = candles[candles.length - 1]?.time ?? null;
      if (steps.some((step) => step.append) && newestTime !== batchClock.latest) {
        const now = performance.now();
        if (batchClock.at != null) batchClock.interval = nextReplayBatchInterval(batchClock.interval, now - batchClock.at);
        batchClock.at = now;
        batchClock.latest = newestTime;
      }
      // While following, a step lasts the distance its edge travels, so a
      // batch that cuts a bar short continues at the same speed.
      const weights = follow ? replayBurstStepWeights(steps) : undefined;
      const stepCount = weights ? weights.reduce((sum, weight) => sum + weight, 0) : steps.length;
      const duration = replayCandleAnimationDuration(stepCount, replayBurstMs(batchClock.interval));
      const pixelWidth = follow && chartRef.current ? plotPixelWidth(chartRef.current) : 0;
      const followTo = (edge: number) => {
        const current = replayFollowRef.current;
        const controller = viewportControllerRef.current;
        if (!current || !controller) return;
        if (controller.mutationToken() !== current.token) {
          replayFollowRef.current = null; // the user (or a jump) moved the view
          return;
        }
        const to = snapReplayEdge(edge, current.span, pixelWidth);
        controller.setLogicalRangeIfRevision(
          { from: to - current.span, to },
          "replay-advance",
          current.token,
        );
        current.token = controller.mutationToken();
        current.edge = edge;
      };
      const updateRendered = (candle: Candle) => {
        updateCandle(candle);
        renderedLatestCandleRef.current = candle;
      };
      // While following, `followTo` moves the view. The library's own shift on
      // a new bar moved it one bar at once, and our range write only lands at
      // the library's next paint: the drawing layer painted that one-bar jump
      // (a Long position shook 6px back and forth on every bar at 10x,
      // measured on production 2026-12-16). Append without that shift.
      const appendRendered = (candle: Candle) => {
        const shift = timeScale?.options().shiftVisibleRangeOnNewBar;
        if (!timeScale || !shift || !replayFollowRef.current) {
          updateRendered(candle);
          return;
        }
        withoutShiftOnNewBar(timeScale, shift, () => updateRendered(candle));
      };
      let begun = -1;
      const beginStep = (index: number) => {
        if (begun >= 0) updateRendered(steps[begun]!.target);
        const step = steps[index]!;
        if (step.append) {
          appendRendered(step.from);
          renderedCandleCountRef.current = step.candleIndex + 1;
          setReplayPresentedThrough(step.target.time);
        }
        begun = index;
      };
      const showBurstAt = (elapsedMs: number) => {
        const clock = replayBurstClock(elapsedMs, duration, steps.length, weights);
        while (begun < clock.index) beginStep(begun + 1);
        const step = steps[clock.index]!;
        updateRendered(interpolateReplayCandle(step.from, step.target, clock.progress));
        followTo(replayFollowPosition(step.edgeFrom, step.edgeTo, clock.progress));
        return clock.done;
      };
      // The burst starts on the frame that is current now, so the next frame
      // already moves; starting on that next frame repeated the screen for one
      // frame at every batch.
      const frameTime = document.timeline?.currentTime;
      let startedAt: number | null = typeof frameTime === "number" ? frameTime : null;
      const renderBurstFrame = (now: number) => {
        if (startedAt === null) startedAt = now;
        const done = showBurstAt(now - startedAt);
        scheduleVersionBump();
        if (!done) {
          candleAnimationRafRef.current = requestAnimationFrame(renderBurstFrame);
          return;
        }
        renderedCandleCountRef.current = candles.length;
        candleAnimationRafRef.current = null;
      };
      if (steps.length > 0) {
        finishCandleAnimationRef.current = () => {
          showBurstAt(Number.POSITIVE_INFINITY);
          renderedCandleCountRef.current = candles.length;
        };
        showBurstAt(0);
        candleAnimationRafRef.current = requestAnimationFrame(renderBurstFrame);
      }
    } else if (corrections) {
      if (corrections.length > 1 && chartRef.current) holdCrosshairDuringWrites(chartRef.current);
      for (const candle of corrections) updateCandle(candle, candle.time !== last!.time);
      renderedLatestCandleRef.current = last!;
    } else if (updatePlan === "update-latest" || updatePlan === "append") {
      // On append, finalize the previously-forming (now penultimate) bar first.
      if (updatePlan === "append") {
        const penult = candles[candles.length - 2];
        updateCandle(penult);
      }
      const target = last!;
      const start = replayCandleAnimationStart(renderedLatestCandleRef.current, target);
      if (replayAnimating && !replayCandlesEqual(start, target)) {
        const duration = replayCandleAnimationDuration(1);
        let startedAt: number | null = null;
        const renderFrame = (now: number) => {
          if (startedAt == null) startedAt = now;
          const rendered = interpolateReplayCandle(start, target, (now - startedAt) / duration);
          updateCandle(rendered);
          renderedLatestCandleRef.current = rendered;
          scheduleVersionBump();
          if (!replayCandlesEqual(rendered, target)) {
            candleAnimationRafRef.current = requestAnimationFrame(renderFrame);
          } else {
            candleAnimationRafRef.current = null;
          }
        };
        finishCandleAnimationRef.current = () => {
          updateCandle(target);
          renderedLatestCandleRef.current = target;
        };
        updateCandle(start);
        renderedLatestCandleRef.current = start;
        candleAnimationRafRef.current = requestAnimationFrame(renderFrame);
      } else {
        updateCandle(target);
        renderedLatestCandleRef.current = target;
      }
      renderedCandleCountRef.current = candles.length;
    } else {
      setCandleData(candles);
      renderedLatestCandleRef.current = last ?? null;
      renderedCandleCountRef.current = candles.length;
      // At the live edge, and for a pure history prepend, keep the right
      // offset (what Lightweight Charts does for an appended bar); scrolled
      // back, keep the same bars. A logical range restored at the live edge
      // pulled the view back one bar a frame after the shifted paint.
      // Leaving Replay returns to the live edge (realigned below).
      const restore = replayEnded
        ? null
        : viewportAfterDataReplacement({
          range: visibleRangeBeforeReplace ?? null,
          scrollPosition: scrollPositionBeforeReplace,
          previous: prev,
          next: candles,
        });
      const restoredPosition = restore?.kind === "right-offset" ? restore.position : null;
      const restoredRange: LogicalRange | null = restore?.kind === "logical-range"
        ? { from: restore.range.from as Logical, to: restore.range.to as Logical }
        : null;
      if (restoredRange || restoredPosition != null) {
        if (historyPrependViewportRafRef.current !== null) {
          cancelAnimationFrame(historyPrependViewportRafRef.current);
          historyPrependViewportRafRef.current = null;
        }
        const viewport = viewportControllerRef.current;
        const revision = viewport?.mutationToken();
        const frame = requestAnimationFrame(() => {
          if (historyPrependViewportRafRef.current !== frame) return;
          historyPrependViewportRafRef.current = null;
          if (viewportControllerRef.current !== viewport) return;
          if (restoredPosition != null) {
            if (viewport && revision != null) {
              viewport.scrollToPositionIfRevision(restoredPosition, "history-prepend", revision);
            }
            return;
          }
          if (!restoredRange) return;
          if (viewport && revision != null) {
            viewport.setLogicalRangeIfRevision(restoredRange, "history-prepend", revision);
            return;
          }
          viewport?.setLogicalRange(restoredRange, "history-prepend");
        });
        historyPrependViewportRafRef.current = frame;
      }
    }

    // A Replay burst frame may have queued a logical range just before this
    // swap; Lightweight Charts would apply it to the live bars on its next
    // paint (a 2-bar view at the maximum right offset). Land on the live edge
    // with the same bar spacing instead, like TradingView leaving Replay.
    if (replayEnded && candles.length > 0) {
      viewportControllerRef.current?.scrollToPosition(RIGHT_OFFSET_BARS, "replay-realign");
    }

    prevCandlesRef.current = candles;
    prevThemeRef.current = theme;
    appliedMarketSeriesKeyRef.current = marketSeriesKey;
    if (last) {
      const priceLineColor = last.close >= last.open ? c.bull : c.bear;
      if (cs.options().priceLineColor !== priceLineColor) cs.applyOptions({ priceLineColor });
    }

    // Establish the latest-bar viewport once on the first non-empty load;
    // afterwards leave the user's pan/zoom intact for realtime ticks and
    // one-by-one replay playback.
    const autoFit = decideAutoFitCandleWindow({
      previousLength: prev.length,
      nextLength: candles.length,
      alreadyFitted: fittedRef.current,
      lastAutoFitLength: lastAutoFitLengthRef.current,
      structuralDataWindowChange,
      dataWindowReset,
      replayActive,
    });

    const initializeReplayViewport = shouldInitializeReplayViewport(
      replaySessionId,
      initializedReplaySessionRef.current,
      candles.length,
    );

    const resetToLatestMarket =
      pendingMarketViewportResetRef.current &&
      candles.length > 0 &&
      !replayActive;

    if (resetToLatestMarket) {
      pendingMarketViewportResetRef.current = false;
      lastAutoFitLengthRef.current = candles.length;
      fittedRef.current = true;
      const viewport = viewportControllerRef.current;
      if (dataWindowReset && viewport) {
        // Candle and indicator effects reconcile in declaration order. Run the
        // market reset after this commit's effects, so old-symbol overlay values
        // cannot enter the new symbol's autoscale, but before the paint: a
        // requestAnimationFrame here let lightweight-charts paint one frame of
        // the new bars at the old scroll position and price range.
        if (autoFitTaskRef.current !== null) {
          cancelAfterCommit(autoFitTaskRef.current);
        }
        const expectedMarketSeriesKey = marketSeriesKey;
        const expectedViewportRevision = viewport.mutationToken();
        const frame = scheduleAfterCommit(() => {
          if (autoFitTaskRef.current !== frame) return;
          autoFitTaskRef.current = null;
          if (
            viewportControllerRef.current !== viewport ||
            activeMarketSeriesKeyRef.current !== expectedMarketSeriesKey
          ) {
            return;
          }
          viewport.resetIfRevision(
            timeScaleDefaults(timeframe),
            "market-change",
            expectedViewportRevision,
          );
        });
        autoFitTaskRef.current = frame;
      } else {
        viewport?.reset(timeScaleDefaults(timeframe), "market-change");
      }
    } else if (initializeReplayViewport && replaySessionId) {
      initializedReplaySessionRef.current = replaySessionId;
      lastAutoFitLengthRef.current = candles.length;
      fittedRef.current = true;
      const viewport = viewportControllerRef.current;
      if (replayViewportInitRafRef.current !== null) {
        cancelAnimationFrame(replayViewportInitRafRef.current);
      }
      const expectedReplayMarketSeriesKey = marketSeriesKey;
      const frame = requestAnimationFrame(() => {
        if (replayViewportInitRafRef.current !== frame) return;
        replayViewportInitRafRef.current = null;
        if (
          activeReplaySessionRef.current !== replaySessionId ||
          activeMarketSeriesKeyRef.current !== expectedReplayMarketSeriesKey ||
          viewportControllerRef.current !== viewport
        ) return;
        if (viewport) {
          initializeReplaySessionViewport(viewport, candlesRef.current.length);
        }
      });
      replayViewportInitRafRef.current = frame;
    } else if (autoFit.fitContent) {
      lastAutoFitLengthRef.current = candles.length;
      fittedRef.current = autoFit.markComplete;
      const viewport = viewportControllerRef.current;
      if (dataWindowReset && viewport) {
        // The indicator effects run after this candle effect. A disjoint candle
        // replacement can therefore coexist for one commit with indicator
        // series from the old timeline; fitting synchronously would include
        // those stale points and keep the new candles offscreen after cleanup.
        // Defer to the end of the commit (before the paint) so all series have
        // reconciled, while retaining the usual revision/data guards against
        // overriding newer user input.
        if (autoFitTaskRef.current !== null) {
          cancelAfterCommit(autoFitTaskRef.current);
        }
        const scheduledSnapshot = viewport.snapshot();
        const expectedFirstTime = candles[0]?.time;
        const expectedLastTime = candles.at(-1)?.time;
        const frame = scheduleAfterCommit(() => {
          if (autoFitTaskRef.current !== frame) return;
          autoFitTaskRef.current = null;
          const currentCandles = candlesRef.current;
          const currentViewport = viewport.snapshot();
          const supersededByProgrammaticWrite =
            currentViewport.programmaticWrites !== scheduledSnapshot.programmaticWrites;
          const supersededByUserInput =
            currentViewport.revision !== scheduledSnapshot.revision &&
            currentViewport.cause === "user";
          if (
            viewportControllerRef.current !== viewport ||
            supersededByProgrammaticWrite ||
            supersededByUserInput ||
            currentCandles[0]?.time !== expectedFirstTime ||
            currentCandles.at(-1)?.time !== expectedLastTime
          ) {
            return;
          }
          viewport.reset(timeScaleDefaults(timeframe), "market-change");
        });
        autoFitTaskRef.current = frame;
      } else {
        viewport?.reset(timeScaleDefaults(timeframe), "market-change");
      }
    } else if (
      replayActive &&
      shouldRealignReplayViewport(chartRef.current?.timeScale().getVisibleLogicalRange(), candles.length)
    ) {
      const dataLength = candles.length;
      const expectedSession = replaySessionId;
      requestAnimationFrame(() => {
        const chart = chartRef.current;
        if (!chart) return;
        // The chart may have left Replay before this frame: its live bars
        // have other indices than `dataLength` counts.
        if (activeReplaySessionRef.current !== expectedSession || candlesRef.current.length !== dataLength) return;
        if (shouldRealignReplayViewport(chart.timeScale().getVisibleLogicalRange(), dataLength)) {
          const viewport = viewportControllerRef.current;
          if (viewport) keepLatestBarInView(chart, viewport, dataLength);
        }
      });
    }
    scheduleVersionBump();
    // `ready`: the chart is created by a passive effect, after this layout
    // effect's first run (no series yet). A paused Replay never changes its
    // candles, so without it the chart was never written by this effect (no
    // rendered bar: the price marker fell back to the live quote).
  }, [
    candles,
    ready,
    replayActive,
    replayPlaying,
    replayCompleted,
    replaySessionId,
    scheduleVersionBump,
    marketSeriesKey,
    symbol,
    theme,
    timeframe,
  ]);

  // New colours for bars that are drawn already.
  useLayoutEffect(() => {
    const written = writtenBarColorsRef.current;
    const cs = candleSeriesRef.current;
    if (!cs || !ready || written === barColors) return;
    writtenBarColorsRef.current = barColors;
    // A running Replay burst has not drawn the whole batch yet.
    const rendered = presentedReplayCandles(
      prevCandlesRef.current,
      renderedCandleCountRef.current,
      renderedLatestCandleRef.current,
    );
    if (rendered.length === 0) return;
    const changed = changedBarColors(written, barColors);
    if (changed?.size === 0) return;
    if (chartRef.current) holdCrosshairDuringWrites(chartRef.current);
    if (!changed) {
      writeCandles(cs, rendered, barColors);
      return;
    }
    const last = rendered.length - 1;
    for (let index = last, left = changed.size; index >= 0 && left > 0; index -= 1) {
      if (!changed.has(rendered[index].time)) continue;
      writeCandle(cs, rendered[index], barColors, index < last);
      left -= 1;
    }
  }, [barColors, ready]);

  // ---- Indicator panes ----
  // Panes top to bottom (PRICE_PANE_ID = the price pane); the order and the
  // collapsed flags are saved on the indicators (TradingView pane buttons).
  // A pane holds one or more indicators (TradingView "Move to"); panes are
  // keyed by `indicatorPaneKey`.
  const paneOrder = useMemo(() => chartPaneOrder(indicators), [indicators]);
  const paneGroups = useMemo(() => chartPaneGroups(indicators), [indicators]);
  const indicatorPaneKeys = useMemo(
    () => paneOrder.filter((key) => key !== PRICE_PANE_ID),
    [paneOrder],
  );
  const priceScaleIds = useMemo(() => indicatorPriceScaleIds(indicators), [indicators]);
  const paneMoveTargetsById = useMemo(
    () => paneMoveTargetsForLayout(paneGroups, paneOrder),
    [paneGroups, paneOrder],
  );
  const paneLayoutSignature = useMemo(() => paneOrder.join("|"), [paneOrder]);
  const pricePaneIndex = Math.max(0, paneOrder.indexOf(PRICE_PANE_ID));
  const paneIndexById = useMemo(
    () => new Map(paneOrder.map((id, index) => [id, index] as const)),
    [paneOrder],
  );
  const collapsedPaneSignature = useMemo(
    () => indicatorPaneKeys.filter((key) => paneGroups.get(key)?.[0]?.paneCollapsed).join("|"),
    [indicatorPaneKeys, paneGroups],
  );
  const collapsedPaneIds = useMemo(
    () => new Set(collapsedPaneSignature ? collapsedPaneSignature.split("|") : []),
    [collapsedPaneSignature],
  );
  const maximizedPaneId =
    maximizedPaneState != null && paneOrder.length > 1 && paneOrder.includes(maximizedPaneState)
      ? maximizedPaneState
      : null;
  const pricePaneHidden = maximizedPaneId != null && maximizedPaneId !== PRICE_PANE_ID;
  const drawnCollapsedPaneIds = useMemo(
    () => drawnCollapsedPanes(collapsedPaneIds, maximizedPaneId),
    [collapsedPaneIds, maximizedPaneId],
  );
  // Drawing layer reads the latest pane layout at pointer and paint time.
  const drawingPaneLayoutRef = useRef({ paneOrder, paneGroups, collapsed: drawnCollapsedPaneIds });
  useLayoutEffect(() => {
    drawingPaneLayoutRef.current = { paneOrder, paneGroups, collapsed: drawnCollapsedPaneIds };
  }, [drawnCollapsedPaneIds, paneGroups, paneOrder]);
  const overlayLegendIndicators = paneGroups.get(PRICE_PANE_ID) ?? EMPTY_INDICATORS;
  // The same scopes object while the scope keys are unchanged, so the
  // retain effect below does not release and re-retain them on every render.
  // A live scope key carries the series' history version (module state,
  // bumped with a runtime notification): `pineRuntimeVersion` keys the memo.
  const [runtimeScopesCell] = useState(() =>
    createPreviousValueCell<IndicatorRuntimeScopeSnapshot | undefined>(undefined));
  const activeIndicatorRuntimeScopes = useMemo(
    () => runtimeScopesCell.update((previous) => indicatorRuntimeScopes(
      previous,
      [...overlayIndicators, ...visiblePaneIndicators],
      indicatorRuntimeContext,
      pineRuntimeVersion,
    ))!.scopes,
    [indicatorRuntimeContext, overlayIndicators, pineRuntimeVersion, runtimeScopesCell, visiblePaneIndicators],
  );
  const activeIndicatorRuntimeScopesRef = useRef(activeIndicatorRuntimeScopes);
  useLayoutEffect(() => {
    activeIndicatorRuntimeScopesRef.current = activeIndicatorRuntimeScopes;
  }, [activeIndicatorRuntimeScopes]);
  useEffect(
    () => retainIndicatorRuntimeScopes(activeIndicatorRuntimeScopes),
    [activeIndicatorRuntimeScopes],
  );
  useEffect(() => {
    // Results of several indicators land one by one; render them once per
    // frame (before that frame paints) instead of once per response.
    let frame: number | null = null;
    const onRuntimeUpdate = (scope?: string) => {
      if (frame != null) return;
      const scopes = activeIndicatorRuntimeScopesRef.current;
      if (scope != null && !scopes?.has(scope)) return;
      // A single scope has no sibling responses to coalesce. Let React
      // commit in time for the chart's own animation frame.
      if (scope != null && scopes?.size === 1) {
        setPineRuntimeVersion((value) => value + 1);
        return;
      }
      frame = requestAnimationFrame(() => {
        frame = null;
        setPineRuntimeVersion((value) => value + 1);
      });
    };
    const unsubscribe = subscribeIndicatorRuntimeCache(onRuntimeUpdate);
    return () => {
      unsubscribe();
      if (frame != null) cancelAnimationFrame(frame);
    };
  }, []);
  const previousRuntimeMarket = useRef(marketSeriesKey);
  useEffect(() => {
    const switching = previousRuntimeMarket.current !== marketSeriesKey;
    previousRuntimeMarket.current = marketSeriesKey;
    const configs = [...overlayIndicators, ...visiblePaneIndicators];
    const ensure = () => {
      for (const cfg of configs) ensureIndicatorRuntimeResult(cfg, candles, indicatorRuntimeContext);
    };
    // A warm pick has already painted all its plots. Leave the request body
    // and fetch off the click's microtask queue. New ticks, a changed config
    // or a new pick cancel this snapshot and check their own data.
    if (switching && !replayActive && configs.length && candles.length &&
        configs.every(cfg => getCachedIndicatorRuntimeResult(cfg, candles, indicatorRuntimeContext))) {
      const timer = window.setTimeout(ensure, INTERVAL_REVALIDATION_QUIET_MS);
      return () => window.clearTimeout(timer);
    }
    ensure();
  }, [
    marketSeriesKey,
    replayActive,
    overlayIndicators,
    visiblePaneIndicators,
    candles,
    indicatorRuntimeContext,
    pineRuntimeVersion,
  ]);
  // Overlays drawn on the price scale: magnet points and Pine labels follow
  // the candle series (an overlay moved to another pane has its own scale).
  const priceOverlayResults = useMemo(
    () => overlayResults.filter(({ cfg }) => indicatorPaneKey(cfg) === PRICE_PANE_ID),
    [overlayResults],
  );
  // Overlay values change on every tick; the chart context hands out one
  // stable reader so its consumers (drawing layer, toolbars) do not re-render.
  const magnetOverlaysRef = useRef({ overlays: priceOverlayResults, cutoff: indicatorRuntimeContext.replayCutoff });
  useLayoutEffect(() => {
    magnetOverlaysRef.current = { overlays: priceOverlayResults, cutoff: indicatorRuntimeContext.replayCutoff };
  }, [indicatorRuntimeContext.replayCutoff, priceOverlayResults]);
  const indicatorValuesAt = useCallback(
    (time: number) => overlayValuesAt(magnetOverlaysRef.current.overlays, time, magnetOverlaysRef.current.cutoff),
    [],
  );
  // Only the status text subscribes to the results and crosshair time.
  const legendResultsById = useMemo(
    () => new Map(chartIndicatorResults.map(({ cfg, result }) => [cfg.id, result] as const)),
    [chartIndicatorResults],
  );

  // Projection and the status line read only bar times. Compare them once
  // for the whole chart, even when hundreds of outputs share this window.
  const [timeWindowCell] = useState(() => createPreviousValueCell(candles));
  const hasIndicators = indicators.length > 0;
  const timeWindow = useMemo(
    () => timeWindowCell.update((previous) =>
      !hasIndicators || !candleTimesUnchanged(previous, candles) ? candles : previous),
    [candles, hasIndicators, timeWindowCell],
  );

  useLayoutEffect(() => {
    const chart = chartRef.current;
    if (!chart || !ready) return;
    const store = indSeriesRef.current;
    if (paneLayoutSignatureRef.current !== paneLayoutSignature) {
      // A reorder keeps each pane's (possibly user-resized) share.
      const previousOrder = paneLayoutSignatureRef.current
        ? paneLayoutSignatureRef.current.split("|")
        : [];
      if (paneModeRef.current === "") {
        chart.panes().forEach((pane, index) => {
          const id = previousOrder[index];
          const factor = pane.getStretchFactor();
          if (id && Number.isFinite(factor) && factor > 0) paneShareRef.current.set(id, factor);
        });
      }
      const stretchFactors = paneStretchFactors(
        previousOrder,
        paneShareRef.current,
        paneOrder,
        desktop,
      );
      paneShareRef.current = new Map(paneOrder.map((id, index) => [id, stretchFactors[index]]));
      // Appending a pane leaves every existing pane index, series and
      // primitive valid. Rebuilding them here replayed all plots each time
      // another separate-pane indicator was added, immediately before the
      // canvas resize.
      const appendOnly = previousOrder.length > 0 &&
        previousOrder.length < paneOrder.length &&
        previousOrder.length === chart.panes().length &&
        previousOrder.every((id, index) => paneOrder[index] === id);
      if (appendOnly) {
        for (let i = previousOrder.length; i < paneOrder.length; i++) chart.addPane(true);
      } else {
        for (const series of store.values()) {
          series.forEach((item) => chart.removeSeries(item));
        }
        for (const spares of indSpareRef.current.values()) {
          spares.forEach((entry) => chart.removeSeries(entry.item));
        }
        store.clear();
        indSpareRef.current.clear();
        indPlacementRef.current.clear();
        indStructureRef.current.clear();
        indStyleRef.current.clear();
        indDataRef.current.clear();
        indProjectionSourceRef.current.clear();
        indVolumeCeilingRef.current.clear();
        // The price pane (candles, overlays, drawings' series) moves as a whole:
        // bring it back to the top, rebuild the indicator panes, then put it at
        // its place in the order (TradingView "Move pane up / down").
        // swapPanes, not IPaneApi.moveTo: moveTo checks the pane widgets, which
        // Lightweight Charts creates only on its next render after addPane().
        const currentPriceIndex = candleSeriesRef.current?.getPane().paneIndex() ?? 0;
        for (let index = currentPriceIndex; index > 0; index -= 1) chart.swapPanes(index, index - 1);
        while (chart.panes().length > 1) {
          chart.removePane(chart.panes().length - 1);
        }
        indicatorPaneKeys.forEach(() => chart.addPane(true));
        for (let index = 0; index < pricePaneIndex; index += 1) chart.swapPanes(index, index + 1);
      }
      chart.panes().forEach((pane, index) => {
        if (index !== pricePaneIndex) pane.setPreserveEmptyPane(true);
        pane.setStretchFactor(stretchFactors[index] ?? INDICATOR_PANE_STRETCH);
      });
      paneModeRef.current = "";
      paneRebuiltRef.current = true;
      paneLayoutSignatureRef.current = paneLayoutSignature;
      viewportVersion.bump();
    }
    // TradingView opens one left axis column for every pane as soon as one
    // indicator is on a left axis; Lightweight Charts' left scale works the
    // same way (chart-wide), empty in the panes that do not use it.
    const leftScaleVisible = [...priceScaleIds.values()].includes("left");
    // This effect runs on every tick. An applyOptions call is a full
    // invalidation even when nothing changes, and Lightweight Charts paints a
    // full invalidation twice (the paint resizes the panes and invalidates
    // again): write only what differs.
    const leftScaleOptions = {
      leftPriceScale: { ...panePriceScaleOptions(theme), visible: leftScaleVisible },
    };
    if (!optionsContain(chart.options(), leftScaleOptions)) chart.applyOptions(leftScaleOptions);
    const indicatorMargins = { scaleMargins: { top: 0.1, bottom: 0.1 } };
    const indicatorRightScale = panePriceScaleOptions(theme);
    chart.panes().forEach((pane, index) => {
      const left = chart.priceScale("left", index);
      if (!optionsContain(left.options(), indicatorMargins)) left.applyOptions(indicatorMargins);
      if (index === pricePaneIndex) return;
      pane.setPreserveEmptyPane(true);
      const right = chart.priceScale("right", index);
      if (!optionsContain(right.options(), indicatorRightScale)) right.applyOptions(indicatorRightScale);
    });

    // A spare series keeps no primitive drawing either.
    const clearIndicatorSeriesPrimitives = (item: IndicatorSeriesApi) => {
      referencePrimitivesRef.current.get(item)?.update(null, null);
      drawingPrimitivesRef.current.get(item)?.update(null);
      bandFillPrimitivesRef.current.get(item)?.update([], "rgba(0, 0, 0, 0)", undefined);
      backgroundPrimitivesRef.current.get(item)?.update([], "");
      plotLinePrimitivesRef.current.get(item)?.update([], null);
    };

    // A collapsed pane shows its legend row only (TradingView): no series.
    const seriesResults = chartIndicatorResults.filter(
      ({ cfg }) => !drawnCollapsedPaneIds.has(indicatorPaneKey(cfg)),
    );
    const activeIds = new Set(seriesResults.map((item) => item.cfg.id));

    // Remove series for indicators no longer present.
    for (const [id, series] of store) {
      if (!activeIds.has(id)) {
        series.forEach((s) => chart.removeSeries(s));
        indSpareRef.current.get(id)?.forEach((entry) => chart.removeSeries(entry.item));
        indSpareRef.current.delete(id);
        indPlacementRef.current.delete(id);
        store.delete(id);
        indStructureRef.current.delete(id);
        for (let index = 0; index < series.length; index++) {
          const key = `${id}:${index}`;
          indStyleRef.current.delete(key);
          indDataRef.current.delete(key);
          indProjectionSourceRef.current.delete(key);
          indVolumeCeilingRef.current.delete(key);
        }
      }
    }

    const cutoff = replayIndicatorCutoff(indicatorRuntimeContext.replayCutoff, replayPresentedThrough);
    const writeIndicator = ({ cfg, result }: IndicatorResultEntry) => {
      const rendered = renderedIndicatorSeries(result.series);
      const outputs: readonly ChartOutput[] = cutoff == null && indicatorPaneKey(cfg) === PRICE_PANE_ID
        ? batchPriceDrawings(rendered, timeWindow)
        : rendered;
      let series = store.get(cfg.id);
      const paneIndex = paneIndexById.get(indicatorPaneKey(cfg)) ?? pricePaneIndex;
      // Overlays on the price pane share the price scale; every other
      // indicator has its own (`indicatorPriceScaleIds`).
      const scaleId = priceScaleIds.get(cfg.id);
      const ownScale = scaleId !== undefined;
      const scaleOptions = scaleId ? { priceScaleId: scaleId } : {};
      const structureSignature = `${paneIndex}:${scaleId ?? ""}:${indicatorStructureSignature(outputs)}`;
      const structureChanged = indStructureRef.current.get(cfg.id) !== structureSignature;
      // Outputs whose series was added in this pass: its options were written
      // at creation. A reused series that moved here lost its cached style and
      // data below, so both are written again.
      let freshIndices: ReadonlySet<number> = EMPTY_INDEX_SET;
      if (!series || structureChanged) {
        holdCrosshairDuringWrites(chart);
        const placement = `${paneIndex}:${scaleId ?? ""}`;
        const kinds = outputs.map(indicatorSeriesKind);
        const kindOf = (item: IndicatorSeriesApi) => indSeriesKindRef.current.get(item) ?? "";
        let current = (series ?? []).map((item) => ({ kind: kindOf(item), item }));
        let spares = indSpareRef.current.get(cfg.id) ?? [];
        if (indPlacementRef.current.get(cfg.id) !== placement) {
          // Another pane or scale: nothing can be reused.
          current.forEach((entry) => chart.removeSeries(entry.item));
          spares.forEach((entry) => chart.removeSeries(entry.item));
          current = [];
          spares = [];
        }
        // Renamed outputs of the same kinds keep their series (Pine boxes
        // renamed on every interval switch re-created ~200 series per switch).
        const assignment = assignIndicatorSeries(current, spares, kinds);
        assignment.samePosition.forEach((same, index) => {
          if (same) return;
          const cacheKey = `${cfg.id}:${index}`;
          indStyleRef.current.delete(cacheKey);
          indDataRef.current.delete(cacheKey);
          indVolumeCeilingRef.current.delete(cacheKey);
        });
        for (let index = outputs.length; index < (series?.length ?? 0); index += 1) {
          const cacheKey = `${cfg.id}:${index}`;
          indStyleRef.current.delete(cacheKey);
          indDataRef.current.delete(cacheKey);
          indProjectionSourceRef.current.delete(cacheKey);
          indVolumeCeilingRef.current.delete(cacheKey);
        }
        // A spare keeps no points or primitives, so it paints nothing.
        for (const entry of assignment.surplus) {
          if (entry.item.data().length > 0) entry.item.setData([]);
          clearIndicatorSeriesPrimitives(entry.item);
        }
        indSpareRef.current.set(cfg.id, assignment.surplus);
        indPlacementRef.current.set(cfg.id, placement);
        const added = new Set<number>();
        assignment.items.forEach((item, index) => {
          if (!item) added.add(index);
        });
        freshIndices = added;
        if (added.size > 0) incrementChartPerformanceCounter("series.indicator.created", added.size);
        if (assignment.items.length - added.size > 0) {
          incrementChartPerformanceCounter("series.indicator.reused", assignment.items.length - added.size);
        }
        series = outputs.map((s, seriesIndex) => {
          const reused = assignment.items[seriesIndex];
          if (reused) return reused;
          const cacheKey = `${cfg.id}:${seriesIndex}`;
          const presentationOptions = {
            ...indicatorSeriesPriceFormatOptions(s, precision),
            ...indicatorSeriesAutoscaleOptions(s, () => indVolumeCeilingRef.current.get(cacheKey)),
          };
          if (isPaintedByPrimitive(s)) {
            return chart.addSeries(
              LineSeries,
              {
                color: s.color,
                lineVisible: false,
                priceLineVisible: false,
                lastValueVisible: false,
                crosshairMarkerVisible: false,
                ...scaleOptions,
                ...presentationOptions,
              },
              paneIndex,
            );
          }
          if (s.type === "baselineFill") {
            return chart.addSeries(
              BaselineSeries,
              {
                baseValue: { type: "price", price: s.baseValue ?? 0 },
                topFillColor1: s.color,
                topFillColor2: s.color,
                topLineColor: "rgba(0, 0, 0, 0)",
                bottomFillColor1: s.fillBelowBase ? s.color : "rgba(0, 0, 0, 0)",
                bottomFillColor2: s.fillBelowBase ? s.color : "rgba(0, 0, 0, 0)",
                bottomLineColor: "rgba(0, 0, 0, 0)",
                lineVisible: s.lineVisible ?? false,
                priceLineVisible: false,
                lastValueVisible: s.lastValueVisible ?? ownScale,
                ...scaleOptions,
                ...presentationOptions,
              },
              paneIndex,
            );
          }

          if (s.type === "candles" || s.type === "bars") {
            const options = {
              ...plottedBarOptions(s),
              priceLineVisible: false,
              lastValueVisible: s.lastValueVisible ?? ownScale,
              ...scaleOptions,
              ...presentationOptions,
            };
            return s.type === "candles"
              ? chart.addSeries(CandlestickSeries, options, paneIndex)
              : chart.addSeries(BarSeries, options, paneIndex);
          }

          return s.type === "histogram"
            ? chart.addSeries(
                HistogramSeries,
                {
                  color: s.color,
                  priceLineVisible: false,
                  lastValueVisible: s.lastValueVisible ?? ownScale,
                  ...scaleOptions,
                  ...presentationOptions,
                },
                paneIndex,
              )
            : chart.addSeries(
                LineSeries,
                {
                  color: s.color,
                  lineWidth: (s.lineWidth ?? 2) as LineWidth,
                  lineStyle: s.lineStyle ?? 0,
                  // Pine plot lines are painted by PinePlotLinePrimitive, hline
                  // guides by ReferenceExtensionPrimitive, line.new by PineDrawingPrimitive.
                  lineVisible: !usesPinePlotLineRenderer(s) && !paintsWholeGuideLine(s) && !usesPineDrawingRenderer(s),
                  priceLineVisible: false,
                  lastValueVisible: s.lastValueVisible ?? ownScale,
                  crosshairMarkerVisible: ownScale && s.paneVisible !== false,
                  ...scaleOptions,
                  ...presentationOptions,
                },
                paneIndex,
              );
        });
        series.forEach((item, index) => {
          if (!assignment.items[index]) indSeriesKindRef.current.set(item, kinds[index]);
        });
        // Pine paint order follows the outputs: a reused series that moved, or
        // one added after it, takes the slot of its output among them.
        const orders = series.map((item) => item.seriesOrder());
        if (orders.some((order, index) => index > 0 && order < orders[index - 1])) {
          for (const move of seriesOrderMoves(series[0].getPane().getSeries(), series)) {
            move.item.setSeriesOrder(move.order);
          }
        }
        if (scaleId && scaleId !== "right" && scaleId !== "left") {
          // A scale without an axis, over the whole pane like TradingView's
          // extra scale of a pane with several indicators. Through the series:
          // chart.priceScale(id) throws while no series uses that id yet.
          const scale = series[0]?.priceScale();
          if (scale && !optionsContain(scale.options(), indicatorMargins)) scale.applyOptions(indicatorMargins);
        }
        store.set(cfg.id, series);
        indStructureRef.current.set(cfg.id, structureSignature);
      }
      let scaleInitialized = false;
      outputs.forEach((s, idx) => {
        const cacheKey = `${cfg.id}:${idx}`;
        // Symbol precision is the scale format of outputs without their own.
        const inheritsPrecision = s.precision == null && s.valueFormat !== "volume" && s.valueFormat !== "percent";
        const styleSignature = `${indicatorStyleSignature(s)}|${inheritsPrecision ? precision : ""}`;
        const freshSeries = freshIndices.has(idx);
        if (!freshSeries && indStyleRef.current.get(cacheKey) !== styleSignature) {
          holdCrosshairDuringWrites(chart);
          incrementChartPerformanceCounter("series.indicator.applyOptions.calls");
          const presentationOptions = {
            ...indicatorSeriesPriceFormatOptions(s, precision),
            ...indicatorSeriesAutoscaleOptions(s, () => indVolumeCeilingRef.current.get(cacheKey)),
          };
          if (isPaintedByPrimitive(s)) {
            series![idx].applyOptions({ color: s.color, lastValueVisible: false, ...presentationOptions });
          } else if (s.type === "candles" || s.type === "bars") {
            series![idx].applyOptions({
              ...plottedBarOptions(s),
              lastValueVisible: s.lastValueVisible ?? ownScale,
              ...presentationOptions,
            });
          } else if (s.type === "baselineFill") {
            series![idx].applyOptions({
              baseValue: { type: "price", price: s.baseValue ?? 0 },
              topFillColor1: s.color,
              topFillColor2: s.color,
              bottomFillColor1: s.fillBelowBase ? s.color : "rgba(0, 0, 0, 0)",
              bottomFillColor2: s.fillBelowBase ? s.color : "rgba(0, 0, 0, 0)",
              lineVisible: s.lineVisible ?? false,
              lastValueVisible: s.lastValueVisible ?? ownScale,
              ...presentationOptions,
            });
          } else {
            series![idx].applyOptions({
              color: s.color,
              ...(s.type === "histogram"
                ? {
                    lastValueVisible: s.lastValueVisible ?? ownScale,
                    ...presentationOptions,
                  }
                : {
                    lineWidth: (s.lineWidth ?? 2) as LineWidth,
                    lineStyle: s.lineStyle ?? 0,
                    lineVisible: !usesPinePlotLineRenderer(s) && !paintsWholeGuideLine(s) && !usesPineDrawingRenderer(s),
                    lastValueVisible: s.lastValueVisible ?? ownScale,
                    crosshairMarkerVisible: ownScale && s.paneVisible !== false,
                    ...presentationOptions,
                  }),
            });
          }
        } else if (!freshSeries) {
          incrementChartPerformanceCounter("series.indicator.applyOptions.skipped");
        }
        indStyleRef.current.set(cacheKey, styleSignature);
        // Projected points depend on the runtime series and the bar times only.
        // A forming-bar tick keeps both, so reuse the previous projection: the
        // write plan then sees the same array and skips the series write.
        const previous = indDataRef.current.get(cacheKey) ?? [];
        const projectionSource = indProjectionSourceRef.current.get(cacheKey);
        const reuseProjection =
          projectionSource != null &&
          indDataRef.current.has(cacheKey) &&
          projectionSource.data === s.data &&
          projectionSource.type === s.type &&
          projectionSource.extendToVisibleRange === s.extendToVisibleRange &&
          projectionSource.runStarts === s.runStarts &&
          projectionSource.cutoff === cutoff &&
          projectionSource.candles === timeWindow;
        const projected = reuseProjection ? previous : measureChartPerformance(
          "indicator.projection",
          () => projectIndicatorPoints(
            indicatorSeriesDataThroughCutoff(
              indicatorSeriesDataForCandles(s, timeWindow),
              cutoff,
              continuesPastItsBars(s),
            ),
            s.runStarts,
          ),
          { candles: timeWindow.length, indicator: cfg.type },
        );
        indProjectionSourceRef.current.set(cacheKey, {
          data: s.data, type: s.type, cutoff, candles: timeWindow,
          extendToVisibleRange: s.extendToVisibleRange, runStarts: s.runStarts,
        });
        const write = resolveIndicatorSeriesWrite(previous, projected);
        const initializePaneAutoScale = ownScale &&
          shouldInitializeIndicatorPaneAutoScale(previous, projected);
        if (!reuseProjection) {
          const ceiling = s.type === "histogram" && s.valueFormat === "volume"
            ? volumeScaleCeiling(projected)
            : undefined;
          if (ceiling == null) indVolumeCeilingRef.current.delete(cacheKey);
          else indVolumeCeilingRef.current.set(cacheKey, ceiling);
        }
        // Autoscale providers read the same projected snapshot synchronously
        // when Lightweight Charts processes the following series write.
        indDataRef.current.set(cacheKey, projected);
        if (write.plan === "replace") {
          // Many replaced series in one commit: one crosshair update, not one per write.
          holdCrosshairDuringWrites(chart);
          measureChartSeriesWrite("indicator", "setData", projected.length, () => {
            const base = closedBars(projected);
            if (base === projected && base.length < 512) return series![idx].setData(projected);
            // Native validation and row creation walk the array several times.
            // Materialize the tail once on bulk writes only, never on ticks.
            const rows = base.slice();
            if (rows.length) rows[rows.length - 1] = projected[rows.length - 1];
            if (rows.length >= 512) {
              Object.defineProperty(rows, Symbol.for("marketlens.immutablePlot"), { value: base });
            }
            series![idx].setData(rows);
          });
        } else if (write.plan === "append" || write.plan === "update-latest") {
          const target = series![idx];
          measureChartSeriesWrite("indicator", "update", projected.length - write.from, () => {
            for (let index = write.from; index < projected.length; index += 1) {
              target.update({ ...projected[index] });
            }
          });
        } else {
          incrementChartPerformanceCounter("series.indicator.skipped");
        }
        // Guides across the pane (hline/fill) and drawings past the last bar
        // (futureExtension); a series that lost its extension clears it.
        const existingPrimitive = referencePrimitivesRef.current.get(series![idx]);
        if (s.extendToVisibleRange || s.futureExtension || existingPrimitive) {
          const target = series![idx];
          let primitive = existingPrimitive;
          if (!primitive) {
            primitive = new ReferenceExtensionPrimitive();
            target.attachPrimitive(primitive);
            referencePrimitivesRef.current.set(target, primitive);
          }
          const reference = referenceExtensionFor(s, projected);
          primitive.update(reference?.[0] ?? null, reference?.[1] ?? null);
        }
        // Pine drawings: line.new lines and box borders with TradingView's
        // drawing dashes (one primitive per series).
        const drawingShape = s.drawingBatch ? null : pineDrawingShapeFor(s, projected);
        const existingDrawing = drawingPrimitivesRef.current.get(series![idx]);
        if (drawingShape || s.drawingBatch?.length || existingDrawing) {
          const target = series![idx];
          let primitive = existingDrawing;
          if (!primitive) {
            primitive = new PineDrawingPrimitive();
            target.attachPrimitive(primitive);
            drawingPrimitivesRef.current.set(target, primitive);
          }
          if (s.drawingBatch) primitive.updateBatch(s.drawingBatch);
          else primitive.update(drawingShape);
        }
        // Pine fill(plot1, plot2): the area between both plots (one primitive per run).
        const existingBandFill = bandFillPrimitivesRef.current.get(series![idx]);
        if (usesPineBandFillRenderer(s) || existingBandFill) {
          const target = series![idx];
          let primitive = existingBandFill;
          if (!primitive) {
            primitive = new PineBandFillPrimitive();
            target.attachPrimitive(primitive);
            bandFillPrimitivesRef.current.set(target, primitive);
          }
          primitive.update(usesPineBandFillRenderer(s) ? projected : [], s.color, s.bandEndColor);
        }
        // Pine bgcolor(): full-height strips behind the pane's series.
        const existingBackground = backgroundPrimitivesRef.current.get(series![idx]);
        if (s.type === "background" || existingBackground) {
          const target = series![idx];
          let primitive = existingBackground;
          if (!primitive) {
            primitive = new PineBackgroundPrimitive();
            target.attachPrimitive(primitive);
            backgroundPrimitivesRef.current.set(target, primitive);
          }
          primitive.update(s.type === "background" ? projected : [], s.color);
        }
        // Pine plot lines: TradingView's caps, isolated-value dashes, dash
        // patterns and segment colours (one primitive per series).
        const existingPlotLine = plotLinePrimitivesRef.current.get(series![idx]);
        const plotLineStyle = pinePlotLineStyleFor(s);
        if (plotLineStyle || existingPlotLine) {
          const target = series![idx];
          let primitive = existingPlotLine;
          if (!primitive) {
            primitive = new PinePlotLinePrimitive();
            target.attachPrimitive(primitive);
            plotLinePrimitivesRef.current.set(target, primitive);
          }
          primitive.update(projected, plotLineStyle);
        }
        if (initializePaneAutoScale && !scaleInitialized) {
          restoreAutoScale(series![idx].priceScale());
          scaleInitialized = true;
        }
      });
    };
    // The pinned chart build can reconcile all affected panes in one pass.
    // Other library versions retain their standard per-write behavior.
    const native = chart as IChartApi & { batchIndicatorWrites?: (write: () => void) => void };
    if (native.batchIndicatorWrites && seriesResults.length > 1) {
      native.batchIndicatorWrites(() => seriesResults.forEach(writeIndicator));
    } else {
      seriesResults.forEach(writeIndicator);
    }
  }, [
    timeWindow,
    chartIndicatorResults,
    indicatorRuntimeContext.replayCutoff,
    drawnCollapsedPaneIds,
    indicatorPaneKeys,
    paneLayoutSignature,
    paneIndexById,
    paneOrder,
    priceScaleIds,
    pricePaneIndex,
    precision,
    desktop,
    ready,
    replayPresentedThrough,
    theme,
    viewportVersion,
  ]);

  // The background of a US stock's bars outside the regular session, under the
  // session breaks. Every pane has both.
  const extendedHours = useMemo(
    () => extendedHoursSpans(intraday ? candles : [], dailySessionFor(marketSymbol)),
    [candles, intraday, marketSymbol],
  );
  useLayoutEffect(() => {
    const chart = chartRef.current;
    if (chart && ready) syncExtendedHoursPrimitives(chart, extendedHours);
  }, [extendedHours, paneLayoutSignature, ready]);

  useLayoutEffect(() => {
    if (chartRef.current && ready) watchPriceScales(chartRef.current);
  }, [paneLayoutSignature, ready]);

  // Chart settings → Session breaks: one dashed line per trading day in every
  // pane. After the pane rebuild above, so new indicator panes get theirs.
  const sessionBreakSession = useMemo(
    () => sessionBreakSessionFor(marketSymbol),
    [marketSymbol],
  );
  const sessionBreaks = useMemo(
    () => sessionBreaksVisible && sessionBreaksApply(TF_SECONDS[timeframe])
      ? sessionBreakTimes(candles, sessionBreakSession)
      : NO_SESSION_BREAKS,
    [candles, sessionBreakSession, sessionBreaksVisible, timeframe],
  );
  useLayoutEffect(() => {
    const chart = chartRef.current;
    if (!chart || !ready) return;
    syncSessionBreakPrimitives(chart, sessionBreaks, sessionBreaksStyle);
  }, [paneLayoutSignature, ready, sessionBreaks, sessionBreaksStyle]);

  // Collapsed / maximized panes (TradingView pane buttons) after the rebuild above.
  useLayoutEffect(() => {
    const chart = chartRef.current;
    if (!chart || !ready) return;
    const reason = paneRebuiltRef.current ? "rebuild" : "state";
    paneRebuiltRef.current = false;
    syncPaneHeights(chart, paneOrder, paneShareRef.current, paneModeRef, collapsedPaneIds, maximizedPaneId, reason);
    // TradingView shows only the maximized pane: hide the other panes' 2 px
    // rows and the separators, and grow the chart by what they took.
    const maximizedIndex = maximizedPaneId == null ? null : paneOrder.indexOf(maximizedPaneId);
    maximizedPaneIndexRef.current = maximizedIndex;
    const extraHeight = maximizedPaneExtraHeight(paneOrder.length, maximizedIndex);
    if (paneExtraHeightRef.current !== extraHeight) {
      paneExtraHeightRef.current = extraHeight;
      const bounds = containerRef.current?.getBoundingClientRect();
      if (bounds && bounds.width > 0 && bounds.height > 0) {
        chart.resize(Math.floor(bounds.width), Math.floor(bounds.height) + extraHeight, true);
      }
    }
    showMaximizedPaneRows(chart, maximizedIndex);
  }, [collapsedPaneIds, maximizedPaneId, paneLayoutSignature, paneOrder, ready]);

  // The series legend (ChartHud, outside PriceChart) follows the price pane.
  useLayoutEffect(() => {
    const host = rootRef.current?.closest<HTMLElement>("[data-chart-pane-host]");
    if (!host) return;
    host.style.setProperty(CHART_PRICE_PANE_TOP_VAR, `${paneLegendLayout.priceTop}px`);
    host.style.setProperty(CHART_PRICE_PANE_VISIBILITY_VAR, pricePaneHidden ? "hidden" : "visible");
    host.style.setProperty(CHART_PLOT_LEFT_VAR, `${paneLegendLayout.leftInset}px`);
    return () => {
      host.style.removeProperty(CHART_PRICE_PANE_TOP_VAR);
      host.style.removeProperty(CHART_PRICE_PANE_VISIBILITY_VAR);
      host.style.removeProperty(CHART_PLOT_LEFT_VAR);
    };
  }, [paneLegendLayout.leftInset, paneLegendLayout.priceTop, pricePaneHidden]);

  useEffect(() => {
    const chart = chartRef.current;
    const container = containerRef.current;
    if (!chart || !container || !ready) return;

    let disposed = false;
    let measurementFrame: number | null = null;
    let observer: ResizeObserver | null = null;
    const observedPanes = new Set<HTMLElement>();
    // Lightweight Charts creates a pane's row after addPane() returns, so the
    // rows are observed when a measurement first finds them. Observing only
    // the rows present when this effect ran left the legends where they were
    // after the user dragged a pane separator.
    const observePaneRows = () => {
      for (const pane of chart.panes()) {
        const element = pane.getHTMLElement();
        if (!element || observedPanes.has(element)) continue;
        observedPanes.add(element);
        observer?.observe(element);
      }
    };
    const shownPaneIds = paneOrder.filter(
      (id) => maximizedPaneId == null || id === maximizedPaneId,
    );

    const measure = () => {
      measurementFrame = null;
      if (disposed) return;
      // Resizes keep collapsed panes at their legend row and follow separator drags.
      syncPaneHeights(chart, paneOrder, paneShareRef.current, paneModeRef, collapsedPaneIds, maximizedPaneId, "resize");
      showMaximizedPaneRows(chart, maximizedPaneIndexRef.current);
      observePaneRows();
      const chartRect = container.getBoundingClientRect();
      const panes = chart.panes();
      const tops = resolvePaneLegendTops(
        { top: chartRect.top, height: chartRect.height },
        shownPaneIds.flatMap((id) => {
          const paneElement = panes[paneIndexById.get(id) ?? -1]?.getHTMLElement();
          if (!paneElement) return [];
          const rect = paneElement.getBoundingClientRect();
          return [{ id, rect: { top: rect.top, height: rect.height } }];
        }),
      );
      const priceRect = panes[pricePaneIndex]?.getHTMLElement()?.getBoundingClientRect();
      const priceTop = priceRect ? Math.max(0, Math.round(priceRect.top - chartRect.top)) : 0;
      const scaleWidth = chart.priceScale("right").width();
      const rightInset = Number.isFinite(scaleWidth) && scaleWidth > 0 ? scaleWidth : 0;
      const leftInset = chartPlotLeft(chart);
      const paneTops: Record<string, number> = {};
      const paneHeights: Record<string, number> = {};
      paneOrder.forEach((key) => {
        const rect = panes[paneIndexById.get(key) ?? -1]?.getHTMLElement()?.getBoundingClientRect();
        if (!rect) return;
        paneTops[key] = Math.round(rect.top - chartRect.top);
        paneHeights[key] = Math.round(rect.height);
      });
      setPaneLegendLayout((current) =>
        current.signature === paneLayoutSignature &&
        current.rightInset === rightInset &&
        current.leftInset === leftInset &&
        current.priceTop === priceTop &&
        paneLegendTopsEqual(current.tops, tops) &&
        paneLegendTopsEqual(current.paneTops, paneTops) &&
        paneLegendTopsEqual(current.paneHeights, paneHeights)
          ? current
          : { signature: paneLayoutSignature, tops, rightInset, leftInset, priceTop, paneTops, paneHeights },
      );
    };

    const scheduleMeasurement = () => {
      if (disposed || measurementFrame != null) return;
      measurementFrame = requestAnimationFrame(measure);
    };

    observer = typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(scheduleMeasurement);
    observer?.observe(container);
    observePaneRows();
    window.addEventListener("resize", scheduleMeasurement);
    // The plot narrows when an axis widens (longer left-axis values).
    chart.timeScale().subscribeSizeChange(scheduleMeasurement);
    scheduleMeasurement();

    // TradingView shows a pane's buttons while the pointer is over that pane.
    const hoverRoot = rootRef.current ?? container;
    let hoveredId: string | null = null;
    const setHovered = (id: string | null) => {
      if (id === hoveredId) return;
      hoveredId = id;
      hoveredPane.set(id);
      if (id) scheduleMeasurement();
    };
    const handlePointerMove = (event: PointerEvent) => {
      const panes = chart.panes();
      const hit = shownPaneIds.find((id) => {
        const rect = panes[paneIndexById.get(id) ?? -1]?.getHTMLElement()?.getBoundingClientRect();
        return rect != null &&
          event.clientY >= rect.top && event.clientY < rect.bottom &&
          event.clientX >= rect.left && event.clientX < rect.right;
      });
      setHovered(hit ?? null);
    };
    const handlePointerLeave = () => setHovered(null);
    if (interactive) {
      hoverRoot.addEventListener("pointermove", handlePointerMove);
      hoverRoot.addEventListener("pointerdown", handlePointerMove);
      hoverRoot.addEventListener("pointerleave", handlePointerLeave);
    }

    return () => {
      disposed = true;
      if (measurementFrame != null) cancelAnimationFrame(measurementFrame);
      observer?.disconnect();
      window.removeEventListener("resize", scheduleMeasurement);
      chart.timeScale().unsubscribeSizeChange(scheduleMeasurement);
      hoverRoot.removeEventListener("pointermove", handlePointerMove);
      hoverRoot.removeEventListener("pointerdown", handlePointerMove);
      hoverRoot.removeEventListener("pointerleave", handlePointerLeave);
    };
  }, [
    collapsedPaneIds,
    hoveredPane,
    interactive,
    maximizedPaneId,
    paneIndexById,
    paneLayoutSignature,
    paneOrder,
    pricePaneIndex,
    ready,
  ]);

  // Pine labels and tables of every indicator, drawn in the indicator's pane
  // and projected on its own price scale (an overlay moved to its own pane,
  // or a pane indicator, has its own scale; before 2026-12-10 only overlays
  // on the price pane had them).
  useEffect(() => {
    const chart = chartRef.current;
    const candleSeries = candleSeriesRef.current;
    const container = containerRef.current;
    if (!chart || !candleSeries || !container || !ready) {
      indicatorLabelsStore.set(EMPTY_LABELS);
      indicatorDashboardsStore.set(EMPTY_DASHBOARDS);
      return;
    }

    // Tables depend on the result, not the viewport. Only labels need
    // coordinates. Don't force layout after a chart paint for empty panes.
    const drawn = chartIndicatorResults.filter(
      ({ cfg }) => !drawnCollapsedPaneIds.has(indicatorPaneKey(cfg)),
    );
    const dashboards: PaneDashboard[] = drawn.flatMap(({ cfg, result }) =>
      result.dashboard ? [{ pane: indicatorPaneKey(cfg), dashboard: result.dashboard }] : [],
    );
    indicatorDashboardsStore.set(dashboards);
    const labeled = drawn.filter(({ result }) => result.labels?.length);
    if (!labeled.length) {
      indicatorLabelsStore.set(EMPTY_LABELS);
      return;
    }
    const tablePanes = new Set(dashboards.map((item) => item.pane));

    // Re-projected on every viewport frame through the store subscription
    // (PriceChart itself does not re-render per frame), coalesced per frame.
    let frame: number | null = null;
    const project = () => {
      if (frame != null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        const width = container.clientWidth - chartPlotLeft(chart);
        const projectedLabels = labeled.flatMap(({ cfg, result }) => {
          if (!result.labels?.length) return [];
          const pane = indicatorPaneKey(cfg);
          // Same scale as the indicator's lines: the price scale for an
          // overlay on the price pane, else the indicator's own series.
          const series = priceScaleIds.get(cfg.id) === undefined
            ? candleSeries
            : indSeriesRef.current.get(cfg.id)?.[0];
          if (!series) return [];
          const rightReserve = tablePanes.has(pane) ? 238 : 96;
          return result.labels
            .filter((label) =>
              label.time == null ||
              indicatorRuntimeContext.replayCutoff == null ||
              label.time <= indicatorRuntimeContext.replayCutoff,
            )
            .flatMap((label) => {
            const y = series.priceToCoordinate(label.price);
            if (y == null) return [];
            const x = label.time == null ? width - 220 : chart.timeScale().timeToCoordinate(label.time as UTCTimestamp);
            if (x == null) return [];
            const leftClip = -80;
            const rightClip = width + 80;
            if (x < leftClip || x > rightClip) return [];
            return [
              {
                pane,
                key: label.key,
                text: label.text,
                color: label.color,
                backgroundColor: label.backgroundColor,
                style: label.style,
                tooltip: label.tooltip,
                x: Math.min(width - rightReserve, Math.max(4, x + 8)),
                y,
              },
            ];
          });
        });
        indicatorLabelsStore.set(projectedLabels);
      });
    };
    project();
    const unsubscribe = viewportVersion.subscribe(project);
    return () => {
      unsubscribe();
      if (frame != null) cancelAnimationFrame(frame);
    };
  }, [
    chartIndicatorResults,
    drawnCollapsedPaneIds,
    indicatorDashboardsStore,
    indicatorLabelsStore,
    indicatorRuntimeContext.replayCutoff,
    paneLayoutSignature,
    priceScaleIds,
    ready,
    viewportVersion,
  ]);

  // Stable handlers: the legends are memoized and must not re-render per tick.
  const toggleIndicatorVisibility = useCallback((indicator: IndicatorConfig) => {
    // Its drawings stay on the pane's last scale while hidden (TradingView).
    if (indicator.visible !== false) keepDrawingPaneScale(indicator.id, indSeriesRef.current.get(indicator.id));
    updateIndicator({
      id: indicator.id,
      patch: { visible: indicator.visible === false },
    });
  }, [updateIndicator]);

  const openIndicatorSettings = useCallback((indicator: IndicatorConfig) => {
    setEditingIndicator(indicator.id);
  }, [setEditingIndicator]);

  // Removing an indicator removes the drawings made in its pane (TradingView);
  // undo brings both back.
  const removeIndicatorById = useCallback(
    (id: string) => runUndoablePaneAction("Remove indicator", () => {
      removeIndicator(id);
      forgetDrawingPaneScale(id);
    }, [id]),
    [removeIndicator],
  );
  // TradingView pane buttons; move / collapse / delete are undoable (Ctrl+Z).
  const movePane = useCallback(
    (id: string, direction: "up" | "down") =>
      runUndoablePaneAction("Move pane", () => moveIndicatorPane({ id, direction })),
    [moveIndicatorPane],
  );
  const removePane = useCallback(
    (paneId: string) => {
      if (paneId === PRICE_PANE_ID) return;
      const members = paneGroups.get(paneId) ?? [];
      setMaximizedPaneState((current) => (current === paneId ? null : current));
      runUndoablePaneAction(
        "Delete pane",
        () => members.forEach((member) => removeIndicator(member.id)),
        members.map((member) => member.id),
      );
    },
    [paneGroups, removeIndicator],
  );
  const moveIndicatorTo = useCallback(
    (id: string, target: PaneMoveTarget) =>
      runUndoablePaneAction("Move to", () => moveIndicatorToPane({ id, target })),
    [moveIndicatorToPane],
  );
  const collapsePane = useCallback(
    (id: string, collapsed: boolean) =>
      runUndoablePaneAction(collapsed ? "Collapse pane" : "Restore pane", () =>
        setIndicatorPaneCollapsed({ id, collapsed })),
    [setIndicatorPaneCollapsed],
  );
  const maximizePane = useCallback((id: string | null) => setMaximizedPaneState(id), []);

  const openIndicatorSource = useCallback((indicator: IndicatorConfig) => {
    if (!indicator.sourceCode) return;
    if (indicator.scriptId) {
      loadPineScript(indicator.scriptId);
    } else {
      setPineEditorScriptId(null);
      setPineEditorTitle(indicator.name ?? "Custom script");
      setPineEditorSource(indicator.sourceCode);
    }
    setBottomTab("pine");
  }, [loadPineScript, setBottomTab, setPineEditorScriptId, setPineEditorSource, setPineEditorTitle]);

  // ---- Current price marker (symbol + price + countdown) ----
  // A quote may arrive without a candle. Re-project it against the resumed
  // chart in the same viewport pass as the overlays.
  useEffect(() => {
    const resume = () => {
      if (!document.hidden) scheduleVersionBump();
    };
    document.addEventListener("visibilitychange", resume);
    return () => document.removeEventListener("visibilitychange", resume);
  }, [scheduleVersionBump]);

  // Follows the price scale on every viewport frame via the store subscription.
  // The marker reads it from `priceMarkerStore` and keeps its own countdown,
  // so neither re-renders PriceChart.
  useLayoutEffect(() => {
    const setPriceMarker = priceMarkerStore.set;
    const lastPrice = marketLastPriceAtom(symbol);
    // Bars of a day and longer end at a stock's regular close, like TradingView's.
    const offHours = replayActive || intraday ? null : offHoursPricesAtom(symbol);
    const update = () => {
      if (!replayActive && document.hidden) return;
      const chart = chartRef.current;
      const series = candleSeriesRef.current;
      const container = containerRef.current;
      if (!chart || !series || !container || !ready) return;
      const renderedReplayCandle = replayActive ? renderedLatestCandleRef.current : null;
      const { regular, extended } = (offHours && marketStore.get(offHours)) ?? {};
      const price = regular?.last ?? renderedReplayCandle?.close ?? marketStore.get(lastPrice) ?? candles[candles.length - 1]?.close;
      if (price == null) {
        showSessionPriceLines(series, []);
        setPriceMarker(null);
        return;
      }

      const coordinate = series.priceToCoordinate(price);
      if (coordinate == null) {
        setPriceMarker(null);
        return;
      }
      const last = renderedReplayCandle ?? candles[candles.length - 1];
      const up = currentPriceMarkerIsUp(price, regular?.open ?? last?.open);
      const colors = chartColors(theme);
      const markerColor = up ? colors.bull : colors.bear;
      showSessionPriceLines(series, [
        ...(regular ? [{ price, color: markerColor }] : []),
        ...(extended ? [{ price: extended.last, color: EXTENDED_PRICE_COLORS[extended.phase] }] : []),
      ]);
      // applyOptions invalidates the whole chart even with the same value:
      // on every viewport frame this repainted every pane a second time.
      if (series.options().priceLineColor !== markerColor) {
        series.applyOptions({ priceLineColor: markerColor });
      }
      const priceScaleWidth = chart.priceScale("right").width();
      if (!Number.isFinite(priceScaleWidth) || priceScaleWidth <= 0) {
        setPriceMarker(null);
        return;
      }
      // The price row is centered on the series coordinate; reserve extra room
      // below it for the TradingView-style candle-close countdown row.
      const minY = 10;
      const mainPaneHeight = series.getPane().getHeight() || container.clientHeight;
      const maxY = Math.max(minY, mainPaneHeight - 25);
      const y = Math.min(Math.max(coordinate, minY), maxY);
      const extendedY = extended && series.priceToCoordinate(extended.last);
      const nextMarker: CurrentPriceMarkerState = {
        y,
        price,
        color: markerColor,
        priceScaleWidth,
        countdown: priceMarkerStore.get()?.countdown ?? false,
        // A week or month runs on through the night, like TradingView's.
        closed: regular !== undefined && timeframe === "1D",
        ...(extended && extendedY != null && {
          extended: {
            // Pushed off the label of the close, on the side of its price.
            y: extended.last > price
              ? Math.min(Math.max(extendedY, minY), y - PRICE_MARKER_ROW_HEIGHT)
              : Math.max(Math.min(extendedY, maxY), y + PRICE_MARKER_ROW_HEIGHT),
            price: extended.last,
            phase: extended.phase,
          },
        }),
      };
      setPriceMarker(nextMarker);
    };
    update();
    const unsubscribeViewport = viewportVersion.subscribe(update);
    const unsubscribePrice = replayActive ? undefined : marketStore.sub(lastPrice, update);
    const unsubscribeOffHours = offHours && marketStore.sub(offHours, update);
    return () => {
      unsubscribeViewport();
      unsubscribePrice?.();
      unsubscribeOffHours?.();
    };
  }, [candles, intraday, marketStore, priceMarkerStore, ready, replayActive, symbol, theme, timeframe, viewportVersion]);

  // Drawings in an indicator pane belong to the indicator on its right scale
  // (`indicatorPriceScaleIds`: the pane's first member), TradingView's pane
  // main source. A member without series (hidden, collapsed) is skipped.
  const indicatorScaleSeries = useCallback((indicatorId: string) => {
    const series = indSeriesRef.current.get(indicatorId);
    return series && series.length > 0 ? series : null;
  }, []);
  const drawingPaneOwners = useCallback(() => {
    const { paneOrder: order, paneGroups: groups, collapsed } = drawingPaneLayoutRef.current;
    return order.map((key) => {
      if (key === PRICE_PANE_ID) return undefined;
      if (collapsed.has(key)) return null;
      const members = groups.get(key);
      // A hidden pane keeps its drawings on the last scale (TradingView).
      const owner = members?.find((member) => (indSeriesRef.current.get(member.id)?.length ?? 0) > 0) ?? members?.[0];
      return owner?.id ?? null;
    });
  }, []);
  const indicatorPaneIndex = useCallback((indicatorId: string) => {
    const { paneOrder: order, paneGroups: groups, collapsed } = drawingPaneLayoutRef.current;
    const index = order.findIndex((key) => groups.get(key)?.some((member) => member.id === indicatorId));
    return index < 0 || collapsed.has(order[index]) ? null : index;
  }, []);

  const ctx = useChartBaseContext(chartHandles, candlesStore, {
    indicatorValuesAt,
    drawingPaneOwners,
    indicatorScaleSeries,
    indicatorPaneIndex,
    priceMarkerStore,
  });

  // ---- Right-click context menu with exact price detection ----
  const [menu, setMenu] = useState<ContextMenuState | null>(null);

  const onContextMenu = (e: React.MouseEvent) => {
    const chart = chartRef.current;
    const series = candleSeriesRef.current;
    const container = containerRef.current;
    if (!chart || !series || !container) return;
    e.preventDefault(); // suppress the browser default menu

    const rect = container.getBoundingClientRect();
    const localX = e.clientX - rect.left - chartPlotLeft(chart);
    // Price coordinates are relative to the price pane, which may sit below
    // indicator panes (TradingView "Move pane down").
    const priceTop = series.getPane().getHTMLElement()?.getBoundingClientRect().top ?? rect.top;
    const localY = e.clientY - priceTop;

    // Price detection straight from the chart API — not a mouse-coord guess.
    const price = series.coordinateToPrice(localY);
    const t = chart.timeScale().coordinateToTime(localX);
    const fallbackPrice = candles[candles.length - 1]?.close ?? 0;
    const fallbackTime = candles[candles.length - 1]?.time ?? Math.floor(Date.now() / 1000);

    setMenu({
      visible: true,
      x: e.clientX,
      y: e.clientY,
      price: price == null ? fallbackPrice : (price as number),
      time: t == null ? fallbackTime : (t as number),
    });
  };

  return (
    <div
      ref={rootRef}
      data-testid="price-chart-root"
      data-chart-canvas-scope
      className="relative h-full min-w-0 w-full overflow-hidden"
      onContextMenu={interactive && decorationsVisible ? onContextMenu : undefined}
    >
      <div ref={containerRef} className="h-full w-full" />
      {decorationsVisible && (
        <IndicatorStatusProvider results={legendResultsById} candles={timeWindow} precision={precision}>
          {/* Everything drawn on the price pane follows it when the user moves
              it below an indicator pane (TradingView "Move pane down"). */}
          <div
            data-price-pane-frame
            className="pointer-events-none absolute right-0 bottom-0"
            style={{
              // After the left price axis: drawings, alerts and labels are
              // laid out in plot coordinates (timeToCoordinate).
              left: paneLegendLayout.leftInset,
              top: paneLegendLayout.priceTop,
              visibility: pricePaneHidden ? "hidden" : undefined,
              // The drawing canvas reaches up over the panes above this one.
              "--drawing-canvas-above": `${paneLegendLayout.priceTop}px`,
            } as React.CSSProperties}
          >
            {ctx && (
              <ChartViewportVersionContext.Provider value={viewportVersion}>
                <ChartContextObj.Provider value={ctx}>{children}</ChartContextObj.Provider>
              </ChartViewportVersionContext.Provider>
            )}
            <IndicatorLegend
              className="absolute left-2 top-[var(--chart-legend-offset,32px)] z-30 max-w-[calc(100%-116px)]"
              indicators={overlayLegendIndicators}
              onToggleVisibility={toggleIndicatorVisibility}
              onSettings={openIndicatorSettings}
              onSource={openIndicatorSource}
              onRemove={removeIndicatorById}
              moveTargets={interactive ? paneMoveTargetsById : undefined}
              onMoveTo={interactive ? moveIndicatorTo : undefined}
            />
            <CurrentPriceMarker
              store={priceMarkerStore}
              precision={precision}
              symbol={symbol}
              timeframe={timeframe}
              barOpenTime={candles[candles.length - 1]?.time}
              tradingSession={tradingSessionFor(marketSymbol)}
            />
          </div>
          {/* Pine labels and tables, clipped to their pane like TradingView. */}
          <IndicatorPaneOverlays
            labelsStore={indicatorLabelsStore}
            dashboardsStore={indicatorDashboardsStore}
            paneOrder={paneOrder}
            paneTops={paneLegendLayout.signature === paneLayoutSignature ? paneLegendLayout.paneTops : null}
            paneHeights={paneLegendLayout.paneHeights}
            leftInset={paneLegendLayout.leftInset}
            maximizedPaneId={maximizedPaneId}
          />
          <IndicatorPaneChrome
            tops={paneLegendLayout.signature === paneLayoutSignature ? paneLegendLayout.tops : null}
            leftInset={paneLegendLayout.leftInset}
            rightInset={paneLegendLayout.rightInset}
            paneOrder={paneOrder}
            indicatorPaneKeys={indicatorPaneKeys}
            paneGroups={paneGroups}
            paneIndexById={paneIndexById}
            collapsedPaneIds={collapsedPaneIds}
            drawnCollapsedPaneIds={drawnCollapsedPaneIds}
            maximizedPaneId={maximizedPaneId}
            interactive={interactive}
            hoveredPane={hoveredPane}
            paneMoveTargetsById={paneMoveTargetsById}
            onToggleVisibility={toggleIndicatorVisibility}
            onSettings={openIndicatorSettings}
            onSource={openIndicatorSource}
            onRemove={removeIndicatorById}
            onMoveTo={moveIndicatorTo}
            onMovePane={movePane}
            onRemovePane={removePane}
            onCollapsePane={collapsePane}
            onMaximizePane={maximizePane}
          />
          {interactive && desktop && chartHandles && (
            <ChartNavigationControls chart={chartHandles.chart} rootRef={rootRef} timeframe={timeframe} />
          )}
          {interactive && menu && (
            <ChartContextMenu state={menu} onClose={() => setMenu(null)} />
          )}
        </IndicatorStatusProvider>
      )}
    </div>
  );
});

/** CSS variables PriceChart publishes on `[data-chart-pane-host]` for the series legend. */
export const CHART_PRICE_PANE_TOP_VAR = "--chart-price-pane-top";
export const CHART_PRICE_PANE_VISIBILITY_VAR = "--chart-price-pane-visibility";
/** Width of the left price axis: legends outside PriceChart start after it. */
export const CHART_PLOT_LEFT_VAR = "--chart-plot-left";

/**
 * Apply collapsed / maximized panes (`paneHeightFactors`) and keep each
 * pane's normal share in `shares`. In the normal layout Lightweight Charts
 * owns the sizes (separator drags), so its factors are read back as the
 * shares; with collapsed panes the factors are pixels and are recomputed on
 * every resize; a separator drag between open panes updates their shares.
 */
function syncPaneHeights(
  chart: IChartApi,
  order: readonly string[],
  shares: Map<string, number>,
  mode: { current: string },
  collapsed: ReadonlySet<string>,
  maximized: string | null,
  reason: "rebuild" | "state" | "resize",
) {
  const panes = chart.panes();
  if (panes.length !== order.length || order.length === 0) return;
  const isCollapsed = (id: string) => id !== PRICE_PANE_ID && collapsed.has(id);
  const nextMode = maximized != null && order.includes(maximized)
    ? `max:${maximized}`
    : order.filter(isCollapsed).join("|");
  const previousMode = mode.current;
  const heights = panes.map((pane) => pane.getHeight());
  if (reason !== "rebuild") {
    if (previousMode === "") {
      order.forEach((id, index) => {
        const factor = panes[index].getStretchFactor();
        if (Number.isFinite(factor) && factor > 0) shares.set(id, factor);
      });
    } else if (reason === "resize" && !previousMode.startsWith("max:") && previousMode === nextMode) {
      const open = order.map((id, index) => ({ id, index })).filter(({ id }) => !isCollapsed(id));
      const shareSum = open.reduce((sum, { id }) => sum + (shares.get(id) ?? 0), 0);
      const heightSum = open.reduce((sum, { index }) => sum + heights[index], 0);
      if (shareSum > 0 && heightSum > 0) {
        open.forEach(({ id, index }) => {
          if (heights[index] > 0) shares.set(id, (heights[index] * shareSum) / heightSum);
        });
      }
    }
  }
  mode.current = nextMode;
  if (nextMode === "" && previousMode === "" && reason !== "rebuild") return;
  const total = heights.reduce((sum, height) => sum + height, 0);
  const factors = paneHeightFactors(order, shares, collapsed, maximized, total);
  const factorSum = factors.reduce((sum, factor) => sum + factor, 0);
  const liveFactors = panes.map((pane) => pane.getStretchFactor());
  const liveSum = liveFactors.reduce((sum, factor) => sum + factor, 0);
  const unchanged = factorSum > 0 && liveSum > 0 && factors.every(
    (factor, index) => Math.abs(factor / factorSum - liveFactors[index] / liveSum) < 0.001,
  );
  if (unchanged) return;
  panes.forEach((pane, index) => pane.setStretchFactor(factors[index]));
}

const EMPTY_INDICATORS: IndicatorConfig[] = [];

/**
 * Runtime scopes of `configs` (`previous` when unchanged). Live scope keys
 * read the series' history version at revision `runtimeVersion`.
 */
function indicatorRuntimeScopes(
  previous: IndicatorRuntimeScopeSnapshot | undefined,
  configs: readonly IndicatorConfig[],
  context: IndicatorRuntimeContext,
  runtimeVersion: number,
): IndicatorRuntimeScopeSnapshot {
  void runtimeVersion;
  return resolveIndicatorRuntimeScopeSnapshot(configs, context, previous);
}

/**
 * Runtime results of `configs`, read from the indicator runtime cache at
 * revision `runtimeVersion` (bumped on each cache update).
 */
function indicatorResultEntries(
  configs: readonly IndicatorConfig[],
  candles: Candle[],
  context: IndicatorRuntimeContext,
  runtimeVersion: number,
  theme: Theme,
): IndicatorResultEntry[] {
  void runtimeVersion;
  return configs.map((cfg) => ({
    cfg,
    result: indicatorResultForTheme(computeIndicator(cfg, candles, context), theme),
  }));
}

/**
 * Append with `shiftVisibleRangeOnNewBar` off, restoring `shift` after (a
 * module function: the compiler cannot lower try/finally in a component).
 */
function withoutShiftOnNewBar(timeScale: ReturnType<IChartApi["timeScale"]>, shift: boolean, append: () => void) {
  timeScale.applyOptions({ shiftVisibleRangeOnNewBar: false });
  try {
    append();
  } finally {
    timeScale.applyOptions({ shiftVisibleRangeOnNewBar: shift });
  }
}

function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}
