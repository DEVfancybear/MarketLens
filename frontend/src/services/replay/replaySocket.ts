import { apiWebSocketUrl } from "@/services/api/client";
import {
  closeReplaySession,
  createReplaySession,
  forkReplaySession,
  getReplayEvents,
  getReplaySession,
  getReplayTrackBars,
  sendReplayCommand,
  type CreateReplaySessionInput,
  type ReplayCommandInput,
  type ReplayCommandResult,
  type ReplayBar,
  type ReplayEventEnvelope,
  type ReplaySessionSnapshot,
} from "@/services/api/resources/replayApi";
import {
  replayClientStore,
  type ReplayClientStore,
} from "@/store/replayClientStore";
import { serverNow } from "@/services/market-data/serverClock";
import { withReplayVersionRetry } from "./replayCommandRetry";
import {
  recoverableReplayTrack,
  replayTrackIdentity,
  type ReplayUnavailableTrack,
} from "./replayAvailability";
import { replayErrorMessage } from "./replayErrorMessage";
import { replayCanMoveForward } from "./replayForward";
import { TrailingReplayCommand } from "./trailingReplayCommand";

type ReplayBarsByTrack = Record<string, ReplayBar[]>;

interface PreparedReplayProjection {
  snapshot: ReplaySessionSnapshot;
  barsByTrack: ReplayBarsByTrack;
}

function snapshotWithoutInitialBars(
  snapshot: ReplaySessionSnapshot,
): ReplaySessionSnapshot {
  if (!snapshot.tracks.some((track) => track.initialBars !== undefined)) {
    return snapshot;
  }
  return {
    ...snapshot,
    tracks: snapshot.tracks.map((track) => {
      const next = { ...track };
      delete next.initialBars;
      return next;
    }),
  };
}

async function prepareReplayProjection(
  snapshot: ReplaySessionSnapshot,
): Promise<PreparedReplayProjection> {
  const hasEmbeddedBars = snapshot.tracks.every((track) =>
    Array.isArray(track.initialBars)
  );
  if (hasEmbeddedBars) {
    return {
      snapshot: snapshotWithoutInitialBars(snapshot),
      barsByTrack: Object.fromEntries(
        snapshot.tracks.map((track) => [track.id, [...track.initialBars!]]),
      ),
    };
  }

  const responses = await Promise.all(snapshot.tracks.map((track) =>
    getReplayTrackBars(snapshot.id, track.id)
  ));
  return {
    snapshot: snapshotWithoutInitialBars(snapshot),
    barsByTrack: Object.fromEntries(
      responses.map((response) => [response.trackId, response.bars]),
    ),
  };
}

export class ReplaySocket {
  private socket: WebSocket | null = null;
  private stopped = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private applyChain = Promise.resolve();
  private tradingRefresh: Promise<void> | null = null;
  private tradingRefreshAgain = false;

  constructor(
    private readonly sessionId: string,
    private readonly store: ReplayClientStore = replayClientStore,
  ) {}

