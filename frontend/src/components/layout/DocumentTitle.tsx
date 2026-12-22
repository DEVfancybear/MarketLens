"use client";

import { useEffect } from "react";
import { useAtomValue } from "jotai";
import { useQuote } from "@/hooks/useQuote";
import { symbolAtom } from "@/store/chartStore";
import { backendSessionAtom } from "@/store/authStore";
import { activeLayoutIdAtom, layoutsAtom } from "@/store/layoutStore";
import { listedQuote } from "@/services/market-data/dailyChange";
import { displaySymbolIn, findMarketSymbol } from "@/services/market-data/symbols";
import { useMarketSymbols } from "@/store/marketSymbolStore";
import { APP_TITLE, formatDocumentTitle } from "./documentTitleFormat";

/**
 * Keeps the browser tab title on the active chart's symbol, last price and
 * daily change, like TradingView. Its own component so live ticks re-render
 * nothing else.
 */
export function DocumentTitle() {
  const symbol = useAtomValue(symbolAtom);
  const quote = listedQuote(useQuote(symbol));
  const backendSession = useAtomValue(backendSessionAtom);
  const layouts = useAtomValue(layoutsAtom);
  const activeLayoutId = useAtomValue(activeLayoutIdAtom);
  const catalog = useMarketSymbols();
  const layoutName = backendSession
    ? layouts.find((layout) => layout.id === activeLayoutId)?.name ?? "Unnamed"
    : undefined;

  const title = formatDocumentTitle({
    symbol: symbol ? displaySymbolIn(catalog, symbol) : "",
    last: quote?.last,
    changePct: quote?.changePct,
    precision: findMarketSymbol(catalog, symbol)?.pricePrecision ?? 2,
    layoutName,
  });

  useEffect(() => {
    document.title = title;
  }, [title]);
  useEffect(() => () => {
    document.title = APP_TITLE;
  }, []);
  return null;
}
