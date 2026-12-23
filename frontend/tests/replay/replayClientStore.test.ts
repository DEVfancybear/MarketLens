import assert from "node:assert/strict";
import test from "node:test";
import type {
  ReplayBar,
  ReplayEventEnvelope,
  ReplayRevealedBarsSnapshot,
  ReplaySessionSnapshot,
} from "../../src/services/api/resources/replayApi";
import { mergeReplayBars, ReplayClientStore } from "../../src/store/replayClientStore";

function snapshot(): ReplaySessionSnapshot {
  return {
    id: "session-1",
    status: "paused",
    mode: "single_chart",
    generation: 1,
    version: 1,
    lastEventSeq: 0,
    speed: 1,
    replayIntervalSeconds: 60,
    startTime: "2026-05-01T10:00:00Z",
    simulatedTime: "2026-05-01T10:00:00Z",
    pauseReason: "created",
    tracks: [{
      id: "track-1",
      slot: 0,
      symbol: "EURUSD",
      provider: "mt5",
      marketCalendar: "mt5:EURUSD:UTC",
      chartTimeframe: "1m",
      cursorSeq: 10,
      visibleThrough: "2026-05-01T10:00:00Z",
      dataset: {
        id: "dataset-1",
        dataKind: "bars",
        sourceTimeframe: "1m",
        baseIntervalSeconds: 60,
        firstAvailableTime: "2026-05-01T09:00:00Z",
        lastAvailableTime: "2026-05-01T11:00:00Z",
        snapshotAt: "2026-05-01T11:00:00Z",
        rowCount: 121,
        checksumSha256: "a".repeat(64),
        status: "ready",
      },
    }],
    createdAt: "2026-05-01T10:00:00Z",
    updatedAt: "2026-05-01T10:00:00Z",
  };
}

function event(seq: number): ReplayEventEnvelope {
  return {
    sessionId: "session-1",
    eventSeq: seq,
    version: seq + 1,
    simulatedTime: `2026-05-01T10:0${seq}:00Z`,
    type: "cursor.advanced",
    payload: {
      trackId: "track-1",
      cursorSeq: 10 + seq,
      visibleThrough: `2026-05-01T10:0${seq}:00Z`,
    },
  };
}

test("replay client applies only the exact next event", () => {
  const store = new ReplayClientStore();
  store.replaceSnapshot(snapshot());
  assert.equal(store.applyEvent(event(1)), "applied");
  assert.equal(store.getState().snapshot?.tracks[0].cursorSeq, 11);
  assert.equal(store.applyEvent(event(1)), "duplicate");
  assert.equal(store.applyEvent(event(3)), "gap");
  assert.equal(store.getState().snapshot?.lastEventSeq, 1);
});

test("reconnect snapshot replaces stale projection", () => {
  const store = new ReplayClientStore();
  store.replaceSnapshot(snapshot());
  store.applyEvent(event(1));
  const recovered = snapshot();
  recovered.version = 8;
  recovered.lastEventSeq = 7;
  recovered.tracks[0].cursorSeq = 17;
  store.replaceSnapshot(recovered);
  assert.equal(store.getState().snapshot?.version, 8);
  assert.equal(store.getState().snapshot?.tracks[0].cursorSeq, 17);
});

test("an older command response cannot regress an event-updated projection", () => {
  const store = new ReplayClientStore();
  store.replaceSnapshot(snapshot());
  store.applyEvent(event(1));
  const stale = snapshot();
  stale.version = 1;
  stale.lastEventSeq = 0;
  store.replaceSnapshot(stale);
  assert.equal(store.getState().snapshot?.lastEventSeq, 1);
  assert.equal(store.getState().snapshot?.tracks[0].cursorSeq, 11);
});

