/**
 * Parser for TradingView's watchlist export / "Upload list…" text format:
 * entries separated by commas or new lines, symbols written as
 * `EXCHANGE:TICKER`, and `###Title` starting a section, e.g.
 * `###MAJORS,OANDA:EURUSD,FX:GBPUSD,###METALS,OANDA:XAUUSD`.
 *
 * Symbols are mapped onto the MT5 catalog by the caller's resolver (exact id,
 * then the broker-suffixed id such as `XAUUSDm`); unknown symbols are
 * returned in `skipped` so the UI can report them instead of inventing data.
 */
export type WatchlistUploadItem =
  | { kind: "section"; title: string }
  | { kind: "symbol"; symbol: string };

export interface WatchlistUploadResult {
  items: WatchlistUploadItem[];
  skipped: string[];
}

export function parseWatchlistUpload(
  text: string,
  resolve: (ticker: string) => string | null,
): WatchlistUploadResult {
  const items: WatchlistUploadItem[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();

  for (const raw of text.split(/[,\r\n]+/)) {
    const entry = raw.trim();
    if (!entry) continue;
    if (entry.startsWith("###")) {
      const title = entry.slice(3).trim();
      if (title) items.push({ kind: "section", title });
      continue;
    }
    const ticker = entry.slice(entry.lastIndexOf(":") + 1).trim().toUpperCase();
    if (!ticker) continue;
    const symbol = resolve(ticker);
    if (!symbol) {
      skipped.push(entry);
      continue;
    }
    if (seen.has(symbol)) continue;
    seen.add(symbol);
    items.push({ kind: "symbol", symbol });
  }
  return { items, skipped };
}

/**
 * Catalog resolver: the exact id first, else the single catalog id that is
 * the ticker plus a short broker suffix (`XAUUSD` → `XAUUSDM`).
 */
export function catalogResolver(
  catalogIds: readonly string[],
): (ticker: string) => string | null {
  const ids = new Set(catalogIds.map((id) => id.toUpperCase()));
  return (ticker) => {
    const upper = ticker.toUpperCase();
    if (ids.has(upper)) return upper;
    const suffixed = [...ids].filter(
      (id) => id.startsWith(upper) && id.length - upper.length <= 2,
    );
    return suffixed.length === 1 ? suffixed[0] : null;
  };
}
