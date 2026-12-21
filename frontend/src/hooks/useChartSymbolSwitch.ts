"use client";
/**
 * Switches the chart's symbol or interval the way TradingView does: the
 * current chart stays on screen until the new window can be shown whole, then
 * candles and every indicator change in one frame. Without it the chart went
 * blank while the window loaded (~200-300 ms on production) and the indicator
 * panes stayed empty while the server computed them.
 *
 * Every symbol picker (watchlist, Symbol Search, mobile Markets and symbol
 * sheet) and every interval picker (toolbar interval menu, typed interval,
 * mobile interval bar) goes through these hooks. One switch is pending at a
 * time for the whole page: a later pick replaces an earlier one (a symbol
 * picked while an interval is pending keeps that interval, and the reverse),
 * and a symbol or interval change made another way drops it. Activating
 * another chart of the layout commits it to its chart first
 * (`commitPendingChartSwitch`).
 */
import { useCallback, useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { atom, useAtomValue, useStore } from "jotai";
import {
  activeIndicatorsAtom,
  hiddenChartLayersAtom,
  setCandlesAtom,
  setSymbolAtom,
  setTimeframeAtom,
  symbolAtom,
  timeframeAtom,
} from "@/store/chartStore";
import { activeLayoutIdAtom } from "@/store/layoutStore";
import { activeChartSlotAtom, syncActiveChartPaneAtom } from "@/store/replayLayoutStore";
import { prepareRangeHistory, whenChartWindowReady } from "@/services/market-data/chartHistoryPrefetch";
import { getMarketSymbol } from "@/services/market-data/symbols";
import { getMarketDataState } from "@/store/marketDataStore";
import { replayClientStore } from "@/store/replayClientStore";
import { getMarketDataService } from "@/services/market-data/MarketDataService";
import { isBackendFeed } from "@/services/market-data/backendFeeds";
import { getMainChart } from "@/components/chart/chartRegistry";
import { renderedIndicatorSeries } from "@/components/chart/indicatorOutputMerge";
import { initialHistoryBars } from "@/services/market-data/historyPolicy";
import { getCachedIndicatorRuntimeResult } from "@/services/indicatorRuntimeCache";
import { liveIndicatorRuntimeContext } from "@/services/indicatorRuntimePolicy";
import { indicatorSeriesDataForCandles, projectIndicatorPoints } from "@/services/indicatorSeriesProjection";
import type { Candle, Timeframe } from "@/types";

/**
 * Longest wait for the picked window and indicator results before the chart
 * switches anyway, with its loading state. A window takes ~150-300 ms on
 * production and the indicator results ~150-300 ms more.
 */
export const SWITCH_HOLD_MS = 700;
// A range keeps the current chart interactive while preparing its data.
// Allow a full indicator request (postComputation) before falling back.
const RANGE_PLOT_HOLD_MS = 8_000;

interface PendingSwitch {
  /** Symbol as picked (passed to `setSymbolAtom`) and its resolved id. */
  pick: string;
  symbol: string;
  timeframe: Timeframe;
  /**
   * Active chart (layout + slot), symbol and interval when the pick was made;
   * dropped if any changes. Two charts of a layout can show the same symbol
   * and interval, so the chart itself is part of the key.
   */
  fromChart: string;
  fromSymbol: string;
  fromTimeframe: Timeframe;
  /** Only the older pages of a zoomed-out window belong to this pick. */
  historyController?: AbortController;
}

type Store = ReturnType<typeof useStore>;

const pendingSwitchAtom = atom<PendingSwitch | null>(null);
let switchGeneration = 0;

/** The chart the global symbol / interval atoms belong to right now. */
const activeChartKeyAtom = atom((get) => `${get(activeLayoutIdAtom) ?? ""}:${get(activeChartSlotAtom)}`);

function sameChart(
  pending: PendingSwitch,
  chart: string,
  symbol: string,
  timeframe: Timeframe,
): boolean {
  return pending.fromChart === chart && pending.fromSymbol === symbol && pending.fromTimeframe === timeframe;
}

function chartIsUnchanged(store: Store, pending: PendingSwitch): boolean {
  return sameChart(pending, store.get(activeChartKeyAtom), store.get(symbolAtom), store.get(timeframeAtom));
}

const activePendingSwitchAtom = atom((get) => {
  const pending = get(pendingSwitchAtom);
  return pending && sameChart(pending, get(activeChartKeyAtom), get(symbolAtom), get(timeframeAtom))
    ? pending : null;
});

// Only notify a picker when its displayed selection changes. In particular,
// switching intervals should not render every symbol picker or the watchlist.
const pendingSymbolAtom = atom((get) => {
  const pending = get(activePendingSwitchAtom);
  return pending && pending.symbol !== pending.fromSymbol ? pending.symbol : null;
});
const shownTimeframeAtom = atom((get) => get(activePendingSwitchAtom)?.timeframe ?? get(timeframeAtom));

// Publish a warm interval in a single Jotai transaction. The keyed chart
// already reads the market cache during render, before useMarketData's
// passive effect. Don't paint the pre-catch-up window or notify other
// readers of a temporary empty chart. Cold windows keep the loading path.
const applySwitchAtom = atom(null, (get, set, pending: PendingSwitch, cached?: Candle[]) => {
  set(pendingSwitchAtom, null);
  const sameSymbol = pending.symbol === pending.fromSymbol;
  if (!sameSymbol) set(setSymbolAtom, pending.pick);
  if (pending.timeframe !== pending.fromTimeframe) set(setTimeframeAtom, pending.timeframe);
  if (cached?.length && get(symbolAtom) === pending.symbol) {
    set(setCandlesAtom, cached);
    // The first snapshot must already belong to the new pane interval.
    // Waiting for the workspace effect would also commit the layout twice.
    set(syncActiveChartPaneAtom, { symbol: pending.symbol, timeframe: get(timeframeAtom) });
  }
});

function applySwitch(store: Store, pending: PendingSwitch) {
  // A catch-up may publish a new bar to the market store. Do it before
  // entering the chart transaction so no nested write can flush it early.
  const { symbol, timeframe } = pending;
  let cached: Candle[] | undefined;
  if ((symbol !== pending.fromSymbol || timeframe !== pending.fromTimeframe) &&
      !replayClientStore.getState().snapshot) {
    const meta = getMarketSymbol(symbol);
    if (meta && isBackendFeed(meta.provider)) {
      const market = getMarketDataState();
      if (market.getCandles(meta.id, timeframe).length) {
        getMarketDataService().catchUpCachedSeries(meta.id, timeframe);
        cached = market.getCandles(meta.id, timeframe);
      }
    }
  }
  store.set(applySwitchAtom, pending, cached);
}

/**
 * Applies the switch pending on the active chart now, without waiting for its
 * window. Call it before another chart of the layout becomes active, so the
 * pick lands on the chart it was made for. Returns the chart's new symbol and
 * interval, null when nothing was pending.
 */
export function commitPendingChartSwitch(
  store: Store,
): { symbol: string; timeframe: Timeframe } | null {
  const pending = store.get(activePendingSwitchAtom);
  if (!pending) return null;
  pending.historyController?.abort();
  switchGeneration += 1;
  applySwitch(store, pending);
  return { symbol: store.get(symbolAtom), timeframe: store.get(timeframeAtom) };
}

function prepareSwitch(store: Store, symbol: string, timeframe: Timeframe, signal?: AbortSignal) {
  const indicators = store.get(hiddenChartLayersAtom).indicators
    ? []
    : store.get(activeIndicatorsAtom);
  return signal
    ? whenChartWindowReady(symbol, timeframe, RANGE_PLOT_HOLD_MS, indicators, signal, "range")
    : whenChartWindowReady(symbol, timeframe, SWITCH_HOLD_MS, indicators, undefined, "display");
}

// At eight or more picks per second a cached switch can redraw every pane
// between clicks. Let the first pick through immediately and coalesce only
// the rest of a burst. Initial history and calendar reads overlap this wait.
const RANGE_BURST_MS = 125;

function waitForRangeInput(signal: AbortSignal) {
  return new Promise<void>(resolve => {
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    }
    const timer = setTimeout(finish, RANGE_BURST_MS);
    signal.addEventListener("abort", finish, { once: true });
  });
}