test("optimistic controls survive stale server state until acknowledged", () => {
  const store = new ReplayClientStore();
  const initial = snapshot();
  initial.status = "playing";
  store.replaceSnapshot(initial);
  store.setOptimisticControls({ status: "paused", speed: 3 });

  const stale = snapshot();
  stale.status = "playing";
  stale.speed = 1;
  store.replaceSnapshot(stale);
  assert.equal(store.getState().snapshot?.status, "paused");
  assert.equal(store.getState().snapshot?.speed, 3);

  const acknowledged = snapshot();
  acknowledged.version = 2;
  acknowledged.status = "paused";
  acknowledged.speed = 3;
  store.replaceSnapshot(acknowledged);
  assert.equal(store.getState().snapshot?.status, "paused");
  assert.equal(store.getState().snapshot?.speed, 3);
});

/** The answer of GET .../tracks/track-1/bars. */
function revealed(bars: ReplayBar[]): ReplayRevealedBarsSnapshot {
  const { visibleThrough, cursorSeq, chartTimeframe } = snapshot().tracks[0];
  return { sessionId: "session-1", trackId: "track-1", chartTimeframe, visibleThrough, cursorSeq, bars };
}

test("progressive bar upserts replace only the revealed aggregate", () => {
  const store = new ReplayClientStore();
  store.replaceSnapshot(snapshot());
  store.replaceBars(revealed([{
    time: "2026-05-01T10:00:00Z", open: 1, high: 2, low: 1, close: 1.5, volume: 10, complete: false,
  }]));
  const revealedBar = { time: "2026-05-01T10:00:00Z", open: 1, high: 3, low: .5, close: 2, volume: 12, complete: false };
  const upsert: ReplayEventEnvelope = {
    sessionId: "session-1",
    eventSeq: 1,
    version: 2,
    simulatedTime: "2026-05-01T10:01:00Z",
    type: "track.bar.upsert",
    payload: {
      trackId: "track-1",
      bar: revealedBar,
    },
  };
  assert.equal(store.applyEvent(upsert), "applied");
  // The bar waits for its cursor: indicators may not be computed on it for the old one.
  assert.equal(store.getState().barsByTrack["track-1"][0].close, 1.5);
  const next = { ...revealedBar, time: "2026-05-01T10:01:00Z" };
  assert.equal(store.applyEvent({ ...upsert, eventSeq: 2, type: "track.bars.batch", payload: { trackId: "track-1", bars: [next] } }), "applied");
  const observed: unknown[] = [];
  store.subscribe(({ snapshot: current, barsByTrack }) => observed.push([barsByTrack["track-1"], current?.tracks[0].visibleThrough]));
  assert.equal(store.applyEvent({
    ...upsert, eventSeq: 3, type: "cursor.advanced", payload: { trackId: "track-1", cursorSeq: 11, visibleThrough: next.time },
  }), "applied");
  assert.deepEqual(observed, [[[revealedBar, next], next.time]]);
});

test("a snapshot newer than the cursor of waiting bars publishes them, another session drops them", () => {
  const bar = { time: "2026-05-01T10:01:00Z", open: 1, high: 3, low: .5, close: 2, volume: 12, complete: true };
  const upsert: ReplayEventEnvelope = {
    sessionId: "session-1", eventSeq: 1, version: 2, simulatedTime: bar.time, type: "track.bar.upsert", payload: { trackId: "track-1", bar },
  };
  const waiting = () => {
    const store = new ReplayClientStore();
    store.replaceSnapshot(snapshot());
    assert.equal(store.applyEvent(upsert), "applied");
    assert.equal(store.getState().barsByTrack["track-1"], undefined);
    return store;
  };
  const same = waiting();
  same.replaceSnapshot({ ...snapshot(), lastEventSeq: 2 });
  assert.deepEqual(same.getState().barsByTrack["track-1"], [bar]);
  const other = waiting();
  other.replaceSnapshot({ ...snapshot(), id: "session-2" });
  assert.equal(other.getState().barsByTrack["track-1"], undefined);
});

