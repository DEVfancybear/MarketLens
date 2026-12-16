import {
  rebaseChartTaskTabs,
  type ChartTaskTabsDocument,
} from "../../store/chartTaskTabsStore";

export interface ChartTaskTabsSyncTransport {
  put: (
    expectedRevision: number,
    document: ChartTaskTabsDocument,
  ) => Promise<ChartTaskTabsDocument>;
  get: () => Promise<ChartTaskTabsDocument>;
  isConflict: (error: unknown) => boolean;
}

export interface ChartTaskTabsSyncRecovery {
  savePending: (uid: string, document: ChartTaskTabsDocument) => void;
  clearPending: (uid: string) => void;
  saveConflict: (uid: string, document: ChartTaskTabsDocument) => void;
}

export interface ChartTaskTabsSyncEvents {
  acknowledged: (document: ChartTaskTabsDocument) => void;
  /** The local edits were merged onto a newer server document and are being saved. */
  rebased: (
    merged: ChartTaskTabsDocument,
    local: ChartTaskTabsDocument,
  ) => void;
  /**
   * `refresh` found a newer server document while nothing was being saved
   * (another browser tab or device saved). `base` is the document this tab
   * knew before; merge the server copy into the tabs shown here.
   */
  refreshed: (
    server: ChartTaskTabsDocument,
    base: ChartTaskTabsDocument,
  ) => void;
  /** Rebasing kept conflicting; the server document wins. */
  conflicted: (
    server: ChartTaskTabsDocument,
    local: ChartTaskTabsDocument,
  ) => void;
  failed: (error: unknown) => void;
}

/** Consecutive 409s rebased before giving up and adopting the server copy. */
export const MAX_CHART_TASK_TABS_REBASES = 3;

/**
 * Serializes chart task tab saves for one account. A save is a whole-document
 * PUT guarded by the server revision; when another browser tab or device saved
 * first (409) the local edits are rebased onto the server copy and sent again.
 *
 * Nothing is sent until `prime` gives the server document for the uid: a
 * document built before the server copy loaded (offline fallback, a session
 * that resolved late) has no base revision and must not overwrite it.
 */
export class ChartTaskTabsSyncQueue {
  private readonly transport: ChartTaskTabsSyncTransport;
  private readonly recovery: ChartTaskTabsSyncRecovery;
  private readonly events: ChartTaskTabsSyncEvents;
  private readonly delayMs: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending: { uid: string; document: ChartTaskTabsDocument } | null = null;
  private draining: Promise<void> | null = null;
  private uid: string | null = null;
  /** Last document known to be on the server; the merge base for a conflict. */
  private base: ChartTaskTabsDocument | null = null;
  /** Document of the PUT in flight; re-enqueueing it (the UI echoing a rebase) is a no-op. */
  private inFlight: ChartTaskTabsDocument | null = null;
  private refreshing = false;
  private generation = 0;

  constructor(
    transport: ChartTaskTabsSyncTransport,
    recovery: ChartTaskTabsSyncRecovery,
    events: ChartTaskTabsSyncEvents,
    delayMs = 250,
  ) {
    this.transport = transport;
    this.recovery = recovery;
    this.events = events;
    this.delayMs = delayMs;
  }

  /**
   * Records the server document the UI was just hydrated from. Drops any
   * queued local document (the hydration replaced it) but keeps the stored
   * recovery copy, which the caller may restore and enqueue again.
   */
  prime(uid: string, server: ChartTaskTabsDocument): void {
    if (this.uid && this.uid !== uid) this.reset(this.uid);
    this.generation += 1;
    this.clearTimer();
    this.pending = null;
    this.uid = uid;
    this.base = server;
  }

  enqueue(uid: string, document: ChartTaskTabsDocument): void {
    if (this.uid !== uid || !this.base) return;
    if (!this.pending && document === this.inFlight) return;
    this.pending = { uid, document };
    this.recovery.savePending(uid, document);
    if (!this.draining) this.schedule();
  }

