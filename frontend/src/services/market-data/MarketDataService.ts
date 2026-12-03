/**
 * MarketDataService (Phase 1, Step 6).
 *
 * Owns the concrete providers (Binance + OANDA + TwelveData), routes each
 * symbol to the right one (via the symbol registry), fans normalized
 * `MarketDataEvent`s into `marketDataStore`, and aggregates a single connection
 * status for the UI.
 *
 * It implements `MarketDataServiceBinding`, so once `attachMarketDataService()`
 * binds it, the store's intents (`connect/disconnect/subscribe/unsubscribe`)
 * delegate here. Pure service layer — no React/UI.
 *
 * Reconnect/auto-resubscribe lives in the providers; this service only routes.
 */
import {
  attachMarketDataService,
  getMarketDataState,
  type MarketDataServiceBinding,
} from "@/store/marketDataStore";
import {
  type ConnectionStatus,
  type MarketDataEvent,
  type MarketProvider,
  type MarketQuote,
  type MarketSubscription,
  type Timeframe,
  subscriptionKey,
} from "@/types";
import { BinanceProvider } from "./providers/BinanceProvider";
import { TwelveDataProvider } from "./providers/TwelveDataProvider";
import { OandaProvider } from "./providers/OandaProvider";
import { Mt5Provider } from "./providers/Mt5Provider";
import {
  getMarketSymbol,
  MARKET_SYMBOLS,
  twelveDataSymbolMap,
} from "./symbols";
import { CandleEngine } from "./CandleEngine";
import { getHistoricalDataService } from "./HistoricalDataService";
import {
  dailyChangeReference,
  quoteTimeSeconds,
  referenceCoversQuote,
  withDailyChange,
  type DailyChangeReference,
} from "./dailyChange";

/** Minimum gap between two D1 reference loads for one symbol. */
const DAILY_REFERENCE_RETRY_MS = 30_000;
/** Enough D1 bars to skip a weekend/holiday and a stale current bar. */
const DAILY_REFERENCE_BARS = 6;

/** Providers that stream price ticks only (no klines) → candles are built locally. */
const TICK_ONLY: Record<MarketProvider, boolean> = {
  binance: false,
  twelvedata: true,
  oanda: true,
  // MT5 ticks are bid/ask snapshots, not OHLC. Chart candles must come from
  // MT5 rates/history, so do not synthesize candles from ticks.
  mt5: false,
  mock: false,
};

export interface MarketDataServiceOptions {
  twelveDataApiKey?: string;
  oandaApiKey?: string;
  oandaAccountId?: string;
  oandaPractice?: boolean;
}

export class MarketDataService implements MarketDataServiceBinding {
  private readonly binance: BinanceProvider;
  private readonly twelve: TwelveDataProvider | null;
  private readonly oanda: OandaProvider | null;
  private readonly mt5: Mt5Provider;

  /** Active canonical symbols per provider (drives connect()/status aggregation). */
  private readonly symbolsByProvider: Record<MarketProvider, Set<string>> = {
    binance: new Set(),
    twelvedata: new Set(),
    oanda: new Set(),
    mt5: new Set(),
    mock: new Set(),
  };

  /** Builds candles from price ticks for tick-only providers. */
  private readonly candleEngine = new CandleEngine();

  /** Active kline timeframe per symbol (so ticks build the right bar). */
  private readonly tfBySymbol = new Map<string, Timeframe>();

  /** Provider-facing subscriptions retained across ticker/kline consumers. */
  private readonly subscriptionsBySymbol = new Map<
    string,
    Map<string, MarketSubscription>
  >();

  /** Previous-session close per MT5 symbol (TradingView daily Chg / Chg%). */
  private readonly dailyReferences = new Map<string, DailyChangeReference>();
  private readonly dailyReferenceRequestedAt = new Map<string, number>();

  /** Latest status reported by each provider. */
  private readonly statuses: Record<MarketProvider, ConnectionStatus> = {
    binance: "disconnected",
    twelvedata: "disconnected",
    oanda: "disconnected",
    mt5: "disconnected",
    mock: "disconnected",
  };

