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
import { useCallback } from "react";
import { flushSync } from "react-dom";
import { atom, useAtomValue, useStore } from "jotai";
import {
  activeIndicatorsAtom,
  hiddenChartLayersAtom,
  setSymbolAtom,
  setTimeframeAtom,
  symbolAtom,
  timeframeAtom,
} from "@/store/chartStore";
import { activeLayoutIdAtom } from "@/store/layoutStore";
import { activeChartSlotAtom } from "@/store/replayLayoutStore";
import { whenChartWindowReady } from "@/services/market-data/chartHistoryPrefetch";
import { getMarketSymbol } from "@/services/market-data/symbols";
import type { Timeframe } from "@/types";

/**
 * Longest wait for the picked window and indicator results before the chart
 * switches anyway, with its loading state. A window takes ~150-300 ms on
 * production and the indicator results ~150-300 ms more.
 */
export const SWITCH_HOLD_MS = 700;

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

function pendingFromChart(store: Store): PendingSwitch | null {
  const pending = store.get(pendingSwitchAtom);
  return pending && chartIsUnchanged(store, pending) ? pending : null;
}

function applySwitch(store: Store, pending: PendingSwitch) {
  store.set(pendingSwitchAtom, null);
  if (pending.symbol !== pending.fromSymbol) store.set(setSymbolAtom, pending.pick);
  if (pending.timeframe !== pending.fromTimeframe) store.set(setTimeframeAtom, pending.timeframe);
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
  const pending = pendingFromChart(store);
  if (!pending) return null;
  switchGeneration += 1;
  applySwitch(store, pending);
  return { symbol: store.get(symbolAtom), timeframe: store.get(timeframeAtom) };
}

/** Starts a held switch to `change` merged with the switch already pending. */
function startHeldSwitch(store: Store, change: { symbol?: string; timeframe?: Timeframe }) {
  const generation = ++switchGeneration;
  const fromChart = store.get(activeChartKeyAtom);
  const fromSymbol = store.get(symbolAtom);
  const fromTimeframe = store.get(timeframeAtom);
  const base = pendingFromChart(store);
  const pick = change.symbol ?? base?.pick ?? fromSymbol;
  const symbol = getMarketSymbol(pick)?.id ?? pick;
  const timeframe = change.timeframe ?? base?.timeframe ?? fromTimeframe;
  const apply = () => applySwitch(store, { pick, symbol, timeframe, fromChart, fromSymbol, fromTimeframe });
  // Every indicator the chart shows is prepared with the candles.
  const indicators = store.get(hiddenChartLayersAtom).indicators
    ? []
    : store.get(activeIndicatorsAtom);
  const ready = symbol === fromSymbol && timeframe === fromTimeframe
    ? null
    : whenChartWindowReady(symbol, timeframe, SWITCH_HOLD_MS, indicators);
  if (!ready) {
    apply();
    return;
  }
  const pending: PendingSwitch = { pick, symbol, timeframe, fromChart, fromSymbol, fromTimeframe };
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

function usePendingSwitch(): PendingSwitch | null {
  const pending = useAtomValue(pendingSwitchAtom);
  const chart = useAtomValue(activeChartKeyAtom);
  const activeSymbol = useAtomValue(symbolAtom);
  const activeTimeframe = useAtomValue(timeframeAtom);
  return pending && sameChart(pending, chart, activeSymbol, activeTimeframe) ? pending : null;
}

/**
 * `switchSymbol(id)` starts a held switch; `pendingSymbol` is the symbol being
 * prepared (highlight it as the selection), null when none.
 */
export function useChartSymbolSwitch() {
  const store = useStore();
  const pending = usePendingSwitch();
  const pendingSymbol = pending && pending.symbol !== pending.fromSymbol ? pending.symbol : null;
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
  const pending = usePendingSwitch();
  const activeTimeframe = useAtomValue(timeframeAtom);
  const shownTimeframe = pending?.timeframe ?? activeTimeframe;
  const switchTimeframe = useCallback(
    (timeframe: Timeframe) => startHeldSwitch(store, { timeframe }),
    [store],
  );
  return { switchTimeframe, shownTimeframe };
}
