"use client";

import { atom, type Getter, type Setter } from "jotai";
import { uid } from "@/utils/id";
import {
  activeToolAtom,
  crosshairAtom,
  drawingChartIdAtom,
  drawingLayoutIdAtom,
  editingDrawingIdAtom,
  editingIndicatorIdAtom,
  selectedDrawingIdAtom,
  selectedDrawingIdsAtom,
  setDrawingLayoutContextAtom,
  setSymbolAtom,
  setTimeframeAtom,
  symbolAtom,
  timeframeAtom,
} from "./chartStore";
import {
  activeLayoutIdAtom,
  findLayout,
  keepActiveLayoutAtom,
  layoutsAtom,
  loadLayoutAtom,
  refreshLayoutsAtom,
  removeLayoutAtom,
  restoreLayoutWatchlistAtom,
  separateLayoutAtom,
  sharesLayoutScope,
} from "./layoutStore";
import { layoutScopeId } from "./layoutMerge";
import type { BackendLayout } from "@/services/api/resources/layoutsApi";
import {
  activeChartSlotAtom,
  alertChartOwnersAtom,
  chartLayoutPresetAtom,
  chartPanesAtom,
  replayLayoutModeAtom,
  restoreChartLayoutStateAtom,
  updatePaneSelection,
  type ChartPaneState,
  type PersistedChartWorkspaceLayout,
} from "./replayLayoutStore";
import {
  activateChartTask,
  activeChartTaskPane,
  addChartTask,
  closeChartTask,
  createInitialChartTaskTabs,
  hasPersistedChartTasks,
  moveChartTask,
  normalizeChartTaskTabsDocument,
  rebaseChartTaskTabs,
  sameChartTaskTabsContent,
  updateChartTask,
  type ChartTask,
  type ChartTaskDropEdge,
  type ChartTaskTabsDocument,
} from "./chartTaskTabsStore";

export type ChartTaskTabsSyncStatus =
  | "idle"
  | "pending"
  | "saved"
  | "conflict"
  | "error";

const initialDocument = createInitialChartTaskTabs({
  symbol: "",
  timeframe: "15m",
});

export const chartTaskTabsAtom = atom<ChartTaskTabsDocument>(initialDocument);
export const chartTaskTabsReadyAtom = atom(false);
export const chartTaskTabsDirtyAtom = atom(false);
export const chartTaskTabsSyncStatusAtom = atom<ChartTaskTabsSyncStatus>("idle");

function captureWorkspace(get: Getter): PersistedChartWorkspaceLayout {
  const activeSlot = get(activeChartSlotAtom);
  return {
    version: 1,
    chartLayoutPreset: get(chartLayoutPresetAtom),
    replayLayoutMode: get(replayLayoutModeAtom),
    chartPanes: structuredClone(
      updatePaneSelection(get(chartPanesAtom), activeSlot, {
        symbol: get(symbolAtom),
        timeframe: get(timeframeAtom),
      }),
    ),
    activeChartSlot: activeSlot,
    alertChartOwners: { ...get(alertChartOwnersAtom) },
  };
}

function captureActiveTask(get: Getter): ChartTaskTabsDocument {
  const document = get(chartTaskTabsAtom);
  const active = document.tasks.find(
    (task) => task.id === document.activeTaskId,
  );
  if (!active) return document;
  const captured = captureWorkspace(get);
  const workspace =
    JSON.stringify(active.workspace) === JSON.stringify(captured)
      ? active.workspace
      : captured;
  // Opening a saved layout moves the chart to that layout's scope. The tab has
  // to remember it, or the next page load looks in the old, empty one.
  return updateChartTask(
    document,
    active.id,
    workspace,
    get(activeLayoutIdAtom),
    get(drawingLayoutIdAtom),
  );
}

function applyTask(get: Getter, set: Setter, task: ChartTask): ChartPaneState {
  const pane = activeChartTaskPane(task);
  const fallback = {
    symbol: pane.symbol || get(symbolAtom),
    timeframe: pane.timeframe || get(timeframeAtom),
  };
  set(activeToolAtom, "crosshair");
  set(selectedDrawingIdAtom, null);
  set(selectedDrawingIdsAtom, new Set());
  set(editingDrawingIdAtom, null);
  set(editingIndicatorIdAtom, null);
  set(crosshairAtom, null);
  set(restoreChartLayoutStateAtom, {
    preset: task.workspace.chartLayoutPreset,
    replayMode: task.workspace.replayLayoutMode,
    panes: task.workspace.chartPanes,
    activeSlot: task.workspace.activeChartSlot,
    fallback,
    alertChartOwners: task.workspace.alertChartOwners,
  });
  set(setDrawingLayoutContextAtom, {
    layoutId: task.drawingContextId,
    chartId: pane.id || get(drawingChartIdAtom),
  });
  if (pane.symbol) set(setSymbolAtom, pane.symbol);
  set(setTimeframeAtom, pane.timeframe);
  set(activeLayoutIdAtom, task.activeLayoutId);
  set(restoreLayoutWatchlistAtom);
  return pane;
}