// Only the active live toolbar owns a range. Route every symbol picker through
// that toolbar while the shortcut is pending or selected, including a second
// pick made before React has published the new interval.
const rangePickers = new WeakMap<Store, { chart: string; timeframe: Timeframe; select: (pick: string) => void }>();

export function useRangeSymbolPicker(timeframe: Timeframe | undefined, select: ((pick: string) => void) | null) {
  const store = useStore();
  useLayoutEffect(() => {
    if (!timeframe || !select) return;
    const picker = { chart: store.get(activeChartKeyAtom), timeframe, select };
    rangePickers.set(store, picker);
    return () => {
      if (rangePickers.get(store) === picker) rangePickers.delete(store);
    };
  }, [select, store, timeframe]);
}

/** Hover and pointer-down must warm the same interval the click will use. */
export function symbolPickTimeframe(store: Store) {
  const picker = rangePickers.get(store);
  return picker?.chart === store.get(activeChartKeyAtom) ? picker.timeframe : store.get(shownTimeframeAtom);
}

// A microtask or scheduler.yield() alone may still run before this paint.
// Start the atomic pane swap in a fresh task after the input frame. A newer
// pick or a background tab must never strand the wait on a suspended rAF.
function afterInputPaint(signal: AbortSignal) {
  if (signal.aborted || document.hidden) return;
  return new Promise<void>(resolve => {
    const frame = requestAnimationFrame(() => {
      if (globalThis.scheduler?.yield) void globalThis.scheduler.yield().then(finish);
      else window.setTimeout(finish, 0);
    });
    function finish() {
      cancelAnimationFrame(frame);
      signal.removeEventListener("abort", finish);
      document.removeEventListener("visibilitychange", finish);
      resolve();
    }
    signal.addEventListener("abort", finish, { once: true });
    document.addEventListener("visibilitychange", finish);
  });
}

