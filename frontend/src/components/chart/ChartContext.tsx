'use client';
import { createContext, useContext, useMemo, useSyncExternalStore } from 'react';
import type { IChartApi, ISeriesApi, SeriesType } from 'lightweight-charts';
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
  getIndicatorPoints?: () => readonly IndicatorMagnetPoint[];
  /**
   * Who owns each pane, by chart pane index: undefined for the price pane, the
   * id of the indicator on the pane's right scale for an indicator pane (its
   * first member while every member is hidden), null for a collapsed pane.
   * Drawings
   * made in a pane belong to its owner (TradingView `ownerSource`).
   */
  drawingPaneOwners?: () => ReadonlyArray<string | undefined | null>;
  /** Series on an indicator's own price scale, to place its drawings; null when not on the chart. */
  indicatorScaleSeries?: (indicatorId: string) => readonly ISeriesApi<SeriesType>[] | null;
  /** Pane index of an indicator's pane (also while it is hidden); null when collapsed or gone. */
  indicatorPaneIndex?: (indicatorId: string) => number | null;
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

/**
 * The viewport version, re-rendering the caller on every pan/zoom/resize frame
 * while `enabled`. Disabled, it returns 0 and never re-renders the caller.
 */
export function useChartViewportVersion(enabled = true): number {
  const store = useContext(ChartViewportVersionContext);
  const live = enabled ? store : null;
  return useSyncExternalStore(
    live?.subscribe ?? noSubscription,
    live?.get ?? noVersion,
    live?.get ?? noVersion,
  );
}

/** The version store itself, for reads outside render (no re-render). */
export function useChartViewportVersionStore(): ChartViewportVersionStore | null {
  return useContext(ChartViewportVersionContext);
}

/**
 * The chart context. `viewport: false` is for components that only read
 * chart objects, candles or magnet points: they then skip the re-render a pan
 * frame causes (60 per second during a drag). Components that place elements
 * at chart coordinates during render keep the default.
 */
export function useChartCtx(options?: { viewport?: boolean }): ChartCtx | null {
  const base = useContext(ChartContextObj);
  const version = useChartViewportVersion(options?.viewport ?? true);
  return useMemo(() => (base ? { ...base, version } : null), [base, version]);
}