function setLocalDocument(
  set: Setter,
  document: ChartTaskTabsDocument,
): void {
  set(chartTaskTabsAtom, document);
  set(chartTaskTabsDirtyAtom, true);
  set(chartTaskTabsSyncStatusAtom, "pending");
}

export const hydrateChartTaskTabsAtom = atom(
  null,
  (get, set, value: unknown): ChartPaneState => {
    const selection = {
      symbol: get(symbolAtom),
      timeframe: get(timeframeAtom),
    };
    let document: ChartTaskTabsDocument;
    let migrated = false;
    if (hasPersistedChartTasks(value)) {
      document = normalizeChartTaskTabsDocument(value, selection);
    } else {
      const drawingContextId = get(drawingLayoutIdAtom) || uid("chart-task-scope");
      document = createInitialChartTaskTabs(selection, {
        taskId: uid("chart-task"),
        drawingContextId,
      });
      document = updateChartTask(
        document,
        document.activeTaskId,
        captureWorkspace(get),
        get(activeLayoutIdAtom),
      );
      migrated = true;
    }
    set(chartTaskTabsAtom, document);
    set(chartTaskTabsReadyAtom, true);
    set(chartTaskTabsDirtyAtom, migrated);
    set(chartTaskTabsSyncStatusAtom, migrated ? "pending" : "idle");
    return applyTask(get, set, document.tasks.find(
      (task) => task.id === document.activeTaskId,
    )!);
  },
);

export const resetChartTaskTabsAtom = atom(null, (get, set) => {
  const document = createInitialChartTaskTabs(
    { symbol: get(symbolAtom), timeframe: get(timeframeAtom) },
    {
      taskId: uid("chart-task"),
      drawingContextId: get(drawingLayoutIdAtom) || uid("chart-task-scope"),
    },
  );
  set(chartTaskTabsAtom, document);
  set(chartTaskTabsReadyAtom, true);
  set(chartTaskTabsDirtyAtom, false);
  set(chartTaskTabsSyncStatusAtom, "idle");
});

export const captureActiveChartTaskAtom = atom(null, (get, set) => {
  if (!get(chartTaskTabsReadyAtom)) return false;
  const current = get(chartTaskTabsAtom);
  const next = captureActiveTask(get);
  if (next === current) return false;
  setLocalDocument(set, next);
  return true;
});

export const addNewChartTaskAtom = atom(null, (get, set) => {
  const captured = captureActiveTask(get);
  const next = addChartTask(
    captured,
    { symbol: get(symbolAtom), timeframe: get(timeframeAtom) },
    {
      taskId: uid("chart-task"),
      drawingContextId: uid("chart-task-scope"),
    },
  );
  if (next === captured) return false;
  setLocalDocument(set, next);
  applyTask(get, set, next.tasks.find((task) => task.id === next.activeTaskId)!);
  return true;
});

export const activateChartTaskAtom = atom(null, (get, set, taskId: string) => {
  const captured = captureActiveTask(get);
  const next = activateChartTask(captured, taskId);
  if (next === captured) return false;
  setLocalDocument(set, next);
  applyTask(get, set, next.tasks.find((task) => task.id === taskId)!);
  return true;
});

let latestLayoutOpen = 0;

/**
 * Opens a saved layout picked by the user as it is stored now (another page may
 * have saved it since this one loaded), after saving the one it replaces.
 * A layout that shares its scope with another one first gets its own copy. A
 * layout whose scope another chart tab already shows opens in that tab, since
 * two tabs cannot share a scope.
 */
export const openLayoutAtom = atom(null, async (get, set, picked: BackendLayout) => {
  const request = (latestLayoutOpen += 1);
  const tabId = get(chartTaskTabsAtom).activeTaskId;
  // Another layout or chart tab was picked while this one was being read.
  const outdated = () =>
    request !== latestLayoutOpen || tabId !== get(chartTaskTabsAtom).activeTaskId;
  await set(refreshLayoutsAtom);
  if (outdated()) return;
  let layout = findLayout(get, picked.id);
  const reopened = picked.id === get(activeLayoutIdAtom);
  if (!reopened) set(keepActiveLayoutAtom);
  const scope = layoutScopeId(layout);
  const onScreen = captureActiveTask(get).tasks.some(
    (task) => task.activeLayoutId === layout.id && task.drawingContextId === scope,
  );
  if (!onScreen && sharesLayoutScope(get(layoutsAtom), layout)) {
    layout = await set(separateLayoutAtom, layout);
    if (outdated()) return;
  }
  const document = get(chartTaskTabsAtom);
  const owner = document.tasks.find(
    (task) => task.drawingContextId === layoutScopeId(layout),
  );
  if (owner && owner.id !== document.activeTaskId) {
    set(activateChartTaskAtom, owner.id);
    // That tab may hold changes of this layout that are not saved yet.
    if (owner.activeLayoutId === layout.id) {
      set(keepActiveLayoutAtom);
      layout = findLayout(get, layout.id);
    }
  }
  set(loadLayoutAtom, layout);
});

