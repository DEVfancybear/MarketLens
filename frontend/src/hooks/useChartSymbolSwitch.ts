"use client";
/**
 * Switches the chart's symbol the way TradingView does: the current chart
 * stays on screen until the new symbol can be shown whole, then candles and
 * every indicator change in one frame. Without it the chart went blank while
 * the window loaded (~200-300 ms on production) and the indicator panes stayed
 * empty while the server computed them.
 *
 * Every picker (watchlist, Symbol Search, mobile Markets and symbol sheet)
 * goes through this hook. One switch is pending at a time for the whole page:
 * a later pick, or a symbol change made another way, drops an earlier one.
 */
import { useCallback } from "react";
import { flushSync } from "react-dom";
import { atom, useAtomValue, useStore } from "jotai";
import {
  activeIndicatorsAtom,
  hiddenChartLayersAtom,
  setSymbolAtom,
  symbolAtom,
  timeframeAtom,
} from "@/store/chartStore";
import { whenChartWindowReady } from "@/services/market-data/chartHistoryPrefetch";
import { getMarketSymbol } from "@/services/market-data/symbols";

/**
 * Longest wait for the picked symbol's window and indicator results before
 * the chart switches anyway, with its loading state. A window takes ~150-300
 * ms on production and the indicator results ~150-300 ms more.
 */
export const SWITCH_HOLD_MS = 700;

interface PendingSwitch {
  symbol: string;
  /** Chart symbol when the pick was made; the switch is dropped if it changed. */
  from: string;
}

const pendingSwitchAtom = atom<PendingSwitch | null>(null);
let switchGeneration = 0;

/**
 * `switchSymbol(id)` starts a held switch; `pendingSymbol` is the symbol being
 * prepared (highlight it as the selection), null when none.
 */
export function useChartSymbolSwitch() {
  const store = useStore();
  const pending = useAtomValue(pendingSwitchAtom);
  const activeSymbol = useAtomValue(symbolAtom);
  const pendingSymbol = pending?.from === activeSymbol ? pending.symbol : null;

  const switchSymbol = useCallback(
    (symbol: string) => {
      const generation = ++switchGeneration;
      const from = store.get(symbolAtom);
      const id = getMarketSymbol(symbol)?.id ?? symbol;
      // Every indicator the chart shows is prepared with the candles.
      const indicators = store.get(hiddenChartLayersAtom).indicators
        ? []
        : store.get(activeIndicatorsAtom);
      const ready = id === from
        ? null
        : whenChartWindowReady(id, store.get(timeframeAtom), SWITCH_HOLD_MS, indicators);
      if (!ready) {
        store.set(pendingSwitchAtom, null);
        store.set(setSymbolAtom, symbol);
        return;
      }
      store.set(pendingSwitchAtom, { symbol: id, from });
      void ready.then(() => {
        if (switchGeneration !== generation) return;
        // One synchronous commit: the chart swaps to the stored window with
        // its indicator results, and the cached-series effects run before the
        // browser paints (a promise callback would otherwise commit at default
        // priority, with its passive effects after a paint).
        flushSync(() => {
          store.set(pendingSwitchAtom, null);
          if (store.get(symbolAtom) === from) store.set(setSymbolAtom, symbol);
        });
      });
    },
    [store],
  );

  return { switchSymbol, pendingSymbol };
}
