'use client';
import { createContext, useContext, useMemo, useSyncExternalStore } from 'react';
import type { IChartApi, ISeriesApi } from 'lightweight-charts';
import type { Candle } from '@/types';
import type { IndicatorMagnetPoint } from './drawing/interaction/OhlcMagnetSnap';
import type { ChartViewportVersionStore } from './chartViewportVersion';

export interface ChartCtx {
  chart: IChartApi;
  candleSeries: ISeriesApi<'Candlestick'>;
  /** The candles currently plotted (replay-aware visible slice). */
  candles: Candle[];
  /** Monotonic counter that bumps whenever the visible range/size changes,
   *  so overlay canvases know to repaint. */
  version: number;
  /** Values from visible overlay indicators eligible for magnet snapping. */
  indicatorPoints?: readonly IndicatorMagnetPoint[];
}

/** Chart context without the viewport version (provided by PriceChart). */
export type ChartBaseCtx = Omit<ChartCtx, 'version'>;

export const ChartContextObj = createContext<ChartBaseCtx | null>(null);

/**
 * The chart's viewport version store. It is a separate, stable context so a
 * pan frame re-renders only the components that read the chart context, not
 * PriceChart (see `chartViewportVersion.ts`).
 */
export const ChartViewportVersionContext =
  createContext<ChartViewportVersionStore | null>(null);

const noSubscription = () => () => undefined;
const noVersion = () => 0;

export function useChartCtx(): ChartCtx | null {
  const base = useContext(ChartContextObj);
  const store = useContext(ChartViewportVersionContext);
  const version = useSyncExternalStore(
    store?.subscribe ?? noSubscription,
    store?.get ?? noVersion,
    store?.get ?? noVersion,
  );
  return useMemo(() => (base ? { ...base, version } : null), [base, version]);
}