/**
 * Deletes a saved layout. When it is the open one, the default (or most recent)
 * layout replaces it, unless that layout is open in another chart tab.
 */
export const deleteLayoutAtom = atom(null, async (get, set, id: string) => {
  await set(removeLayoutAtom, id);
  if (get(activeLayoutIdAtom) !== id) return;
  set(activeLayoutIdAtom, null);
  const { tasks, activeTaskId } = get(chartTaskTabsAtom);
  const next = get(layoutsAtom).find(
    (layout) =>
      !tasks.some(
        (task) =>
          task.id !== activeTaskId &&
          task.activeLayoutId === layout.id &&
          task.drawingContextId === layoutScopeId(layout),
      ),
  );
  if (next) await set(openLayoutAtom, next);
});

export const closeChartTaskAtom = atom(null, (get, set, taskId: string) => {
  const captured = captureActiveTask(get);
  const next = closeChartTask(captured, taskId);
  if (next === captured) return false;
  const activeChanged = next.activeTaskId !== captured.activeTaskId;
  setLocalDocument(set, next);
  if (activeChanged) {
    applyTask(
      get,
      set,
      next.tasks.find((task) => task.id === next.activeTaskId)!,
    );
  }
  return true;
});

export const moveChartTaskAtom = atom(
  null,
  (
    get,
    set,
    input: { sourceId: string; targetId: string; edge: ChartTaskDropEdge },
  ) => {
    const captured = captureActiveTask(get);
    const next = moveChartTask(
      captured,
      input.sourceId,
      input.targetId,
      input.edge,
    );
    if (next === captured) return false;
    setLocalDocument(set, next);
    return true;
  },
);

export const acknowledgeChartTaskTabsAtom = atom(
  null,
  (get, set, saved: ChartTaskTabsDocument) => {
    const current = get(chartTaskTabsAtom);
    const contentMatches = sameChartTaskTabsContent(current, saved);
    set(
      chartTaskTabsAtom,
      contentMatches ? saved : { ...current, revision: saved.revision },
    );
    set(chartTaskTabsDirtyAtom, !contentMatches);
    set(chartTaskTabsSyncStatusAtom, contentMatches ? "saved" : "pending");
  },
);

/**
 * Applies a sync rebase (another browser tab or device saved first). The
 * active task keeps this tab's version, so the visible chart does not change.
 * `local` is the document the queue merged; edits made since then are
 * merged again on top of the result.
 */
export const applyRebasedChartTaskTabsAtom = atom(
  null,
  (
    get,
    set,
    input: { merged: ChartTaskTabsDocument; local: ChartTaskTabsDocument },
  ) => {
    const current = get(chartTaskTabsAtom);
    const next =
      current === input.local
        ? input.merged
        : rebaseChartTaskTabs(input.local, current, input.merged);
    set(chartTaskTabsAtom, next);
    set(chartTaskTabsDirtyAtom, true);
    set(chartTaskTabsSyncStatusAtom, "pending");
  },
);

/**
 * Merges a newer server document read while nothing was being saved (another
 * browser tab or device saved). Same rules as a conflict rebase: the task
 * shown here keeps this tab's version, so the chart does not change; other
 * tasks, added and closed tabs come from the server. Nothing is marked dirty:
 * a tab that only took the other side's changes has nothing to save, and
 * saving it would make the other side stale in turn.
 */
export const mergeRemoteChartTaskTabsAtom = atom(
  null,
  (
    get,
    set,
    input: { server: ChartTaskTabsDocument; base: ChartTaskTabsDocument },
  ) => {
    const current = get(chartTaskTabsAtom);
    const merged = rebaseChartTaskTabs(input.base, current, input.server);
    set(
      chartTaskTabsAtom,
      sameChartTaskTabsContent(current, merged)
        ? { ...current, revision: merged.revision }
        : merged,
    );
  },
);

export const adoptConflictedChartTaskTabsAtom = atom(
  null,
  (get, set, server: ChartTaskTabsDocument) => {
    const document = normalizeChartTaskTabsDocument(server, {
      symbol: get(symbolAtom),
      timeframe: get(timeframeAtom),
    });
    set(chartTaskTabsAtom, document);
    set(chartTaskTabsDirtyAtom, false);
    set(chartTaskTabsSyncStatusAtom, "conflict");
    applyTask(
      get,
      set,
      document.tasks.find((task) => task.id === document.activeTaskId)!,
    );
  },
);

export const restorePendingChartTaskTabsAtom = atom(
  null,
  (get, set, pending: ChartTaskTabsDocument) => {
    const document = normalizeChartTaskTabsDocument(pending, {
      symbol: get(symbolAtom),
      timeframe: get(timeframeAtom),
    });
    setLocalDocument(set, document);
    applyTask(
      get,
      set,
      document.tasks.find((task) => task.id === document.activeTaskId)!,
    );
  },
);

export const failChartTaskTabsSyncAtom = atom(null, (_get, set) => {
  set(chartTaskTabsSyncStatusAtom, "error");
});
