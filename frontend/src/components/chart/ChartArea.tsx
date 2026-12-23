"use client";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { IChartApi } from "lightweight-charts";
import type { CSSProperties, ReactNode, Ref } from "react";
import { useLegendStackOffset } from "./chartLegendStack";
import { useMarketData } from "@/hooks/useMarketData";
import { useChartSeries } from "@/hooks/useChartSeries";
import { useChartCandles } from "@/hooks/useCandles";
import { withFormingBar } from "@/services/formingBar";
import { useReplayClientProjection } from "@/store/replayClientStore";
import { useAtomValue } from "jotai";
import { getMarketDataState, marketSessionAtom } from "@/store/marketDataStore";
import { cn } from "@/utils/cn";
import { workspaceVisibleAtom } from "@/store/authStore";
import {
  symbolAtom,
  timeframeAtom,
  loadingAtom,
  historyLoadErrorAtom,
  activeIndicatorsAtom,
  crosshairAtom,
} from "@/store/chartStore";
import { displaySymbolIn, findMarketSymbol } from "@/services/market-data/symbols";
import { useMarketSymbol, useMarketSymbols } from "@/store/marketSymbolStore";
import { PriceChart } from "./PriceChart";
import { ChartTimeToolbar } from "./ChartTimeToolbar";
import { CANDLE_DOWN_COLOR, CANDLE_UP_COLOR } from "./chartTheme";
import { legendChangeText, legendIntervalLabel } from "./chartLegendFormat";
import { DrawingLayer } from "./DrawingLayer";
import { AlertOverlay } from "./AlertOverlay";
import { ReplaySelectionLayer } from "@/components/replay/ReplaySelectionLayer";
import { ReplayFloatingToolbar } from "@/components/replay/ReplayFloatingToolbar";
import { TradeLevels } from "@/components/trade/TradeLevels";
import { RiskPanel } from "@/components/trade/RiskPanel";
import { CloudOff, Loader2 } from "@/components/ui/icons";
import { fmtPrice } from "@/utils/format";
import { ChartPerformanceOverlay } from "./ChartPerformanceOverlay";
import { chartDataNotice } from "./chartLoadingPolicy";
import { InvalidSymbolNotice, useInvalidChartSymbol } from "./InvalidSymbolNotice";
import {
  createChartBenchmarkCandles,
  createPhase2BenchmarkIndicators,
  isChartBenchmarkSize,
  setActiveChartBenchmarkCandles,
} from "@/services/chartBenchmarkFixtures";
import { loadIndicatorCatalog } from "@/services/indicatorDefinitions";
import type { Candle, IndicatorConfig } from "@/types";
import {
  selectPaneLiveSeries,
  type ChartSeriesSnapshot,
} from "./paneSeriesRetention";
import { useDelayedFlag } from "@/hooks/useDelayedFlag";

const EMPTY_CANDLES: Candle[] = [];
/** Fast interval/symbol switches should not flash the loading indicator. */
const LOADING_INDICATOR_DELAY_MS = 400;

/**
 * TradingView legend market-status pill (measured 2026-12-09): 18px tall, fully
 * rounded, rgb(34 171 148 / 20%) fill, an 8px dot in an 18px slot, 12px
 * #42bda8 text. The closed colours were not measurable (the market was open),
 * so closed uses the faint text colour on a neutral tint.
 */
function MarketStatusBadge({ open }: { open: boolean }) {
  return (
    <span
      className={cn(
        "flex h-[18px] items-center self-center rounded-full pl-0.5 pr-1.5 text-[12px] leading-4",
        open ? "bg-[rgb(34_171_148/20%)] text-[#42bda8]" : "bg-(--menu-separator) text-ink-faint",
      )}
    >
      <span className="flex h-[18px] w-[18px] items-center justify-center">
        <span className="h-2 w-2 rounded-full bg-current" />
      </span>
      <span className="ml-0.5">{open ? "Open" : "Closed"}</span>
    </span>
  );
}