  constructor(opts: MarketDataServiceOptions = {}) {
    const onEvent = (e: MarketDataEvent) => this.handleEvent(e);

    this.binance = new BinanceProvider({ onEvent });
    this.mt5 = new Mt5Provider({ onEvent });

    // OANDA: the primary forex/metals/indices provider.
    const oandaKey = opts.oandaApiKey ?? process.env.NEXT_PUBLIC_OANDA_API_KEY;
    const oandaAccountId =
      opts.oandaAccountId ?? process.env.NEXT_PUBLIC_OANDA_ACCOUNT_ID;
    if (oandaKey) {
      console.debug("[MarketDataService] OandaProvider ENABLED");
      this.oanda = new OandaProvider({
        onEvent,
        apiKey: oandaKey,
        accountId: oandaAccountId,
        practice: opts.oandaPractice !== false,
        symbolMap: buildOandaSymbolMap(),
      });
    } else {
      this.oanda = null;
      console.debug(
        "[MarketDataService] OandaProvider DISABLED — no NEXT_PUBLIC_OANDA_API_KEY",
      );
    }

    // TwelveData: fallback for forex/metals/indices when OANDA is unavailable.
    const tdKey =
      opts.twelveDataApiKey ?? process.env.NEXT_PUBLIC_TWELVEDATA_API_KEY;
    if (tdKey) {
      console.debug(
        "[MarketDataService] TwelveDataProvider ENABLED (fallback)",
      );
      this.twelve = new TwelveDataProvider({
        onEvent,
        apiKey: tdKey,
        symbolMap: twelveDataSymbolMap(),
      });
    } else {
      this.twelve = null;
      console.debug("[MarketDataService] TwelveData DISABLED — no key");
    }
  }

  // --------------------------------------------------------------- routing
  private route(
    symbol: string,
  ): { provider: MarketProvider; binding: MarketDataServiceBinding } | null {
    const meta = getMarketSymbol(symbol);
    if (!meta) return null;

    // MT5 symbols are discovered from the backend catalog and routed back to
    // the Go API's MT5 tick cache. No third-party fallback is allowed here.
    if (meta.provider === "mt5") {
      return { provider: "mt5", binding: this.mt5 };
    }

    if (meta.provider === "oanda") {
      if (this.oanda) return { provider: "oanda", binding: this.oanda };
      if (this.twelve) return { provider: "twelvedata", binding: this.twelve };
      console.warn(
        "[MarketDataService] No provider for",
        symbol,
        "— OANDA/TwelveData keys missing",
      );
      return null;
    }

    if (meta.provider === "twelvedata") {
      if (this.twelve) return { provider: "twelvedata", binding: this.twelve };
      console.warn(
        "[MarketDataService] No provider for",
        symbol,
        "— TwelveData key missing",
      );
      return null;
    }

    return { provider: "binance", binding: this.binance };
  }

  // --------------------------------------------------------------- binding API
  connect() {
    if (this.symbolsByProvider.binance.size > 0) this.binance.connect();
    if (this.symbolsByProvider.twelvedata.size > 0) this.twelve?.connect();
    if (this.symbolsByProvider.oanda.size > 0) this.oanda?.connect();
    if (this.symbolsByProvider.mt5.size > 0) this.mt5.connect();
  }

  disconnect() {
    this.binance.disconnect();
    this.twelve?.disconnect();
    this.oanda?.disconnect();
    this.mt5.disconnect();
  }

  subscribe(sub: MarketSubscription) {
    const routed = this.route(sub.symbol);
    if (!routed) {
      console.warn(
        "[MarketDataService] subscribe DROPPED for",
        sub.symbol,
        "— no route",
      );
      return;
    }
    const key = subscriptionKey(
      sub.symbol,
      sub.channels.includes("kline") ? sub.timeframe : undefined,
    );
    const subscriptions =
      this.subscriptionsBySymbol.get(sub.symbol) ??
      new Map<string, MarketSubscription>();
    if (subscriptions.has(key)) return;
    subscriptions.set(key, sub);
    this.subscriptionsBySymbol.set(sub.symbol, subscriptions);
    console.debug(
      "[MarketDataService] subscribe",
      sub.symbol,
      "→",
      routed.provider,
    );
    this.symbolsByProvider[routed.provider].add(sub.symbol);
    if (sub.timeframe) this.tfBySymbol.set(sub.symbol, sub.timeframe);
    routed.binding.subscribe(sub);
  }

  unsubscribe(symbol: string, timeframe?: Timeframe) {
    const meta = getMarketSymbol(symbol);
    if (!meta) return;

    const provider = meta.provider;
    const key = subscriptionKey(symbol, timeframe);
    const subscriptions = this.subscriptionsBySymbol.get(symbol);
    subscriptions?.delete(key);

    if (!subscriptions || subscriptions.size === 0) {
      this.subscriptionsBySymbol.delete(symbol);
      this.symbolsByProvider[provider]?.delete(symbol);
      this.tfBySymbol.delete(symbol);
      this.candleEngine.reset(symbol);
      if (provider === "mt5") getMarketDataState().clearMarketSession(symbol);
    } else if (timeframe) {
      this.candleEngine.reset(symbol, timeframe);
      const remainingKline = [...subscriptions.values()].find((sub) =>
        sub.channels.includes("kline"),
      );
      if (remainingKline?.timeframe) {
        this.tfBySymbol.set(symbol, remainingKline.timeframe);
      } else {
        this.tfBySymbol.delete(symbol);
      }
    }

    const routed = this.route(symbol);
    if (routed) routed.binding.unsubscribe(symbol, timeframe);
  }

