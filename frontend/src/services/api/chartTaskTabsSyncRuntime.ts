"use client";

import { getDefaultStore } from "jotai";
import { isApiError } from "@/services/api/errors";
import {
  getChartTaskTabs,
  replaceChartTaskTabs,
} from "@/services/api/resources/settingsApi";
import {
  acknowledgeChartTaskTabsAtom,
  adoptConflictedChartTaskTabsAtom,
  applyRebasedChartTaskTabsAtom,
  chartTaskTabsAtom,
  chartTaskTabsDirtyAtom,
  failChartTaskTabsSyncAtom,
  mergeRemoteChartTaskTabsAtom,
} from "@/store/chartTaskTabsRuntimeStore";
import { symbolAtom, timeframeAtom } from "@/store/chartStore";
import {
  normalizeChartTaskTabsDocument,
  type ChartTaskTabsDocument,
} from "@/store/chartTaskTabsStore";
import { pushToastAtom } from "@/store/toastStore";
import { logAtom } from "@/store/uiStore";
import { ChartTaskTabsSyncQueue } from "./chartTaskTabsSyncQueue";

const PENDING_PREFIX = "marketlens:chart-task-tabs:pending:";
const CONFLICT_PREFIX = "marketlens:chart-task-tabs:conflict:";

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function writeRecovery(
  prefix: string,
  uid: string,
  document: ChartTaskTabsDocument,
): void {
  try {
    storage()?.setItem(`${prefix}${uid}`, JSON.stringify(document));
  } catch {
    // Storage is best-effort; the in-memory queue remains authoritative.
  }
}

const store = getDefaultStore();

/** Server copies come back from jsonb; normalize them like a hydration does. */
function normalizeServerDocument(value: ChartTaskTabsDocument): ChartTaskTabsDocument {
  return normalizeChartTaskTabsDocument(value, {
    symbol: store.get(symbolAtom),
    timeframe: store.get(timeframeAtom),
  });
}

const queue = new ChartTaskTabsSyncQueue(
  {
    put: async (expectedRevision, document) =>
      normalizeServerDocument(await replaceChartTaskTabs(expectedRevision, document)),
    get: async () => normalizeServerDocument(await getChartTaskTabs()),
    isConflict: (error) => isApiError(error) && error.status === 409,
  },
  {
    savePending: (uid, document) =>
      writeRecovery(PENDING_PREFIX, uid, document),
    clearPending: (uid) => {
      try {
        storage()?.removeItem(`${PENDING_PREFIX}${uid}`);
      } catch {
        // Best-effort cleanup only.
      }
    },
    saveConflict: (uid, document) =>
      writeRecovery(CONFLICT_PREFIX, uid, document),
  },
  {
    acknowledged: (document) =>
      store.set(acknowledgeChartTaskTabsAtom, document),
    rebased: (merged, local) => {
      store.set(applyRebasedChartTaskTabsAtom, { merged, local });
      store.set(
        logAtom,
        "info",
        "Chart task tabs were saved elsewhere; merged with this tab's changes",
      );
    },
    refreshed: (server, base) =>
      store.set(mergeRemoteChartTaskTabsAtom, { server, base }),
    conflicted: (server) => {
      store.set(adoptConflictedChartTaskTabsAtom, server);
      store.set(logAtom, "warn", "Chart task tabs changed elsewhere; latest server tabs restored");
      store.set(pushToastAtom, {
        title: "Chart tabs changed elsewhere",
        message: "The latest server order was restored. Your pending version remains in this browser session.",
        variant: "warn",
      });
    },
    failed: (error) => {
      store.set(failChartTaskTabsSyncAtom);
      store.set(
        logAtom,
        "warn",
        `Chart task tabs sync failed: ${error instanceof Error ? error.message : "unknown error"}`,
      );
    },
  },
);

/**
 * Call right after the UI was hydrated from the account's server document.
 * Until then nothing is saved: a document built without the server copy has no
 * base revision and would overwrite (or conflict with) the saved tabs.
 */
export function primeChartTaskTabsSync(uid: string): void {
  const hydrated = store.get(chartTaskTabsAtom);
  // A dirty hydration means the server had no tabs and the first one was
  // created locally from the current workspace; the server is at revision 0.
  queue.prime(
    uid,
    store.get(chartTaskTabsDirtyAtom)
      ? { ...hydrated, revision: 0, tasks: [] }
      : hydrated,
  );
}

export function enqueueChartTaskTabs(
  uid: string,
  document: ChartTaskTabsDocument,
): void {
  queue.enqueue(uid, document);
}

export function readPendingChartTaskTabs(
  uid: string,
): ChartTaskTabsDocument | null {
  try {
    const raw = storage()?.getItem(`${PENDING_PREFIX}${uid}`);
    return raw ? (JSON.parse(raw) as ChartTaskTabsDocument) : null;
  } catch {
    return null;
  }
}

export function resetChartTaskTabsSync(uid?: string): void {
  queue.reset(uid);
  if (!uid) return;
  try {
    storage()?.removeItem(`${CONFLICT_PREFIX}${uid}`);
  } catch {
    // Best-effort identity cleanup only.
  }
}

/** Picks up tabs saved by another browser tab or device; see the queue. */
export function refreshChartTaskTabs(): Promise<void> {
  return queue.refresh();
}

export function flushChartTaskTabs(): Promise<void> {
  return queue.flush();
}
