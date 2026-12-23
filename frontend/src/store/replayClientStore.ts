"use client";

import { useSyncExternalStore } from "react";
import type {
  ReplayBar,
  ReplayEventEnvelope,
  ReplayRevealedBarsSnapshot,
  ReplaySessionSnapshot,
} from "@/services/api/resources/replayApi";
import type { ReplayUnavailableTrack } from "@/services/replay/replayAvailability";

export type ReplayConnectionState =
  | "idle"
  | "connecting"
  | "connected"
  | "recovering"
  | "disconnected"
  | "error";

export type ReplayEventApplyResult = "applied" | "duplicate" | "gap" | "invalid";

export interface ReplayClientProjection {
  snapshot: ReplaySessionSnapshot | null;
  barsByTrack: Record<string, ReplayBar[]>;
  connection: ReplayConnectionState;
  error: string | null;
  unavailableTracks: ReplayUnavailableTrack[];
  /** Where a command on its way to the backend moves the Replay. */
  seekingTo: string | null;
}

type Listener = (projection: ReplayClientProjection) => void;
type ReplayControlOverrides = Partial<Pick<ReplaySessionSnapshot, "status" | "speed">>;

export class ReplayClientStore {
  private projection: ReplayClientProjection = {
    snapshot: null,
    barsByTrack: {},
    connection: "idle",
    error: null,
    unavailableTracks: [],
    seekingTo: null,
  };
  /** Bars whose cursor is still on its way. The server sends both, one after the other. */
  private waitingBars: Record<string, ReplayBar[]> = {};
  private listeners = new Set<Listener>();
  private controlOverrides: ReplayControlOverrides = {};
  private optimisticRevision = 0;
  /** Last status/speed the server reported, before optimistic overrides. */
  private serverControls: ReplayControlOverrides = {};