  async flush(): Promise<void> {
    this.clearTimer();
    if (!this.pending && !this.draining) return;
    if (!this.draining) {
      const drainGeneration = this.generation;
      this.draining = this.drain().finally(() => {
        this.draining = null;
        if (this.pending && this.generation !== drainGeneration) {
          this.schedule();
        }
      });
    }
    await this.draining;
  }

  /**
   * Re-reads the server document so the next save is sent at the revision
   * another browser tab or device left. Without it this tab only learns of
   * those saves from a 409 on its next write (a red console error on every
   * first edit after the account was used elsewhere).
   *
   * Best effort: a failed read changes nothing and the save path still
   * rebases on a conflict. A save in flight is left to that path too.
   */
  async refresh(): Promise<void> {
    const uid = this.uid;
    const base = this.base;
    if (!uid || !base || this.draining || this.refreshing) return;
    const generation = this.generation;
    this.refreshing = true;
    let server: ChartTaskTabsDocument;
    try {
      server = await this.transport.get();
    } catch {
      return;
    } finally {
      this.refreshing = false;
    }
    if (
      generation !== this.generation ||
      this.uid !== uid ||
      this.base !== base ||
      this.draining ||
      server.revision <= base.revision
    ) {
      return;
    }
    this.base = server;
    const queued = this.pending;
    if (queued) {
      // An edit queued meanwhile was made on the old base: merge it like a
      // conflict would, so its save neither fails nor drops the other edits.
      const merged = rebaseChartTaskTabs(base, queued.document, server);
      this.pending = { uid, document: merged };
      this.recovery.savePending(uid, merged);
      this.events.rebased(merged, queued.document);
      return;
    }
    this.events.refreshed(server, base);
  }

  reset(uid?: string): void {
    const recoveryUid = uid ?? this.uid;
    this.generation += 1;
    this.clearTimer();
    this.pending = null;
    this.uid = null;
    this.base = null;
    if (recoveryUid) this.recovery.clearPending(recoveryUid);
  }

  private schedule(): void {
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.delayMs);
  }

  private clearTimer(): void {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = null;
  }

  private async drain(): Promise<void> {
    try {
      await this.drainPending();
    } finally {
      this.inFlight = null;
    }
  }

  private async drainPending(): Promise<void> {
    const generation = this.generation;
    let rebases = 0;
    while (this.pending && this.base && generation === this.generation) {
      const current = this.pending;
      const base = this.base;
      this.pending = null;
      this.inFlight = current.document;
      try {
        const saved = await this.transport.put(base.revision, current.document);
        if (generation !== this.generation || this.uid !== current.uid) return;
        this.base = saved;
        rebases = 0;
        if (!this.pending) {
          this.recovery.clearPending(current.uid);
          this.events.acknowledged(saved);
        }
      } catch (error) {
        if (generation !== this.generation || this.uid !== current.uid) return;
        const latest = this.pendingDocument() ?? current.document;
        if (!this.transport.isConflict(error)) {
          this.pending = { uid: current.uid, document: latest };
          this.recovery.savePending(current.uid, latest);
          this.events.failed(error);
          return;
        }
        let server: ChartTaskTabsDocument;
        try {
          server = await this.transport.get();
        } catch (refreshError) {
          if (generation !== this.generation || this.uid !== current.uid) return;
          this.pending = { uid: current.uid, document: latest };
          this.recovery.savePending(current.uid, latest);
          this.events.failed(refreshError);
          return;
        }
        if (generation !== this.generation || this.uid !== current.uid) return;
        // Edits made while the GET was in flight are newer than `latest`.
        const local = this.pendingDocument() ?? latest;
        this.base = server;
        rebases += 1;
        if (rebases > MAX_CHART_TASK_TABS_REBASES) {
          this.pending = null;
          this.recovery.saveConflict(current.uid, local);
          this.recovery.clearPending(current.uid);
          this.events.conflicted(server, local);
          return;
        }
        const merged = rebaseChartTaskTabs(base, local, server);
        this.pending = { uid: current.uid, document: merged };
        this.recovery.savePending(current.uid, merged);
        this.events.rebased(merged, local);
      }
    }
  }

  private pendingDocument(): ChartTaskTabsDocument | null {
    return this.pending?.document ?? null;
  }
}
