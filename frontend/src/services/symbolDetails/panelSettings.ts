/** What the symbol details panel shows and how tall it is (synced UI setting). */

/** Sections in TradingView's "…" menu order; only the ones with real data. */
export const DETAIL_SECTIONS = [
  { key: "bidAsk", label: "Bid & Ask" },
  { key: "volume", label: "Volume" },
  { key: "priceRanges", label: "Price ranges" },
  { key: "notes", label: "Notes" },
  { key: "performance", label: "Performance" },
  { key: "seasonals", label: "Seasonals" },
  { key: "technicals", label: "Technicals" },
] as const;

export type DetailSection = (typeof DETAIL_SECTIONS)[number]["key"];

export interface SymbolDetailsSettings {
  /** Share of the sidebar height below the watchlist, 0..1. */
  ratio: number;
  sections: Record<DetailSection, boolean>;
}

/** TradingView's defaults: half the sidebar, Bid & Ask and Price ranges off. */
export const DEFAULT_SYMBOL_DETAILS: SymbolDetailsSettings = {
  ratio: 0.5,
  sections: {
    bidAsk: false,
    volume: true,
    priceRanges: false,
    notes: true,
    performance: true,
    seasonals: true,
    technicals: true,
  },
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** A stored value with unknown or missing fields replaced by `fallback`. */
export function normalizeSymbolDetails(
  value: unknown,
  fallback: SymbolDetailsSettings = DEFAULT_SYMBOL_DETAILS,
): SymbolDetailsSettings {
  if (!isRecord(value)) return fallback;
  const stored = isRecord(value.sections) ? value.sections : {};
  const sections = { ...fallback.sections };
  for (const { key } of DETAIL_SECTIONS) {
    const shown = stored[key];
    if (typeof shown === "boolean") sections[key] = shown;
  }
  const { ratio } = value;
  return {
    ratio:
      typeof ratio === "number" && Number.isFinite(ratio)
        ? Math.min(1, Math.max(0, ratio))
        : fallback.ratio,
    sections,
  };
}