function preparePanePaint(store: Store, symbol: string, timeframe: Timeframe, signal: AbortSignal) {
  if (store.get(hiddenChartLayersAtom).indicators) return;
  const configs = store.get(activeIndicatorsAtom).filter(item => item.visible !== false);
  if (configs.length < 2) return;
  const bars = getMarketDataState().getCandles(symbol, timeframe);
  const context = liveIndicatorRuntimeContext(symbol, timeframe, getMarketSymbol(symbol));
  // Populate the same immutable projection cache used by PriceChart before
  // its synchronous setData pass. A changed source will miss automatically.
  for (const config of configs) {
    const result = getCachedIndicatorRuntimeResult(config, bars, context);
    if (!result) continue;
    for (const series of renderedIndicatorSeries(result.series)) {
      if (series.extendToVisibleRange || series.drawing || series.data.length < 2) continue;
      projectIndicatorPoints(indicatorSeriesDataForCandles(series, bars), series.runStarts);
    }
  }
  return afterInputPaint(signal);
}

type ResolveRange = (ready: Promise<void> | null, symbol: string) => Promise<{ target: number | null; commit: () => void }>;

/**
 * A dated range also needs a backend calendar boundary. Prepare both in parallel
 * and publish the range and candles together. A later picker (even a pick
 * of the currently displayed interval) supersedes this request.
 */
export function useChartRangeSwitch() {
  const store = useStore();
  const lastPick = useRef(-Infinity);
  return useCallback((
    timeframe: Timeframe,
    signal: AbortSignal,
    resolve: ResolveRange,
    selection?: string,
  ) => {
    const now = performance.now();
    const rapid = now - lastPick.current < RANGE_BURST_MS;
    lastPick.current = now;
    return switchChartRange(store, timeframe, signal, resolve, rapid, selection);
  }, [store]);
}

async function switchChartRange(
  store: Store, timeframe: Timeframe, signal: AbortSignal,
  resolve: ResolveRange,
  rapid: boolean, selection?: string,
) {
  const generation = ++switchGeneration;
  const fromSymbol = store.get(symbolAtom);
  const base = store.get(activePendingSwitchAtom);
  base?.historyController?.abort();
  const pick = selection ?? base?.pick ?? fromSymbol;
  const symbol = getMarketSymbol(pick)?.id ?? pick;
  const fromTimeframe = store.get(timeframeAtom);
  const pending = {
    pick, symbol, timeframe, fromTimeframe, fromSymbol,
    fromChart: store.get(activeChartKeyAtom),
  };
  store.set(pendingSwitchAtom, symbol === fromSymbol ? null : pending);
  const current = () => !signal.aborted && generation === switchGeneration && chartIsUnchanged(store, pending);
  const backend = isBackendFeed(getMarketSymbol(symbol)?.provider);
  const ready = (timeframe === fromTimeframe && symbol === fromSymbol) || !backend ? null
    : whenChartWindowReady(symbol, timeframe, SWITCH_HOLD_MS, [], signal, "range");
  try {
    const [range] = await Promise.all([resolve(ready, symbol), ready, rapid && waitForRangeInput(signal)]);
    if (!current()) return;
    if (backend) {
      await prepareRangeHistory(symbol, timeframe, range.target, signal);
      if (!current()) return;
      // Prepare plots only once, against the same history the chart will show.
      const plots = prepareSwitch(store, symbol, timeframe, signal);
      if (plots) {
        await plots;
        // Split batch decoding from projection on cold windows.
        if (current() && globalThis.scheduler?.yield) await globalThis.scheduler.yield();
      }
      if (!current()) return;
      if (timeframe !== fromTimeframe || symbol !== fromSymbol) {
        const paint = preparePanePaint(store, symbol, timeframe, signal);
        if (paint) await paint;
      }
      if (!current() || !getMarketDataState().getCandles(symbol, timeframe).length) return;
    }
    flushSync(() => {
      range.commit();
      applySwitch(store, pending);
    });
  } finally {
    if (store.get(pendingSwitchAtom) === pending) store.set(pendingSwitchAtom, null);
  }
}