  async connect(prepared?: PreparedReplayProjection): Promise<void> {
    this.stopped = false;
    this.store.setConnection("connecting");
    try {
      const projection = prepared ?? await prepareReplayProjection(
        await getReplaySession(this.sessionId),
      );
      this.store.replaceSession(projection.snapshot, projection.barsByTrack);
      this.open(projection.snapshot);
    } catch (error) {
      this.store.setConnection(
        "error",
        replayErrorMessage(error, "Replay connection failed"),
      );
      throw error;
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.socket?.close();
    this.socket = null;
    this.store.setConnection("disconnected");
  }

  private open(snapshot: ReplaySessionSnapshot): void {
    if (this.stopped) return;
    const url = apiWebSocketUrl(
      `replay/sessions/${encodeURIComponent(this.sessionId)}/stream?afterSeq=${snapshot.lastEventSeq}`,
    );
    const socket = new WebSocket(url);
    this.socket = socket;
    socket.onopen = () => this.store.setConnection("connected");
    socket.onmessage = (message) => {
      this.applyChain = this.applyChain.then(() =>
        this.handle(JSON.parse(String(message.data)) as ReplayEventEnvelope),
      ).catch((error) => {
        this.store.setConnection(
          "error",
          replayErrorMessage(error, "Invalid Replay event"),
        );
        socket.close();
      });
    };
    socket.onerror = () => this.store.setConnection("error", "replay socket error");
    socket.onclose = () => {
      if (this.socket === socket) this.socket = null;
      if (!this.stopped) {
        this.store.setConnection("disconnected");
        this.reconnectTimer = setTimeout(() => void this.reconnect(), 1000);
      }
    };
  }

  private async reconnect(): Promise<void> {
    if (this.stopped) return;
    try {
      const projection = await prepareReplayProjection(
        await getReplaySession(this.sessionId),
      );
      this.store.replaceSession(projection.snapshot, projection.barsByTrack);
      this.open(projection.snapshot);
    } catch (error) {
      this.store.setConnection("error", replayErrorMessage(error, "Replay reconnect failed"));
      this.reconnectTimer = setTimeout(() => void this.reconnect(), 3000);
    }
  }

  private async handle(event: ReplayEventEnvelope): Promise<void> {
    if (event.type === "snapshot") {
      const snapshot = event.payload as ReplaySessionSnapshot;
      const current = this.store.getState().snapshot;
      // Every stream opens with a snapshot of the state the client was just
      // hydrated from (create/fork/connect). Re-downloading every track's
      // bars for it cost a request and a full chart redraw per start.
      if (
        current?.id === snapshot.id &&
        snapshot.lastEventSeq <= current.lastEventSeq &&
        snapshot.tracks.every((track) =>
          Array.isArray(this.store.getState().barsByTrack[track.id])
        )
      ) {
        return;
      }
      const projection = await prepareReplayProjection(snapshot);
      this.store.replaceSession(projection.snapshot, projection.barsByTrack);
      return;
    }
    const result = this.store.applyEvent(event);
    if (result !== "gap") {
      if (result === "applied" && event.type === "track.reset") {
        const trackId = (event.payload as { trackId?: string }).trackId;
        if (trackId) await this.hydrateTrack(trackId);
      }
      if (result === "applied" && isTradingEvent(event.type)) {
        this.scheduleTradingRefresh();
      }
      return;
    }
    this.store.setConnection("recovering");
    const after = this.store.getState().snapshot?.lastEventSeq ?? 0;
    const recovered = await getReplayEvents(this.sessionId, after);
    for (const missing of recovered) {
      const applied = this.store.applyEvent(missing);
      if (applied === "gap" || applied === "invalid") {
        await this.replaceFromServer();
        break;
      }
      if (applied === "applied" && missing.type === "track.reset") {
        const trackId = (missing.payload as { trackId?: string }).trackId;
        if (trackId) await this.hydrateTrack(trackId);
      }
      if (applied === "applied" && isTradingEvent(missing.type)) {
        this.scheduleTradingRefresh();
      }
    }
    const retry = this.store.applyEvent(event);
    if (retry === "gap") await this.replaceFromServer();
    this.store.setConnection("connected");
  }

  /**
   * Trading events carry deltas, not the order/position/account projection.
   * One fill emits four of them; refresh that projection once per burst and
   * off the event chain, so bar events keep flowing and no track bars are
   * re-downloaded (they did not change).
   */
  private scheduleTradingRefresh(): void {
    if (this.tradingRefresh) {
      this.tradingRefreshAgain = true;
      return;
    }
    this.tradingRefresh = (async () => {
      do {
        this.tradingRefreshAgain = false;
        try {
          const fresh = await getReplaySession(this.sessionId);
          if (this.stopped) return;
          this.store.replaceTrading(this.sessionId, fresh.trading);
        } catch (error) {
          if (this.stopped) return;
          this.store.setConnection(
            this.store.getState().connection,
            replayErrorMessage(error, "Replay trading refresh failed"),
          );
          return;
        }
      } while (this.tradingRefreshAgain && !this.stopped);
    })().finally(() => {
      this.tradingRefresh = null;
    });
  }

  private async replaceFromServer(): Promise<void> {
    const projection = await prepareReplayProjection(
      await getReplaySession(this.sessionId),
    );
    this.store.replaceSession(projection.snapshot, projection.barsByTrack);
  }

  private async hydrateTrack(trackId: string): Promise<void> {
    const response = await getReplayTrackBars(this.sessionId, trackId);
    this.store.replaceBars(response);
  }
}

let activeSocket: ReplaySocket | null = null;
let lifecycleVersion = 0;
let commandSequence = 0;
let commandQueue = Promise.resolve<unknown>(undefined);
const REPLAY_CONTROL_IDLE_MS = 300;
// Discrete toolbar actions should leave the browser in the same frame. Keep a
// tiny trailing window so double-clicks can still coalesce without adding the
// old 300 ms tax before every backend-owned Play or Step.
const REPLAY_ACTION_IDLE_MS = 24;

function commandKey(type: string): string {
  commandSequence += 1;
  return `replay:${type}:${Date.now().toString(36)}:${commandSequence}`;
}

async function hydrateSnapshotBars(snapshot: ReplaySessionSnapshot): Promise<void> {
  await Promise.all(snapshot.tracks.map(async (track) => {
    replayClientStore.replaceBars(await getReplayTrackBars(snapshot.id, track.id));
  }));
}

/** Version in the last reply. After a step back the store has it only once all bars are loaded, and a quick next step was refused (409). */
let lastReply: { sessionId: string; version: number } | null = null;

export async function sendVersionedReplayCommand(
  sessionId: string,
  type: ReplayCommandInput["type"],
  payload?: Record<string, unknown>,
  scope = "control",
): Promise<ReplayCommandResult> {
  const snapshot = replayClientStore.getState().snapshot;
  if (!snapshot || snapshot.id !== sessionId) {
    throw new Error("Replay session is unavailable");
  }
  const replied = lastReply?.sessionId === sessionId ? lastReply.version : 0;
  const result = await withReplayVersionRetry(
    Math.max(snapshot.version, replied),
    (expectedVersion, attempt) => sendReplayCommand(sessionId, {
      idempotencyKey: commandKey(`${scope}:${type}:${attempt}`),
      expectedVersion,
      type,
      payload,
    }),
    async () => {
      const fresh = await getReplaySession(sessionId);
      replayClientStore.replaceSnapshot(fresh);
      return fresh.version;
    },
  );
  lastReply = { sessionId, version: result.snapshot.version };
  return result;
}

async function activateSnapshot(
  snapshot: ReplaySessionSnapshot,
  expectedLifecycle: number,
): Promise<void> {
  const prepared = await prepareReplayProjection(snapshot);
  if (expectedLifecycle !== lifecycleVersion) {
    await closeReplaySession(snapshot.id).catch(() => undefined);
    return;
  }
  activeSocket?.stop();
  const socket = new ReplaySocket(snapshot.id);
  activeSocket = socket;
  await socket.connect(prepared);
}

/** Create the only active backend-owned Replay session. */
export async function startReplaySession(
  input: CreateReplaySessionInput,
): Promise<void> {
  const expectedLifecycle = ++lifecycleVersion;
  cancelPendingReplayControls();
  const previousId = replayClientStore.getState().snapshot?.id;
  activeSocket?.stop();
  activeSocket = null;
  replayClientStore.setUnavailableTracks([]);
  replayClientStore.setConnection("connecting");
  if (previousId) void closeReplaySession(previousId).catch(() => undefined);

  let request = input;
  const unavailableTracks: ReplayUnavailableTrack[] = [];
  try {
    while (true) {
      try {
        const snapshot = await createReplaySession(request);
        await activateSnapshot(snapshot, expectedLifecycle);
        return;
      } catch (error) {
        const unavailable = recoverableReplayTrack(error, request);
        if (!unavailable || expectedLifecycle !== lifecycleVersion) throw error;
        const identity = replayTrackIdentity(unavailable);
        const remaining = request.tracks.filter((track) =>
          replayTrackIdentity(track) !== identity
        );
        if (remaining.length === request.tracks.length || remaining.length === 0) {
          throw error;
        }
        unavailableTracks.push(unavailable);
        replayClientStore.setUnavailableTracks(unavailableTracks);
        request = { ...request, tracks: remaining };
      }
    }
  } catch (error) {
    if (expectedLifecycle !== lifecycleVersion) return;
    replayClientStore.clear();
    replayClientStore.setConnection(
      "error",
      replayErrorMessage(error, "Replay session could not be created"),
    );
    throw error;
  }
}

/** Stop transport, clear the projection, and close the server session. */
export async function exitReplaySession(): Promise<void> {
  lifecycleVersion += 1;
  cancelPendingReplayControls();
  const sessionId = replayClientStore.getState().snapshot?.id;
  activeSocket?.stop();
  activeSocket = null;
  replayClientStore.clear();
  if (sessionId) await closeReplaySession(sessionId).catch(() => undefined);
}

/**
 * Serialize commands so every request uses the latest authoritative version.
 * Resolves with the command reply, or null when the session changed first.
 */
export function runReplayCommand(
  type: ReplayCommandInput["type"],
  payload?: Record<string, unknown>,
): Promise<ReplaySessionSnapshot | null> {
  const requestedSessionId = replayClientStore.getState().snapshot?.id;
  if (!requestedSessionId) return Promise.reject(new Error("Replay session is unavailable"));
  const run = async (): Promise<ReplaySessionSnapshot | null> => {
    const snapshot = replayClientStore.getState().snapshot;
    if (snapshot?.id !== requestedSessionId) return null;
    if (!snapshot || snapshot.status === "closed" || snapshot.status === "failed") {
      throw new Error("Replay session is unavailable");
    }
    const optimisticToken = replayClientStore.optimisticToken();
    // Charts compute their indicators at the target while the command is on its way.
    if (type === "restart") replayClientStore.setSeekingTo(snapshot.startTime);
    else if (type === "seek" && typeof payload?.time === "string") replayClientStore.setSeekingTo(payload.time);
    const result = await sendVersionedReplayCommand(snapshot.id, type, payload)
      .finally(() => replayClientStore.setSeekingTo(null));
    if (replayClientStore.getState().snapshot?.id !== requestedSessionId) return null;
    replayClientStore.settleControls(
      result.snapshot,
      type === "set_speed" ? ["speed"] : ["status"],
      optimisticToken,
    );
    const transportConnected = activeSocket !== null &&
      replayClientStore.getState().connection === "connected";
    if (!transportConnected) {
      // The actor publishes ordered socket events before replying. Publishing
      // the response snapshot here could still reach the store first, mark the
      // in-flight events duplicate, and force a bars GET after every Step.
      replayClientStore.replaceSnapshot(result.snapshot);
      if (type === "step" || type === "seek" || type === "restart") {
        await hydrateSnapshotBars(result.snapshot);
      }
    }
    return result.snapshot;
  };
  const next = commandQueue.then(run, run);
  commandQueue = next.catch((error) => {
    const current = replayClientStore.getState();
    replayClientStore.setConnection(
      current.connection,
      replayErrorMessage(error, "Replay command failed"),
    );
  });
  return next;
}

/** Freeze the client immediately, then confirm the pause with the backend. */
async function refreshAfterOptimisticControlFailure(
  sessionId: string,
  ...keys: Array<"status" | "speed">
): Promise<void> {
  replayClientStore.clearOptimisticControls(...keys);
  if (replayClientStore.getState().snapshot?.id !== sessionId) return;
  replayClientStore.replaceSnapshot(await getReplaySession(sessionId));
}

const playbackCommand = new TrailingReplayCommand<boolean>(
  REPLAY_ACTION_IDLE_MS,
  (_current, incoming) => incoming,
  async (playing) => {
    const sessionId = replayClientStore.getState().snapshot?.id;
    if (!sessionId) return;
    try {
      await runReplayCommand(playing ? "play" : "pause");
    } catch (error) {
      await refreshAfterOptimisticControlFailure(sessionId, "status").catch(() => undefined);
      throw error;
    }
  },
);

export function setActiveReplayPlaying(playing: boolean): Promise<void> {
  const snapshot = replayClientStore.getState().snapshot;
  if (!snapshot) return Promise.reject(new Error("Replay session is unavailable"));
  replayClientStore.setOptimisticControls({ status: playing ? "playing" : "paused" });
  return playbackCommand.schedule(playing);
}

/** Coalesce noisy range-input events so Play never waits behind stale speed commands. */
const speedCommand = new TrailingReplayCommand<{ sessionId: string; speed: number }>(
  REPLAY_CONTROL_IDLE_MS,
  (_current, incoming) => incoming,
  async ({ sessionId, speed }) => {
    if (replayClientStore.getState().snapshot?.id !== sessionId) return;
    try {
      await runReplayCommand("set_speed", { speed });
    } catch (error) {
      await refreshAfterOptimisticControlFailure(sessionId, "speed").catch(() => undefined);
      throw error;
    }
  },
);

export function setActiveReplaySpeed(speed: number): Promise<void> {
  const snapshot = replayClientStore.getState().snapshot;
  if (!snapshot) return Promise.reject(new Error("Replay session is unavailable"));
  if (!Number.isFinite(speed) || speed <= 0 || speed > 100) {
    return Promise.reject(new Error("Replay speed must be between 0 and 100"));
  }
  replayClientStore.setOptimisticControls({ speed });
  return speedCommand.schedule({ sessionId: snapshot.id, speed });
}

const restartCommand = new TrailingReplayCommand<string>(
  REPLAY_ACTION_IDLE_MS,
  (_current, incoming) => incoming,
  async (sessionId) => {
    if (replayClientStore.getState().snapshot?.id === sessionId) {
      await runReplayCommand("restart");
    }
  },
);

export function restartActiveReplay(): Promise<void> {
  const snapshot = replayClientStore.getState().snapshot;
  if (!snapshot) return Promise.reject(new Error("Replay session is unavailable"));
  if (replayHasTradingState(snapshot)) {
    // The backend refuses to rewind a traded session without resetTrading
    // (409 "rewind_requires_fork"): ask first, then clear the ledger.
    return confirmReplayTradeReset("restart").then((confirmed) => {
      const current = replayClientStore.getState().snapshot;
      if (!confirmed || current?.id !== snapshot.id) return;
      return rewindTradedReplay("restart", snapshot.startTime);
    });
  }
  playbackCommand.cancel();
  stepCommand.cancel();
  replayClientStore.setOptimisticControls({ status: "paused" });
  return restartCommand.schedule(snapshot.id);
}

/**
 * Rewind a traded session in place with resetTrading: the backend clears its
 * orders, fills, positions and equity curve. A backend from before that fix
 * left positions behind; fork a fresh session then, which starts empty.
 */
async function rewindTradedReplay(command: "restart" | "seek", time: string): Promise<void> {
  playbackCommand.cancel();
  stepCommand.cancel();
  const result = await runReplayCommand(
    command,
    command === "seek" ? { time, resetTrading: true } : { resetTrading: true },
  );
  if (result && replayHasTradingState(result)) await forkActiveReplay(time);
}

export type ReplayTradeResetAction = "restart" | "rewind" | "replace";
type ReplayTradeResetConfirm = (action: ReplayTradeResetAction) => Promise<boolean>;
let tradeResetConfirm: ReplayTradeResetConfirm | null = null;

/**
 * Register the UI that asks before a Replay action discards simulated trades.
 * Without a registered dialog such actions are refused, never silent.
 */
export function setReplayTradeResetConfirm(confirm: ReplayTradeResetConfirm | null): void {
  tradeResetConfirm = confirm;
}

function confirmReplayTradeReset(action: ReplayTradeResetAction): Promise<boolean> {
  return tradeResetConfirm ? tradeResetConfirm(action) : Promise.resolve(false);
}

export function replayHasTradingState(snapshot: ReplaySessionSnapshot | null | undefined): boolean {
  const trading = snapshot?.trading;
  return Boolean(
    trading?.fills.length ||
    trading?.orders.length ||
    trading?.positions.some((position) => Math.abs(position.netQuantity) > 1e-12),
  );
}

/** Fork at a new UTC time; backward movement never restores a local clock. */
export async function forkActiveReplay(time: string): Promise<void> {
  const current = replayClientStore.getState().snapshot;
  if (!current) throw new Error("Replay session is unavailable");
  const expectedLifecycle = ++lifecycleVersion;
  replayClientStore.setConnection("connecting");
  try {
    const snapshot = await forkReplaySession(current.id, time);
    await activateSnapshot(snapshot, expectedLifecycle);
    void closeReplaySession(current.id).catch(() => undefined);
  } catch (error) {
    if (expectedLifecycle === lifecycleVersion) {
      replayClientStore.setConnection(
        activeSocket ? "connected" : "error",
        replayErrorMessage(error, "Replay fork failed"),
      );
    }
    throw error;
  }
}

/**
 * Start Replay on another chart of the layout. The backend holds one session,
 * so this closes the current one: ask first when it holds simulated trades.
 */
export async function replaceReplaySession(input: CreateReplaySessionInput): Promise<void> {
  const snapshot = replayClientStore.getState().snapshot;
  if (snapshot && replayHasTradingState(snapshot)) {
    if (!(await confirmReplayTradeReset("replace"))) return;
    if (replayClientStore.getState().snapshot?.id !== snapshot.id) return;
  }
  return startReplaySession(input);
}

/** Navigate forward in place and fork only when time actually moves backward. */
export function moveActiveReplayTo(time: string): Promise<void> {
  const snapshot = replayClientStore.getState().snapshot;
  if (!snapshot) return Promise.reject(new Error("Replay session is unavailable"));
  const target = Date.parse(time);
  const current = Date.parse(snapshot.simulatedTime);
  if (!Number.isFinite(target)) {
    return Promise.reject(new Error("Replay time is invalid"));
  }
  if (target === current) return Promise.resolve();
  const iso = new Date(target).toISOString();
  if (target > current) return runReplayCommand("seek", { time: iso }).then(() => undefined);
  if (!replayHasTradingState(snapshot)) return forkActiveReplay(iso);
  // A fork starts a fresh account: ask before discarding Replay trades.
  return confirmReplayTradeReset("rewind").then((confirmed) => {
    if (!confirmed || replayClientStore.getState().snapshot?.id !== snapshot.id) return;
    return forkActiveReplay(iso);
  });
}

/** The last step back. `eventSeq`: last event of its reply; the page shows the step once it has applied that one. */
let lastStepBack: { sessionId: string; time: string; eventSeq: number } | null = null;

async function executeReplayStep(count: number): Promise<void> {
  if (count > 0) {
    await runReplayCommand("step", { count });
    return;
  }
  const projection = replayClientStore.getState();
  const track = projection.snapshot?.tracks[0];
  if (!track) return Promise.reject(new Error("Replay track is unavailable"));
  const bars = projection.barsByTrack[track.id] ?? [];
  // Quick clicks: the page does not know yet where the step before went, and went to the same bar again.
  const { id: currentSession, lastEventSeq } = projection.snapshot!;
  const onItsWay = lastStepBack?.sessionId === currentSession && lastEventSeq < lastStepBack.eventSeq;
  const from = Date.parse(onItsWay ? lastStepBack!.time : track.visibleThrough);
  const currentIndex = bars.findLastIndex((bar) => Date.parse(bar.time) <= from);
  const target = bars[Math.max(0, currentIndex + count)];
  if (!target || target.time === bars[currentIndex]?.time) return Promise.resolve();
  if (!replayHasTradingState(projection.snapshot)) {
    const step = { sessionId: currentSession, time: target.time, eventSeq: Infinity };
    lastStepBack = step;
    try {
      step.eventSeq = (await runReplayCommand("seek", { time: target.time }))?.lastEventSeq ?? 0;
    } catch (error) {
      if (lastStepBack === step) lastStepBack = null;
      throw error;
    }
    return;
  }
  // Going back in a traded session clears every order and position. That
  // used to happen silently on one Previous-bar click.
  const sessionId = projection.snapshot?.id;
  if (!(await confirmReplayTradeReset("rewind"))) return;
  if (replayClientStore.getState().snapshot?.id !== sessionId) return;
  return rewindTradedReplay("seek", target.time);
}

const stepCommand = new TrailingReplayCommand<{ count: number; pauseFirst: boolean }>(
  REPLAY_ACTION_IDLE_MS,
  (current, incoming) => ({
    count: (current?.count ?? 0) + incoming.count,
    pauseFirst: Boolean(current?.pauseFirst || incoming.pauseFirst),
  }),
  async ({ count, pauseFirst }) => {
    if (pauseFirst) await runReplayCommand("pause");
    if (count !== 0) await executeReplayStep(count);
  },
);

export function stepActiveReplay(count: number): Promise<void> {
  const snapshot = replayClientStore.getState().snapshot;
  if (!snapshot) return Promise.reject(new Error("Replay session is unavailable"));
  // Completed with no newer market bar: the backend would answer 400. Once a
  // newer bar can exist, the backend appends it and reopens the session.
  if (count > 0 && !replayCanMoveForward(snapshot, serverNow())) return Promise.resolve();
  const wasPlaying = snapshot.status === "playing";
  playbackCommand.cancel();
  // Only a playing session changes status here; an override for any other
  // state would have nothing to settle it if the step turns into a no-op.
  if (wasPlaying) replayClientStore.setOptimisticControls({ status: "paused" });
  return stepCommand.schedule({ count, pauseFirst: wasPlaying });
}

function cancelPendingReplayControls(): void {
  playbackCommand.cancel();
  speedCommand.cancel();
  restartCommand.cancel();
  stepCommand.cancel();
}

function isTradingEvent(type: string): boolean {
  return type.startsWith("order.") || type === "fill.created" ||
    type === "position.updated" || type === "account.updated" ||
    type === "trading.reset";
}
