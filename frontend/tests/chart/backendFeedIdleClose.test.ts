import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import test, { mock } from "node:test";

type ResolveFilename = (
  request: string,
  parent: unknown,
  isMain: boolean,
  options?: unknown,
) => string;

// Map the app's `@/` imports to the compiled test sources.
const moduleLoader = Module as unknown as { _resolveFilename: ResolveFilename };
const originalResolveFilename = moduleLoader._resolveFilename.bind(Module);
moduleLoader._resolveFilename = (request, parent, isMain, options) =>
  originalResolveFilename(
    request.startsWith("@/") ? path.resolve(__dirname, "../../src", request.slice(2)) : request,
    parent,
    isMain,
    options,
  );

class FakeSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static opened: FakeSocket[] = [];
  readyState = FakeSocket.CONNECTING;
  sent: Array<{ type: string; symbols: string[] }> = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.opened.push(this);
  }
  open() {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = FakeSocket.CLOSED;
    this.onclose?.();
  }
}

(globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeSocket;
(globalThis as unknown as { window: unknown }).window = {
  location: { protocol: "http:", host: "127.0.0.1:3000", hostname: "127.0.0.1", origin: "http://127.0.0.1:3000" },
};

const { BackendFeedProvider, FEED_IDLE_CLOSE_MS } = require(
  "../../src/services/market-data/providers/BackendFeedProvider",
) as typeof import("../../src/services/market-data/providers/BackendFeedProvider");

function setup() {
  FakeSocket.opened = [];
  const statuses: string[] = [];
  const provider = new BackendFeedProvider("mt5", {
    onEvent: (event) => {
      if (event.type === "status") statuses.push(event.status);
    },
  });
  return { provider, statuses };
}

test("a symbol or interval switch keeps the feed socket open", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { provider } = setup();
    provider.subscribe({ symbol: "EURUSDm", channels: ["kline"], timeframe: "15m" });
    const socket = FakeSocket.opened[0];
    socket.open();

    // Chart switch: the old kline leaves before the new one arrives.
    provider.unsubscribe("EURUSDm", "15m");
    provider.subscribe({ symbol: "EURUSDm", channels: ["kline"], timeframe: "1H" });
    provider.unsubscribe("EURUSDm", "1H");
    provider.subscribe({ symbol: "XAUUSDm", channels: ["kline"], timeframe: "1H" });
    mock.timers.tick(FEED_IDLE_CLOSE_MS * 2);

    assert.equal(FakeSocket.opened.length, 1, "no second socket");
    assert.equal(socket.readyState, FakeSocket.OPEN);
    assert.deepEqual(socket.sent.at(-1), { type: "subscribe", symbols: ["XAUUSDM"] });
  } finally {
    mock.timers.reset();
  }
});

test("the feed socket closes once no symbol came back", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { provider, statuses } = setup();
    provider.subscribe({ symbol: "EURUSDm", channels: ["ticker"] });
    const socket = FakeSocket.opened[0];
    socket.open();
    provider.unsubscribe("EURUSDm");

    mock.timers.tick(FEED_IDLE_CLOSE_MS - 1);
    assert.equal(socket.readyState, FakeSocket.OPEN);
    mock.timers.tick(1);
    assert.equal(socket.readyState, FakeSocket.CLOSED);
    assert.equal(statuses.at(-1), "disconnected");

    // No reconnect afterwards.
    mock.timers.tick(60_000);
    assert.equal(FakeSocket.opened.length, 1);
  } finally {
    mock.timers.reset();
  }
});

test("another interval of a streamed symbol sends nothing to the feed", () => {
  const { provider } = setup();
  provider.subscribe({ symbol: "EURUSDm", channels: ["kline"], timeframe: "5m" });
  const socket = FakeSocket.opened[0];
  socket.open();
  const sentBefore = socket.sent.length;

  // Chart interval switch: the new kline arrives before the old one leaves.
  provider.subscribe({ symbol: "EURUSDm", channels: ["kline"], timeframe: "1m" });
  provider.unsubscribe("EURUSDm", "5m");

  assert.equal(socket.sent.length, sentBefore, "no unsubscribe / subscribe round trip");
  provider.unsubscribe("EURUSDm", "1m");
  assert.deepEqual(socket.sent.at(-1), { type: "unsubscribe", symbols: ["EURUSDM"] });
});

