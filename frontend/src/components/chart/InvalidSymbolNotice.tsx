"use client";

import { useAtomValue } from "jotai";
import { getMarketSymbol, displaySymbol } from "@/services/market-data/symbols";
import {
  marketSymbolCatalogStatusAtom,
  marketSymbolsAtom,
} from "@/store/marketSymbolStore";

/**
 * True once the MT5 catalog has loaded and does not list `symbol` (even after
 * broker-suffix resolution, `resolveMarketSymbolId`). Before the catalog loads
 * every symbol is still pending, not invalid.
 */
export function useInvalidChartSymbol(symbol: string): boolean {
  const status = useAtomValue(marketSymbolCatalogStatusAtom);
  // Subscribed so the flag follows a catalog refresh.
  const catalogSize = useAtomValue(marketSymbolsAtom).length;
  const trimmed = symbol.trim();
  return (
    status === "ready" &&
    catalogSize > 0 &&
    trimmed.length > 0 &&
    !getMarketSymbol(trimmed)
  );
}

/** TradingView shows "Invalid symbol" on a chart whose symbol does not exist. */
export function InvalidSymbolNotice({
  symbol,
  compact = false,
}: {
  symbol: string;
  compact?: boolean;
}) {
  return (
    <div
      role="status"
      className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
    >
      <div
        className={
          compact
            ? "tv-floating-toolbar flex flex-col items-center gap-0.5 px-3 py-2 text-[12px] text-ink-muted"
            : "tv-floating-toolbar flex flex-col items-center gap-1 px-4 py-2.5 text-[14px] text-ink-muted"
        }
      >
        <strong className="text-ink">Invalid symbol</strong>
        <span>{displaySymbol(symbol)} is not available from the broker</span>
      </div>
    </div>
  );
}
