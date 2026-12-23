"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { getDefaultStore, useAtomValue, useSetAtom, useStore } from "jotai";
import { commitPendingChartSwitch } from "@/hooks/useChartSymbolSwitch";
import { Loader2 } from "@/components/ui/icons";
import { backendSessionAtom, workspaceReadyAtom, workspaceVisibleAtom } from "@/store/authStore";
import {
  drawingsAtom,
  drawingLayoutIdAtom,
  getCachedDrawingsForContext,
  indicatorsAtom,
  loadDrawingsForSymbolAtom,
  setDrawingLayoutContextAtom,
  setEditingDrawingAtom,
  setEditingIndicatorAtom,
  setSymbolAtom,
  setTimeframeAtom,
  symbolAtom,
  timeframeAtom,
  resolvedChartTimeZoneAtom,
} from "@/store/chartStore";
import {
  activeChartSlotAtom,
  chartSymbolDropPreviewAtom,
  chartLayoutPresetAtom,
  chartPanesAtom,
  setActiveChartSlotAtom,
  syncActiveChartPaneAtom,
  visibleChartSlots,
  type ChartPaneState,
} from "@/store/replayLayoutStore";
import { useChartCandles } from "@/hooks/useCandles";
import { useChartSeries } from "@/hooks/useChartSeries";
import { useReplayClientProjection } from "@/store/replayClientStore";
import { getMarketDataState } from "@/store/marketDataStore";
import { marketSymbolsAtom, useMarketSymbol } from "@/store/marketSymbolStore";
import { logAtom } from "@/store/uiStore";
import { getMarketDataService } from "@/services/market-data/MarketDataService";
import { getHistoricalDataService } from "@/services/market-data/HistoricalDataService";
import { getMarketSymbol } from "@/services/market-data/symbols";
import { isBackendFeed } from "@/services/market-data/backendFeeds";
import { initialHistoryBars, latestBarsRefreshMs, scheduleVisibleHistoryRefresh } from "@/services/market-data/historyPolicy";
import { refreshFeedLatestBars } from "@/services/market-data/latestBars";
import { loadLatestWindow } from "@/services/market-data/latestWindowLoader";
import { cn } from "@/utils/cn";
import { fmtPrice } from "@/utils/format";
import type { Candle, IndicatorConfig } from "@/types";
import { selectIndicatorsForChart } from "./indicators/indicatorChartScope";
import { AlertOverlay } from "./AlertOverlay";
import { ChartArea } from "./ChartArea";
import { InvalidSymbolNotice, useInvalidChartSymbol } from "./InvalidSymbolNotice";
import { DrawingPreviewLayer } from "./DrawingPreviewLayer";
import { PriceChart } from "./PriceChart";
import { useLegendStackOffset } from "./chartLegendStack";
import {
  persistPaneLiveSeries,
  restorePaneLiveSeries,
  selectPaneLiveSeries,
  type ChartSeriesSnapshot,
} from "./paneSeriesRetention";
import {
  capturePaneGesture,
  handOffPaneGesture,
  type PaneGesture,
} from "./paneGestureHandoff";

const PANE_HISTORY_RETRY_DELAYS_MS = [600, 1_800, 4_000, 10_000, 30_000] as const;
const EMPTY_INDICATORS: IndicatorConfig[] = [];
/** Other panes re-read MT5 rates at half the active chart's cadence (ticks move them meanwhile). */
const PANE_MT5_REFRESH_FACTOR = 2;
const PANE_MT5_MIN_REFRESH_MS = 10_000;

// MT5 serves history through one bridge slot. Serializing read-only pane loads
// avoids filling the backend's request queue when a saved 2x2 layout restores
// several cold symbol/timeframe pairs at once. Active-chart history keeps its
// independent, higher-priority path.
let paneHistoryQueue: Promise<void> = Promise.resolve();

function isAbortError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof DOMException) return error.name === "AbortError";
  return (error as { name?: string }).name === "AbortError";
}

function abortError(): DOMException {
  return new DOMException("The pane history request was aborted", "AbortError");
}