  // --------------------------------------------------------------- event routing
  private handleEvent(event: MarketDataEvent) {
    const store = getMarketDataState();
    switch (event.type) {
      case "quote": {
        store.updateQuote(
          event.provider === "mt5" ? this.applyDailyChange(event.quote) : event.quote,
        );
        if (TICK_ONLY[event.provider]) {
          const tf = this.tfBySymbol.get(event.symbol);
          if (tf) {
            if (!this.candleEngine.getCurrent(event.symbol, tf)) {
              this.candleEngine.seedHistory(
                event.symbol,
                tf,
                store.getCandles(event.symbol, tf),
              );
            }
            const { current, closed } = this.candleEngine.applyTick(
              event.symbol,
              tf,
              event.quote.last,
              Math.floor(event.quote.timestamp / 1000),
              event.quote.volume,
            );
            if (closed) store.updateCandle(event.symbol, tf, closed);
            store.updateCandle(event.symbol, tf, current);
          }
        }
        break;
      }
      case "candle":
        store.updateCandle(event.symbol, event.timeframe, event.candle);
        break;
      case "status":
        this.statuses[event.provider] = event.status;
        if (event.provider === "mt5" && event.status !== "connected") {
          store.clearMarketSessions("mt5");
        }
        store.setConnectionStatus(this.aggregateStatus());
        break;
      case "sessions":
        store.setMarketSessions(event.sessions);
        break;
    }
  }

  private applyDailyChange(quote: MarketQuote): MarketQuote {
    const quoteTime = quoteTimeSeconds(quote);
    const reference = this.dailyReferences.get(quote.symbol);
    if (reference && referenceCoversQuote(reference, quoteTime)) {
      return withDailyChange(quote, reference);
    }
    this.requestDailyReference(quote.symbol);
    // A reference from an older session would show yesterday's move: show
    // "—" until the new previous close is known.
    return withDailyChange(quote, null);
  }

  private requestDailyReference(symbol: string): void {
    const now = Date.now();
    const last = this.dailyReferenceRequestedAt.get(symbol);
    if (last !== undefined && now - last < DAILY_REFERENCE_RETRY_MS) return;
    this.dailyReferenceRequestedAt.set(symbol, now);
    void getHistoricalDataService()
      .loadHistory({ symbol, timeframe: "1D", limit: DAILY_REFERENCE_BARS })
      .then((bars) => {
        const store = getMarketDataState();
        const current = store.getQuote(symbol);
        const quoteTime = current ? quoteTimeSeconds(current) : now / 1000;
        const reference = dailyChangeReference(bars, quoteTime);
        if (!reference) return;
        this.dailyReferences.set(symbol, reference);
        if (current && referenceCoversQuote(reference, quoteTime)) {
          store.updateQuote(withDailyChange(current, reference));
        }
      })
      .catch((error: unknown) => {
        console.warn("[MarketDataService] daily change reference failed", symbol, error);
      });
  }

  /** Collapse per-provider statuses (only providers with active subs count). */
  private aggregateStatus(): ConnectionStatus {
    const active = (
      Object.keys(this.symbolsByProvider) as MarketProvider[]
    ).filter((p) => this.symbolsByProvider[p].size > 0);
    if (active.length === 0) return "disconnected";
    const s = active.map((p) => this.statuses[p]);
    if (s.includes("connected")) return "connected";
    if (s.includes("connecting")) return "connecting";
    if (s.includes("reconnecting")) return "reconnecting";
    if (s.includes("error")) return "error";
    return "disconnected";
  }
}

// ---- singleton bootstrap ----------------------------------------------------
let singleton: MarketDataService | null = null;

/**
 * Lazily create the service and bind it to the store. Call once during app
 * bootstrap (GlobalRuntime → useMarketDataBootstrap). Idempotent.
 */
export function getMarketDataService(
  opts?: MarketDataServiceOptions,
): MarketDataService {
  if (!singleton) {
    singleton = new MarketDataService(opts);
    attachMarketDataService(singleton);
  }
  return singleton;
}

// ---- symbol maps -------------------------------------------------------------

/** Canonical app id → OANDA instrument name (EUR_USD format). */
function buildOandaSymbolMap(): Record<string, string> {
  return Object.fromEntries(
    MARKET_SYMBOLS.filter((s) => s.provider === "oanda").map((s) => [
      s.id,
      s.providerSymbol,
    ]),
  );
}
