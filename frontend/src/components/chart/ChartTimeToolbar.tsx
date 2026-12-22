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
  type FocusEvent,
  type MouseEvent,
} from "react";
import { createPortal } from "react-dom";
import { candleTimesUnchanged } from "@/services/indicatorSeriesWritePlan";
import type { IChartApi, UTCTimestamp } from "lightweight-charts";
import { Check } from "@/components/ui/icons";
import { useAtomValue, useSetAtom, useStore } from "jotai";
import { TF_SECONDS, type Candle } from "@/types";
import {
  chartTimeZoneAtom,
  exchangeTimeZoneAtom,
  setChartTimeZoneAtom,
  setCrosshairAtom,
  setTimeframeAtom,
  symbolAtom,
  timeframeAtom,
} from "@/store/chartStore";
import { useTerminalPlatform } from "@/hooks/useTerminalPlatform";
import {
  useChartRangeSwitch,
  useChartRangeWarmup,
  useRangeSymbolPicker,
  whenChartAtRest,
} from "@/hooks/useChartSymbolSwitch";
import { getMarketDataState } from "@/store/marketDataStore";
import { readAheadDelay } from "@/services/readAheadDelay";

import { quoteTimeSeconds } from "@/services/market-data/dailyChange";
import { cn } from "@/utils/cn";
import {
  CHART_TIME_ZONE_OPTIONS,
  barIndexAtTime,
  barLookupTime,
  canSelectGoToTime,
  centeredLogicalRange,
  chartTimeZoneToIntlTimeZone,
  customRangeLogicalRange,
  dateRangeLogicalRange,
  isSupportedChartTimeZone,
  formatDateInput,
  formatGoToMarkerLabel,
  formatUtcOffset,
  lastCandleIndexAtOrBefore,
  type ChartTimeZoneId,
  type ChartTimeZoneOption,
  type ElementAnchor,
} from "./chartTimeNavigation";
import { getChartViewportController } from "./chartViewportController";
import { createRangeWarmup, type RangeWarmup } from "./rangeWarmup";
import {
  getTimeNavigationCatalog,
  resolveTimeNavigationShortcut,
  type TimeNavigationCatalog,
  type TimeNavigationResolution,
  type TimeNavigationShortcut,
  type TimeRangeShortcut,
} from "@/services/api/resources/timeNavigationApi";
import type { LoadedGoToHistory } from "@/hooks/useMarketData";
import { ChartPopupSurface } from "./ChartPopupSurface";
import { GoToDateDialog, type GoToDialogMemory } from "./GoToDateDialog";
import { chartPlotLeft, chartPricePaneTop, chartPriceSeries } from "./chartRegistry";

type GoToMarkerState = {
  id: number;
  time: number;
  /** High of the bar the jump landed on: TradingView's chip points at it. */
  high: number;
};
type PendingShortcutState = {
  symbol: string;
  resolution: TimeNavigationResolution;
  signal: AbortSignal;
  /** switching: waiting for the interval; loading: paging older history. */
  phase: "switching" | "loading" | "ready";
  /** Oldest bar the chart must hold before the range is applied. */
  waitForFirst: number | null;
};
type PendingGoToNavigation = {
  id: number;
  requestedTime: number;
  resolvedTime: number;
};
type PendingRangeNavigation = {
  id: number;
  from: number;
  to: number;
  waitForFirst: number | null;
};
type ShortcutTooltipState = {
  text: string;
  left: number;
  top: number;
};

const TIME_ZONE_MENU_SIZE = { width: 250, height: 520 };
/** A quote this young says that its market trades now. */
const LIVE_QUOTE_SECONDS = 60;
/** The chart is at rest this long before every range is read ahead. */
const RANGE_REST_MS = 4_000;
/** Fallback when loaded history never reaches the requested start. */
const HISTORY_WAIT_FALLBACK_MS = 1500;
/** Bars shown around a Go to target when the chart has no visible range yet. */
const GO_TO_FALLBACK_SPAN_BARS = 120;
/** Gap between the bar high and the tip of the Go to chip arrow (measured). */
const GO_TO_CHIP_GAP_PX = 5;
const GO_TO_CHIP_ARROW_PX = 5;
const GO_TO_CHIP_MIN_TOP_PX = 48;

// The toolbar re-renders every second (clock), so the clock formatter is
// built once per time zone instead of on every render.
const clockFormats = new Map<string, Intl.DateTimeFormat>();

function formatClock(date: Date, timeZone?: string): string {
  const key = timeZone ?? "";
  let format = clockFormats.get(key);
  if (!format) {
    const options: Intl.DateTimeFormatOptions = {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    };
    if (timeZone) options.timeZone = timeZone;
    format = new Intl.DateTimeFormat(undefined, options);
    clockFormats.set(key, format);
  }
  return format.format(date);
}

function elementAnchorFromRect(rect: DOMRect): ElementAnchor {
  return {
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
  };
}

function floatingMenuPosition(anchor: ElementAnchor, size: typeof TIME_ZONE_MENU_SIZE) {
  const gap = 8;
  const maxLeft = window.innerWidth - size.width - gap;
  const maxTop = window.innerHeight - size.height - gap;
  return {
    left: Math.min(Math.max(anchor.right - size.width, gap), Math.max(gap, maxLeft)),
    top: Math.min(
      Math.max(anchor.top - size.height - gap, gap),
      Math.max(gap, maxTop),
    ),
  };
}

