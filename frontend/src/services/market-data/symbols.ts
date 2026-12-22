import type { FeedSymbol } from "@/services/api/resources/marketFeedApi";
import type { AssetClass, MarketSymbol } from "@/types";
import {
  appSymbolId,
  backendFeedExchange,
  backendFeedOfSymbol,
  feedTicker,
  isBrokerFeed,
  type BackendFeed,
  type BrokerFeed,
  type CryptoFeed,
} from "./backendFeeds";
import { resolveCatalogMarketSymbolId } from "./symbolAliases";

/**
 * Runtime symbol registry.
 *
 * This file intentionally does not seed any hardcoded symbols. The MT5 bridge
 * and Binance own their catalogs, the Go backend exposes them through
 * /api/v1/<feed>/symbols, and frontend stores replace this registry after the
 * API calls succeed. Keeping a
 * single mutable registry lets legacy imports keep working while avoiding a
 * second client-side source of truth.
 */
export const MARKET_SYMBOLS: MarketSymbol[] = [];

let byId = new Map<string, MarketSymbol>();
/** The registry's content as an array that is replaced, never edited: lookups cache on it. */
let snapshot: readonly MarketSymbol[] = [];

export function getAllMarketSymbols(): MarketSymbol[] {
  return [...MARKET_SYMBOLS];
}

export function replaceMarketSymbols(symbols: MarketSymbol[]): void {
  const normalized = normalizeUniqueSymbols(symbols);
  MARKET_SYMBOLS.splice(0, MARKET_SYMBOLS.length, ...normalized);
  byId = new Map(normalized.map((symbol) => [symbol.id.toUpperCase(), symbol]));
  snapshot = normalized;
}

export function getMarketSymbol(id: string): MarketSymbol | undefined {
  return byId.get(id.trim().toUpperCase());
}

const catalogIndexes = new WeakMap<readonly MarketSymbol[], Map<string, MarketSymbol>>();

/**
 * `getMarketSymbol` against a catalog snapshot (`marketSymbolsAtom`'s value,
 * replaced together with the registry). Render code must use this, through
 * `useMarketSymbol` / `useMarketSymbols`: the React Compiler memoizes a call on
 * its arguments, so a lookup in the mutable registry would keep the entry the
 * first render saw (none before the catalog loads).
 */
export function findMarketSymbol(
  catalog: readonly MarketSymbol[],
  id: string,
): MarketSymbol | undefined {
  let index = catalogIndexes.get(catalog);
  if (!index) {
    index = new Map(catalog.map((symbol) => [symbol.id.toUpperCase(), symbol]));
    catalogIndexes.set(catalog, index);
  }
  return index.get(id.trim().toUpperCase());
}

/**
 * Map a saved symbol to the broker's id once the catalog is loaded: a layout
 * saved as `EURUSD` opens `EURUSDm` on a broker that only lists the suffixed
 * name (same rule as the active chart, `resolveCatalogMarketSymbolId`). Ids the
 * catalog knows, an empty catalog and ambiguous matches return the trimmed id.
 */
export function resolveMarketSymbolId(id: string): string {
  const trimmed = id.trim();
  const normalized = trimmed.toUpperCase();
  if (!normalized || byId.size === 0 || byId.has(normalized)) return trimmed;
  // Broker aliases and suffixes are MT5 spellings; a Binance id is exact.
  if (backendFeedOfSymbol(normalized) !== "mt5") return trimmed;
  return resolveCatalogMarketSymbolId(normalized, snapshot) ?? trimmed;
}

/**
 * Label to show for a symbol. App state keys symbols in upper case, but MT5
 * names are case-sensitive and brokers use lowercase suffixes (Exness
 * `XAUUSDm`); TradingView shows the broker's exact name, so the UI does too.
 * Falls back to the id when the catalog has no case-insensitive match.
 * Exchange-prefixed ids show the bare ticker like TradingView
 * (`BINANCE:BTCUSDT` → `BTCUSDT`, `BINANCE:BTCUSDT.P` → `BTCUSDT.P`); the
 * exchange is shown beside it.
 */
export function displaySymbol(id: string): string {
  return displayNameOf(id, getMarketSymbol(id));
}

/** `displaySymbol` against a catalog snapshot (see `findMarketSymbol`). */
export function displaySymbolIn(catalog: readonly MarketSymbol[], id: string): string {
  return displayNameOf(id, findMarketSymbol(catalog, id));
}

function displayNameOf(id: string, entry: MarketSymbol | undefined): string {
  const trimmed = id.trim();
  const name = feedTicker(trimmed);
  const providerSymbol = entry?.providerSymbol?.trim();
  if (providerSymbol && providerSymbol.toUpperCase() === name.toUpperCase()) {
    return providerSymbol;
  }
  return name;
}

/** Registry entry for a symbol of a backend feed catalog. */
export function marketSymbolFromFeed(
  feed: BackendFeed,
  input: FeedSymbol,
  streamable?: boolean,
): MarketSymbol {
  return isBrokerFeed(feed)
    ? marketSymbolFromBroker(feed, input, streamable)
    : marketSymbolFromBinance(input, streamable, feed);
}

/**
 * Binance pair (`BTCUSDT`, base BTC, quote USDT): a spot pair under
 * `BINANCE:BTCUSDT`, a USDⓈ-M perpetual under `BINANCE:BTCUSDT.P`.
 */
