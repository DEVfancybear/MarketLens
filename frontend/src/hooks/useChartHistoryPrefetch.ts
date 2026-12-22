"use client";
import { useEffect, useRef } from "react";
import { useAtomValue } from "jotai";
import { workspaceReadyAtom } from "@/store/authStore";
import { symbolAtom, timeframeAtom } from "@/store/chartStore";
import { marketSymbolsAtom } from "@/store/marketSymbolStore";
import { getMarketSymbol } from "@/services/market-data/symbols";
import { isBackendFeed } from "@/services/market-data/backendFeeds";
import {
  readChartBootSelection,
  writeChartBootSelection,
} from "@/services/market-data/chartBootSelection";
import { prefetchChartHistory } from "@/services/market-data/chartHistoryPrefetch";
import { indicatorHistoryBars } from "@/services/market-data/historyPolicy";

/**
 * Starts the last active chart's history read with the page instead of after
 * the workspace bootstrap (`chartBootSelection.ts`), and remembers the active
 * chart once the workspace owns it. Mounted once from `GlobalRuntime`.
 */
export function useChartHistoryPrefetch(): void {
  const workspaceReady = useAtomValue(workspaceReadyAtom);
  const symbol = useAtomValue(symbolAtom);
  const timeframe = useAtomValue(timeframeAtom);
  const catalogSize = useAtomValue(marketSymbolsAtom).length;
  const settled = useRef(false);

  useEffect(() => {
    // Before the bootstrap the atoms hold defaults, not the account's chart.
    if (workspaceReady && symbol) writeChartBootSelection(symbol, timeframe, Date.now());
  }, [workspaceReady, symbol, timeframe]);

  useEffect(() => {
    if (settled.current) return;
    if (workspaceReady) {
      // The chart loads its own selection from here on.
      settled.current = true;
      return;
    }
    const selection = readChartBootSelection(Date.now());
    if (!selection) {
      settled.current = true;
      return;
    }
    const meta = getMarketSymbol(selection.symbol);
    if (!meta) return; // the symbol catalog has not answered yet
    settled.current = true;
    if (!isBackendFeed(meta.provider)) return;
    // The saved indicators are not known yet: a chart usually has some.
    prefetchChartHistory(selection.symbol, selection.timeframe, indicatorHistoryBars(selection.timeframe));
  }, [workspaceReady, catalogSize]);
}
