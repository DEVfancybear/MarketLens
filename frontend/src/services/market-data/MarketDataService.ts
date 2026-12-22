/**
 * MarketDataService (Phase 1, Step 6).
 *
 * Owns the concrete providers (the Go API feeds MT5, FXCM, OANDA and Binance,
 * and the legacy TwelveData adapter), routes each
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
  publishMarketTick,
  type MarketDataServiceBinding,
} from "@/store/marketDataStore";
import {
  TF_SECONDS,
  type ConnectionStatus,
  type MarketDataEvent,
  type MarketCandle,
  type MarketProvider,
  type MarketQuote,
  type MarketSubscription,
  type Timeframe,
  subscriptionKey,
} from "@/types";
import { TwelveDataProvider } from "./providers/TwelveDataProvider";
import { BackendFeedProvider } from "./providers/BackendFeedProvider";
import { BACKEND_FEEDS, isBackendFeed, type BackendFeed } from "./backendFeeds";
import {
  getMarketSymbol,
  twelveDataSymbolMap,
} from "./symbols";
import { CandleEngine } from "./CandleEngine";
import { openingSessionBar, tickBarUpdate, type BarTick } from "./formingBar";
import { getHistoricalDataService } from "./HistoricalDataService";
import {
  dailyChangeReference,
  dailySessionFor,
  inTradingHours,
  quoteTimeSeconds,
  referenceCoversQuote,
  referenceMissesClose,
  sessionChangeReference,
  sessionReferenceWindow,
  withDailyChange,
  type DailyChangeReference,
} from "./dailyChange";

/** Minimum gap between two daily-change reference loads for one symbol. */
const DAILY_REFERENCE_RETRY_MS = 30_000;
/** Enough D1 bars to skip a weekend/holiday and a stale current bar. */
const DAILY_REFERENCE_BARS = 6;

/** Providers that stream price ticks only (no klines) → candles are built locally. */
const TICK_ONLY: Record<MarketProvider, boolean> = {
  twelvedata: true,
  // Backend feed ticks are not OHLC. Chart candles come from the feed's
  // history (MT5/FXCM/OANDA rates, Binance klines); live ticks only move the forming bar
  // between history reads (`formingBar.ts`), they never build a history of
  // their own.
  binance: false,
  "binance-futures": false,
  mt5: false,
  fxcm: false,
  oanda: false,
  mock: false,
};

export interface MarketDataServiceOptions {
  twelveDataApiKey?: string;
}

export class MarketDataService implements MarketDataServiceBinding {
  private readonly twelve: TwelveDataProvider | null;
  /** One WebSocket per Go API feed, shared by every symbol of that feed. */
  private readonly feeds: Record<BackendFeed, BackendFeedProvider>;

