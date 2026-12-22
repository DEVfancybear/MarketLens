"use client";

import { useEffect, useRef } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import {
  authUserAtom,
  backendSessionAtom,
  workspaceReadyAtom,
} from "@/store/authStore";
import {
  drawingLayoutIdAtom,
  persistChartWorkspaceLayoutAtom,
  symbolAtom,
  timeframeAtom,
} from "@/store/chartStore";
import {
  activeLayoutIdAtom,
  layoutsAtom,
  rememberLayoutWatchlistAtom,
} from "@/store/layoutStore";
import { activeWatchlistIdAtom } from "@/store/watchlistStore";
import {
  activeChartSlotAtom,
  alertChartOwnersAtom,
  chartLayoutPresetAtom,
  chartPanesAtom,
  replayLayoutModeAtom,
  updatePaneSelection,
  type PersistedChartWorkspaceLayout,
} from "@/store/replayLayoutStore";
import {
  captureActiveChartTaskAtom,
  chartTaskTabsAtom,
  chartTaskTabsDirtyAtom,
  chartTaskTabsReadyAtom,
  restorePendingChartTaskTabsAtom,
} from "@/store/chartTaskTabsRuntimeStore";
import {
  enqueueChartTaskTabs,
  readPendingChartTaskTabs,
  refreshChartTaskTabs,
  resetChartTaskTabsSync,
} from "@/services/api/chartTaskTabsSyncRuntime";

/**
 * How often a visible page re-reads the chart task tabs, so a save from
 * another browser tab or device is known before this page saves (a stale
 * revision is a 409). Focus and becoming visible re-read at once.
 */
const CHART_TASK_TABS_REFRESH_INTERVAL_MS = 30_000;

/** Autosaves the current multi-chart projection into the account settings queue. */
export function useChartLayoutPersistence(): void {
  const backendSession = useAtomValue(backendSessionAtom);
  const user = useAtomValue(authUserAtom);
  const workspaceReady = useAtomValue(workspaceReadyAtom);
  const preset = useAtomValue(chartLayoutPresetAtom);
  const replayMode = useAtomValue(replayLayoutModeAtom);
  const panes = useAtomValue(chartPanesAtom);
  const activeSlot = useAtomValue(activeChartSlotAtom);
  const owners = useAtomValue(alertChartOwnersAtom);
  const symbol = useAtomValue(symbolAtom);
  const timeframe = useAtomValue(timeframeAtom);
  const activeLayoutId = useAtomValue(activeLayoutIdAtom);
  const drawingLayoutId = useAtomValue(drawingLayoutIdAtom);
  const persistWorkspace = useSetAtom(persistChartWorkspaceLayoutAtom);
  const taskTabs = useAtomValue(chartTaskTabsAtom);
  const taskTabsReady = useAtomValue(chartTaskTabsReadyAtom);
  const taskTabsDirty = useAtomValue(chartTaskTabsDirtyAtom);
  const captureActiveTask = useSetAtom(captureActiveChartTaskAtom);
  const restorePendingTaskTabs = useSetAtom(restorePendingChartTaskTabsAtom);
  const layouts = useAtomValue(layoutsAtom);
  const activeWatchlistId = useAtomValue(activeWatchlistIdAtom);
  const rememberWatchlist = useSetAtom(rememberLayoutWatchlistAtom);
  const activeSyncUidRef = useRef<string | null>(null);

  useEffect(() => {
    if (!workspaceReady || !taskTabsReady) return;
    captureActiveTask();
  }, [
    activeLayoutId,
    activeSlot,
    captureActiveTask,
    drawingLayoutId,
    owners,
    panes,
    preset,
    replayMode,
    symbol,
    taskTabsReady,
    timeframe,
    workspaceReady,
  ]);

  useEffect(() => {
    if (!backendSession || !workspaceReady || !taskTabsReady) return;
    void rememberWatchlist();
  }, [
    activeLayoutId,
    activeWatchlistId,
    backendSession,
    layouts,
    rememberWatchlist,
    taskTabsReady,
    workspaceReady,
  ]);

  useEffect(() => {
    if (!backendSession || !workspaceReady || !taskTabsReady || !user) return;
    const pending = readPendingChartTaskTabs(user.uid);
    if (pending) restorePendingTaskTabs(pending);
  }, [
    backendSession,
    restorePendingTaskTabs,
    taskTabsReady,
    user,
    workspaceReady,
  ]);

  useEffect(() => {
    if (
      !backendSession ||
      !workspaceReady ||
      !taskTabsReady ||
      !taskTabsDirty ||
      !user
    ) {
      return;
    }
    enqueueChartTaskTabs(user.uid, taskTabs);
  }, [
    backendSession,
    taskTabs,
    taskTabsDirty,
    taskTabsReady,
    user,
    workspaceReady,
  ]);

  useEffect(() => {
    if (!backendSession || !workspaceReady || !taskTabsReady || !user) return;
    const refresh = () => {
      if (document.visibilityState === "hidden") return;
      void refreshChartTaskTabs();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const interval = window.setInterval(
      refresh,
      CHART_TASK_TABS_REFRESH_INTERVAL_MS,
    );
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", refresh);
    };
  }, [backendSession, taskTabsReady, user, workspaceReady]);

  useEffect(() => {
    if (
      user &&
      activeSyncUidRef.current &&
      activeSyncUidRef.current !== user.uid
    ) {
      resetChartTaskTabsSync(activeSyncUidRef.current);
      activeSyncUidRef.current = null;
    }
    if (backendSession && user) {
      activeSyncUidRef.current = user.uid;
      return;
    }
    if (user || !activeSyncUidRef.current) return;
    resetChartTaskTabsSync(activeSyncUidRef.current);
    activeSyncUidRef.current = null;
  }, [backendSession, user]);

  useEffect(() => {
    if (!backendSession || !workspaceReady) return;
    const workspaceLayout: PersistedChartWorkspaceLayout = {
      version: 1,
      chartLayoutPreset: preset,
      replayLayoutMode: replayMode,
      chartPanes: updatePaneSelection(panes, activeSlot, {
        symbol,
        timeframe,
      }),
      activeChartSlot: activeSlot,
      alertChartOwners: { ...owners },
    };
    persistWorkspace(workspaceLayout);
  }, [
    activeSlot,
    backendSession,
    owners,
    panes,
    persistWorkspace,
    preset,
    replayMode,
    symbol,
    timeframe,
    workspaceReady,
  ]);
}
