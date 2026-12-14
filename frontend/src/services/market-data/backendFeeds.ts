/**
 * Market feeds served by the MarketLens Go API.
 *
 * MT5, FXCM, OANDA, Binance spot and Binance USDⓈ-M futures share one pipeline in the browser: the catalog, history and
 * tick stream come from `/api/v1/<feed>/…` with the same JSON shapes, the same
 * WebSocket protocol (`BackendFeedProvider`) and the same history loaders
 * (`latestWindowLoader`, `latestBars`, `formingBar`). This module is the only
 * place that knows how the feeds differ.
 *
 * Symbol ids: MT5 ids are the broker names (`EURUSD`, `BTCUSDm`). Binance ids
 * carry TradingView's exchange prefix (`BINANCE:BTCUSDT`) because brokers list
 * the same names (`BTCUSDT`) with different prices. Binance perpetuals add
 * TradingView's `.P` suffix (`BINANCE:BTCUSDT.P`): spot and futures list the
 * same pair names with different prices too. FXCM ids carry TradingView's
 * `FXCM:` prefix (`FXCM:EURUSD`) so they never take an MT5 broker's quotes;
 * OANDA ids likewise carry `OANDA:` (`OANDA:EURUSD`, `OANDA:US30USD`).
 * MT5, FXCM and OANDA are broker feeds (one sidecar each, one Go service); their
 * catalogs share the same mapping. The backend endpoints of a feed
 * speak its raw names; `feedSymbol` / `appSymbolId` translate.
 */
import type { MarketProvider } from "@/types";

export type BackendFeed = "mt5" | "fxcm" | "oanda" | "binance" | "binance-futures";

/** Broker sidecar feeds (one Go brokerfeed service each). */
export type BrokerFeed = "mt5" | "fxcm" | "oanda";
/** Crypto exchange feeds. */
export type CryptoFeed = Exclude<BackendFeed, BrokerFeed>;

export const BACKEND_FEEDS: readonly BackendFeed[] = ["mt5", "fxcm", "oanda", "binance", "binance-futures"];

export const BINANCE_SYMBOL_PREFIX = "BINANCE:";
export const FXCM_SYMBOL_PREFIX = "FXCM:";
export const OANDA_SYMBOL_PREFIX = "OANDA:";

/** TradingView's suffix for perpetual contracts (`BINANCE:BTCUSDT.P`). */
export const PERPETUAL_SYMBOL_SUFFIX = ".P";

interface BackendFeedConfig {
  /** Name shown in errors and logs. */
  label: string;
  /** Prefix of the app symbol id; empty for MT5. */
  symbolPrefix: string;
  /** Suffix of the app symbol id; `.P` for perpetuals. */
  symbolSuffix: string;
  /** Exchange shown beside the ticker (TradingView's exchange column). */
  exchange: string;
  /** `broker`: a broker sidecar catalog (MT5, FXCM, OANDA: forex, metals, indices...);
   * `crypto`: an exchange's crypto pairs. */
  catalog: "broker" | "crypto";
}

const FEEDS: Record<BackendFeed, BackendFeedConfig> = {
  mt5: { label: "MT5", symbolPrefix: "", symbolSuffix: "", exchange: "MT5", catalog: "broker" },
  fxcm: {
    label: "FXCM",
    symbolPrefix: FXCM_SYMBOL_PREFIX,
    symbolSuffix: "",
    exchange: "FXCM",
    catalog: "broker",
  },
  oanda: {
    label: "OANDA",
    symbolPrefix: OANDA_SYMBOL_PREFIX,
    symbolSuffix: "",
    exchange: "OANDA",
    catalog: "broker",
  },
  binance: {
    label: "Binance",
    symbolPrefix: BINANCE_SYMBOL_PREFIX,
    symbolSuffix: "",
    exchange: "BINANCE",
    catalog: "crypto",
  },
  "binance-futures": {
    label: "Binance Futures",
    symbolPrefix: BINANCE_SYMBOL_PREFIX,
    symbolSuffix: PERPETUAL_SYMBOL_SUFFIX,
    exchange: "BINANCE",
    catalog: "crypto",
  },
};

/** Prefixed feeds, most specific (prefix + suffix) first; MT5 is the fallback. */
const PREFIXED_FEEDS = (Object.keys(FEEDS) as BackendFeed[])
  .filter((feed) => FEEDS[feed].symbolPrefix !== "")
  .sort(
    (a, b) =>
      FEEDS[b].symbolPrefix.length + FEEDS[b].symbolSuffix.length -
      (FEEDS[a].symbolPrefix.length + FEEDS[a].symbolSuffix.length),
  );

export function isBackendFeed(provider: MarketProvider | string | undefined): provider is BackendFeed {
  return provider !== undefined && Object.prototype.hasOwnProperty.call(FEEDS, provider);
}

export function backendFeedLabel(feed: BackendFeed): string {
  return FEEDS[feed].label;
}

export function backendFeedExchange(feed: BackendFeed): string {
  return FEEDS[feed].exchange;
}

/** Whether a feed is a broker sidecar feed (MT5, FXCM, OANDA) rather than a crypto exchange. */
export function isBrokerFeed(feed: BackendFeed): feed is BrokerFeed {
  return FEEDS[feed].catalog === "broker";
}

/** The feed that serves an app symbol id, from its prefix and suffix (works without the catalog). */
export function backendFeedOfSymbol(id: string): BackendFeed {
  const normalized = id.trim().toUpperCase();
  for (const feed of PREFIXED_FEEDS) {
    const { symbolPrefix: prefix, symbolSuffix: suffix } = FEEDS[feed];
    if (
      normalized.startsWith(prefix) &&
      normalized.endsWith(suffix) &&
      normalized.length > prefix.length + suffix.length
    ) {
      return feed;
    }
  }
  return "mt5";
}

/** The ticker shown for an app id: without the exchange prefix, with the
 * contract suffix (`BINANCE:BTCUSDT.P` → `BTCUSDT.P`), as TradingView shows it. */
export function feedTicker(id: string): string {
  const trimmed = id.trim();
  const prefix = FEEDS[backendFeedOfSymbol(trimmed)].symbolPrefix;
  return prefix ? trimmed.slice(prefix.length) : trimmed;
}

/** The feed's own name for an app symbol id (`BINANCE:BTCUSDT.P` → `BTCUSDT`). */
export function feedSymbol(id: string): string {
  const ticker = feedTicker(id);
  const suffix = FEEDS[backendFeedOfSymbol(id)].symbolSuffix;
  return suffix ? ticker.slice(0, ticker.length - suffix.length) : ticker;
}

/** The app symbol id for a feed's own name (`BTCUSDT` on Binance Futures → `BINANCE:BTCUSDT.P`). */
export function appSymbolId(feed: BackendFeed, name: string): string {
  const normalized = name.trim().toUpperCase();
  const { symbolPrefix: prefix, symbolSuffix: suffix } = FEEDS[feed];
  if (!prefix && !suffix) return normalized;
  if (backendFeedOfSymbol(normalized) === feed) return normalized;
  return `${prefix}${normalized.startsWith(prefix) ? normalized.slice(prefix.length) : normalized}${suffix}`;
}
