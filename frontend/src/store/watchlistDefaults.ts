/**
 * Symbols a watchlist starts with when nobody has filled it yet: the
 * anonymous visitor's list and the first list of a new account. Symbols the
 * loaded catalog does not offer are dropped (catalog sanitize), so a feed that
 * is offline only shortens the list.
 */
export const STARTER_WATCHLIST_SYMBOLS: readonly string[] = [
  "NZDUSDm",
  "EURAUDm",
  "CHFJPYm",
  "XAUUSDm",
  "USDCADm",
  "USDJPYm",
  "EURUSDm",
  "AUDUSDm",
  "AUDJPYm",
  // App id of the Binance USDⓈ-M perpetual, shown as "BTCUSDT.P".
  "BINANCE:BTCUSDT.P",
];

/**
 * The starter symbols to put in `list`, or null when it is not an untouched
 * empty list (it has symbols or sections) or the catalog offers none of them.
 * `catalog` holds upper-case ids; an empty set means not loaded yet.
 */
export function starterWatchlistSymbols(
  list: { symbols: readonly string[]; sections: readonly unknown[] },
  catalog: ReadonlySet<string>,
): string[] | null {
  if (list.symbols.length > 0 || list.sections.length > 0) return null;
  const symbols = STARTER_WATCHLIST_SYMBOLS
    .map((symbol) => symbol.toUpperCase())
    .filter((symbol) => catalog.size === 0 || catalog.has(symbol));
  return symbols.length ? symbols : null;
}