export function marketSymbolFromBinance(
  input: FeedSymbol,
  streamable?: boolean,
  feed: CryptoFeed = "binance",
): MarketSymbol {
  const rawName = input.name.trim().toUpperCase();
  const base = normalizeCurrency(input.currency_base);
  const quote = normalizeCurrency(input.currency_profit);
  const digits = Number.isFinite(input.digits) ? Math.max(input.digits, 0) : 2;
  const tickSize =
    Number.isFinite(input.point) && input.point > 0 ? input.point : 10 ** -digits;
  return {
    id: appSymbolId(feed, rawName),
    name: input.description?.trim() || formatSymbolName(rawName, base, quote),
    provider: feed,
    assetClass: "crypto",
    exchange: "BINANCE",
    base,
    quote,
    pricePrecision: digits,
    tickSize,
    providerSymbol: rawName,
    streamable: streamable ?? true,
  };
}

export function marketSymbolFromMt5(
  input: FeedSymbol,
  streamable?: boolean,
): MarketSymbol {
  return marketSymbolFromBroker("mt5", input, streamable);
}

/**
 * Broker catalog item (MT5 broker names `XAUUSDm`, FXCM `EURUSD` under
 * `FXCM:EURUSD`): forex, metals, indices, commodities, stocks, crypto CFDs,
 * classified from the catalog path/description like MT5's Market Watch.
 */
export function marketSymbolFromBroker(
  feed: BrokerFeed,
  input: FeedSymbol,
  streamable?: boolean,
): MarketSymbol {
  const rawName = input.name.trim();
  const ticker = rawName.toUpperCase();
  const id = appSymbolId(feed, rawName);
  // Brokers mislabel some metal variants (Exness `XAUUSD247m` reports base
  // USD under a Forex path); a metal code prefix is unambiguous, so it wins.
  const metal = METAL_CODES.find((code) => ticker.startsWith(code));
  const base = metal ?? normalizeCurrency(input.currency_base) ?? inferBase(ticker);
  const quote = normalizeCurrency(input.currency_profit) ?? inferQuote(ticker);
  const digits = Number.isFinite(input.digits) ? Math.max(input.digits, 0) : 5;
  const point =
    Number.isFinite(input.point) && input.point > 0
      ? input.point
      : 10 ** -digits;

  return {
    id,
    name: input.description?.trim() || formatSymbolName(ticker, base, quote),
    provider: feed,
    assetClass: inferAssetClass(input, base, quote),
    exchange: backendFeedExchange(feed),
    base,
    quote,
    pricePrecision: digits,
    tickSize: point,
    providerSymbol: rawName,
    streamable: streamable ?? false,
  };
}

/**
 * Compatibility helper for older provider code. With the MT5 catalog active,
 * callers should not reach TwelveData, so this simply returns the provider
 * symbol already supplied by the runtime registry.
 */
export function twelveDataSymbol(symbol: string): string {
  return getMarketSymbol(symbol)?.providerSymbol ?? symbol;
}

export function twelveDataSymbolMap(): Record<string, string> {
  return Object.fromEntries(
    MARKET_SYMBOLS.map((symbol) => [symbol.id, symbol.providerSymbol]),
  );
}

function normalizeUniqueSymbols(symbols: MarketSymbol[]): MarketSymbol[] {
  const seen = new Set<string>();
  const normalized: MarketSymbol[] = [];

  for (const symbol of symbols) {
    const id = symbol.id.trim().toUpperCase();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    normalized.push({
      ...symbol,
      id,
      providerSymbol: symbol.providerSymbol || id,
      streamable: symbol.streamable !== false,
    });
  }

  return normalized;
}

function normalizeCurrency(value?: string): string | undefined {
  const trimmed = value?.trim().toUpperCase();
  return trimmed || undefined;
}

const METAL_CODES = ["XAU", "XAG", "XPT", "XPD"] as const;

function inferAssetClass(
  input: FeedSymbol,
  base?: string,
  quote?: string,
): AssetClass {
  const text = `${input.path ?? ""} ${input.description ?? ""} ${input.name}`.toLowerCase();
  if (
    (base && (METAL_CODES as readonly string[]).includes(base)) ||
    text.includes("metal")
  ) {
    return "metal";
  }
  if (text.includes("crypto") || base === "BTC" || base === "ETH") return "crypto";
  if (
    text.includes("index") ||
    text.includes("indices") ||
    text.includes("indice")
  ) {
    return "index";
  }
  if (text.includes("stock") || text.includes("shares") || text.includes("equity")) {
    return "stock";
  }
  // Brokers report CFDs in their contract currency (FXCM USOil: base = quote
  // = USD, Bund: EUR/EUR), which would otherwise read as a currency pair.
  if (text.includes("commodit") || text.includes("energ")) return "commodity";
  if (base && quote && base !== quote) return "forex";
  return "commodity";
}

function inferBase(symbol: string): string | undefined {
  return symbol.length >= 6 ? symbol.slice(0, 3) : undefined;
}

function inferQuote(symbol: string): string | undefined {
  return symbol.length >= 6 ? symbol.slice(3, 6) : undefined;
}

function formatSymbolName(
  symbol: string,
  base?: string,
  quote?: string,
): string {
  return base && quote ? `${base} / ${quote}` : symbol;
}
