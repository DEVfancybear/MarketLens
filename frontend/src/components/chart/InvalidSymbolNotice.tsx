"use client";

import { useAtomValue } from "jotai";
import { findMarketSymbol } from "@/services/market-data/symbols";
import {
  marketSymbolCatalogFailedFeedsAtom,
  marketSymbolCatalogStatusAtom,
  marketSymbolsAtom,
  symbolCatalogDown,
  useDisplaySymbol,
} from "@/store/marketSymbolStore";

/**
 * True once the symbol catalogs have loaded and do not list `symbol` (even after
 * broker-suffix resolution, `resolveMarketSymbolId`). Before the catalog loads
 * every symbol is still pending, not invalid; a symbol whose feed catalog
 * failed (MT5 down while Binance answers) is unreachable, not invalid.
 */
export function useInvalidChartSymbol(symbol: string): boolean {
  const status = useAtomValue(marketSymbolCatalogStatusAtom);
  // Subscribed so the flag follows a catalog refresh.
  const catalog = useAtomValue(marketSymbolsAtom);
  const failedFeeds = useAtomValue(marketSymbolCatalogFailedFeedsAtom);
  const trimmed = symbol.trim();
  return (
    status === "ready" &&
    catalog.length > 0 &&
    trimmed.length > 0 &&
    !symbolCatalogDown(trimmed, status, failedFeeds) &&
    !findMarketSymbol(catalog, trimmed)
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
  const label = useDisplaySymbol(symbol);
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
        <span>{label} is not available from the broker</span>
      </div>
    </div>
  );
}