test("track reset retains the coherent chart until HTTP hydration", () => {
  const store = new ReplayClientStore();
  store.replaceSnapshot(snapshot());
  const bars = [{
    time: "2026-05-01T10:00:00Z", open: 1, high: 2, low: 1, close: 1.5, volume: 10, complete: true,
  }];
  store.replaceBars(revealed(bars));
  assert.equal(store.applyEvent({
    sessionId: "session-1", eventSeq: 1, version: 2,
    simulatedTime: "2026-05-01T09:30:00Z", type: "track.reset", payload: { trackId: "track-1" },
  }), "applied");
  assert.deepEqual(store.getState().barsByTrack["track-1"], bars);
});

test("the bars of a step back come with their cursor, and the target is known before", () => {
  const store = new ReplayClientStore();
  store.replaceSnapshot(snapshot());
  const observed: unknown[] = [];
  store.subscribe(({ snapshot: current, barsByTrack, seekingTo }) => {
    observed.push([seekingTo, barsByTrack["track-1"]?.length, current?.tracks[0].visibleThrough, current?.tracks[0].cursorSeq]);
  });
  const before = store.getState().snapshot!.tracks[0];
  store.setSeekingTo("2026-05-01T09:30:00Z");
  store.setSeekingTo("2026-05-01T09:30:00Z");
  store.replaceBars({ ...revealed([
    { time: "2026-05-01T09:30:00Z", open: 1, high: 2, low: 1, close: 1.5, volume: 1, complete: true },
  ]), visibleThrough: "2026-05-01T09:30:00Z", cursorSeq: 30 });
  store.setSeekingTo(null);
  assert.deepEqual(observed, [
    ["2026-05-01T09:30:00Z", undefined, before.visibleThrough, before.cursorSeq],
    ["2026-05-01T09:30:00Z", 1, "2026-05-01T09:30:00Z", 30],
    [null, 1, "2026-05-01T09:30:00Z", 30],
  ]);
});

test("session activation emits one projection with its bars already present", () => {
  const store = new ReplayClientStore();
  const next = snapshot();
  const bars = [{
    time: "2026-05-01T10:00:00Z", open: 1, high: 2, low: 1, close: 1.5, volume: 10, complete: true,
  }];
  const observed: Array<{ sessionId?: string; barCount: number }> = [];
  store.subscribe((projection) => {
    observed.push({
      sessionId: projection.snapshot?.id,
      barCount: projection.barsByTrack["track-1"]?.length ?? 0,
    });
  });

  store.replaceSession(next, { "track-1": bars });

  assert.deepEqual(observed, [{ sessionId: "session-1", barCount: 1 }]);
  assert.deepEqual(store.getState().barsByTrack["track-1"], bars);
});

test("high-speed bar batches are applied as one ordered projection event", () => {
  const store = new ReplayClientStore();
  store.replaceSnapshot(snapshot());
  const bars = [
    { time: "2026-05-01T10:01:00Z", open: 1, high: 2, low: 1, close: 1.5, volume: 10, complete: true },
    { time: "2026-05-01T10:02:00Z", open: 1.5, high: 3, low: 1.4, close: 2, volume: 12, complete: true },
  ];
  assert.equal(store.applyEvent({
    sessionId: "session-1", eventSeq: 1, version: 2,
    simulatedTime: "2026-05-01T10:02:00Z", type: "track.bars.batch",
    payload: { trackId: "track-1", bars },
  }), "applied");
  assert.equal(store.applyEvent({
    sessionId: "session-1", eventSeq: 2, version: 2, simulatedTime: "2026-05-01T10:02:00Z", type: "cursor.advanced",
    payload: { trackId: "track-1", cursorSeq: 12, visibleThrough: "2026-05-01T10:02:00Z" },
  }), "applied");
  assert.deepEqual(store.getState().barsByTrack["track-1"], bars);
});