// A manual zoom cancels the shortcut, but its visible span can still be
// much wider than a cold window (e.g. 156 monthly bars vs a 60-bar seed).
// Prepare enough bars before autoscaling without reapplying a dropped fit.
function prepareSymbolWindow(store: Store, pending: PendingSwitch, generation: number) {
  const { symbol, timeframe, fromSymbol } = pending;
  if (symbol !== fromSymbol && !replayClientStore.getState().snapshot &&
      isBackendFeed(getMarketSymbol(symbol)?.provider)) {
    const range = getMainChart()?.timeScale().getVisibleLogicalRange();
    const count = range ? Math.ceil(range.to - range.from) : 0;
    if (count > initialHistoryBars(timeframe) && count > getMarketDataState().getCandles(symbol, timeframe).length) {
      const current = () => generation === switchGeneration && chartIsUnchanged(store, pending);
      pending.historyController = new AbortController();
      const { signal } = pending.historyController;
      return (async () => {
        await whenChartWindowReady(symbol, timeframe, SWITCH_HOLD_MS, [], signal, "range");
        if (!current()) return;
        await prepareRangeHistory(symbol, timeframe, null, signal, count);
        if (current()) await prepareSwitch(store, symbol, timeframe, signal);
      })().catch(() => {
        // On a failed history read the normal chart loader owns retries.
      });
    }
  }
  return prepareSwitch(store, symbol, timeframe);
}

/** Starts a held switch to `change` merged with the switch already pending. */
function startHeldSwitch(store: Store, change: { symbol?: string; timeframe?: Timeframe }) {
  const fromChart = store.get(activeChartKeyAtom);
  const picker = rangePickers.get(store);
  if (change.symbol && picker?.chart === fromChart && !replayClientStore.getState().snapshot &&
      isBackendFeed(getMarketSymbol(change.symbol)?.provider)) {
    picker.select(change.symbol);
    return;
  }
  const generation = ++switchGeneration;
  const fromSymbol = store.get(symbolAtom);
  const fromTimeframe = store.get(timeframeAtom);
  const base = store.get(activePendingSwitchAtom);
  base?.historyController?.abort();
  const pick = change.symbol ?? base?.pick ?? fromSymbol;
  const symbol = getMarketSymbol(pick)?.id ?? pick;
  const timeframe = change.timeframe ?? base?.timeframe ?? fromTimeframe;
  const pending: PendingSwitch = { pick, symbol, timeframe, fromChart, fromSymbol, fromTimeframe };
  const apply = () => applySwitch(store, pending);
  const ready = symbol === fromSymbol && timeframe === fromTimeframe
    ? null
    : prepareSymbolWindow(store, pending, generation);
  if (!ready) {
    apply();
    return;
  }
  store.set(pendingSwitchAtom, pending);
  void ready.then(() => {
    if (switchGeneration !== generation) return;
    // One synchronous commit: the chart swaps to the stored window with its
    // indicator results, and the cached-series effects run before the browser
    // paints (a promise callback would otherwise commit at default priority,
    // with its passive effects after a paint).
    flushSync(() => {
      if (chartIsUnchanged(store, pending)) {
        apply();
      } else {
        store.set(pendingSwitchAtom, null);
      }
    });
  });
}

/**
 * `switchSymbol(id)` starts a held switch; `pendingSymbol` is the symbol being
 * prepared (highlight it as the selection), null when none.
 */
export function useChartSymbolSwitch() {
  const store = useStore();
  const pendingSymbol = useAtomValue(pendingSymbolAtom);
  const switchSymbol = useCallback(
    (symbol: string) => startHeldSwitch(store, { symbol }),
    [store],
  );
  return { switchSymbol, pendingSymbol };
}

/**
 * `switchTimeframe(tf)` starts a held interval switch; `shownTimeframe` is the
 * interval to show as selected: the one being prepared, else the chart's.
 */
export function useChartTimeframeSwitch() {
  const store = useStore();
  const shownTimeframe = useAtomValue(shownTimeframeAtom);
  const switchTimeframe = useCallback(
    (timeframe: Timeframe) => startHeldSwitch(store, { timeframe }),
    [store],
  );
  return { switchTimeframe, shownTimeframe };
}
