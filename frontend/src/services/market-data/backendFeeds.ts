/**
 * Market feeds served by the MarketLens Go API.
 *
 * MT5 and Binance share one pipeline in the browser: the catalog, history and
 * tick stream come from `/api/v1/<feed>/…` with the same JSON shapes, the same
 * WebSocket protocol (`BackendFeedProvider`) and the same history loaders
 * (`latestWindowLoader`, `latestBars`, `formingBar`). This module is the only
 * place that knows how the feeds differ.
 *
 * Symbol ids: MT5 ids are the broker names (`EURUSD`, `BTCUSDm`). Binance ids
 * carry TradingView's exchange prefix (`BINANCE:BTCUSDT`) because brokers list
 * the same names (`BTCUSDT`) with different prices. The backend endpoints of a
 * feed speak its raw names; `feedSymbol` / `appSymbolId` translate.
 */
import type { MarketProvider } from "@/types";

export type BackendFeed = "mt5" | "binance";

export const BACKEND_FEEDS: readonly BackendFeed[] = ["mt5", "binance"];

export const BINANCE_SYMBOL_PREFIX = "BINANCE:";

interface BackendFeedConfig {
  /** Name shown in errors and logs. */
  label: string;
  /** Prefix of the app symbol id; empty for MT5. */
  symbolPrefix: string;
}

const FEEDS: Record<BackendFeed, BackendFeedConfig> = {
  mt5: { label: "MT5", symbolPrefix: "" },
  binance: { label: "Binance", symbolPrefix: BINANCE_SYMBOL_PREFIX },
};

export function isBackendFeed(provider: MarketProvider | string | undefined): provider is BackendFeed {
  return provider === "mt5" || provider === "binance";
}

export function backendFeedLabel(feed: BackendFeed): string {
  return FEEDS[feed].label;
}

/** The feed that serves an app symbol id, from its prefix (works without the catalog). */
export function backendFeedOfSymbol(id: string): BackendFeed {
  return id.trim().toUpperCase().startsWith(BINANCE_SYMBOL_PREFIX) ? "binance" : "mt5";
}

/** The feed's own name for an app symbol id (`BINANCE:BTCUSDT` → `BTCUSDT`). */
export function feedSymbol(id: string): string {
  const trimmed = id.trim();
  const feed = backendFeedOfSymbol(trimmed);
  const prefix = FEEDS[feed].symbolPrefix;
  return prefix ? trimmed.slice(prefix.length) : trimmed;
}

/** The app symbol id for a feed's own name (`BTCUSDT` on Binance → `BINANCE:BTCUSDT`). */
export function appSymbolId(feed: BackendFeed, name: string): string {
  const normalized = name.trim().toUpperCase();
  const prefix = FEEDS[feed].symbolPrefix;
  if (!prefix || normalized.startsWith(prefix)) return normalized;
  return `${prefix}${normalized}`;
}