test("authoritative snapshots replace the isolated replay trading ledger", () => {
  const store = new ReplayClientStore();
  const initial = snapshot();
  initial.trading = {
    account: { baseCurrency: "USD", startingEquity: 10_000, balance: 10_000, equity: 10_000 },
    orders: [], fills: [], positions: [],
  };
  store.replaceSnapshot(initial);

  const filled = snapshot();
  filled.version = 2;
  filled.lastEventSeq = 4;
  filled.trading = {
    account: { baseCurrency: "USD", startingEquity: 10_000, balance: 10_025, equity: 10_025 },
    orders: [{
      id: "order-1", trackId: "track-1", clientOrderId: "client-1", side: "buy",
      orderType: "market", status: "filled", quantity: 1, filledQuantity: 1,
      submittedAt: "2026-05-01T10:01:00Z",
    }],
    fills: [{
      id: "fill-1", orderId: "order-1", trackId: "track-1", datasetSeq: 11,
      simulatedAt: "2026-05-01T10:01:00Z", price: 1.1, quantity: 1, commission: 0,
    }],
    positions: [],
  };
  store.replaceSnapshot(filled);

  assert.equal(store.getState().snapshot?.trading?.account.balance, 10_025);
  assert.equal(store.getState().snapshot?.trading?.fills[0].datasetSeq, 11);
  assert.equal(store.getState().snapshot?.trading?.orders[0].status, "filled");
});

test("unavailable layout tracks survive snapshot activation and clear on exit", () => {
  const store = new ReplayClientStore();
  store.setUnavailableTracks([{
    slot: 0,
    symbol: "ADAUSD",
    chartTimeframe: "15m",
    firstAvailableTime: "2024-08-05T02:11:00.000Z",
    lastAvailableTime: "2024-08-08T13:39:00.000Z",
  }]);
  store.replaceSnapshot(snapshot());
  assert.equal(store.getState().unavailableTracks[0]?.symbol, "ADAUSD");

  store.clear();
  assert.deepEqual(store.getState().unavailableTracks, []);
});

test("an acknowledged step onto the last bar shows completed, not the optimistic pause", () => {
  const store = new ReplayClientStore();
  const initial = snapshot();
  initial.status = "playing";
  store.replaceSnapshot(initial);
  store.setOptimisticControls({ status: "paused" });
  const token = store.optimisticToken();

  // The socket delivers the server's state.changed before the HTTP reply.
  const completed: ReplayEventEnvelope = {
    sessionId: "session-1",
    eventSeq: 1,
    version: 2,
    simulatedTime: "2026-05-01T10:01:00Z",
    type: "state.changed",
    payload: { status: "completed", speed: 1 },
  };
  assert.equal(store.applyEvent(completed), "applied");
  assert.equal(store.getState().snapshot?.status, "paused");

  const result = snapshot();
  result.status = "completed";
  result.lastEventSeq = 1;
  store.settleControls(result, ["status"], token);
  assert.equal(store.getState().snapshot?.status, "completed");
});

test("settling uses the socket state when the reply is older than applied events", () => {
  const store = new ReplayClientStore();
  store.replaceSnapshot(snapshot());
  store.setOptimisticControls({ status: "playing" });
  const token = store.optimisticToken();
  store.applyEvent({
    sessionId: "session-1",
    eventSeq: 1,
    version: 2,
    simulatedTime: "2026-05-01T10:01:00Z",
    type: "state.changed",
    payload: { status: "completed", speed: 1 },
  });
  const staleReply = snapshot();
  staleReply.status = "playing";
  staleReply.lastEventSeq = 0;
  store.settleControls(staleReply, ["status"], token);
  assert.equal(store.getState().snapshot?.status, "completed");
});