/** The bar before `time` (binary search; candles are sorted by time). */
function previousCandle(candles: readonly Candle[], time: number): Candle | undefined {
  let lo = 0;
  let hi = candles.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time < time) lo = mid + 1;
    else hi = mid - 1;
  }
  return lo > 0 ? candles[lo - 1] : undefined;
}

/** Memoized: ChartArea re-renders on pan and replay; the HUD follows only its props and the crosshair. */
const ChartHud = memo(function ChartHud({
  symbol,
  exchange,
  timeframe,
  precision,
  candles,
  ref,
}: {
  symbol: string;
  exchange: string;
  timeframe: string;
  precision: number;
  candles: readonly Candle[];
  ref?: Ref<HTMLDivElement>;
}) {
  const crosshair = useAtomValue(crosshairAtom);
  const last = candles[candles.length - 1];
  const legend = crosshair?.candle ?? last;
  const up = legend ? legend.close >= legend.open : true;
  const change = legend
    ? legendChangeText(legend.close, previousCandle(candles, legend.time)?.close, precision)
    : null;
  // TradingView titles the legend with the symbol description (its default
  // "Description" title) and a bare minute interval ("15", "1h", "1D").
  const catalog = useMarketSymbols();
  const title = findMarketSymbol(catalog, symbol)?.name || displaySymbolIn(catalog, symbol);
  const session = useAtomValue(marketSessionAtom(symbol));

  return (
    // TradingView series legend: plain text on the canvas, no card chrome.
    <div
      ref={ref}
      data-chart-snapshot
      className="chart-hud pointer-events-none absolute z-10 flex max-w-[calc(100%-80px-var(--chart-plot-left,0px))] flex-wrap items-baseline gap-x-3 gap-y-0.5 leading-5"
      // Follows the price pane when it is moved below an indicator pane and
      // hides while another pane is maximized (PriceChart sets the variables).
      style={{
        top: "calc(6px + var(--chart-price-pane-top, 0px))",
        // After the left price axis, like TradingView's legend.
        left: "calc(8px + var(--chart-plot-left, 0px))",
        visibility: "var(--chart-price-pane-visibility, visible)" as CSSProperties["visibility"],
      }}
    >
      <div className="flex items-baseline gap-1 text-[16px] text-ink">
        <span>{title}</span>
        <span>·</span>
        <span>{legendIntervalLabel(timeframe)}</span>
        {exchange && <span>·</span>}
        {exchange && <span>{exchange}</span>}
        {session && session.state !== "unknown" && <MarketStatusBadge open={session.state === "open"} />}
      </div>
      {legend && (
        <div
          // TradingView: label and value touch ("O0.85591"), 5px between
          // pairs, values in the candle colour.
          className="flex items-baseline gap-[5px] text-[13px]"
          style={{ color: up ? CANDLE_UP_COLOR : CANDLE_DOWN_COLOR }}
        >
          {(
            [
              ["O", legend.open],
              ["H", legend.high],
              ["L", legend.low],
              ["C", legend.close],
            ] as const
          ).map(([label, value]) => (
            <span key={label}>
              <span className="text-ink">{label}</span>
              <span className="tabular">{fmtPrice(value, precision)}</span>
            </span>
          ))}
          {change && <span className="tabular">{change}</span>}
        </div>
      )}
    </div>
  );
});