/** Two feeds start together: the second waits for the first one's handshake and reads its quotes over REST. */
async function queuedFeed(whileReading: (provider: InstanceType<typeof BackendFeedProvider>, socket: FakeSocket) => void) {
  FakeSocket.opened = [];
  const originalFetch = globalThis.fetch;
  let answer: () => void = () => {};
  const requests: Array<string | null> = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    requests.push(new URL(input instanceof Request ? input.url : String(input)).searchParams.get("symbols"));
    await new Promise<void>((resolve) => { answer = resolve; });
    return Response.json({
      ticks: [
        { symbol: "BTCUSDT", bid: 45_000, ask: 45_001, timestamp: 1_797_953_646 },
        { symbol: "ETHUSDT", bid: 2_500, ask: 2_501, timestamp: 1_797_953_646 },
      ],
    });
  }) as typeof fetch;
  const first = new BackendFeedProvider("mt5");
  const quoted: string[] = [];
  const second = new BackendFeedProvider("binance-futures", {
    onEvent: (event) => {
      if (event.type === "quote") quoted.push(event.symbol);
    },
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  try {
    first.subscribe({ symbol: "EURUSDm", channels: ["ticker"] });
    second.subscribe({ symbol: "BINANCE:BTCUSDT.P", channels: ["ticker"] });
    second.subscribe({ symbol: "BINANCE:ETHUSDT.P", channels: ["ticker"] });
    await settle();
    whileReading(second, FakeSocket.opened[1]);
    answer();
    await settle();
    // The socket fails, now or a second time, after its read was answered.
    FakeSocket.opened[1].close();
    await settle();
    assert.deepEqual(requests, ["BTCUSDT,ETHUSDT"], "one read for every symbol added together");
    return quoted;
  } finally {
    first.disconnect();
    second.disconnect();
    globalThis.fetch = originalFetch;
  }
}

test("quotes read over REST count although the socket failed meanwhile", async () => {
  const quoted = await queuedFeed((_, socket) => socket.close());
  assert.deepEqual(quoted, ["BINANCE:BTCUSDT.P", "BINANCE:ETHUSDT.P"]);
});

test("quotes read over REST are dropped for a symbol that left and after a disconnect", async () => {
  assert.deepEqual(
    await queuedFeed((provider) => provider.unsubscribe("BINANCE:ETHUSDT.P")),
    ["BINANCE:BTCUSDT.P"],
  );
  assert.deepEqual(await queuedFeed((provider) => provider.disconnect()), []);
});

test("a socket that never opened reads the quotes over REST, one that dropped does not", async () => {
  const originalFetch = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    requests.push(new URL(input instanceof Request ? input.url : String(input)).search);
    return Response.json({ ticks: [{ symbol: "EURUSDM", bid: 1.2, ask: 1.2, timestamp: 1_797_953_646 }] });
  }) as typeof fetch;
  FakeSocket.opened = [];
  const quoted: string[] = [];
  const provider = new BackendFeedProvider("mt5", {
    onEvent: (event) => {
      if (event.type === "quote") quoted.push(event.symbol);
    },
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  try {
    provider.subscribe({ symbol: "EURUSDm", channels: ["ticker"] });
    await settle();
    assert.deepEqual(requests, [], "the only handshake: its snapshot is the first read");
    FakeSocket.opened[0].close();
    await settle();
    assert.deepEqual(requests, ["?symbols=EURUSDM"]);
    assert.equal(quoted.length, 1);

    provider.connect();
    FakeSocket.opened[1].open();
    FakeSocket.opened[1].close();
    await settle();
    assert.equal(requests.length, 1);
  } finally {
    provider.disconnect();
    globalThis.fetch = originalFetch;
  }
});