test("a newer optimistic control is not overwritten by an older command's reply", () => {
  const store = new ReplayClientStore();
  store.replaceSnapshot(snapshot());
  store.setOptimisticControls({ status: "playing" });
  const playToken = store.optimisticToken();
  store.setOptimisticControls({ status: "paused" });
  const reply = snapshot();
  reply.status = "playing";
  store.settleControls(reply, ["status"], playToken);
  assert.equal(store.getState().snapshot?.status, "paused");
});

test("playback upserts append in place and keep earlier bar identity", () => {
  const existing = [
    { time: "2026-05-01T10:00:00Z", open: 1, high: 2, low: 1, close: 1.5, volume: 1, complete: true },
    { time: "2026-05-01T10:01:00Z", open: 1.5, high: 2, low: 1, close: 1.7, volume: 1, complete: false },
  ];
  const finalized = { ...existing[1], close: 1.8, complete: true };
  const next = { time: "2026-05-01T10:02:00Z", open: 1.8, high: 2, low: 1.7, close: 1.9, volume: 1, complete: false };
  const merged = mergeReplayBars(existing, [finalized, next]);
  assert.notEqual(merged, existing);
  assert.equal(merged.length, 3);
  assert.equal(merged[0], existing[0]);
  assert.equal(merged[1], finalized);
  assert.equal(merged[2], next);
  assert.equal(existing.length, 2);

  const outOfOrder = mergeReplayBars(merged, [existing[0]]);
  assert.deepEqual(outOfOrder.map((bar) => bar.time), merged.map((bar) => bar.time));
});

test("trading refresh replaces only the trading projection", () => {
  const store = new ReplayClientStore();
  store.replaceSnapshot(snapshot());
  store.replaceBars(revealed([
    { time: "2026-05-01T10:00:00Z", open: 1, high: 2, low: 1, close: 1.5, volume: 1, complete: true },
  ]));
  const bars = store.getState().barsByTrack["track-1"];
  const trading = {
    account: { baseCurrency: "USD", startingEquity: 10_000, balance: 10_000, equity: 10_010 },
    orders: [],
    fills: [],
    positions: [],
  } as unknown as NonNullable<ReplaySessionSnapshot["trading"]>;
  assert.equal(store.replaceTrading("other-session", trading), false);
  assert.equal(store.replaceTrading("session-1", trading), true);
  assert.equal(store.getState().snapshot?.trading, trading);
  assert.equal(store.getState().barsByTrack["track-1"], bars);
});

// Production EURAUDm M1 (2026-12-18): the backend appended bars near the tail,
// and the panel showed "Source row 4109/4108" with the creation-time row count.
test("a cursor event carries the dataset's appended rows", () => {
  const store = new ReplayClientStore();
  store.replaceSnapshot(snapshot());
  const grown = event(1);
  grown.payload = { ...(grown.payload as Record<string, unknown>), rowCount: 123, lastAvailableTime: "2026-05-01T11:02:00Z" };
  assert.equal(store.applyEvent(grown), "applied");
  const dataset = store.getState().snapshot?.tracks[0].dataset;
  assert.equal(dataset?.rowCount, 123);
  assert.equal(dataset?.lastAvailableTime, "2026-05-01T11:02:00Z");
  assert.equal(dataset?.firstAvailableTime, "2026-05-01T09:00:00Z");
  // An event from an older server keeps the known size.
  assert.equal(store.applyEvent(event(2)), "applied");
  assert.equal(store.getState().snapshot?.tracks[0].dataset.rowCount, 123);
});

test("the reason a start failed goes with its chart, an error of a running session stays", () => {
  const store = new ReplayClientStore();
  store.setConnection("error", "internal server error");
  store.dismissStartError();
  assert.equal(store.getState().connection, "idle");
  assert.equal(store.getState().error, null);

  store.setConnection("connecting");
  store.dismissStartError();
  assert.equal(store.getState().connection, "connecting");

  store.replaceSession(snapshot(), {});
  store.setConnection("error", "replay socket error");
  store.dismissStartError();
  assert.equal(store.getState().error, "replay socket error");
});