  /** Active canonical symbols per provider (drives connect()/status aggregation). */
  private readonly symbolsByProvider: Record<MarketProvider, Set<string>> = {
    binance: new Set(),
    "binance-futures": new Set(),
    fxcm: new Set(),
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
  // Backend tick names are normalized. Retain each original chart key so
  // an unrelated watchlist quote never walks the other subscriptions.
  private readonly barsByTick = new Map<string, Map<string, { symbol: string; timeframe: Timeframe }>>();

  /** Previous-session close per backend feed symbol (TradingView daily Chg / Chg%). */
  private readonly dailyReferences = new Map<string, DailyChangeReference>();
  private readonly dailyReferenceRequestedAt = new Map<string, number>();

  /** Newest live feed tick per symbol (price, market time, browser receive time). */
  private readonly liveTicks = new Map<string, BarTick & { receivedAt: number }>();
  /**
   * Since when live ticks are no longer applied to a stored series
   * (tickKey:timeframe): the chart left it, or a prefetch stored it without a
   * chart streaming it. See catchUpCachedSeries.
   */
  private readonly seriesDetachedAt = new Map<string, number>();

  /** Latest status reported by each provider. */
  private readonly statuses: Record<MarketProvider, ConnectionStatus> = {
    binance: "disconnected",
    "binance-futures": "disconnected",
    fxcm: "disconnected",
    twelvedata: "disconnected",
    oanda: "disconnected",
    mt5: "disconnected",
    mock: "disconnected",
  };

  constructor(opts: MarketDataServiceOptions = {}) {
    const onEvent = (e: MarketDataEvent) => this.handleEvent(e);

    this.feeds = {
      mt5: new BackendFeedProvider("mt5", { onEvent }),
      fxcm: new BackendFeedProvider("fxcm", { onEvent }),
      oanda: new BackendFeedProvider("oanda", { onEvent }),
      binance: new BackendFeedProvider("binance", { onEvent }),
      "binance-futures": new BackendFeedProvider("binance-futures", { onEvent }),
    };

    // TwelveData: legacy browser adapter for symbols a catalog assigns to it.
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

    // MT5 and Binance symbols are discovered from the backend catalogs and
    // routed back to the Go API's tick cache of their feed. No third-party
    // fallback is allowed here.
    if (isBackendFeed(meta.provider)) {
      return { provider: meta.provider, binding: this.feeds[meta.provider] };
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

    console.warn("[MarketDataService] No provider for", symbol, "—", meta.provider);
    return null;
  }

  // --------------------------------------------------------------- binding API
  connect() {
    for (const feed of BACKEND_FEEDS) {
      if (this.symbolsByProvider[feed].size > 0) this.feeds[feed].connect();
    }
    if (this.symbolsByProvider.twelvedata.size > 0) this.twelve?.connect();
  }

  disconnect() {
    for (const feed of BACKEND_FEEDS) this.feeds[feed].disconnect();
    this.twelve?.disconnect();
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
    if (sub.timeframe && sub.channels.includes("kline")) {
      const tick = tickKey(sub.symbol);
      let targets = this.barsByTick.get(tick);
      if (!targets) this.barsByTick.set(tick, targets = new Map());
      targets.set(key, { symbol: sub.symbol, timeframe: sub.timeframe });
    }
    if (process.env.NODE_ENV !== "production") {
      console.debug("[MarketDataService] subscribe", sub.symbol, "→", routed.provider);
    }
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
    if (timeframe && subscriptions?.get(key)?.channels.includes("kline")) {
      this.noteSeriesDetached(symbol, timeframe);
      const tick = tickKey(symbol);
      const targets = this.barsByTick.get(tick);
      targets?.delete(key);
      if (!targets?.size) this.barsByTick.delete(tick);
    }
    subscriptions?.delete(key);

    if (!subscriptions || subscriptions.size === 0) {
      this.subscriptionsBySymbol.delete(symbol);
      this.symbolsByProvider[provider]?.delete(symbol);
      this.tfBySymbol.delete(symbol);
      this.candleEngine.reset(symbol);
      this.liveTicks.delete(tickKey(symbol));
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
        const fromFeed = isBackendFeed(event.provider);
        const quote = fromFeed ? this.applyDailyChange(event.quote) : event.quote;
        if (fromFeed && event.live) {
          const tick: BarTick = {
            price: event.quote.bid ?? event.quote.last,
            timeSec: Math.floor(event.quote.timestamp / 1000),
            ...(event.tickVolume !== undefined ? { volume: event.tickVolume } : {}),
          };
          const key = tickKey(event.symbol);
          this.liveTicks.set(key, { ...tick, receivedAt: Date.now() });
          const targets = this.barsByTick.get(key);
          if (!targets) {
            store.updateQuote(quote);
            break;
          }
          const updates: { symbol: string; timeframe: Timeframe; candle: MarketCandle }[] = [];
          for (const { symbol, timeframe } of targets.values()) {
            const candle = this.barWithTick(symbol, timeframe, tick);
            if (candle) updates.push({ symbol, timeframe, candle });
          }
          publishMarketTick(quote, updates);
          break;
        }
        store.updateQuote(quote);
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
      case "status": {
        this.statuses[event.provider] = event.status;
        if (event.provider === "mt5" && event.status !== "connected") {
          store.clearMarketSessions("mt5");
        }
        const status = this.aggregateStatus();
        if (status !== store.connectionStatus) store.setConnectionStatus(status);
        break;
      }
      case "sessions":
        store.setMarketSessions(event.sessions);
        break;
    }
  }

  private applyLiveTick(
    symbol: string,
    timeframe: Timeframe,
    tick: BarTick,
    countVolume: boolean,
  ): void {
    const candle = this.barWithTick(symbol, timeframe, tick, countVolume);
    if (candle) getMarketDataState().updateCandle(symbol, timeframe, candle);
  }

  /** The forming bar after a tick; null when the tick changes nothing or the bar is not made of such ticks. */
  private barWithTick(symbol: string, timeframe: Timeframe, tick: BarTick, countVolume?: boolean) {
    const series = getMarketDataState().getCandles(symbol, timeframe);
    const session = TF_SECONDS[timeframe] >= TF_SECONDS["1D"]
      ? dailySessionFor(getMarketSymbol(symbol))
      : null;
    if (session?.tradingDay) {
      if (!inTradingHours(session, tick.timeSec)) return null;
      const opened = openingSessionBar(series, timeframe, tick, session, countVolume);
      if (opened) return opened;
    }
    return tickBarUpdate(series, timeframe, tick, countVolume);
  }

  /**
   * After a history read replaced the latest bars, put back the newest live
   * tick if it arrived after the read started: the read may predate it, and
   * the candle would otherwise step back until the next tick.
   */
  reapplyLatestTick(symbol: string, timeframe: Timeframe, receivedAfterMs: number): void {
    const tick = this.liveTicks.get(tickKey(symbol));
    if (!tick || tick.receivedAt < receivedAfterMs) return;
    this.applyLiveTick(symbol, timeframe, tick, false);
  }

  /**
   * A first (cold) latest window can come from the API's candle cache, whose
   * forming bar trailed the tick stream by minutes before the API folded its
   * newest tick in (BTCUSDm: 46,222 served, 46,437 streamed; the chart jumped
   * on its first refresh). `liveTicks` holds only symbols this page streams, so
   * its tick is the current price whenever it arrived. A tick before the
   * window's last bar is ignored by `tickBarUpdate`.
   */
  applyStreamedPrice(symbol: string, timeframe: Timeframe): void {
    this.reapplyLatestTick(symbol, timeframe, 0);
  }

  /**
   * A cached series painted again after the chart left it: its forming bar
   * stopped at the last tick it streamed, while the watchlist kept the
   * symbol's live ticks. Put back the newest tick received since, so the first
   * frame shows the current price instead of jumping to it on the next tick.
   */
  catchUpCachedSeries(symbol: string, timeframe: Timeframe): void {
    const detachedAt = this.seriesDetachedAt.get(`${tickKey(symbol)}:${timeframe}`);
    if (detachedAt === undefined) return;
    this.reapplyLatestTick(symbol, timeframe, detachedAt);
  }

  /** The stored series stops receiving live ticks from now on (see catchUpCachedSeries). */
  noteSeriesDetached(symbol: string, timeframe: Timeframe): void {
    this.seriesDetachedAt.set(`${tickKey(symbol)}:${timeframe}`, Date.now());
  }

  private applyDailyChange(quote: MarketQuote): MarketQuote {
    const quoteTime = quoteTimeSeconds(quote);
    const reference = this.dailyReferences.get(quote.symbol);
    if (reference && referenceCoversQuote(reference, quoteTime)) {
      if (referenceMissesClose(reference, quoteTime)) this.requestDailyReference(quote.symbol);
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
    // Forex, metals, indices and commodities close their day at 17:00 New
    // York on TradingView and US stocks at 16:00, not at the broker's D1
    // boundary, so that close is read from intraday bars.
    const session = dailySessionFor(getMarketSymbol(symbol));
    const { timeframe, limit } = session
      ? sessionReferenceWindow(session)
      : ({ timeframe: "1D", limit: DAILY_REFERENCE_BARS } as const);
    void getHistoricalDataService()
      .loadHistory({ symbol, timeframe, limit })
      .then((bars) => {
        const store = getMarketDataState();
        const current = store.getQuote(symbol);
        const quoteTime = current ? quoteTimeSeconds(current) : now / 1000;
        const reference = session
          ? sessionChangeReference(bars, quoteTime, session)
          : dailyChangeReference(bars, quoteTime);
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

function tickKey(symbol: string): string {
  return symbol.trim().toUpperCase();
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