/** Center chart region: price chart, drawing overlays, indicator panes. */
export function ChartArea({
  mobileControls,
  slot = 0,
  chartId = "main",
  retainedLiveSeries,
  onSeriesSnapshot,
}: {
  mobileControls?: ReactNode;
  slot?: number;
  chartId?: string;
  retainedLiveSeries?: ChartSeriesSnapshot;
  onSeriesSnapshot?: (snapshot: ChartSeriesSnapshot) => void;
} = {}) {
  const replay = useReplayClientProjection();
  const workspaceVisible = useAtomValue(workspaceVisibleAtom);
  const symbol = useAtomValue(symbolAtom);
  const timeframe = useAtomValue(timeframeAtom);
  const replayOwnsChart = Boolean(
    replay.snapshot?.tracks.some((track) => track.slot === slot),
  );
  const { loadOlderCandles, loadCandlesAroundTime, loadHistoryFrom, historyReady } = useMarketData({
    enabled: workspaceVisible && !replayOwnsChart,
  });
  // A replayed chart reads no live bars, but the tab title and Symbol details
  // show its symbol's current price. Nothing else asks for a symbol that is
  // picked during Replay.
  useEffect(() => {
    if (!workspaceVisible || !replayOwnsChart || !symbol) return;
    const marketData = getMarketDataState();
    marketData.subscribe({ symbol, channels: ["ticker"] });
    return () => marketData.unsubscribe(symbol);
  }, [replayOwnsChart, symbol, workspaceVisible]);
  const keyedLiveCandles = useChartCandles(symbol, timeframe) as Candle[];
  const liveCandles = selectPaneLiveSeries(
    { symbol, timeframe },
    keyedLiveCandles,
    retainedLiveSeries,
  );
  const indicators = useAtomValue(activeIndicatorsAtom);
  const { candles, replay: shownReplay } = useChartSeries(
    slot,
    workspaceVisible ? liveCandles : EMPTY_CANDLES,
    { symbol, timeframe, indicators },
  );
  const loading = useAtomValue(loadingAtom);
  const historyError = useAtomValue(historyLoadErrorAtom);
  const [mainChart, setMainChart] = useState<IChartApi | null>(null);
  const [chartTimeZone, setChartTimeZone] = useState<string | undefined>();
  const [benchmarkCandles, setBenchmarkCandles] = useState<Candle[] | null>(null);
  const [benchmarkStartIndex, setBenchmarkStartIndex] = useState(0);
  const [benchmarkVisibleCount, setBenchmarkVisibleCount] = useState<number | null>(null);
  const [benchmarkProfile, setBenchmarkProfile] = useState<
    "workspace" | "phase2" | "phase3"
  >("workspace");
  const [benchmarkIndicators, setBenchmarkIndicators] = useState<IndicatorConfig[]>([]);

  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    const params = new URLSearchParams(window.location.search);
    const requested = Number(params.get("chartFixture"));
    if (!isChartBenchmarkSize(requested)) return;
    const requestedProfile = params.get("chartBenchmarkProfile");
    setBenchmarkProfile(
      requestedProfile === "phase2" || requestedProfile === "phase3"
        ? requestedProfile
        : "workspace",
    );
    // `live` is replaced (never mutated) by a forming-bar tick, like a store write.
    let live = createChartBenchmarkCandles(requested);
    const requestedTail = Number(params.get("chartFixtureTail"));
    const initialStart = Number.isFinite(requestedTail) && requestedTail > 0
      ? Math.max(0, live.length - Math.floor(requestedTail))
      : 0;
    let startIndex = initialStart;
    let visibleCount = live.length;
    setBenchmarkStartIndex(initialStart);
    setActiveChartBenchmarkCandles(live.slice(initialStart));
    setBenchmarkCandles(live);
    setBenchmarkVisibleCount(visibleCount);
    const handleReplay = (event: Event) => {
      const detail = (event as CustomEvent<{
        count?: number;
        allowEmpty?: boolean;
      }>).detail;
      const count = detail?.count;
      if (Number.isFinite(count)) {
        const minimumCount = detail?.allowEmpty ? initialStart : initialStart + 1;
        visibleCount = Math.max(minimumCount, Math.min(live.length, Number(count)));
        setBenchmarkVisibleCount(visibleCount);
        setActiveChartBenchmarkCandles(live.slice(startIndex, visibleCount));
      }
    };
    const handlePrepend = (event: Event) => {
      const count = Number(
        (event as CustomEvent<{ count?: number }>).detail?.count ?? 0,
      );
      if (!Number.isFinite(count) || count <= 0) return;
      startIndex = Math.max(0, startIndex - Math.floor(count));
      setBenchmarkStartIndex(startIndex);
      setActiveChartBenchmarkCandles(live.slice(startIndex, visibleCount));
    };
    // A forming-bar tick: moves the close (and high/low) of the newest
    // displayed bar, the same shape as an MT5 tick reaching the store.
    const handleTick = (event: Event) => {
      const close = Number((event as CustomEvent<{ close?: number }>).detail?.close);
      const index = visibleCount - 1;
      const bar = live[index];
      if (!bar || !Number.isFinite(close)) return;
      const updated = {
        ...bar,
        close,
        high: Math.max(bar.high, close),
        low: Math.min(bar.low, close),
        volume: (bar.volume ?? 0) + 1,
      };
      if (index === live.length - 1) live = withFormingBar(live, updated);
      else {
        live = live.slice();
        live[index] = updated;
      }
      setBenchmarkCandles(live);
      setActiveChartBenchmarkCandles(startIndex === 0 && visibleCount === live.length
        ? live : live.slice(startIndex, visibleCount));
    };
    window.addEventListener("chart-benchmark-replay", handleReplay);
    window.addEventListener("chart-benchmark-prepend", handlePrepend);
    window.addEventListener("chart-benchmark-tick", handleTick);
    return () => {
      window.removeEventListener("chart-benchmark-replay", handleReplay);
      window.removeEventListener("chart-benchmark-prepend", handlePrepend);
      window.removeEventListener("chart-benchmark-tick", handleTick);
      setActiveChartBenchmarkCandles(null);
    };
  }, []);

  useEffect(() => {
    if (benchmarkProfile !== "phase2") {
      setBenchmarkIndicators([]);
      return;
    }
    let cancelled = false;
    loadIndicatorCatalog()
      .then((definitions) => {
        if (!cancelled) {
          setBenchmarkIndicators(createPhase2BenchmarkIndicators(definitions));
        }
      })
      .catch(() => {
        if (!cancelled) setBenchmarkIndicators([]);
      });
    return () => {
      cancelled = true;
    };
  }, [benchmarkProfile]);

  const displayedCandles = useMemo(
    () => benchmarkCandles
      ? benchmarkStartIndex === 0 && benchmarkVisibleCount === benchmarkCandles.length
        ? benchmarkCandles
        : benchmarkCandles.slice(
          benchmarkStartIndex,
          benchmarkVisibleCount ?? benchmarkCandles.length,
        )
      : candles,
    [benchmarkCandles, benchmarkStartIndex, benchmarkVisibleCount, candles],
  );

  useEffect(() => {
    if (
      benchmarkCandles ||
      !onSeriesSnapshot ||
      !symbol ||
      displayedCandles.length === 0
    ) {
      return;
    }
    onSeriesSnapshot({
      symbol,
      timeframe,
      candles: displayedCandles,
      source: shownReplay ? "replay" : "live",
    });
  }, [
    benchmarkCandles,
    displayedCandles,
    onSeriesSnapshot,
    shownReplay,
    symbol,
    timeframe,
  ]);

  const meta = useMarketSymbol(symbol);
  const precision = meta?.pricePrecision ?? 2;
  const exchange = meta?.exchange ?? "";
  const displayedIndicators = useMemo(
    () => benchmarkProfile === "phase2"
      ? benchmarkIndicators
      : benchmarkProfile === "phase3"
        ? []
        : indicators,
    [benchmarkIndicators, benchmarkProfile, indicators],
  );
  const invalidSymbol = useInvalidChartSymbol(symbol) && !benchmarkCandles;
  const dataNotice = chartDataNotice({
    benchmark: Boolean(benchmarkCandles),
    replayOwnsChart,
    replayConnecting: replay.connection === "connecting",
    loading,
    candleCount: displayedCandles.length,
    selectionKey: `${symbol}:${timeframe}`,
    invalidSymbol,
    historyError,
  });
  const showLoading = useDelayedFlag(
    dataNotice?.kind === "loading",
    LOADING_INDICATOR_DELAY_MS,
  );

  const workspaceRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);
  // Indicator legends start under the symbol legend, even when it wraps.
  useLegendStackOffset(hudRef, workspaceRef);

  // Loading flags and workspace changes must not invalidate PriceChart's
  // children. Each layer subscribes to its own atoms and chart context.
  const layers = useMemo(() => (
    <>
      <TradeLevels />
      <AlertOverlay chartId={chartId} symbol={symbol} />
      <DrawingLayer slot={slot} />
      <ReplaySelectionLayer />
    </>
  ), [chartId, slot, symbol]);

  return (
    <div ref={workspaceRef} data-chart-pane-host className="chart-workspace relative isolate flex h-full min-w-0 w-full flex-col overflow-hidden bg-(--chart-bg)">
      <ChartPerformanceOverlay />
      {/* Chart header: symbol · exchange · TF + OHLC row */}
      <ChartHud
        ref={hudRef}
        symbol={symbol}
        exchange={exchange}
        timeframe={timeframe}
        precision={precision}
        candles={displayedCandles}
      />

      {/* Current-price marker is rendered inside PriceChart so it can track the price scale. */}

      {invalidSymbol && <InvalidSymbolNotice symbol={symbol} />}

      {/* Status only: never takes input, so the toolbars, the time axis and
          the menus keep working while data loads or the server is down. */}
      {showLoading && (
        <div role="status" className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <div className="tv-floating-toolbar flex items-center gap-2 px-4 py-2.5 text-[14px] text-ink-muted"><Loader2 className="animate-spin text-ink-muted" size={18} /> Loading market data</div>
        </div>
      )}
      {dataNotice?.kind === "error" && (
        <div
          role="status"
          data-chart-data-error
          className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center px-4"
        >
          <div className="tv-floating-toolbar flex max-w-[360px] flex-col items-center gap-1 px-4 py-2.5 text-center text-[13px] text-ink-muted">
            <strong className="flex items-center gap-2 text-[14px] text-ink">
              <CloudOff size={18} className="shrink-0 text-ink-muted" /> Market data unavailable
            </strong>
            <span>{dataNotice.message}</span>
            {dataNotice.retrying && (
              <span className="flex items-center gap-1.5">
                <Loader2 className="animate-spin" size={14} /> Retrying automatically
              </span>
            )}
          </div>
        </div>
      )}

      <div data-chart-popup-bounds className="relative min-h-0 flex-1">
        <PriceChart
          candles={displayedCandles}
          indicatorsOverride={displayedIndicators}
          onLoadMoreHistory={benchmarkCandles ? undefined : loadOlderCandles}
          onReady={setMainChart}
          timeZone={chartTimeZone}
          replay={shownReplay}
        >
          {layers}
        </PriceChart>
        {mobileControls ? (
          <div data-mobile-chart-popup-stack className="mobile-chart-popup-stack">
            {mobileControls}
            <ReplayFloatingToolbar mobileHosted slot={slot} />
          </div>
        ) : (
          <ReplayFloatingToolbar slot={slot} />
        )}
        <RiskPanel />
      </div>

      <ChartTimeToolbar
        chart={mainChart}
        historyReady={historyReady}
        candles={displayedCandles}
        // The live history load only gates the toolbar while live candles own
        // the chart (same rule as the loading indicator).
        loading={loading && !benchmarkCandles && !replayOwnsChart}
        onLoadCandlesAroundTime={
          benchmarkCandles || replayOwnsChart ? undefined : loadCandlesAroundTime
        }
        onLoadHistoryFrom={
          benchmarkCandles || replayOwnsChart ? undefined : loadHistoryFrom
        }
        onTimeZoneChange={setChartTimeZone}
      />
    </div>
  );
}
