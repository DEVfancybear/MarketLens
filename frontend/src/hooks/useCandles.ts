'use client';
/**
 * useCandles (Phase 1, Step 9).
 *
 * Read-only selector over `marketDataStore`. Returns the candle series for a
 * symbol+timeframe (defaults to the active selection). Atomic selector → the
 * component only re-renders when that specific series array changes. Never opens
 * a socket — connection lifecycle is owned by MarketDataService.
 */
import { useMemo, useSyncExternalStore } from 'react';
import { useAtomValue, useStore } from 'jotai';
import { marketCandleSeriesAtom } from '@/store/marketDataStore';
import type { MarketCandle, Timeframe } from '@/types';

export function useCandles(symbol?: string, timeframe?: Timeframe): MarketCandle[] {
  return useAtomValue(marketCandleSeriesAtom(symbol, timeframe));
}

/** Only the chart presentation pauses. The feed and non-visual readers stay live. */
export function useChartCandles(symbol: string, timeframe: Timeframe): MarketCandle[] {
  const store = useStore();
  const source = marketCandleSeriesAtom(symbol, timeframe);
  const view = useMemo(() => chartCandleView(store, source), [source, store]);
  return useSyncExternalStore(view.subscribe, view.snapshot, view.snapshot);
}

function chartCandleView(
  store: ReturnType<typeof useStore>,
  source: ReturnType<typeof marketCandleSeriesAtom>,
) {
  const read = () => store.get(source);
  let held: MarketCandle[] | undefined;
  return {
    snapshot: () => held ?? read(),
    subscribe(notify: () => void) {
      let frozenTail: number | undefined;
      let fallback: number | undefined;
      const freeze = () => {
        if (document.hidden) frozenTail = read().at(-1)?.time;
      };
      const release = () => {
        window.clearTimeout(fallback);
        frozenTail = undefined;
        held = undefined;
        notify();
      };
      const visibility = () => {
        window.clearTimeout(fallback);
        if (document.hidden) {
          held ??= read();
          frozenTail = undefined;
        } else if (frozenTail !== undefined && held?.at(-1)?.time !== frozenTail &&
          read().at(-1)?.time === frozenTail) {
          // Edge may freeze the feed halfway through a hidden interval.
          // Don't scroll to the partial window just before the overdue
          // poll advances it again. Bound the wait for a quiet/offline feed.
          fallback = window.setTimeout(release, 600);
        } else {
          release();
        }
      };
      document.addEventListener('freeze', freeze);
      document.addEventListener('visibilitychange', visibility);
      const unsubscribe = store.sub(source, () => {
        if (!held) notify();
        else if (!document.hidden && read().at(-1)?.time !== frozenTail) release();
      });
      if (document.hidden) visibility();
      return () => {
        window.clearTimeout(fallback);
        document.removeEventListener('freeze', freeze);
        document.removeEventListener('visibilitychange', visibility);
        unsubscribe();
        held = undefined;
      };
    },
  };
}
