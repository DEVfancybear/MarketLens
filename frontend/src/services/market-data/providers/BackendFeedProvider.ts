/**
 * BackendFeedProvider.
 *
 * Browser-side market-data adapter for one Go API feed stream (MT5 or
 * Binance). The browser never connects to Python/MT5 or Binance directly: the
 * Go API holds the upstream connections, caches the latest ticks, and this
 * provider opens one browser WebSocket per feed to `/api/v1/<feed>/stream`
 * (one connection for all symbols of that feed). REST `/<feed>/ticks` remains
 * a snapshot/replay endpoint; watchlist quotes use this push path instead of
 * polling; only a feed whose socket waits behind another feed's handshake
 * reads its cached quotes once over REST (`streamHandshakes.ts`). Chart candles come from `/api/v1/<feed>/history`; live `tick`
 * messages (flagged `live`) only move the forming bar between those reads
 * (`formingBar.ts`).
 *
 * The wire speaks the feed's own symbol names (`BTCUSDT`); app ids may carry
 * an exchange prefix (`BINANCE:BTCUSDT`), see `backendFeeds.ts`.
 */
import { apiWebSocketUrl, getJson } from "@/services/api/client";
import {
  RECONNECT_BACKOFF_MS,
  type MarketDataEvent,
  type MarketDataListener,
  type MarketProvider,
  type MarketQuote,
  type MarketSubscription,
  type Timeframe,
} from "@/types";
import {
  isOrderedTick,
  chartTickPrice,
} from "@/services/market-data/tickPrice";
import { normalizeMt5MarketSessions } from "@/services/market-data/mt5SessionStatus";
import {
  appSymbolId,
  backendFeedLabel,
  feedSymbol,
  type BackendFeed,
} from "@/services/market-data/backendFeeds";
import type { MarketDataServiceBinding } from "@/store/marketDataStore";
import { SymbolSubscriptionRegistry } from "../subscriptionRegistry";
import { noteServerTime } from "../serverClock";
import { StreamHandshakes } from "./streamHandshakes";

type StatusValue = Extract<MarketDataEvent, { type: "status" }>["status"];

type FeedStreamTick = {
  symbol: string;
  bid: number;
  ask: number;
  timestamp: number;
  time_msc?: number;
  /** When the API received the tick (ms, server clock). */
  received_at?: number;
  /** Traded quantity of the tick (Binance); MT5 ticks carry none. */
  volume?: number;
};

type FeedStreamMessage = {
  type?: "status" | "snapshot" | "tick" | "market_status" | "error";
  connected?: boolean;
  source?: string;
  symbols?: string[];
  ticks?: FeedStreamTick[];
  tick?: FeedStreamTick;
  sessions?: unknown[];
  updatedAt?: string;
  lastError?: string;
};

/**
 * One User Timing mark per feed and stage for the first time it happens after
 * page load (`marketlens:feed:<feed>:<stage>`), so a reload can be measured
 * with `performance.getEntriesByType("mark")` next to resource timings.
 */
const markedFeedStages = new Set<string>();
function markFeedStage(feed: BackendFeed, stage: string, detail?: Record<string, unknown>): void {
  const name = `marketlens:feed:${feed}:${stage}`;
  if (markedFeedStages.has(name)) return;
  markedFeedStages.add(name);
  try {
    performance.mark(name, detail ? { detail } : undefined);
  } catch {
    // User Timing unavailable (old browser, tests): nothing to record.
  }
}

/** Feed stream handshakes in flight; every feed shares the API host. */
const streamHandshakes = new StreamHandshakes<WebSocket>();

/** A cached-quote read only helps while it beats the queued handshake. */
const CACHED_QUOTES_TIMEOUT_MS = 3_000;

/**
 * How long the socket stays open after its last symbol left. A symbol or
 * interval switch unsubscribes the old chart symbol before it subscribes the
 * new one; with an empty watchlist that is the only symbol, and closing at
 * once reopened the socket (new handshake + snapshot) on every switch.
 */
export const FEED_IDLE_CLOSE_MS = 10_000;

export class BackendFeedProvider implements MarketDataServiceBinding {
  readonly name: MarketProvider;
  private readonly feed: BackendFeed;
  private readonly label: string;

  private listener: MarketDataListener | null;
  private readonly symbols = new Set<string>();
  private readonly subscriptions = new SymbolSubscriptionRegistry();
  private ws: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private idleCloseTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private manualClose = false;
  private readonly timestampBySymbol = new Map<string, number>();

  constructor(feed: BackendFeed, opts: { onEvent?: MarketDataListener } = {}) {
    this.feed = feed;
    this.name = feed;
    this.label = backendFeedLabel(feed);
    this.listener = opts.onEvent ?? null;
  }

  setListener(listener: MarketDataListener | null) {
    this.listener = listener;
  }