  getState(): ReplayClientProjection {
    return this.projection;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setConnection(connection: ReplayConnectionState, error: string | null = null): void {
    this.projection = { ...this.projection, connection, error };
    this.emit();
  }

  /**
   * Forget why Replay could not start. The reason belongs to the chart it was
   * asked for; it stayed under the next symbol or interval.
   */
  dismissStartError(): void {
    if (this.projection.snapshot || this.projection.connection !== "error") return;
    this.setConnection("idle");
  }

  setUnavailableTracks(unavailableTracks: ReplayUnavailableTrack[]): void {
    this.projection = {
      ...this.projection,
      unavailableTracks: unavailableTracks.map((track) => ({ ...track })),
    };
    this.emit();
  }

  replaceSnapshot(snapshot: ReplaySessionSnapshot): void {
    const current = this.projection.snapshot;
    if (
      current?.id === snapshot.id &&
      snapshot.lastEventSeq < current.lastEventSeq
    ) {
      return;
    }
    if (current?.id !== snapshot.id) {
      this.controlOverrides = {};
      this.waitingBars = {};
    }
    // The snapshot is newer than the cursor events of these bars, which are dropped as duplicates.
    for (const trackId of Object.keys(this.waitingBars)) this.publishWaitingBars(trackId);
    const trackIds = new Set(snapshot.tracks.map((track) => track.id));
    const barsByTrack = Object.fromEntries(
      Object.entries(this.projection.barsByTrack).filter(([trackId]) => trackIds.has(trackId)),
    );
    this.projection = {
      ...this.projection,
      snapshot: this.applyControlOverrides(snapshot),
      barsByTrack,
      error: null,
    };
    this.emit();
  }

  /**
   * Publish a new session only after all of its revealed bars are ready. This
   * prevents React from ever observing a Replay snapshot whose charts are still
   * empty, while preserving the previous live/Replay candles during preparation.
   */
  replaceSession(
    snapshot: ReplaySessionSnapshot,
    barsByTrack: Record<string, ReplayBar[]>,
  ): void {
    const current = this.projection.snapshot;
    if (
      current?.id === snapshot.id &&
      snapshot.lastEventSeq < current.lastEventSeq
    ) {
      return;
    }
    this.controlOverrides = {};
    this.waitingBars = {};
    this.serverControls = { status: snapshot.status, speed: snapshot.speed };
    const trackIds = new Set(snapshot.tracks.map((track) => track.id));
    const nextBars = Object.fromEntries(
      Object.entries(barsByTrack)
        .filter(([trackId]) => trackIds.has(trackId))
        .map(([trackId, bars]) => [trackId, [...bars]]),
    );
    this.projection = {
      ...this.projection,
      snapshot,
      barsByTrack: nextBars,
      error: null,
    };
    this.emit();
  }

  setOptimisticControls(controls: ReplayControlOverrides): void {
    const snapshot = this.projection.snapshot;
    if (!snapshot) return;
    this.optimisticRevision += 1;
    this.controlOverrides = { ...this.controlOverrides, ...controls };
    this.projection = { ...this.projection, snapshot: { ...snapshot, ...controls }, error: null };
    this.emit();
  }

  clearOptimisticControls(...keys: Array<keyof ReplayControlOverrides>): void {
    for (const key of keys) delete this.controlOverrides[key];
  }

  /** Changes whenever a control is set optimistically; see settleControls. */
  optimisticToken(): number {
    return this.optimisticRevision;
  }

  /**
   * The backend answered a control command: its state is authoritative for the
   * keys that command set optimistically. Without this an override outlived a
   * server status it did not predict (Step onto the last bar reports
   * `completed`, the UI kept showing the optimistic `paused` and every further
   * Step failed with 400 "step requires a paused session").
   *
   * Skipped when another optimistic control was set after the command was
   * sent; that newer command settles the keys itself.
   */
  settleControls(
    result: ReplaySessionSnapshot,
    keys: Array<keyof ReplayControlOverrides>,
    token: number,
  ): void {
    if (token !== this.optimisticRevision) return;
    const current = this.projection.snapshot;
    if (!current || current.id !== result.id) return;
    const pending = keys.filter((key) => key in this.controlOverrides);
    if (pending.length === 0) return;
    for (const key of pending) delete this.controlOverrides[key];
    // Events newer than the response already carry authoritative state.
    const source = result.lastEventSeq >= current.lastEventSeq
      ? { status: result.status, speed: result.speed }
      : this.serverControls;
    const next: ReplaySessionSnapshot = { ...current };
    for (const key of pending) {
      const value = source[key];
      if (key === "status" && typeof value === "string") next.status = value as ReplaySessionSnapshot["status"];
      if (key === "speed" && typeof value === "number") next.speed = value;
    }
    this.projection = { ...this.projection, snapshot: next };
    this.emit();
  }

  /** Apply a fresh trading projection without touching bars or event order. */
  replaceTrading(sessionId: string, trading: ReplaySessionSnapshot["trading"]): boolean {
    const current = this.projection.snapshot;
    if (!current || current.id !== sessionId) return false;
    this.projection = { ...this.projection, snapshot: { ...current, trading } };
    this.emit();
    return true;
  }

  setSeekingTo(seekingTo: string | null): void {
    if (this.projection.seekingTo === seekingTo) return;
    this.projection = { ...this.projection, seekingTo };
    this.emit();
  }

  /**
   * The bars and the cursor they end at, in one step: a chart that saw the bars of a
   * step back with the old cursor drew later indicator values over them.
   */
  replaceBars({ sessionId, trackId, bars, cursorSeq, visibleThrough }: ReplayRevealedBarsSnapshot): boolean {
    const { snapshot } = this.projection;
    if (snapshot?.id !== sessionId) return false;
    delete this.waitingBars[trackId];
    this.projection = {
      ...this.projection,
      snapshot: {
        ...snapshot,
        tracks: snapshot.tracks.map((track) => (track.id === trackId ? { ...track, cursorSeq, visibleThrough } : track)),
      },
      barsByTrack: { ...this.projection.barsByTrack, [trackId]: [...bars] },
      error: null,
    };
    this.emit();
    return true;
  }

  clear(): void {
    this.controlOverrides = {};
    this.serverControls = {};
    this.projection = {
      snapshot: null,
      barsByTrack: {},
      connection: "idle",
      error: null,
      unavailableTracks: [],
      seekingTo: null,
    };
    this.emit();
  }

  applyEvent(event: ReplayEventEnvelope): ReplayEventApplyResult {
    const current = this.projection.snapshot;
    if (!current || current.id !== event.sessionId) return "invalid";
    const expected = current.lastEventSeq + 1;
    if (event.eventSeq < expected) return "duplicate";
    if (event.eventSeq > expected) return "gap";

    let next: ReplaySessionSnapshot = {
      ...current,
      version: event.version,
      lastEventSeq: event.eventSeq,
      simulatedTime: event.simulatedTime,
    };
    if (event.type === "cursor.advanced") {
      const payload = event.payload as {
        trackId?: string;
        cursorSeq?: number;
        visibleThrough?: string;
        rowCount?: number;
        lastAvailableTime?: string;
      };
      if (!payload.trackId || typeof payload.cursorSeq !== "number" || !payload.visibleThrough) {
        return "invalid";
      }
      this.publishWaitingBars(payload.trackId);
      next = {
        ...next,
        tracks: next.tracks.map((track) => {
          if (track.id !== payload.trackId) return track;
          // The backend appends bars near the tail; the event carries the
          // dataset's new size (absent from servers before 2026-12-18).
          const grown = typeof payload.rowCount === "number" && typeof payload.lastAvailableTime === "string";
          return {
            ...track,
            cursorSeq: payload.cursorSeq!,
            visibleThrough: payload.visibleThrough!,
            dataset: grown
              ? { ...track.dataset, rowCount: payload.rowCount!, lastAvailableTime: payload.lastAvailableTime! }
              : track.dataset,
          };
        }),
      };
    } else if (event.type === "track.bar.upsert") {
      const payload = event.payload as { trackId?: string; bar?: ReplayBar };
      if (!payload.trackId || !isReplayBar(payload.bar)) return "invalid";
      this.waitForCursor(payload.trackId, [payload.bar]);
    } else if (event.type === "track.bars.batch") {
      const payload = event.payload as { trackId?: string; bars?: ReplayBar[] };
      if (!payload.trackId || !Array.isArray(payload.bars) ||
        payload.bars.length === 0 || !payload.bars.every(isReplayBar)) return "invalid";
      this.waitForCursor(payload.trackId, payload.bars);
    } else if (event.type === "track.reset") {
      const payload = event.payload as { trackId?: string };
      if (!payload.trackId) return "invalid";
      // Keep the last coherent chart visible until HTTP hydration replaces it.
      // The reset event and hydration are serialized by ReplaySocket, so no new
      // upsert can be merged into this retained pre-seek projection.
    } else if (event.type === "state.changed") {
      const payload = event.payload as {
        status?: ReplaySessionSnapshot["status"];
        speed?: number;
        pauseReason?: string | null;
        replayIntervalSeconds?: number;
      };
      if (!payload.status || typeof payload.speed !== "number") return "invalid";
      next = {
        ...next,
        status: payload.status,
        speed: payload.speed,
        pauseReason: payload.pauseReason ?? undefined,
        replayIntervalSeconds: payload.replayIntervalSeconds ?? next.replayIntervalSeconds,
      };
      next = this.applyControlOverrides(next);
    }
    this.projection = { ...this.projection, snapshot: next, error: null };
    this.emit();
    return "applied";
  }

  /** Indicators computed on the new bars with the old cursor answered for neither, and cost a request each step. */
  private waitForCursor(trackId: string, bars: ReplayBar[]): void {
    this.waitingBars[trackId] = [...(this.waitingBars[trackId] ?? []), ...bars];
  }

  private publishWaitingBars(trackId: string): void {
    const waiting = this.waitingBars[trackId];
    if (!waiting) return;
    delete this.waitingBars[trackId];
    const bars = mergeReplayBars(this.projection.barsByTrack[trackId] ?? [], waiting);
    this.projection = { ...this.projection, barsByTrack: { ...this.projection.barsByTrack, [trackId]: bars } };
  }

  private emit(): void {
    for (const listener of this.listeners) listener(this.projection);
  }

  private applyControlOverrides(snapshot: ReplaySessionSnapshot): ReplaySessionSnapshot {
    this.serverControls = { status: snapshot.status, speed: snapshot.speed };
    const controls = { ...this.controlOverrides };
    if (controls.status === snapshot.status) delete this.controlOverrides.status;
    if (controls.speed === snapshot.speed) delete this.controlOverrides.speed;
    return { ...snapshot, ...this.controlOverrides };
  }
}

export const replayClientStore = new ReplayClientStore();

export function useReplayClientProjection(): ReplayClientProjection {
  return useSyncExternalStore(
    (listener) => replayClientStore.subscribe(listener),
    () => replayClientStore.getState(),
    () => replayClientStore.getState(),
  );
}

function isReplayBar(value: ReplayBar | undefined): value is ReplayBar {
  return !!value && typeof value.time === "string" &&
    [value.open, value.high, value.low, value.close, value.volume].every(Number.isFinite) &&
    typeof value.complete === "boolean";
}

/**
 * Playback only ever replaces the forming bar or appends newer ones. Handle
 * that in O(1) per bar (plus one array copy) instead of rebuilding a Map and
 * sorting every revealed bar with Date.parse on each socket event.
 */
export function mergeReplayBars(existing: ReplayBar[], incoming: ReplayBar[]): ReplayBar[] {
  let merged: ReplayBar[] | null = null;
  for (const bar of incoming) {
    const bars: ReplayBar[] = merged ?? existing;
    const last = bars[bars.length - 1];
    const order = last ? compareReplayTimes(bar.time, last.time) : 1;
    if (order < 0) return mergeReplayBarsSlow(existing, incoming);
    merged ??= [...existing];
    if (order === 0) merged[merged.length - 1] = bar;
    else merged.push(bar);
  }
  return merged ?? existing;
}

function compareReplayTimes(left: string, right: string): number {
  if (left === right) return 0;
  return Math.sign(Date.parse(left) - Date.parse(right));
}

function mergeReplayBarsSlow(existing: ReplayBar[], incoming: ReplayBar[]): ReplayBar[] {
  const byTime = new Map(existing.map((bar) => [bar.time, bar]));
  for (const bar of incoming) byTime.set(bar.time, bar);
  return [...byTime.values()].sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
}