function waitForPaneHistoryRetry(delayMs: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(abortError());
    };
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, delayMs);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function enqueuePaneHistory<T>(
  signal: AbortSignal,
  task: () => Promise<T>,
): Promise<T> {
  const run = async () => {
    if (signal.aborted) throw abortError();
    return task();
  };
  const result = paneHistoryQueue.then(run, run);
  paneHistoryQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

/**
 * The cached drawings of a preview pane. `revision` is the active drawings
 * slice: as an argument it makes React Compiler memoization (which keys a call
 * on its arguments) recompute when the active chart edits a drawing.
 */
function paneDrawingsAt(
  revision: unknown,
  context: Parameters<typeof getCachedDrawingsForContext>[0],
) {
  void revision;
  return getCachedDrawingsForContext(context);
}

/**
 * Loads a cold pane's history, retrying with backoff until bars arrive or the
 * signal aborts (outside the component: the React Compiler cannot lower a
 * `throw` inside `try`).
 */
async function loadPaneHistoryWithRetry(
  pane: Pick<ChartPaneState, "slot" | "symbol" | "timeframe">,
  marketData: ReturnType<typeof getMarketDataState>,
  signal: AbortSignal,
): Promise<void> {
  let retryAttempt = 0;
  let loggedFailure = false;

  while (
    !signal.aborted &&
    marketData.getCandles(pane.symbol, pane.timeframe).length === 0
  ) {
    try {
      const cached = marketData.getCandles(pane.symbol, pane.timeframe) as Candle[];
      const history = cached.length > 0
        ? cached
        : (await getHistoricalDataService().loadHistoryPage(
            {
              symbol: pane.symbol,
              timeframe: pane.timeframe,
              limit: initialHistoryBars(pane.timeframe),
            },
            { signal: signal },
          )).candles;
      if (signal.aborted) return;
      if (history.length === 0) {
        throw new Error(`No history candles returned for ${pane.symbol} ${pane.timeframe}`);
      }
      marketData.setCandles(pane.symbol, pane.timeframe, history);
      return;
    } catch (error) {
      if (signal.aborted || isAbortError(error)) return;
      if (!loggedFailure) {
        loggedFailure = true;
        const message = error instanceof Error ? error.message : String(error);
        getDefaultStore().set(
          logAtom,
          "warn",
          `Pane history load failed for ${pane.symbol} ${pane.timeframe}; retrying: ${message}`,
        );
      }
      const retryDelay =
        PANE_HISTORY_RETRY_DELAYS_MS[
          Math.min(retryAttempt, PANE_HISTORY_RETRY_DELAYS_MS.length - 1)
        ];
      retryAttempt += 1;
      // Pane-specific jitter prevents several cold panes from retrying in
      // lockstep after the backend bridge reconnects.
      await waitForPaneHistoryRetry(
        retryDelay + pane.slot * 125,
        signal,
      );
    }
  }
}

export function ChartLayoutWorkspace({
  mobileControls,
}: {
  mobileControls?: ReactNode;
} = {}) {
  const preset = useAtomValue(chartLayoutPresetAtom);
  const panes = useAtomValue(chartPanesAtom);
  const activeSlot = useAtomValue(activeChartSlotAtom);
  const chartDropPreview = useAtomValue(chartSymbolDropPreviewAtom);
  const symbol = useAtomValue(symbolAtom);
  const timeframe = useAtomValue(timeframeAtom);
  const drawingLayoutId = useAtomValue(drawingLayoutIdAtom);
  const store = useStore();
  const setActiveSlot = useSetAtom(setActiveChartSlotAtom);
  const syncActivePane = useSetAtom(syncActiveChartPaneAtom);
  const setSymbol = useSetAtom(setSymbolAtom);
  const setTimeframe = useSetAtom(setTimeframeAtom);
  const setDrawingContext = useSetAtom(setDrawingLayoutContextAtom);
  const setEditingDrawing = useSetAtom(setEditingDrawingAtom);
  const setEditingIndicator = useSetAtom(setEditingIndicatorAtom);
  const previousActiveSlot = useRef(activeSlot);
  const renderedSeriesByPane = useRef(new Map<string, ChartSeriesSnapshot>());
  const persistedSeriesMarkerByPane = useRef(new Map<string, string>());
  const pendingWrites = useRef(new Map<string, () => void>());
  useEffect(() => {
    const writes = pendingWrites.current;
    const flush = () => {
      for (const save of writes.values()) save();
      writes.clear();
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);
  // What render reads. The ref above follows every tick for the effects; this
  // copy changes only with a pane's bars (new bar, symbol, interval) or a
  // restore, so ticks do not re-render the workspace.
  const [retainedSeriesByPane, setRetainedSeriesByPane] = useState<
    ReadonlyMap<string, ChartSeriesSnapshot>
  >(() => new Map());
  const cancelGestureHandoff = useRef<(() => void) | null>(null);

  const slots = useMemo(() => visibleChartSlots(preset), [preset]);
  const activePane = panes.find((pane) => pane.slot === activeSlot) ?? panes[0];

  // The active chart reads its own symbol's drawings from the server. Without
  // this the other charts showed only what this browser had cached: nothing on
  // a new device, and old drawings after an edit elsewhere.
  const signedIn = useAtomValue(backendSessionAtom);
  const workspaceReady = useAtomValue(workspaceReadyAtom);
  const signedInAndReady = signedIn && workspaceReady;
  const loadDrawings = useSetAtom(loadDrawingsForSymbolAtom);
  const paneSymbols = [...new Set(
    panes
      .filter((pane) => pane.initialized && pane.symbol && slots.includes(pane.slot))
      .map((pane) => pane.symbol),
  )].sort().join("\n");
  useEffect(() => {
    if (!signedInAndReady || !paneSymbols) return;
    for (const paneSymbol of paneSymbols.split("\n")) {
      if (paneSymbol !== store.get(symbolAtom)) void loadDrawings(paneSymbol);
    }
  }, [drawingLayoutId, loadDrawings, paneSymbols, signedInAndReady, store]);

  useEffect(() => {
    const switchedPane = previousActiveSlot.current !== activeSlot;
    previousActiveSlot.current = activeSlot;
    if (switchedPane && activePane?.initialized) {
      setEditingDrawing(null);
      setEditingIndicator(null);
      setDrawingContext({ layoutId: drawingLayoutId, chartId: activePane.id });
      if (activePane.symbol && activePane.symbol !== symbol) {
        setSymbol(activePane.symbol);
      }
      if (activePane.timeframe !== timeframe) {
        setTimeframe(activePane.timeframe);
      }
      return;
    }
    syncActivePane({ symbol, timeframe });
  }, [
    activePane?.id,
    activePane?.initialized,
    activePane?.symbol,
    activePane?.timeframe,
    activeSlot,
    drawingLayoutId,
    setDrawingContext,
    setEditingDrawing,
    setEditingIndicator,
    setSymbol,
    setTimeframe,
    symbol,
    syncActivePane,
    timeframe,
  ]);

  useEffect(() => () => cancelGestureHandoff.current?.(), []);

  const activatePane = useCallback((pane: ChartPaneState, gesture?: PaneGesture) => {
    if (pane.slot === activeSlot) return;
    // An interval or symbol picked on the chart being left, still waiting for
    // its window, belongs to that chart: apply it there before switching.
    const committed = commitPendingChartSwitch(store);
    if (committed) syncActivePane(committed);
    const currentSymbol = committed?.symbol ?? symbol;
    const currentTimeframe = committed?.timeframe ?? timeframe;
    cancelGestureHandoff.current?.();
    cancelGestureHandoff.current = gesture
      ? handOffPaneGesture(pane.slot, gesture)
      : null;
    // A drawing/indicator gesture belongs to the pane where it started. Close
    // pane-local editors before changing the active store projection, but keep
    // the selected drawing tool so the user's first selection is not discarded
    // when they activate the pane they intend to draw on.
    setEditingDrawing(null);
    setEditingIndicator(null);
    setDrawingContext({ layoutId: drawingLayoutId, chartId: pane.id });
    setActiveSlot(pane.slot);
    if (pane.initialized && pane.symbol && pane.symbol !== currentSymbol) {
      setSymbol(pane.symbol);
    }
    if (pane.initialized && pane.timeframe !== currentTimeframe) {
      setTimeframe(pane.timeframe);
    }
  }, [
    activeSlot,
    store,
    syncActivePane,
    drawingLayoutId,
    setActiveSlot,
    setDrawingContext,
    setEditingDrawing,
    setEditingIndicator,
    setSymbol,
    setTimeframe,
    symbol,
    timeframe,
  ]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let restored = false;
    const marketData = getMarketDataState();
    for (const pane of panes) {
      if (!pane.initialized || !pane.symbol) continue;
      if (marketData.getCandles(pane.symbol, pane.timeframe).length > 0) {
        continue;
      }
      const current = renderedSeriesByPane.current.get(pane.id);
      if (
        current?.source === "live" &&
        current.symbol === pane.symbol &&
        current.timeframe === pane.timeframe &&
        current.candles.length > 0
      ) {
        continue;
      }
      const cached = restorePaneLiveSeries(
        window.sessionStorage,
        drawingLayoutId,
        pane,
      );
      if (!cached) continue;
      renderedSeriesByPane.current.set(pane.id, cached);
      restored = true;
    }
    if (restored) setRetainedSeriesByPane(new Map(renderedSeriesByPane.current));
  }, [drawingLayoutId, panes]);

  const rememberRenderedSeries = useCallback(
    (pane: ChartPaneState, snapshot: ChartSeriesSnapshot) => {
      // Replay bars are authoritative only for their owning session. Retaining
      // them as a live fallback would leak historical data into a pane after
      // Replay exits or changes scope.
      if (snapshot.source !== "live") return;
      renderedSeriesByPane.current.set(pane.id, snapshot);
      const last = snapshot.candles.at(-1);
      const marker = [
        snapshot.symbol,
        snapshot.timeframe,
        snapshot.candles.length,
        last?.time ?? "",
      ].join(":");
      const markerKey = `${drawingLayoutId}:${pane.id}:${snapshot.symbol}:${snapshot.timeframe}`;
      if (
        typeof window !== "undefined" &&
        pane.symbol === snapshot.symbol && pane.timeframe === snapshot.timeframe &&
        persistedSeriesMarkerByPane.current.get(markerKey) !== marker
      ) {
        persistedSeriesMarkerByPane.current.set(markerKey, marker);
        setRetainedSeriesByPane((current) => new Map(current).set(pane.id, snapshot));
        // JSON encoding and sessionStorage are synchronous. Keep the newest
        // snapshot per interval and flush before leaving even on a quick reload.
        const writes = pendingWrites.current;
        const queued = writes.has(markerKey);
        writes.set(markerKey, () => {
          persistPaneLiveSeries(window.sessionStorage, drawingLayoutId, pane, snapshot);
        });
        if (!queued) {
          const save = () => {
            writes.get(markerKey)?.();
            writes.delete(markerKey);
          };
          if (window.requestIdleCallback) window.requestIdleCallback(save, { timeout: 500 });
          else window.setTimeout(save, 32);
        }
      }
    },
    [drawingLayoutId],
  );

  return (
    <div
      data-chart-layout={preset}
      className={cn(
        "grid h-full min-h-0 w-full min-w-0 gap-px overflow-hidden bg-terminal-border",
        preset === "single" && "grid-cols-1 grid-rows-1",
        preset === "two_horizontal" && "grid-cols-2 grid-rows-1",
        preset === "two_vertical" && "grid-cols-1 grid-rows-2",
        preset === "grid_2x2" && "grid-cols-2 grid-rows-2",
      )}
    >
      {slots.map((slot) => {
        const pane = panes.find((candidate) => candidate.slot === slot) ?? panes[0]!;
        const active = slot === activeSlot;
        const activeChart = (
          <ChartArea
            slot={slot}
            chartId={pane.id}
            mobileControls={mobileControls}
            retainedLiveSeries={retainedSeriesByPane.get(pane.id)}
            onSeriesSnapshot={(snapshot) =>
              rememberRenderedSeries(pane, snapshot)
            }
          />
        );
        return (
          <section
            key={pane.id}
            data-chart-slot={slot}
            data-active-chart={active || undefined}
            aria-label={`Chart ${slot + 1}${active ? ", active" : ""}`}
            className={cn(
              "relative min-h-0 min-w-0 overflow-hidden bg-(--chart-bg)",
              active && preset !== "single" && "z-1 ring-1 ring-inset ring-brand",
              chartDropPreview?.slot === slot &&
                "z-2 ring-2 ring-inset ring-brand",
            )}
          >
            {preset === "single" ? (
              activeChart
            ) : (
              <>
                <ChartPreviewPane
                  active={active}
                  pane={pane}
                  drawingLayoutId={drawingLayoutId}
                  retainedSeries={retainedSeriesByPane.get(pane.id)}
                  onSeriesSnapshot={(snapshot) =>
                    rememberRenderedSeries(pane, snapshot)
                  }
                  onActivate={(gesture) => activatePane(pane, gesture)}
                />
                {active && (
                  <div
                    data-active-chart-surface
                    className="absolute inset-0 z-10 min-h-0 min-w-0 bg-(--chart-bg)"
                  >
                    {activeChart}
                  </div>
                )}
              </>
            )}
            {chartDropPreview?.slot === slot && (
              <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-brand/10 backdrop-blur-[1px]">
                <div className="rounded-lg border border-brand/60 bg-terminal-raised/95 px-3 py-2 text-xs font-semibold text-ink shadow-terminal">
                  Drop {chartDropPreview.symbol} on Chart {slot + 1}
                </div>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

function ChartPreviewPane({
  active,
  pane,
  drawingLayoutId,
  retainedSeries,
  onSeriesSnapshot,
  onActivate,
}: {
  active: boolean;
  pane: ChartPaneState;
  drawingLayoutId: string;
  retainedSeries?: ChartSeriesSnapshot;
  onSeriesSnapshot: (snapshot: ChartSeriesSnapshot) => void;
  onActivate: (gesture?: PaneGesture) => void;
}) {
  const replay = useReplayClientProjection();
  const replayOwnsPane = Boolean(
    replay.snapshot?.tracks.some((track) => track.slot === pane.slot),
  );
  const indicatorRegistry = useAtomValue(indicatorsAtom);
  const activeDrawingRevision = useAtomValue(drawingsAtom);
  const timeZone = useAtomValue(resolvedChartTimeZoneAtom);
  const indicators = useMemo(
    () =>
      selectIndicatorsForChart(indicatorRegistry, {
        layoutId: drawingLayoutId,
        chartId: pane.id,
      }),
    [drawingLayoutId, indicatorRegistry, pane.id],
  );
  // Active drawing mutations are persisted synchronously. Subscribing to the
  // active slice invalidates this read-only projection for sibling panes.
  const drawings = useMemo(
    () =>
      paneDrawingsAt(activeDrawingRevision, {
        symbol: pane.symbol,
        layoutId: drawingLayoutId,
        chartId: pane.id,
      }),
    [activeDrawingRevision, drawingLayoutId, pane.id, pane.symbol],
  );
  const { candles, loading } = usePaneMarketData(
    pane,
    !replayOwnsPane,
    !active && !replayOwnsPane,
  );
  const shownIndicators = active ? EMPTY_INDICATORS : indicators;
  const { candles: displayedCandles, replay: shownReplay } = useChartSeries(
    pane.slot,
    selectPaneLiveSeries(pane, candles, retainedSeries),
    { symbol: pane.symbol, timeframe: pane.timeframe, indicators: shownIndicators },
  );
  const last = displayedCandles[displayedCandles.length - 1];
  const market = useMarketSymbol(pane.symbol);
  const price = (value: number) => fmtPrice(value, market?.pricePrecision);
  const invalidSymbol = useInvalidChartSymbol(pane.symbol);
  const previewRef = useRef<HTMLDivElement>(null);
  const legendCardRef = useRef<HTMLDivElement>(null);
  // Indicator legends start under the preview's symbol card.
  useLegendStackOffset(legendCardRef, previewRef, active);

  useEffect(() => {
    if (replayOwnsPane || candles.length === 0) return;
    onSeriesSnapshot({
      symbol: pane.symbol,
      timeframe: pane.timeframe,
      candles,
      source: "live",
    });
  }, [
    candles,
    onSeriesSnapshot,
    pane.symbol,
    pane.timeframe,
    replayOwnsPane,
  ]);

  return (
    <div
      ref={previewRef}
      data-chart-preview
      data-chart-pane-host
      aria-hidden={active || undefined}
      className={cn(
        "relative h-full min-h-0 w-full min-w-0 overflow-hidden bg-(--chart-bg)",
        active && "pointer-events-none",
      )}
    >
      <PriceChart
        candles={displayedCandles}
        indicatorsOverride={shownIndicators}
        symbolOverride={pane.symbol}
        timeframeOverride={pane.timeframe}
        timeZone={timeZone}
        replay={shownReplay}
        interactive={false}
        registerAsMain={false}
        decorationsVisible={!active}
      >
        <AlertOverlay
          chartId={pane.id}
          symbol={pane.symbol}
          interactive={false}
        />
        <DrawingPreviewLayer
          drawings={drawings}
          symbol={pane.symbol}
          timeframe={pane.timeframe}
        />
      </PriceChart>
      {!active && (
        <>
          <div ref={legendCardRef} data-chart-snapshot style={{ top: "calc(8px + var(--chart-price-pane-top, 0px))", left: "calc(8px + var(--chart-plot-left, 0px))", visibility: "var(--chart-price-pane-visibility, visible)" as CSSProperties["visibility"] }} className="pointer-events-none absolute z-20 rounded-lg border border-terminal-border bg-terminal-panel/82 px-2 py-1.5 text-[10px] shadow-terminal backdrop-blur-sm">
            <div className="flex items-center gap-1 text-ink-muted">
              <strong className="text-xs text-ink">{pane.symbol || "Chart"}</strong>
              {market?.exchange && <span>· {market.exchange}</span>}
              <span>· {pane.timeframe}</span>
            </div>
            {last && (
              <div className={last.close >= last.open ? "text-bull" : "text-bear"}>
                O {price(last.open)} H {price(last.high)} L {price(last.low)} C {price(last.close)}
              </div>
            )}
          </div>
          {invalidSymbol && !replayOwnsPane && (
            <InvalidSymbolNotice symbol={pane.symbol} compact />
          )}
          {loading && displayedCandles.length === 0 && !invalidSymbol && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center text-ink-muted">
              <Loader2 size={18} className="animate-spin" />
            </div>
          )}
          <button
            type="button"
            aria-label={`Activate chart ${pane.slot + 1}: ${pane.symbol || "empty chart"} ${pane.timeframe}`}
            // The press that selects the chart also runs on it (pan, draw,
            // menu), like TradingView; a keyboard activation has no press.
            onPointerDown={(event) => {
              if (!event.isPrimary) return;
              onActivate(capturePaneGesture(event.nativeEvent));
            }}
            onClick={(event) => {
              if (event.detail === 0) onActivate();
            }}
            onContextMenu={(event) => event.preventDefault()}
            className="absolute inset-0 z-30 cursor-pointer bg-transparent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand"
          >
            <span className="sr-only">Activate chart {pane.slot + 1}</span>
          </button>
        </>
      )}
    </div>
  );
}

function usePaneMarketData(
  pane: ChartPaneState,
  enabled: boolean,
  recoverHistory: boolean,
): {
  candles: Candle[];
  loading: boolean;
} {
  const candles = useChartCandles(pane.symbol, pane.timeframe) as Candle[];
  // The MT5 catalog is populated asynchronously. Subscribe to its size so a
  // preview that mounted during the cold-start window retries once symbols are
  // available instead of remaining blank until the pane is activated.
  const catalogSize = useAtomValue(marketSymbolsAtom).length;
  const workspaceVisible = useAtomValue(workspaceVisibleAtom);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    const market = pane.symbol ? getMarketSymbol(pane.symbol) : undefined;
    if (
      !workspaceVisible ||
      !pane.initialized ||
      !pane.symbol ||
      !market
    ) return;
    const marketData = getMarketDataState();
    getMarketDataService();
    marketData.subscribe({
      symbol: pane.symbol,
      channels: ["kline"],
      timeframe: pane.timeframe,
    });

    return () => {
      marketData.unsubscribe(pane.symbol, pane.timeframe);
    };
  }, [
    catalogSize,
    enabled,
    pane.initialized,
    pane.symbol,
    pane.timeframe,
    workspaceVisible,
  ]);

  useEffect(() => {
    if (!enabled || !recoverHistory) {
      setLoading(false);
      return;
    }
    const market = pane.symbol ? getMarketSymbol(pane.symbol) : undefined;
    if (
      !workspaceVisible ||
      !pane.initialized ||
      !pane.symbol ||
      !market
    ) {
      setLoading(false);
      return;
    }
    const marketData = getMarketDataState();
    const controller = new AbortController();

    if (marketData.getCandles(pane.symbol, pane.timeframe).length === 0 && isBackendFeed(market.provider)) {
      // Same cold-load path as the active chart; each read goes through the
      // serialized pane queue so several cold panes never flood the single
      // MT5 history slot (or Binance's REST weight).
      setLoading(true);
      let loggedFailure = false;
      void loadLatestWindow(pane.symbol, pane.timeframe, {
        signal: controller.signal,
        schedule: (read) => enqueuePaneHistory(controller.signal, read),
        retryJitterMs: pane.slot * 125,
        publish: (candles) => {
          if (controller.signal.aborted) return;
          marketData.setCandles(pane.symbol, pane.timeframe, candles);
          getMarketDataService().applyStreamedPrice(pane.symbol, pane.timeframe);
          setLoading(false);
        },
        onRetry: (error) => {
          if (loggedFailure || controller.signal.aborted) return;
          loggedFailure = true;
          const message = error instanceof Error ? error.message : String(error);
          getDefaultStore().set(
            logAtom,
            "warn",
            `Pane history load failed for ${pane.symbol} ${pane.timeframe}; retrying: ${message}`,
          );
        },
      })
        .catch((error: unknown) => {
          if (controller.signal.aborted || isAbortError(error)) return;
          const message = error instanceof Error ? error.message : String(error);
          getDefaultStore().set(
            logAtom,
            "warn",
            `Pane history recovery stopped for ${pane.symbol} ${pane.timeframe}: ${message}`,
          );
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    } else if (marketData.getCandles(pane.symbol, pane.timeframe).length === 0) {
      setLoading(true);
      loadPaneHistoryWithRetry(
        { slot: pane.slot, symbol: pane.symbol, timeframe: pane.timeframe },
        marketData,
        controller.signal,
      )
        .catch((error) => {
          if (!controller.signal.aborted && !isAbortError(error)) {
            const message = error instanceof Error ? error.message : String(error);
            getDefaultStore().set(
              logAtom,
              "warn",
              `Pane history recovery stopped for ${pane.symbol} ${pane.timeframe}: ${message}`,
            );
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    } else {
      setLoading(false);
    }

    return () => {
      controller.abort();
    };
  }, [
    catalogSize,
    enabled,
    pane.initialized,
    pane.slot,
    pane.symbol,
    pane.timeframe,
    recoverHistory,
    workspaceVisible,
  ]);

  // MT5 bars come from rates, which only the active chart polled: another
  // pane's history froze at load (no new bars, stale last candle) while its
  // price label kept moving. Live ticks move its forming bar; this periodic
  // authoritative read corrects it and adds bars the ticks could not open.
  useEffect(() => {
    if (!enabled || !recoverHistory || !workspaceVisible || !pane.initialized || !pane.symbol) {
      return;
    }
    if (!isBackendFeed(getMarketSymbol(pane.symbol)?.provider)) return;
    const controller = new AbortController();
    let inFlight = false;
    const refresh = () => {
      if (inFlight || document.visibilityState !== "visible") return;
      const marketData = getMarketDataState();
      // The initial load/recovery above owns an empty series, and the active
      // chart already polls the selected symbol/timeframe.
      if (marketData.getCandles(pane.symbol, pane.timeframe).length === 0) return;
      if (
        marketData.selectedSymbol === pane.symbol &&
        marketData.selectedTimeframe === pane.timeframe
      ) {
        return;
      }
      inFlight = true;
      void enqueuePaneHistory(controller.signal, () =>
        refreshFeedLatestBars(pane.symbol, pane.timeframe, { signal: controller.signal }),
      )
        .catch((error: unknown) => {
          if (controller.signal.aborted || isAbortError(error)) return;
          const message = error instanceof Error ? error.message : String(error);
          getDefaultStore().set(
            logAtom,
            "warn",
            `Pane MT5 bars refresh failed for ${pane.symbol} ${pane.timeframe}: ${message}`,
          );
        })
        .finally(() => {
          inFlight = false;
        });
    };
    const stopPolling = scheduleVisibleHistoryRefresh(
      refresh,
      Math.max(
        PANE_MT5_MIN_REFRESH_MS,
        latestBarsRefreshMs(pane.timeframe) * PANE_MT5_REFRESH_FACTOR,
      ),
    );
    return () => {
      stopPolling();
      controller.abort();
    };
  }, [
    catalogSize,
    enabled,
    pane.initialized,
    pane.symbol,
    pane.timeframe,
    recoverHistory,
    workspaceVisible,
  ]);

  return {
    candles: workspaceVisible ? candles : [],
    loading: workspaceVisible && loading,
  };
}