function clearChartCrosshair(chart: IChartApi, clearStoreCrosshair: () => void) {
  clearStoreCrosshair();
  chart.clearCrosshairPosition();
  window.requestAnimationFrame(() => chart.clearCrosshairPosition());
}

/** First and last bar times inside the visible chart range (Custom range defaults). */
function visibleCandleRange(
  chart: IChartApi | null,
  candles: Candle[],
): { from: number; to: number } | null {
  if (!chart || candles.length === 0) return null;
  let range: { from: number; to: number } | null = null;
  try {
    range = chart.timeScale().getVisibleLogicalRange();
  } catch {
    return null;
  }
  if (!range) return null;
  const last = candles.length - 1;
  const fromIndex = Math.min(Math.max(Math.ceil(range.from), 0), last);
  const toIndex = Math.min(Math.max(Math.floor(range.to), fromIndex), last);
  return { from: candles[fromIndex].time, to: candles[toIndex].time };
}

/** TradingView's "Go to" icon: a calendar with an arrow (28x28). */
function GoToDateIcon() {
  return (
    <svg viewBox="0 0 28 28" width="28" height="28" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M11 4h-1v2H7.5A2.5 2.5 0 0 0 5 8.5V13h1v-2h16v8.5c0 .83-.67 1.5-1.5 1.5H14v1h6.5a2.5 2.5 0 0 0 2.5-2.5v-11A2.5 2.5 0 0 0 20.5 6H18V4h-1v2h-6V4Zm6 4V7h-6v1h-1V7H7.5C6.67 7 6 7.67 6 8.5V10h16V8.5c0-.83-.67-1.5-1.5-1.5H18v1h-1Zm-5.15 10.15-3.5-3.5-.7.7L10.29 18H4v1h6.3l-2.65 2.65.7.7 3.5-3.5.36-.35-.36-.35Z"
      />
    </svg>
  );
}

function timeZoneOptionText(option: ChartTimeZoneOption, date: Date): string {
  if (!option.timeZone) return option.label;
  if (option.id === "UTC") return option.label;
  return `(${formatUtcOffset(date, option.timeZone)}) ${option.label}`;
}

function TimeZoneMenu({
  anchor,
  now,
  selected,
  onSelect,
  onClose,
}: {
  anchor: ElementAnchor | null;
  now: Date;
  selected: ChartTimeZoneId;
  onSelect: (timeZone: ChartTimeZoneId) => void;
  onClose: () => void;
}) {
  const mobile = useTerminalPlatform() === "mobile";
  const position = useMemo(
    () =>
      floatingMenuPosition(
        anchor ?? {
          left: window.innerWidth - 96,
          right: window.innerWidth - 8,
          top: window.innerHeight - 32,
          bottom: window.innerHeight,
        },
        TIME_ZONE_MENU_SIZE,
      ),
    [anchor],
  );

  return createPortal(
    <div data-chart-ui className="fixed inset-0 z-85">
      <ChartPopupSurface
        dragLabel="Move time zone menu"
        showDragHandle={mobile}
        dragHandleRole={mobile ? "menuitem" : undefined}
        resetKey={`${position.left}:${position.top}`}
        onDismiss={onClose}
        consumeOutsidePointerDown={mobile}
        data-chart-time-zone-menu
        role="menu"
        aria-label="Chart time zone"
        className={cn(
          "tv-menu fixed max-h-[min(520px,calc(100vh-48px))] w-[250px] overflow-y-auto",
          mobile && "mobile-chart-popup-portal",
        )}
        style={{
          left: position.left,
          top: position.top,
          maxHeight: "min(520px, calc(100dvh - 48px))",
        }}
        onMouseDown={(event) => event.stopPropagation()}
      >
        {CHART_TIME_ZONE_OPTIONS.map((option, index) => {
          const active = option.id === selected;
          const afterPinned = index === 1;
          return (
            <div key={option.id}>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => onSelect(option.id)}
                className={cn(
                  "tv-menu-item",
                  active && "text-ink",
                )}
              >
                <span className="tv-menu-icon">{active && <Check size={18} />}</span>
                <span className="truncate">{timeZoneOptionText(option, now)}</span>
              </button>
              {afterPinned && <div className="tv-menu-separator" />}
            </div>
          );
        })}
      </ChartPopupSurface>
    </div>,
    document.body,
  );
}

/**
 * Bottom chart toolbar: TradingView date ranges (1D ... All), Go to (Alt+G)
 * and the time-zone clock. Behaviour measured on tradingview.com 2026-12-04:
 * - a range switches to its interval, starts at the first bar of the range
 *   (trading-day boundary, resolved by the backend) and keeps the chart's
 *   right offset after the newest bar;
 * - the clicked range stays highlighted until the user pans/zooms, changes
 *   the interval or symbol, or uses Go to;
 * - Go to > Date centres the target bar at the current zoom and pins a grey
 *   chip above its high until the next chart interaction;
 * - Go to > Custom range shows exactly the chosen bars.
 */
