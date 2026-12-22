import type { MarketQuote } from "@/types";
import { listedQuote } from "../services/market-data/dailyChange";
import type { SortDir, SortKey } from "./watchlistStore";

export interface SortableWatchlistSymbol {
  ticker: string;
  index: number;
}

function sortValue(
  ticker: string,
  sortKey: SortKey,
  quotes: Record<string, MarketQuote>,
): number | undefined {
  const quote = listedQuote(quotes[ticker]);
  if (!quote) return undefined;
  if (sortKey === "price") return quote.last;
  if (sortKey === "change") {
    return Number.isFinite(quote.changePct)
      ? Number(quote.changePct.toFixed(2))
      : undefined;
  }
  if (sortKey === "changeAbs") return quote.change;
  if (sortKey === "volume") return quote.volume;
  return undefined;
}

/** Shared stable sort policy for desktop rows and mobile market cards. */
export function sortWatchlistSymbols(
  entries: readonly SortableWatchlistSymbol[],
  sortKey: SortKey,
  sortDir: SortDir,
  quotes: Record<string, MarketQuote>,
): SortableWatchlistSymbol[] {
  if (sortKey === "manual") return [...entries];
  const direction = sortDir === "asc" ? 1 : -1;
  return [...entries].sort((a, b) => {
    if (sortKey === "symbol") {
      return a.ticker.localeCompare(b.ticker) * direction;
    }
    const aValue = sortValue(a.ticker, sortKey, quotes);
    const bValue = sortValue(b.ticker, sortKey, quotes);
    const aMissing = aValue === undefined || !Number.isFinite(aValue);
    const bMissing = bValue === undefined || !Number.isFinite(bValue);
    if (aMissing && bMissing) return a.index - b.index;
    if (aMissing) return 1;
    if (bMissing) return -1;
    const delta = (aValue - bValue) * direction;
    return delta || a.index - b.index;
  });
}

/**
 * The order of a whole list under a quote sort, as a key of row indexes
 * ("3,0,2,1"), or "" when the sort needs no quotes (manual, symbol). A key is a
 * string so a derived atom that recomputes on every quote re-renders its
 * reader only when the order changes.
 */
export function watchlistQuoteSortOrder(
  symbols: readonly string[],
  sortKey: SortKey,
  sortDir: SortDir,
  quotes: Record<string, MarketQuote>,
): string {
  if (sortKey === "manual" || sortKey === "symbol") return "";
  return sortWatchlistSymbols(
    symbols.map((ticker, index) => ({ ticker, index })),
    sortKey,
    sortDir,
    quotes,
  )
    .map((entry) => entry.index)
    .join(",");
}

/**
 * Sorts any part of the list (a section, a type group) by a
 * `watchlistQuoteSortOrder` key. The comparator is a total order (ties go by
 * index), so a subset taken in the global order is that subset sorted.
 */
export function sortByQuoteSortOrder(
  entries: readonly SortableWatchlistSymbol[],
  order: string,
): SortableWatchlistSymbol[] {
  const rank = new Map(order.split(",").map((index, position) => [Number(index), position]));
  return [...entries].sort(
    (a, b) => (rank.get(a.index) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.index) ?? Number.MAX_SAFE_INTEGER)
      || a.index - b.index,
  );
}
