"use client";
import { memo, useLayoutEffect, useSyncExternalStore, type CSSProperties } from "react";
import { useAtomValue } from "jotai";
import { useCountdown } from "@/hooks/useCountdown";
import { marketSessionAtom } from "@/store/marketDataStore";
import type { DailySession } from "@/services/market-data/dailyChange";
import type { ExtendedPhase } from "@/services/market-data/stockPhase";
import { useDisplaySymbol } from "@/store/marketSymbolStore";
import type { Timeframe } from "@/types";
import { fmtPrice } from "@/utils/format";
import type { ChartValueStore } from "./chartValueStore";

export type CurrentPriceMarkerState = {
  y: number;
  price: number;
  color: string;
  priceScaleWidth: number;
  /** The bar countdown shows under the price (set by the marker itself). */
  countdown: boolean;
  /** A stock's daily chart outside the regular session: no bar is running. */
  closed: boolean;
  /** The live price beside that close, before and after the regular session. */
  extended?: { y: number; price: number; phase: ExtendedPhase };
};

/** TradingView's colours of the off-hours price label and line, the same in both themes. */
export const EXTENDED_PRICE_COLORS: Readonly<Record<ExtendedPhase, string>> = {
  pre: "#fb8c00",
  post: "#2962ff",
  overnight: "#8e24aa",
};
const EXTENDED_LABELS: Readonly<Record<ExtendedPhase, string>> = {
  pre: "Pre",
  post: "Post",
  overnight: "Overnight",
};

export function sameCurrentPriceMarker(
  a: CurrentPriceMarkerState | null,
  b: CurrentPriceMarkerState | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.y === b.y && a.price === b.price && a.color === b.color &&
    a.priceScaleWidth === b.priceScaleWidth && a.countdown === b.countdown &&
    a.closed === b.closed && a.extended?.y === b.extended?.y &&
    a.extended?.price === b.extended?.price && a.extended?.phase === b.extended?.phase;
}

export const CurrentPriceMarker = memo(function CurrentPriceMarker({
  store,
  precision,
  symbol,
  timeframe,
  barOpenTime,
  sessionGated,
  tradingSession,
}: {
  store: ChartValueStore<CurrentPriceMarkerState | null>;
  precision: number;
  symbol: string;
  timeframe: Timeframe;
  barOpenTime: number | undefined;
  /** MT5 symbols: the market session decides whether the countdown runs. */
  sessionGated: boolean;
  tradingSession: DailySession | null;
}) {
  const marker = useSyncExternalStore(store.subscribe, store.get, store.get);
  const sessionStatus = useAtomValue(marketSessionAtom(symbol));
  const nextBar = useCountdown(
    timeframe,
    barOpenTime,
    // Missing status means the backend has not supplied an authoritative
    // session feed yet; retain the candle-clock fallback instead of hiding the
    // countdown. An explicit closed/unknown status still suppresses it.
    sessionGated ? sessionStatus : undefined,
    tradingSession,
  );
  const countdown = marker?.closed ? null : nextBar;
  const label = useDisplaySymbol(symbol);
  const hasCountdown = !!countdown;
  useLayoutEffect(() => {
    if (marker && marker.countdown !== hasCountdown) store.set({ ...marker, countdown: hasCountdown });
  }, [hasCountdown, marker, store]);
  if (!marker) return null;
  // TradingView last-price label: one flat box filling the price axis, price on
  // the first row and the bar-close countdown under it, both in the candle
  // colour. No symbol tag (TradingView's "Symbol name label" is off by default).
  const formattedPrice = fmtPrice(marker.price, precision);
  const accessibleLabel = countdown
    ? `${label} current price ${formattedPrice}. Next bar in ${countdown}.`
    : `${label} current price ${formattedPrice}.`;

  const { extended } = marker;
  return (
    <>
    {extended && (
      <ExtendedPriceMarker {...extended} precision={precision} priceScaleWidth={marker.priceScaleWidth} />
    )}
    <div
      data-testid="current-price-marker"
      data-chart-snapshot
      data-price-scale-width={marker.priceScaleWidth}
      data-symbol={symbol}
      role="group"
      aria-label={accessibleLabel}
      className="pointer-events-none absolute right-0 z-30 flex flex-col overflow-hidden rounded-[2px] font-sans text-[12px] font-normal leading-none text-white"
      style={{
        top: marker.y,
        transform: "translateY(-8.5px)",
        width: marker.priceScaleWidth,
        "--current-price-marker-color": marker.color,
      } as CSSProperties}
      title={countdown
        ? `${label} · ${formattedPrice} · Next bar: ${countdown}`
        : `${label} · ${formattedPrice}`}
    >
      <div
        data-testid="current-price-value"
        className="flex h-[17px] items-center whitespace-nowrap pl-[9px] pr-1 tabular-nums"
        style={{ backgroundColor: "var(--current-price-marker-color)" }}
      >
        {formattedPrice}
      </div>
      {countdown && (
        <div
          data-testid="current-price-countdown"
          data-countdown={countdown}
          className="flex h-[17px] items-center whitespace-nowrap pb-0.5 pl-[9px] pr-1 tabular-nums text-white/75"
          style={{ backgroundColor: "var(--current-price-marker-color)" }}
        >
          {countdown}
        </div>
      )}
    </div>
    </>
  );
});

/** TradingView's off-hours label: the session's name beside the axis, the live price on it. */
function ExtendedPriceMarker({
  y,
  price,
  phase,
  precision,
  priceScaleWidth,
}: NonNullable<CurrentPriceMarkerState["extended"]> & { precision: number; priceScaleWidth: number }) {
  return (
    <div
      data-testid="extended-price-marker"
      data-chart-snapshot
      data-phase={phase}
      className="pointer-events-none absolute right-0 z-30 flex h-[17px] gap-px font-sans text-[12px] leading-[17px] text-white"
      style={{ top: y, transform: "translateY(-8.5px)" }}
    >
      <span
        key={phase}
        className="whitespace-nowrap rounded-l-[2px] px-2"
        style={{ backgroundColor: EXTENDED_PRICE_COLORS[phase] }}
      >
        {EXTENDED_LABELS[phase]}
      </span>
      <span
        className="whitespace-nowrap rounded-r-[2px] pl-[9px] pr-1 tabular-nums"
        style={{ width: priceScaleWidth, backgroundColor: EXTENDED_PRICE_COLORS[phase] }}
        data-no-translate
      >
        {fmtPrice(price, precision)}
      </span>
    </div>
  );
}