// Only bar times affect navigation. Compare them here so changing intervals
// does not require a render-phase state update and restart of ChartArea.
export const ChartTimeToolbar = memo(ChartTimeToolbarView, (previous, next) =>
  previous.chart === next.chart &&
  previous.loading === next.loading &&
  previous.historyReady === next.historyReady &&
  previous.onLoadCandlesAroundTime === next.onLoadCandlesAroundTime &&
  previous.onLoadHistoryFrom === next.onLoadHistoryFrom &&
  previous.onTimeZoneChange === next.onTimeZoneChange &&
  candleTimesUnchanged(previous.candles, next.candles));

function ChartTimeToolbarView({
  chart,
  historyReady,
  candles,
  loading,
  onLoadCandlesAroundTime,
  onLoadHistoryFrom,
  onTimeZoneChange,
}: {
  chart: IChartApi | null;
  historyReady: boolean;
  /** Bars on screen; only their times are current (a tick keeps the array). */
  candles: Candle[];
  /**
   * History of the series on screen is loading. The owner decides: a live
   * symbol load does not concern fixture or Replay candles.
   */
  loading: boolean;
  onLoadCandlesAroundTime?: (time: number) => Promise<LoadedGoToHistory>;
  /** Page older history back to `time` (`null` = all); returns the oldest bar time. */
  onLoadHistoryFrom?: (time: number | null, signal?: AbortSignal) => Promise<number | null>;
  onTimeZoneChange?: (timeZone: string | undefined) => void;
}) {
  const [now, setNow] = useState(() => new Date());
  const [goToOpen, setGoToOpen] = useState(false);
  const [goToVisibleRange, setGoToVisibleRange] =
    useState<{ from: number; to: number } | null>(null);
  const [goToMemory, setGoToMemory] = useState<GoToDialogMemory | null>(null);
  const [timeZoneOpen, setTimeZoneOpen] = useState(false);
  const [timeZoneAnchor, setTimeZoneAnchor] = useState<ElementAnchor | null>(null);
  const timeZoneId = useAtomValue(chartTimeZoneAtom);
  const setTimeZoneId = useSetAtom(setChartTimeZoneAtom);
  const setExchangeTimeZone = useSetAtom(exchangeTimeZoneAtom);
  const [goToMarker, setGoToMarker] = useState<GoToMarkerState | null>(null);
  const clearGoToMarker = useCallback(() => setGoToMarker(null), []);
  const [pendingGoToNavigation, setPendingGoToNavigation] =
    useState<PendingGoToNavigation | null>(null);
  const [pendingRange, setPendingRange] =
    useState<PendingRangeNavigation | null>(null);
  const [activeShortcut, setActiveShortcut] =
    useState<TimeRangeShortcut | null>(null);
  const [navigationCatalog, setNavigationCatalog] =
    useState<TimeNavigationCatalog | null>(null);
  const [pendingShortcut, setPendingShortcut] =
    useState<PendingShortcutState | null>(null);
  const [tooltipState, setTooltipState] =
    useState<ShortcutTooltipState | null>(null);
  const shortcutController = useRef<AbortController | null>(null);
  const [preparing, setPreparing] = useState<TimeRangeShortcut | null>(null);
  const rangeCache = useRef(new Map<TimeRangeShortcut, { day: string; resolution: Promise<TimeNavigationResolution> }>());
  const newestSeen = useRef<{ symbol: string; time: number } | null>(null);
  const store = useStore();
  const rangeWarmup = useRef<RangeWarmup<TimeRangeShortcut> | null>(null);
  const pointedRange = useRef<TimeRangeShortcut | null>(null);
  const switchRange = useChartRangeSwitch();
  const goToTriggerRef = useRef<HTMLButtonElement>(null);
  const symbol = useAtomValue(symbolAtom);
  const timeframe = useAtomValue(timeframeAtom);
  const setCrosshair = useSetAtom(setCrosshairAtom);
  const setTimeframe = useSetAtom(setTimeframeAtom);
  const backendExchangeTimeZone = navigationCatalog?.timeZone?.exchange;
  /** Zone the backend stamps bars in (MT5: UTC); daily bars sit at its midnight. */
  const dataTimeZone = navigationCatalog?.timeZone?.data ?? "UTC";
  const activeTimeZone = chartTimeZoneToIntlTimeZone(
    timeZoneId,
    backendExchangeTimeZone,
  );
  const intraday = TF_SECONDS[timeframe] < TF_SECONDS["1D"];

  // Only a market change prepared by this shortcut keeps its highlight.
  const [seenMarket, setSeenMarket] = useState({ symbol, timeframe });
  if (seenMarket.symbol !== symbol || seenMarket.timeframe !== timeframe) {
    setSeenMarket({ symbol, timeframe });
    setGoToMarker(null);
    setPendingGoToNavigation(null);
    setPendingRange(null);
    const shortcutSwitch =
      pendingShortcut?.symbol === symbol &&
      pendingShortcut.resolution.timeframe === timeframe;
    if (!shortcutSwitch) {
      setActiveShortcut(null);
      setPendingShortcut(null);
    }
  }

  useEffect(() => {
    // resolvedChartTimeZoneAtom derives from this plus the chart zone id; an
    // unknown exchange zone falls back to the browser zone, as the chart does.
    setExchangeTimeZone(
      backendExchangeTimeZone && isSupportedChartTimeZone(backendExchangeTimeZone)
        ? backendExchangeTimeZone
        : undefined,
    );
  }, [backendExchangeTimeZone, setExchangeTimeZone]);

  useEffect(() => {
    onTimeZoneChange?.(activeTimeZone);
  }, [activeTimeZone, onTimeZoneChange]);

  useEffect(() => {
    let cancelled = false;
    getTimeNavigationCatalog()
      .then((catalog) => {
        if (!cancelled) setNavigationCatalog(catalog);
      })
      .catch(() => {
        if (!cancelled) setNavigationCatalog(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const cancelShortcut = useCallback(() => {
    shortcutController.current?.abort();
    setPreparing(null);
    setPendingShortcut(null);
    setActiveShortcut(null);
  }, []);

  useEffect(() => () => shortcutController.current?.abort(), [chart]);

  // A late history page must not undo a pan or zoom.
  useEffect(() => {
    const viewport = getChartViewportController(chart);
    if (!viewport) return;
    return viewport.subscribeUserIntent(cancelShortcut);
  }, [cancelShortcut, chart]);

  const openGoTo = useCallback(() => {
    cancelShortcut();
    setGoToVisibleRange(visibleCandleRange(chart, candles));
    setGoToOpen(true);
  }, [cancelShortcut, candles, chart]);

  useEffect(() => {
    const hotkey = navigationCatalog?.goTo.hotkey;
    if (!hotkey) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() !== hotkey.key.toLowerCase() ||
        event.altKey !== hotkey.altKey ||
        !chart ||
        loading ||
        candles.length === 0
      ) {
        return;
      }
      event.preventDefault();
      openGoTo();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [candles.length, chart, loading, navigationCatalog, openGoTo]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const applyShortcutViewport = useCallback(
    (resolution: TimeNavigationResolution, data: Candle[]) => {
      if (!chart || data.length === 0) return;
      const viewport = getChartViewportController(chart);
      if (!viewport) return;
      const lastIndex = data.length - 1;
      const intervalSec = TF_SECONDS[resolution.timeframe];
      const fromIndex =
        resolution.mode === "all"
          ? 0
          : resolution.from == null
            ? lastIndex
            : barIndexAtTime(
                data,
                barLookupTime(resolution.from, intervalSec, backendExchangeTimeZone, dataTimeZone),
                intervalSec,
              ) ?? lastIndex;
      viewport.setLogicalRange(
        dateRangeLogicalRange(
          fromIndex,
          lastIndex,
          chart.timeScale().options().rightOffset,
        ),
        "date-range",
      );
    },
    [backendExchangeTimeZone, chart, dataTimeZone],
  );

  // Step 1: once the shortcut's interval is live, page older history back to
  // the start of the range (All: as far as the history goes).
  useEffect(() => {
    if (
      !pendingShortcut ||
      pendingShortcut.phase !== "switching" ||
      pendingShortcut.signal.aborted ||
      (onLoadHistoryFrom && !historyReady) ||
      pendingShortcut.resolution.timeframe !== timeframe ||
      loading ||
      candles.length === 0
    ) {
      return;
    }
    const request = pendingShortcut;
    const from = request.resolution.from;
    const target =
      request.resolution.mode === "all" || from == null
        ? null
        : barLookupTime(
            from,
            TF_SECONDS[request.resolution.timeframe],
            backendExchangeTimeZone,
            dataTimeZone,
          );
    const covered = target != null && candles[0].time <= target;
    const loadHistory = onLoadHistoryFrom;
    const update = (patch: Partial<PendingShortcutState>) =>
      setPendingShortcut((current) =>
        current?.signal === request.signal ? { ...current, ...patch } : current,
      );
    if (covered || !loadHistory) {
      // The layout effect already fitted this window before paint.
      setPendingShortcut(current => current === request ? null : current);
      return;
    }
    update({ phase: "loading" });
    loadHistory(target, request.signal)
      .then((first) => update({ phase: "ready", waitForFirst: first }))
      .catch(() => update({ phase: "ready", waitForFirst: null }));
  }, [backendExchangeTimeZone, candles, dataTimeZone, historyReady, loading, onLoadHistoryFrom, pendingShortcut, timeframe]);

  // PriceChart has already written these candles in its layout effect. Fit
  // before the first paint and supersede its deferred market/prepend reset.
  // Phase transitions without a new window must not fit the chart again.
  const resolution = pendingShortcut?.resolution;
  const shortcutSignal = pendingShortcut?.signal;
  useLayoutEffect(() => {
    if (!chart || !resolution || shortcutSignal?.aborted || loading ||
        resolution.timeframe !== timeframe || !candles.length) return;
    applyShortcutViewport(resolution, candles);
  }, [applyShortcutViewport, candles, chart, loading, resolution, shortcutSignal, timeframe]);

  useEffect(() => {
    if (pendingShortcut?.phase !== "ready" || !candles.length) return;
    const finish = () => setPendingShortcut(current => current === pendingShortcut ? null : current);
    if (pendingShortcut.waitForFirst != null && candles[0].time > pendingShortcut.waitForFirst) {
      const timer = window.setTimeout(finish, HISTORY_WAIT_FALLBACK_MS);
      return () => window.clearTimeout(timer);
    }
    finish();
  }, [candles, pendingShortcut]);

  const resolveRange = async (
    shortcut: TimeNavigationShortcut,
    ready: Promise<void> | null,
    destination: string,
    signal: AbortSignal,
  ): Promise<TimeNavigationResolution> => {
    // ResolveIn("All") has no calendar boundary. The backend catalog
    // already supplied the complete answer, even in Replay.
    if (shortcut.id === "All") {
      return { shortcut: shortcut.id, timeframe: shortcut.timeframe, tooltip: shortcut.tooltip, mode: "all" };
    }
    let anchor = candles.at(-1)?.time;
    if (!anchor) throw new Error("Missing chart candles");
    if (onLoadHistoryFrom) {
      // All/5Y candles are stamped at month/week OPEN. Using that as
      // today's date can turn 1D into weeks of paginated minute bars.
      const market = getMarketDataState();
      // A different market may be in another session. Never anchor the
      // destination's range to the previous symbol's monthly candle.
      const quote = market.getQuote(destination);
      const tick = quote && Math.floor(quoteTimeSeconds(quote));
      // A market that quotes right now is in its newest bar: no need to wait
      // for the window that holds it.
      const live = tick != null && Math.abs(Date.now() / 1000 - tick) < LIVE_QUOTE_SECONDS;
      if (destination !== symbol && live) anchor = tick;
      else if (destination !== symbol) {
        await ready;
        const newest = market.getCandles(destination, shortcut.timeframe).at(-1);
        if (!newest) throw new Error("Missing destination candles");
        anchor = newest.time;
      }
      if (tick && tick > anchor) anchor = tick;
      else if (destination === symbol && (timeframe === "1W" || timeframe === "1M")) {
        await ready;
        anchor = Math.max(anchor, market.getCandles(symbol, shortcut.timeframe).at(-1)?.time ?? 0);
      }
      // Without a quote, a week or month bar would move "today" back to its open.
      const seen = newestSeen.current;
      if (seen?.symbol === destination) anchor = Math.max(anchor, seen.time);
      newestSeen.current = { symbol: destination, time: anchor };
    }
    signal.throwIfAborted();
    // The backend resolves from the exchange calendar date. Only the
    // start is used for the viewport. Keep one result per button.
    const zone = backendExchangeTimeZone && isSupportedChartTimeZone(backendExchangeTimeZone)
      ? backendExchangeTimeZone : "UTC";
    const day = zone + "/" + formatDateInput(anchor * 1000, zone);
    const cache = rangeCache.current;
    let entry = cache.get(shortcut.id);
    if (entry?.day !== day) {
      // Shared by every pick of this range, so no single pick may abort it.
      const started = { day, resolution: resolveTimeNavigationShortcut(shortcut.id, anchor) };
      started.resolution.catch(() => {
        if (cache.get(shortcut.id) === started) cache.delete(shortcut.id);
      });
      cache.set(shortcut.id, started);
      entry = started;
    }
    const result = await entry.resolution;
    signal.throwIfAborted();
    if (result.timeframe !== shortcut.timeframe) throw new Error("Shortcut catalog changed");
    return result;
  };

  /** Oldest bar time the range shows; null = as far as the history goes. */
  const rangeTarget = (resolution: TimeNavigationResolution) =>
    resolution.mode === "all" || resolution.from == null ? null
      : barLookupTime(resolution.from, TF_SECONDS[resolution.timeframe], backendExchangeTimeZone, dataTimeZone);

  const jumpShortcut = async (shortcut: TimeNavigationShortcut, pick?: string) => {
    if (!chart || !candles.at(-1)?.time) return;
    rangeWarmup.current?.yieldTo(shortcut.id);
    shortcutController.current?.abort();
    const controller = new AbortController();
    shortcutController.current = controller;
    const { signal } = controller;
    setPreparing(shortcut.id);
    setPendingShortcut(null);

    const prepare = async (ready: Promise<void> | null, destination: string) => {
      const result = await resolveRange(shortcut, ready, destination, signal);
      signal.throwIfAborted();
      const commit = () => {
        setPreparing(null);
        setActiveShortcut(shortcut.id);
        setGoToMarker(null);
        setPendingGoToNavigation(null);
        setPendingRange(null);
        setPendingShortcut({ symbol: destination, resolution: result, signal, phase: "switching", waitForFirst: null });
        clearChartCrosshair(chart, () => setCrosshair(null));
      };
      return { target: rangeTarget(result), commit };
    };
    try {
      if (onLoadHistoryFrom) {
        await switchRange(shortcut.timeframe, signal, prepare, pick);
      } else {
        // Fixture and Replay own their own clock and bars.
        const { commit } = await prepare(null, symbol);
        if (!signal.aborted) {
          commit();
          if (shortcut.timeframe !== timeframe) setTimeframe(shortcut.timeframe);
        }
      }
    } catch {
      // A failed or cancelled lookup leaves the displayed interval intact.
      controller.abort();
    }
    if (shortcutController.current === controller) setPreparing(null);
  };

  const warmRange = useChartRangeWarmup();
  const warmShortcut = (shortcut: TimeNavigationShortcut, signal: AbortSignal, destination?: string) =>
    warmRange(shortcut.timeframe, signal, async (ready, target) =>
      rangeTarget(await resolveRange(shortcut, ready, target, signal)), destination);
  const selectedRange = navigationCatalog?.shortcuts.find(item => item.id === (preparing ?? activeShortcut));
  useRangeSymbolPicker(
    selectedRange?.timeframe,
    selectedRange && onLoadHistoryFrom && chart && candles.length > 0
      ? pick => void jumpShortcut(selectedRange, pick)
      : null,
    (destination, signal) => selectedRange ? warmShortcut(selectedRange, signal, destination) : Promise.resolve(),
  );

  // Read ahead while the pointer is on the bar: the range under it first, then
  // its neighbours. A click joins those reads instead of starting them.
  // At rest it reads them too: a touch screen has no pointer to announce a pick.
  const warmPointed = useEffectEvent((id: TimeRangeShortcut, signal: AbortSignal): Promise<void> => {
    const shortcut = navigationCatalog?.shortcuts.find(item => item.id === id);
    return shortcut ? warmShortcut(shortcut, signal) : Promise.resolve();
  });
  const canWarmRanges = Boolean(chart && onLoadHistoryFrom && historyReady && !loading);
  // Where each range starts is a small answer that costs a whole round trip, two
  // with the CORS preflight. Known before the pick, it lets the older bars load
  // beside the window.
  const resolveStarts = useEffectEvent(async (signal: AbortSignal) => {
    const [first, ...others] = navigationCatalog?.shortcuts.filter((item) => item.id !== "All") ?? [];
    if (!first) return;
    const resolveStart = (shortcut: TimeNavigationShortcut) =>
      resolveRange(shortcut, null, symbol, signal).catch(() => undefined);
    // The others go out under the preflight of the first.
    await resolveStart(first);
    if (!signal.aborted) await Promise.all(others.map(resolveStart));
  });
  useEffect(() => {
    if (!canWarmRanges || !navigationCatalog) return;
    const controller = new AbortController();
    void resolveStarts(controller.signal);
    return () => controller.abort();
  }, [canWarmRanges, navigationCatalog, symbol]);
  useEffect(() => {
    if (!canWarmRanges || !navigationCatalog) return;
    const warmup = createRangeWarmup(
      navigationCatalog.shortcuts.map(item => item.id),
      (id, signal) => warmPointed(id, signal),
      { restMs: readAheadDelay(symbol, RANGE_REST_MS), idle: () => whenChartAtRest(store) },
    );
    rangeWarmup.current = warmup;
    // A pick changed the interval under a pointer that is still on the bar.
    if (pointedRange.current) warmup.point(pointedRange.current);
    return () => {
      warmup.dispose();
      if (rangeWarmup.current === warmup) rangeWarmup.current = null;
    };
  }, [canWarmRanges, navigationCatalog, store, symbol, timeframe]);
  const leaveRanges = () => {
    pointedRange.current = null;
    rangeWarmup.current?.leave();
  };

  const showShortcutTooltip = (
    event:
      | MouseEvent<HTMLButtonElement>
      | FocusEvent<HTMLButtonElement>,
    shortcut: TimeNavigationShortcut,
  ) => {
    const rect = event.currentTarget.getBoundingClientRect();
    pointedRange.current = shortcut.id;
    rangeWarmup.current?.point(shortcut.id);
    setTooltipState({
      text: shortcut.tooltip,
      left: rect.left + rect.width / 2,
      top: rect.top - 4,
    });
  };

  const closeGoTo = useCallback(() => {
    setGoToOpen(false);
    window.requestAnimationFrame(() => goToTriggerRef.current?.focus());
  }, []);

  // TradingView lands on the bar that contains the time (09:15 on 1H shows
  // the 09:00 bar, measured 2026-12-04); a session gap falls to the next bar.
  const requestGoToNavigation = useCallback(async (requested: number) => {
    const intervalSec = TF_SECONDS[timeframe];
    const requestedTime = barLookupTime(requested, intervalSec, activeTimeZone, dataTimeZone);
    let resolvedTime: number | undefined;
    if (candles.length > 0 && requestedTime >= candles[0].time) {
      const index = barIndexAtTime(candles, requestedTime, intervalSec);
      resolvedTime = index == null ? undefined : candles[index]?.time;
    }

    if (resolvedTime == null) {
      if (!onLoadCandlesAroundTime) {
        throw new Error("The selected date is outside the loaded chart history");
      }
      const loaded = await onLoadCandlesAroundTime(requestedTime);
      resolvedTime = loaded.resolvedTime;
    }

    if (!Number.isFinite(resolvedTime)) {
      throw new Error("No tradable candle exists at or after the selected time");
    }
    setPendingRange(null);
    setPendingGoToNavigation({
      id: Date.now(),
      requestedTime,
      resolvedTime,
    });
  }, [activeTimeZone, candles, dataTimeZone, onLoadCandlesAroundTime, timeframe]);

  const requestRangeNavigation = useCallback(
    async (from: number, to: number) => {
      let waitForFirst: number | null = null;
      const first = candles[0]?.time;
      if ((first == null || first > from) && onLoadHistoryFrom) {
        waitForFirst = await onLoadHistoryFrom(from);
      }
      setPendingGoToNavigation(null);
      setGoToMarker(null);
      setPendingRange({ id: Date.now(), from, to, waitForFirst });
    },
    [candles, onLoadHistoryFrom],
  );

  // Go to > Date: centre the target bar at the current zoom (TradingView keeps
  // the bar spacing) and pin the chip above it.
  useEffect(() => {
    if (!chart || !pendingGoToNavigation) return;
    if (!candles.some((candle) => candle.time === pendingGoToNavigation.resolvedTime)) return;
    // History loaded around the time resolves to the first bar at or after it;
    // re-resolve to the bar containing the requested time.
    const index =
      barIndexAtTime(candles, pendingGoToNavigation.requestedTime, TF_SECONDS[timeframe]) ??
      candles.findIndex((candle) => candle.time === pendingGoToNavigation.resolvedTime);
    const viewport = getChartViewportController(chart);
    if (!viewport) return;

    let current: { from: number; to: number } | null = null;
    try {
      current = chart.timeScale().getVisibleLogicalRange();
    } catch {
      current = null;
    }
    viewport.setLogicalRange(
      centeredLogicalRange(index, current, GO_TO_FALLBACK_SPAN_BARS),
      "time-navigation",
    );
    setGoToMarker({
      id: pendingGoToNavigation.id,
      time: candles[index].time,
      // The array follows bar times only: read the forming bar's high live.
      high: liveBarHigh(chart, index) ?? candles[index].high,
    });
    clearChartCrosshair(chart, () => setCrosshair(null));
    setActiveShortcut(null);
    setPendingGoToNavigation(null);
  }, [candles, chart, pendingGoToNavigation, setCrosshair, timeframe]);

  // Go to > Custom range: exactly the selected bars.
  useEffect(() => {
    if (!chart || !pendingRange || candles.length === 0) return;
    const request = pendingRange;
    if (request.waitForFirst != null && candles[0].time > request.waitForFirst) {
      const timer = window.setTimeout(
        () =>
          setPendingRange((current) =>
            current?.id === request.id ? { ...current, waitForFirst: null } : current,
          ),
        HISTORY_WAIT_FALLBACK_MS,
      );
      return () => window.clearTimeout(timer);
    }
    const data = candles;
    const frame = window.requestAnimationFrame(() => {
      const viewport = getChartViewportController(chart);
      if (!viewport) return;
      const lastIndex = data.length - 1;
      const intervalSec = TF_SECONDS[timeframe];
      const lookup = (time: number) =>
        barLookupTime(time, intervalSec, activeTimeZone, dataTimeZone);
      const startIndex = barIndexAtTime(data, lookup(request.from), intervalSec) ?? lastIndex;
      const endIndex = lastCandleIndexAtOrBefore(data, lookup(request.to)) ?? startIndex;
      viewport.setLogicalRange(
        customRangeLogicalRange(startIndex, Math.max(startIndex, endIndex)),
        "time-navigation",
      );
      clearChartCrosshair(chart, () => setCrosshair(null));
      setActiveShortcut(null);
      setPendingRange((current) => (current?.id === request.id ? null : current));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeTimeZone, candles, chart, dataTimeZone, pendingRange, setCrosshair, timeframe]);

  const openTimeZoneMenu = (event: MouseEvent<HTMLButtonElement>) => {
    setTimeZoneAnchor(elementAnchorFromRect(event.currentTarget.getBoundingClientRect()));
    setTimeZoneOpen(true);
  };

  const navigationDisabled = !chart || loading || candles.length === 0;

  return (
    <>
      <div className="chart-time-toolbar flex h-[38px] shrink-0 items-center border-t border-terminal-border bg-terminal-panel pl-2 pr-1.5 text-[14px] text-ink-muted">
        <div className="flex min-w-0 items-center overflow-x-auto" data-name="date-ranges" onMouseLeave={leaveRanges}>
          {(navigationCatalog?.shortcuts ?? []).map((shortcut) => (
            <button
              key={shortcut.id}
              type="button"
              data-name={`date-range-tab-${shortcut.id}`}
              aria-pressed={activeShortcut === shortcut.id}
              aria-busy={preparing === shortcut.id}
              disabled={navigationDisabled}
              onClick={() => void jumpShortcut(shortcut)}
              onMouseEnter={(event) => showShortcutTooltip(event, shortcut)}
              onMouseLeave={() => setTooltipState(null)}
              onFocus={(event) => {
                // Pointer entry already placed the tooltip. Measuring again
                // during focus forces layout just before the chart switch.
                if (event.currentTarget.matches(":focus-visible")) showShortcutTooltip(event, shortcut);
              }}
              onBlur={() => setTooltipState(current =>
                current?.text === shortcut.tooltip ? null : current)}
              className="chart-range-button"
            >
              <span>{shortcut.id}</span>
            </button>
          ))}
          <div className="chart-range-separator" aria-hidden="true" />
          <button
            ref={goToTriggerRef}
            type="button"
            data-name="go-to-date"
            disabled={navigationDisabled}
            aria-label="Go to"
            onClick={openGoTo}
            onMouseEnter={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              setTooltipState({
                text: "Go to",
                left: rect.left + rect.width / 2,
                top: rect.top - 4,
              });
            }}
            onMouseLeave={() => setTooltipState(null)}
            className="chart-range-button chart-range-button-icon"
          >
            <GoToDateIcon />
          </button>
        </div>
        <button
          type="button"
          aria-label="Select time zone"
          title="Time zone"
          onClick={openTimeZoneMenu}
          className="ml-auto hidden h-7 shrink-0 rounded-[4px] px-2 text-ink transition-colors hover:bg-terminal-hover sm:block"
        >
          {formatClock(now, activeTimeZone)} {formatUtcOffset(now, activeTimeZone)}
        </button>
      </div>
      {timeZoneOpen && (
        <TimeZoneMenu
          anchor={timeZoneAnchor}
          now={now}
          selected={timeZoneId}
          onSelect={(next) => {
            setTimeZoneId(next);
            setTimeZoneOpen(false);
          }}
          onClose={() => setTimeZoneOpen(false)}
        />
      )}
      {goToOpen && chart && (
        <GoToDateDialog
          timeZone={activeTimeZone}
          allowSpecificTime={canSelectGoToTime(
            timeframe,
            navigationCatalog?.goTo.specificTimeTimeframes ?? [],
          )}
          memory={goToMemory}
          visibleRange={goToVisibleRange}
          onApplyDate={requestGoToNavigation}
          onApplyRange={requestRangeNavigation}
          onRemember={setGoToMemory}
          onClose={closeGoTo}
        />
      )}
      {chart && goToMarker && (
        <GoToJumpMarker
          key={goToMarker.id}
          chart={chart}
          marker={goToMarker}
          timeZone={activeTimeZone}
          withTime={intraday}
          onDone={clearGoToMarker}
        />
      )}
      {tooltipState &&
        createPortal(
          <div
            data-chart-ui
            role="tooltip"
            className="chart-range-tooltip"
            style={{ left: tooltipState.left, top: tooltipState.top }}
          >
            {tooltipState.text}
          </div>,
          document.body,
        )}
    </>
  );
}

/** Viewport position of the Go to chip above the marker bar, or null when it is off the plot. */
function goToChipPosition(
  chart: IChartApi,
  chartElement: HTMLElement,
  time: number,
  high: number,
): { left: number; top: number } | null {
  const x = chart.timeScale().timeToCoordinate(time as UTCTimestamp);
  const priceY = chartPriceSeries(chart)?.priceToCoordinate(high);
  const y = priceY == null ? null : priceY + chartPricePaneTop(chart);
  if (x == null || y == null) return null;
  const rect = chartElement.getBoundingClientRect();
  return {
    left: Math.round(rect.left + chartPlotLeft(chart) + x),
    top: Math.round(
      rect.top +
        Math.max(GO_TO_CHIP_MIN_TOP_PX, y - GO_TO_CHIP_GAP_PX - GO_TO_CHIP_ARROW_PX),
    ),
  };
}

/**
 * Grey chip TradingView pins above the bar a Go to jump lands on (#555,
 * arrow 5px above the high). It stays until the user touches the chart.
 */
function GoToJumpMarker({
  chart,
  marker,
  timeZone,
  withTime,
  onDone,
}: {
  chart: IChartApi;
  marker: GoToMarkerState;
  timeZone?: string;
  withTime: boolean;
  onDone: () => void;
}) {
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    let frame = 0;
    let disposed = false;
    let lastKey = "";
    const chartElement = chart.chartElement();
    const chartScope = chartElement.parentElement ?? chartElement;

    const dismissOnChartInteraction = () => {
      if (!disposed) onDone();
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismissOnChartInteraction();
    };

    // Follow the bar every frame (price autoscale, live ticks, resize) and
    // only re-render when the pixel position changes.
    const project = () => {
      if (disposed) return;
      let next: { left: number; top: number } | null = null;
      try {
        next = goToChipPosition(chart, chartElement, marker.time, marker.high);
      } catch {
        next = null;
      }
      const key = next ? `${next.left}:${next.top}` : "";
      if (key !== lastKey) {
        lastKey = key;
        setPosition(next);
      }
      frame = window.requestAnimationFrame(project);
    };

    frame = window.requestAnimationFrame(project);
    // Listen on the chart wrapper, not only the Lightweight Charts element:
    // drawing canvases and overlays sit above the chart as siblings.
    chartScope.addEventListener("pointerdown", dismissOnChartInteraction, true);
    chartScope.addEventListener("wheel", dismissOnChartInteraction, {
      capture: true,
      passive: true,
    });
    chartScope.addEventListener("touchstart", dismissOnChartInteraction, {
      capture: true,
      passive: true,
    });
    window.addEventListener("keydown", dismissOnEscape, true);
    return () => {
      disposed = true;
      window.cancelAnimationFrame(frame);
      chartScope.removeEventListener("pointerdown", dismissOnChartInteraction, true);
      chartScope.removeEventListener("wheel", dismissOnChartInteraction, true);
      chartScope.removeEventListener("touchstart", dismissOnChartInteraction, true);
      window.removeEventListener("keydown", dismissOnEscape, true);
    };
  }, [chart, marker.high, marker.time, onDone]);

  if (!position) return null;

  return createPortal(
    <div
      data-chart-ui
      data-go-to-chip
      className="chart-go-to-chip pointer-events-none fixed z-80"
      style={{ left: position.left, top: position.top }}
    >
      {formatGoToMarkerLabel(marker.time, timeZone, withTime)}
    </div>,
    document.body,
  );
}

/** High of the bar at `index` as plotted now (the candles prop skips ticks). */
function liveBarHigh(chart: IChartApi, index: number): number | undefined {
  const bar = chartPriceSeries(chart)?.dataByIndex(index) as { high?: number } | null | undefined;
  return typeof bar?.high === "number" ? bar.high : undefined;
}
