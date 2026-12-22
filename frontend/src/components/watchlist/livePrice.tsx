"use client";
/**
 * A live price the way TradingView's watchlist and symbol details show it:
 * at most one refresh a second, a coloured flash on each tick, the changed
 * trailing digits left coloured, and the pip digit raised.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { MarketQuote, MarketSymbol } from "@/types";
import { fmtPrice } from "@/utils/format";
import { quoteRefreshDelay } from "./quoteRefresh";

/** Forex and metal prices raise their last (pipette) digit. */
export function hasPipDigit(meta: Pick<MarketSymbol, "assetClass"> | undefined): boolean {
  return meta?.assetClass === "forex" || meta?.assetClass === "metal";
}

/** TradingView writes a real minus sign (U+2212). */
export function tvSign(s: string): string {
  return s.replace("-", "−");
}

export function fmtChg(v: number | undefined, prec: number): string {
  if (v === undefined || !Number.isFinite(v)) return "—";
  return tvSign(fmtPrice(v, prec));
}

export function fmtChgPct(v: number | undefined): string {
  if (v === undefined || !Number.isFinite(v)) return "—";
  return tvSign(`${v.toFixed(2)}%`);
}

export function changeTone(v: number | undefined): "up" | "down" | undefined {
  if (v === undefined || !Number.isFinite(v) || v === 0) return undefined;
  return v > 0 ? "up" : "down";
}

/** How long TradingView keeps a ticked price fully coloured (measured 2026-12-03). */
const TICK_FLASH_MS = 500;
/**
 * Leading + trailing throttle of a row's quote: a new tick shows at most once
 * per `ROW_REFRESH_MS`, but the first price and the daily change filling in
 * show at once (`quoteRefresh.ts`).
 */
export function useThrottledQuote(quote: MarketQuote | undefined): MarketQuote | undefined {
  const [shown, setShown] = useState(quote);
  const shownRef = useRef(quote);
  const lastPriceShownAt = useRef<number | null>(null);
  useEffect(() => {
    if (quote === shownRef.current) return;
    const show = () => {
      shownRef.current = quote;
      lastPriceShownAt.current = quote ? Date.now() : null;
      setShown(quote);
    };
    const wait = quoteRefreshDelay(
      shownRef.current,
      quote,
      lastPriceShownAt.current,
      Date.now(),
    );
    if (wait <= 0) {
      show();
      return;
    }
    const timer = window.setTimeout(show, wait);
    return () => window.clearTimeout(timer);
  }, [quote]);
  return shown;
}

export interface ChangedDigits {
  /** Index of the first character that changed. */
  from: number;
  tone: "up" | "down";
  /** The whole price is still coloured. */
  flash: boolean;
}

/**
 * TradingView's tick feedback on the Last price: on every change the whole
 * price flashes green (up) or red (down) for ~500 ms, then only the trailing
 * characters that changed stay coloured until the next change.
 */
export function useChangedDigits(
  price: number | undefined,
  text: string,
): ChangedDigits | null {
  const previous = useRef<{ price?: number; text: string }>({ text: "" });
  const [changed, setChanged] = useState<ChangedDigits | null>(null);
  // Layout effect: the new price must not paint once uncoloured before its flash.
  useLayoutEffect(() => {
    const prev = previous.current;
    previous.current = { price, text };
    if (price === undefined) setChanged(null);
    if (price === undefined || prev.price === undefined || price === prev.price) return;
    let from = 0;
    while (from < text.length && text[from] === prev.text[from]) from += 1;
    setChanged({ from, tone: price > prev.price ? "up" : "down", flash: true });
    const timer = window.setTimeout(
      () => setChanged((current) => (current ? { ...current, flash: false } : current)),
      TICK_FLASH_MS,
    );
    return () => window.clearTimeout(timer);
  }, [price, text]);
  return changed;
}

/** `text` (a formatted price) with its pip digit raised and changed digits coloured. */
export function LivePriceText({
  text,
  pip,
  changed = null,
}: {
  text: string;
  pip: boolean;
  changed?: ChangedDigits | null;
}) {
  if (!text) return "—";
  const pipStart = pip && text.includes(".") ? text.length - 1 : text.length;
  const from = changed && !changed.flash ? Math.min(changed.from, text.length) : text.length;
  const segment = (start: number, end: number) => {
    if (start >= end) return null;
    const plainEnd = Math.min(Math.max(from, start), end);
    return (
      <>
        {text.slice(start, plainEnd)}
        {plainEnd < end && (
          <span className="wl-price-tick" data-tone={changed?.tone}>
            {text.slice(plainEnd, end)}
          </span>
        )}
      </>
    );
  };
  return (
    <>
      {segment(0, pipStart)}
      {pipStart < text.length && <sup className="wl-pip">{segment(pipStart, text.length)}</sup>}
    </>
  );
}
