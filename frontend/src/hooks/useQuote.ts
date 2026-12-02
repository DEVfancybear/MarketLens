'use client';
/**
 * useQuote (Phase 1, Step 9).
 *
 * Read-only selector for a single symbol's latest quote. Use one call per
 * watchlist row (atomic selectors) so a tick on one symbol never re-renders the
 * others. Never opens a socket.
 */
import { useAtomValue } from 'jotai';
import {
  marketQuoteAtom,
} from '@/store/marketDataStore';
import type { MarketQuote } from '@/types';

export function useQuote(symbol: string): MarketQuote | undefined {
  const quote = useAtomValue(marketQuoteAtom(symbol));
  return quote && Number.isFinite(quote.last) && quote.last > 0
    ? quote
    : undefined;
}