  connect() {
    if (this.symbols.size === 0) return;
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN ||
        this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }
    if (typeof WebSocket === "undefined") {
      this.emitStatus("error", "WebSocket unavailable");
      return;
    }

    this.manualClose = false;
    this.emitStatus(this.reconnectAttempt > 0 ? "reconnecting" : "connecting");

    const ws = new WebSocket(apiWebSocketUrl(`${this.feed}/stream`));
    this.ws = ws;
    markFeedStage(this.feed, "connect", { symbols: this.symbols.size });
    // One read per socket: at once while it is queued, else when it did not open.
    let quotesNeeded = true;
    const readQuotesOnce = () => {
      if (quotesNeeded) void this.readCachedQuotes();
      quotesNeeded = false;
    };
    if (streamHandshakes.begin(ws)) readQuotesOnce();

    ws.onopen = () => {
      quotesNeeded = false;
      streamHandshakes.end(ws);
      if (this.ws !== ws) return;
      markFeedStage(this.feed, "open", { symbols: this.symbols.size });
      this.reconnectAttempt = 0;
      this.emitStatus("connected");
      this.sendSymbols("set_symbols", [...this.symbols]);
    };
    ws.onmessage = (event) => {
      if (this.ws !== ws) return;
      this.handleMessage(event.data);
    };
    ws.onerror = () => {
      streamHandshakes.end(ws);
      if (this.ws !== ws || this.manualClose) return;
      this.emitStatus("error", `${this.label} stream WebSocket error`);
    };
    ws.onclose = () => {
      streamHandshakes.end(ws);
      if (this.ws === ws) this.ws = null;
      if (this.manualClose || this.symbols.size === 0) {
        this.emitStatus("disconnected");
        return;
      }
      this.emitStatus("reconnecting", `${this.label} stream disconnected`);
      readQuotesOnce();
      this.scheduleReconnect();
    };
  }

  disconnect() {
    this.manualClose = true;
    this.cancelIdleClose();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.reconnectAttempt = 0;
    this.closeSocket();
    this.emitStatus("disconnected");
  }

  subscribe(sub: MarketSubscription) {
    const symbol = sub.symbol.trim().toUpperCase();
    if (!symbol) return;
    const key = sub.channels.includes("kline")
      ? sub.timeframe ?? "kline"
      : "ticker";
    const streamed = this.subscriptions.has(symbol);
    if (!this.subscriptions.add(symbol, key)) return;
    // Another interval of a streamed symbol: the feed already sends its ticks.
    if (streamed) return;
    this.symbols.add(symbol);
    this.manualClose = false;
    this.cancelIdleClose();
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.sendSymbols("subscribe", [symbol]);
    } else {
      this.connect();
    }
  }

  unsubscribe(symbol: string, timeframe?: Timeframe) {
    const normalized = symbol.trim().toUpperCase();
    if (!this.subscriptions.has(normalized)) return;
    if (this.subscriptions.remove(normalized, timeframe ?? "ticker")) return;
    this.symbols.delete(normalized);
    this.timestampBySymbol.delete(normalized);
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.sendSymbols("unsubscribe", [normalized]);
    }
    if (this.symbols.size === 0) this.scheduleIdleClose();
  }

  /** Closes the socket once no symbol came back within `FEED_IDLE_CLOSE_MS`. */
  private scheduleIdleClose() {
    if (this.idleCloseTimer) return;
    this.idleCloseTimer = setTimeout(() => {
      this.idleCloseTimer = null;
      if (this.symbols.size > 0) return;
      this.manualClose = true;
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      this.closeSocket();
      this.emitStatus("disconnected");
    }, FEED_IDLE_CLOSE_MS);
  }

  private cancelIdleClose() {
    if (!this.idleCloseTimer) return;
    clearTimeout(this.idleCloseTimer);
    this.idleCloseTimer = null;
  }

  private handleMessage(raw: unknown) {
    let message: FeedStreamMessage;
    try {
      message = JSON.parse(String(raw)) as FeedStreamMessage;
    } catch {
      this.emitStatus("error", `Invalid ${this.label} stream message`);
      return;
    }

    if (message.type === "error") {
      this.emitStatus("error", message.lastError);
      return;
    }

    if (message.type === "status") {
      this.emitStatus(message.connected ? "connected" : "reconnecting", message.lastError);
      return;
    }

    if (message.type === "market_status") {
      this.emitSessions(message.sessions, message.source);
      return;
    }

    if (message.type === "snapshot") {
      if (message.connected === false) {
        this.emitStatus("reconnecting", message.lastError);
      } else {
        this.emitStatus("connected");
      }
      this.emitSessions(message.sessions, message.source);
      markFeedStage(this.feed, "snapshot", { ticks: message.ticks?.length ?? 0 });
      for (const tick of message.ticks ?? []) {
        const event = this.normalizeTick(tick, false);
        if (event) this.emit(event);
      }
      return;
    }

    if (message.type === "tick" && message.tick) {
      markFeedStage(this.feed, "tick");
      noteServerTime(message.tick.received_at);
      this.reconnectAttempt = 0;
      this.emitStatus("connected");
      const event = this.normalizeTick(message.tick, true);
      if (event) this.emit(event);
    }
  }

  /**
   * Reads the feed's cached quotes over REST, the same ticks its stream snapshot
   * will hold, while the socket waits behind another feed's handshake
   * (`streamHandshakes.ts`) and when a socket did not open. The snapshot still
   * follows; equal or older timestamps are dropped by the tick order check, so
   * nothing is applied twice. The answer counts whatever became of the socket:
   * until one opens it holds the only price the rows get.
   */
  private async readCachedQuotes() {
    // The first symbol opens the socket; the others of the same pass follow at once.
    await Promise.resolve();
    const symbols = [
      ...new Set([...this.symbols].map((s) => feedSymbol(s).toUpperCase()).filter(Boolean)),
    ];
    if (symbols.length === 0) return;
    let snapshot: { ticks?: FeedStreamTick[] };
    try {
      snapshot = await getJson<{ ticks?: FeedStreamTick[] }>(
        `${this.feed}/ticks?symbols=${encodeURIComponent(symbols.join(","))}`,
        { retry: 0, timeout: CACHED_QUOTES_TIMEOUT_MS },
      );
    } catch {
      // The stream snapshot carries the same quotes a moment later.
      return;
    }
    if (this.manualClose) return;
    markFeedStage(this.feed, "cached-quotes", { ticks: snapshot.ticks?.length ?? 0 });
    for (const tick of snapshot.ticks ?? []) {
      if (!this.symbols.has(appSymbolId(this.feed, tick.symbol ?? ""))) continue;
      const event = this.normalizeTick(tick, false);
      if (event) this.emit(event);
    }
  }

  private normalizeTick(tick: FeedStreamTick, live: boolean): MarketDataEvent | null {
    const symbol = tick.symbol?.trim() ? appSymbolId(this.feed, tick.symbol) : "";
    const bid = Number(tick.bid);
    const ask = Number(tick.ask);
    const last = chartTickPrice(bid, ask);
    if (!symbol || last === undefined) return null;

    const timestamp =
      Number.isFinite(tick.time_msc) && tick.time_msc
        ? tick.time_msc
        : tick.timestamp * 1000;
    if (!isOrderedTick(timestamp, this.timestampBySymbol.get(symbol))) {
      return null;
    }
    this.timestampBySymbol.set(symbol, timestamp);
    // Daily change needs the previous session close, which ticks do not
    // carry; MarketDataService fills it from D1 history (dailyChange.ts).
    const quote: MarketQuote = {
      symbol,
      last,
      change: Number.NaN,
      changePct: Number.NaN,
      bid,
      ask,
      volume: 0,
      timestamp,
    };
    const tickVolume = Number(tick.volume);
    return {
      type: "quote",
      provider: this.name,
      symbol,
      quote,
      live,
      ...(Number.isFinite(tickVolume) && tickVolume > 0 ? { tickVolume } : {}),
    };
  }

  private scheduleReconnect() {
    if (this.manualClose || this.reconnectTimer) return;
    const delay =
      RECONNECT_BACKOFF_MS[
        Math.min(this.reconnectAttempt, RECONNECT_BACKOFF_MS.length - 1)
      ];
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private sendSymbols(type: "subscribe" | "unsubscribe" | "set_symbols", symbols: string[]) {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    const unique = [
      ...new Set(symbols.map((s) => feedSymbol(s).toUpperCase()).filter(Boolean)),
    ];
    if (unique.length === 0 && type !== "set_symbols") return;
    this.ws.send(JSON.stringify({ type, symbols: unique }));
  }

  private closeSocket() {
    const ws = this.ws;
    this.ws = null;
    if (
      ws &&
      (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)
    ) {
      ws.close();
    }
  }

  private emit(event: MarketDataEvent) {
    if (event.type === "quote") markFeedStage(this.feed, "quote");
    this.listener?.(event);
  }

  private emitSessions(raw: unknown, source?: string) {
    // Broker trading sessions are an MT5 concept; crypto trades around the clock.
    if (this.feed !== "mt5") return;
    const sessions = normalizeMt5MarketSessions(raw, Date.now() / 1000, source);
    if (sessions.length === 0) return;
    this.emit({ type: "sessions", provider: this.name, sessions });
  }

  private emitStatus(status: StatusValue, error?: string) {
    this.listener?.({ type: "status", provider: this.name, status, error });
  }
}
