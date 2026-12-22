'use client';
import { createContext, useContext, useMemo, useSyncExternalStore } from 'react';
import type { IChartApi, ISeriesApi, SeriesType } from 'lightweight-charts';
import type { Candle } from '@/types';
import type { IndicatorMagnetPoint } from './drawing/interaction/OhlcMagnetSnap';
import type { ChartViewportVersionStore } from './chartViewportVersion';
import type { ChartValueStore } from './chartValueStore';
import type { CurrentPriceMarkerState } from './CurrentPriceMarker';

/**
 * The plotted candles, outside the context value: a forming-bar tick must not
 * re-render every chart overlay. Read `get()` at event time; re-render on a
 * change only through `useChartCandles` (with a selector when possible).
 */
export interface ChartCandlesStore {
  get: () => Candle[];
  subscribe: (listener: () => void) => () => void;
}

/** A candles store reading the plotted candles through `read`; `notify` after a commit. */
export function createChartCandlesStore(read: () => Candle[]): ChartCandlesStore & { notify: () => void } {
  const listeners = new Set<() => void>();
  return {
    get: read,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    notify: () => listeners.forEach((listener) => listener()),
  };
}

export interface ChartCtx {
  chart: IChartApi;
  candleSeries: ISeriesApi<'Candlestick'>;
  /**
   * The candles currently plotted (replay-aware visible slice), read live.
   * Reading it in render does not re-render on a tick: use `useChartCandles`.
   */
  readonly candles: Candle[];
  candlesStore: ChartCandlesStore;
  /** The last-price label on the price scale (moves with every tick and pan frame). */
  priceMarkerStore?: ChartValueStore<CurrentPriceMarkerState | null>;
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

type ChartContextReaders = Pick<
  ChartBaseCtx,
  'getIndicatorPoints' | 'drawingPaneOwners' | 'indicatorScaleSeries' | 'indicatorPaneIndex' | 'priceMarkerStore'
>;

/** The chart context, with `candles` read live from `candlesStore` (a getter). */
function chartBaseContext(
  chart: IChartApi,
  candleSeries: ISeriesApi<'Candlestick'>,
  candlesStore: ChartCandlesStore,
  readers: ChartContextReaders,
): ChartBaseCtx {
  return {
    chart,
    candleSeries,
    get candles() {
      return candlesStore.get();
    },
    candlesStore,
    ...readers,
  };
}

/**
 * The context value PriceChart provides once its chart exists (`handles`).
 * The readers are stored, not called: they read the chart's refs at event time.
 */
export function useChartBaseContext(
  handles: { chart: IChartApi; candleSeries: ISeriesApi<'Candlestick'> } | null,
  candlesStore: ChartCandlesStore,
  readers: ChartContextReaders,
): ChartBaseCtx | null {
  const {
    getIndicatorPoints, drawingPaneOwners, indicatorScaleSeries, indicatorPaneIndex, priceMarkerStore,
  } = readers;
  return useMemo(
    () => handles
      ? chartBaseContext(handles.chart, handles.candleSeries, candlesStore, {
          getIndicatorPoints,
          drawingPaneOwners,
          indicatorScaleSeries,
          indicatorPaneIndex,
          priceMarkerStore,
        })
      : null,
    [
      candlesStore, drawingPaneOwners, getIndicatorPoints, handles, indicatorPaneIndex,
      indicatorScaleSeries, priceMarkerStore,
    ],
  );
}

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
  // Inherit from the base so `candles` stays a live getter (a spread would
  // copy one tick's array).
  return useMemo(
    () => (base ? Object.assign(Object.create(base) as ChartBaseCtx, { version }) as ChartCtx : null),
    [base, version],
  );
}

const NO_CANDLES: Candle[] = [];
const identity = <T,>(value: T) => value;

/** `useChartCandles` selectors: every update, or none (an idle layer skips ticks). */
export const selectAllCandles = (candles: Candle[]): Candle[] => candles;
export const selectNoCandles = (): Candle[] => NO_CANDLES;

/**
 * The chart's candles, re-rendering the caller only when `select` returns a
 * different value (`Object.is`). Without a selector: on every candle update.
 */
export function useChartCandles(): Candle[];
export function useChartCandles<T>(select: (candles: Candle[]) => T): T;
export function useChartCandles<T>(select?: (candles: Candle[]) => T): T | Candle[] {
  const store = useContext(ChartContextObj)?.candlesStore;
  const pick = (select ?? identity) as (candles: Candle[]) => T | Candle[];
  const read = () => pick(store ? store.get() : NO_CANDLES);
  return useSyncExternalStore(store?.subscribe ?? noSubscription, read, read);
}
