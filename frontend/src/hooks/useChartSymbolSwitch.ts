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
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { atom, useAtomValue, useStore } from "jotai";
import {
  activeIndicatorsAtom,
  hiddenChartLayersAtom,
  loadingAtom,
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
import { indicatorContextBars, liveIndicatorRuntimeContext } from "@/services/indicatorRuntimePolicy";
import { indicatorSeriesDataForCandles, projectIndicatorPoints } from "@/services/indicatorSeriesProjection";
import { readAheadDelay } from "@/services/readAheadDelay";
import { whenIdle } from "@/services/whenIdle";
import type { Candle, IndicatorConfig, Timeframe } from "@/types";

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

/** The indicators the chart draws. */
export function shownIndicators(store: Store): readonly IndicatorConfig[] {
  return store.get(hiddenChartLayersAtom).indicators ? [] : store.get(activeIndicatorsAtom);
}

function prepareSwitch(store: Store, symbol: string, timeframe: Timeframe, signal?: AbortSignal) {
  const indicators = shownIndicators(store);
  return signal
    ? whenChartWindowReady(symbol, timeframe, RANGE_PLOT_HOLD_MS, indicators, signal, "range")
    : whenChartWindowReady(symbol, timeframe, SWITCH_HOLD_MS, indicators, undefined, "display");
}

// At eight or more picks per second a cached switch can redraw every pane
// between clicks. Let the first pick through immediately and coalesce only
// the rest of a burst. Initial history and calendar reads overlap this wait.
const RANGE_BURST_MS = 125;
// Two frames. A symbol or interval switch that kept the page busy for longer
// (many drawings, a slow computer) lets the next clicks catch up with it.
const SLOW_SWITCH_MS = 33;
let lastPickAt = -Infinity;
let lastSwitchMs = 0;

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
interface RangePicker {
  chart: string;
  timeframe: Timeframe;
  select: (pick: string) => void;
  /** Reads ahead what `select` waits for. */
  warm: (symbol: string, signal: AbortSignal) => Promise<void>;
}

const rangePickers = new WeakMap<Store, RangePicker>();

export function useRangeSymbolPicker(
  timeframe: Timeframe | undefined,
  select: RangePicker["select"] | null,
  warm: RangePicker["warm"],
) {
  const store = useStore();
  useLayoutEffect(() => {
    if (!timeframe || !select) return;
    const picker = { chart: store.get(activeChartKeyAtom), timeframe, select, warm };
    rangePickers.set(store, picker);
    return () => {
      if (rangePickers.get(store) === picker) rangePickers.delete(store);
    };
  }, [select, store, timeframe, warm]);
}

/** Hover and pointer-down must warm the same interval the click will use. */
export function symbolPickTimeframe(store: Store) {
  const picker = rangePickers.get(store);
  return picker?.chart === store.get(activeChartKeyAtom) ? picker.timeframe : store.get(shownTimeframeAtom);
}

// A microtask or scheduler.yield() alone may still run before this paint.
// Start the atomic pane swap in a fresh task after the input frame. A newer
// pick or a background tab must never strand the wait on a suspended rAF.
function afterInputPaint(signal?: AbortSignal) {
  if (signal?.aborted || document.hidden) return;
  return new Promise<void>(resolve => {
    const frame = requestAnimationFrame(() => {
      if (globalThis.scheduler?.yield) void globalThis.scheduler.yield().then(finish);
      else window.setTimeout(finish, 0);
    });
    function finish() {
      cancelAnimationFrame(frame);
      signal?.removeEventListener("abort", finish);
      document.removeEventListener("visibilitychange", finish);
      resolve();
    }
    signal?.addEventListener("abort", finish, { once: true });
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

/** Reading ahead may go on: the hands rest and the chart has its own plots. */
export async function whenChartAtRest(store: Store, signal?: AbortSignal) {
  await whenIdle();
  await whenChartWindowReady(
    store.get(symbolAtom), store.get(timeframeAtom), RANGE_PLOT_HOLD_MS, shownIndicators(store), signal, "display",
  );
}

/** What a pick can be prepared for: a page nobody looks at reads nothing ahead. */
function canWarm(symbol: string) {
  return !document.hidden && navigator.onLine && isBackendFeed(getMarketSymbol(symbol)?.provider);
}

/**
 * Prepares what a range pick waits for (latest window, calendar boundary,
 * older bars, plots) while the pointer is still on its way to the button. It
 * only fills the shared caches: the chart does not change, and a pick made
 * meanwhile joins the reads that are running.
 */
export function useChartRangeWarmup() {
  const store = useStore();
  return useCallback(async (
    timeframe: Timeframe,
    signal: AbortSignal,
    resolveTarget: (ready: Promise<void> | null, symbol: string) => Promise<number | null>,
    pick?: string,
  ) => {
    const symbol = pick ?? store.get(symbolAtom);
    // Older bars added to the displayed series would move the chart.
    if ((symbol === store.get(symbolAtom) && timeframe === store.get(timeframeAtom)) || !canWarm(symbol)) return;
    const ready = whenChartWindowReady(symbol, timeframe, SWITCH_HOLD_MS, [], signal, "range");
    const contextBars = indicatorContextBars(shownIndicators(store), timeframe);
    const older = resolveTarget(ready, symbol).then((target) => {
      signal.throwIfAborted();
      // One range of the chart's symbol at a time: a click on another range may drop it,
      // the click after that is often this one.
      return prepareRangeHistory(symbol, timeframe, target, signal, { contextBars, keepPages: pick === undefined });
    });
    await Promise.all([older, ready]);
    signal.throwIfAborted();
    await prepareSwitch(store, symbol, timeframe, signal);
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
  takeOverPickWarmup(symbol, timeframe);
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
  const contextBars = indicatorContextBars(shownIndicators(store), timeframe);
  // The start of the range is usually known before the window has loaded: the
  // older bars load beside it. A burst of picks still waits for its last one.
  const prepareRange = async () => {
    const [range] = await Promise.all([resolve(ready, symbol), rapid && waitForRangeInput(signal)]);
    if (backend && current()) await prepareRangeHistory(symbol, timeframe, range.target, signal, { contextBars });
    return range;
  };
  try {
    const [range] = await Promise.all([prepareRange(), ready]);
    if (!current()) return;
    if (backend) {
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

/**
 * Bars `symbol` still needs to fill the view, 0 when its window is enough.
 * The view can be much wider than a cold window: after a manual zoom (156
 * monthly bars vs a 60-bar seed), or late in the day after a pick of 1D, whose
 * 1m bars outgrow the 900 of a window. Another symbol needs as many before
 * autoscaling, without reapplying a dropped fit.
 */
function barsForWideView(symbol: string, timeframe: Timeframe) {
  const range = getMainChart()?.timeScale().getVisibleLogicalRange();
  const count = range ? Math.ceil(range.to - range.from) : 0;
  return count > initialHistoryBars(timeframe) && count > getMarketDataState().getCandles(symbol, timeframe).length
    ? count : 0;
}

/** The window of `symbol` and the older bars beside it. Shared by a pick and its read-ahead. */
async function prepareWideWindow(
  store: Store, symbol: string, timeframe: Timeframe, minimumBars: number, signal: AbortSignal,
) {
  const ready = whenChartWindowReady(symbol, timeframe, SWITCH_HOLD_MS, [], signal, "range");
  await Promise.all([ready, prepareRangeHistory(symbol, timeframe, null, signal, {
    minimumBars, contextBars: indicatorContextBars(shownIndicators(store), timeframe),
  })]);
}

function prepareSymbolWindow(store: Store, pending: PendingSwitch, generation: number) {
  const { symbol, timeframe, fromSymbol } = pending;
  if (symbol !== fromSymbol && !replayClientStore.getState().snapshot &&
      isBackendFeed(getMarketSymbol(symbol)?.provider)) {
    const count = barsForWideView(symbol, timeframe);
    if (count) {
      const current = () => generation === switchGeneration && chartIsUnchanged(store, pending);
      pending.historyController = new AbortController();
      const { signal } = pending.historyController;
      return (async () => {
        await prepareWideWindow(store, symbol, timeframe, count, signal);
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
  takeOverPickWarmup(symbol, timeframe);
  const pending: PendingSwitch = { pick, symbol, timeframe, fromChart, fromSymbol, fromTimeframe };
  const now = performance.now();
  const behind = now - lastPickAt < RANGE_BURST_MS || lastSwitchMs > SLOW_SWITCH_MS;
  lastPickAt = now;
  const apply = () => applySwitch(store, pending);
  const changes = symbol !== fromSymbol || timeframe !== fromTimeframe;
  const loading = changes ? prepareSymbolWindow(store, pending, generation) : null;
  // Of clicks the page cannot follow, each is shown as selected at once and
  // only the newest redraws the chart; a switch made in the click itself can
  // be replaced by the next click before it was ever painted.
  const ready = loading ?? (changes && behind ? afterInputPaint() : null);
  if (!ready) {
    apply();
    // React commits a click's updates in a microtask queued by `apply`.
    queueMicrotask(() => { lastSwitchMs = performance.now() - now; });
    return;
  }
  store.set(pendingSwitchAtom, pending);
  void ready.then(async () => {
    // Decoding the answer ends here: let a waiting click or paint go first.
    if (loading && globalThis.scheduler?.yield) await globalThis.scheduler.yield();
    if (switchGeneration !== generation) return;
    const started = performance.now();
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
    lastSwitchMs = performance.now() - started;
  });
}

/** Long enough to skip the buttons and rows a moving pointer only crosses. */
const PICK_WARMUP_HOVER_MS = 80;

// There is one pointer, so one pick is prepared at a time on the whole page.
let pickWarmup: { timer: number; controller: AbortController; key?: string } | null = null;

function cancelPickWarmup() {
  if (!pickWarmup) return;
  window.clearTimeout(pickWarmup.timer);
  pickWarmup.controller.abort();
  pickWarmup = null;
}

/** A pick joins the warm-up of the same window; any other one is dropped. */
function takeOverPickWarmup(symbol: string, timeframe: Timeframe) {
  if (pickWarmup?.key === `${symbol}:${timeframe}`) pickWarmup = null;
  else cancelPickWarmup();
}

/** Reads what a pick of `symbol` on `timeframe` would wait for. Never throws. */
async function readAhead(
  store: Store, symbol: string, timeframe: Timeframe, signal: AbortSignal, symbolPick: boolean,
) {
  const replay = replayClientStore.getState().snapshot;
  const picker = symbolPick && !replay ? rangePickers.get(store) : undefined;
  if (picker?.chart === store.get(activeChartKeyAtom)) {
    // The click waits for the whole range: plots of the latest window alone
    // would only delay the ones it needs.
    await picker.warm(symbol, signal).catch(() => {});
    return;
  }
  const bars = symbolPick && !replay ? barsForWideView(symbol, timeframe) : 0;
  if (bars) await prepareWideWindow(store, symbol, timeframe, bars, signal).catch(() => {});
  if (signal.aborted) return;
  const plots = replay ? [] : shownIndicators(store);
  await whenChartWindowReady(symbol, timeframe, RANGE_PLOT_HOLD_MS, plots, signal, "display");
}

// The first pick of a symbol waits for the server. Once the chart is at rest,
// read the rows around it, windows and plots, nearest first and one at a time.
const NEIGHBOUR_DELAY_MS = 1_200;
const NEIGHBOUR_COUNT = 8;

async function readNeighboursAhead(store: Store, order: readonly string[], signal: AbortSignal) {
  const symbol = store.get(symbolAtom);
  const ids = order.map((ticker) => getMarketSymbol(ticker)?.id ?? ticker);
  const center = Math.max(0, ids.indexOf(symbol));
  const neighbours = ids
    .map((id, index) => ({ id, away: Math.abs(index - center) }))
    .filter(({ id }) => id !== symbol)
    .sort((a, b) => a.away - b.away)
    .slice(0, NEIGHBOUR_COUNT);
  const timeframe = symbolPickTimeframe(store);
  for (const { id } of neighbours) {
    await whenChartAtRest(store, signal);
    if (signal.aborted || store.get(activePendingSwitchAtom)) return;
    if (canWarm(id)) await readAhead(store, id, timeframe, signal, true);
  }
}

/** Reads the symbols next to the chart's one in `order` (the rows on screen). */
export function useNeighbourWarmup(order: readonly string[]) {
  const store = useStore();
  const read = useEffectEvent((signal: AbortSignal) => readNeighboursAhead(store, order, signal));
  // Not hook subscriptions: an interval change must not render the watchlist.
  useEffect(() => {
    let timer = 0;
    let controller: AbortController | null = null;
    const stop = () => {
      window.clearTimeout(timer);
      controller?.abort();
    };
    const restart = () => {
      stop();
      if (store.get(loadingAtom) || !store.get(symbolAtom)) return;
      timer = window.setTimeout(() => {
        controller = new AbortController();
        void read(controller.signal);
      }, readAheadDelay(store.get(symbolAtom), NEIGHBOUR_DELAY_MS));
    };
    const subscriptions = [symbolAtom, timeframeAtom, loadingAtom].map((source) => store.sub(source, restart));
    restart();
    return () => {
      stop();
      for (const unsubscribe of subscriptions) unsubscribe();
    };
  }, [store]);
}

/**
 * `warm({ symbol } | { timeframe })` prepares the pick under the pointer: the
 * window and the plots a switch would wait for. `warm(null)`: the pointer left.
 */
export function useChartPickWarmup() {
  const store = useStore();
  const warm = useCallback((
    pick: { symbol?: string; timeframe?: Timeframe } | null,
    delayMs: number = PICK_WARMUP_HOVER_MS,
  ) => {
    cancelPickWarmup();
    if (!pick) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(() => {
      const symbol = pick.symbol ?? store.get(symbolAtom);
      // A pending date range can already target a different interval.
      const timeframe = pick.timeframe ?? symbolPickTimeframe(store);
      if (!canWarm(symbol) ||
          (symbol === store.get(symbolAtom) && timeframe === store.get(timeframeAtom))) return;
      if (pickWarmup?.controller === controller) pickWarmup.key = `${symbol}:${timeframe}`;
      void readAhead(store, symbol, timeframe, signal, pick.symbol != null);
    }, delayMs);
    pickWarmup = { timer, controller };
  }, [store]);
  useEffect(() => cancelPickWarmup, []);
  return warm;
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
