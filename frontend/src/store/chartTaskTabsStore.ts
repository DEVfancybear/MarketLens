"use client";

import type { Timeframe } from "@/types";
import {
  createInitialChartPanes,
  normalizePersistedChartWorkspaceLayout,
  updatePaneSelection,
  type ChartPaneState,
  type PersistedChartWorkspaceLayout,
} from "./replayLayoutStore";

export const MAX_CHART_TASKS = 12;
export const CHART_TASK_DRAG_THRESHOLD_PX = 5;

export interface ChartTask {
  id: string;
  drawingContextId: string;
  workspace: PersistedChartWorkspaceLayout;
  activeLayoutId: string | null;
}

export interface ChartTaskTabsDocument {
  version: 1;
  revision: number;
  activeTaskId: string;
  tasks: ChartTask[];
}

export interface ChartTaskIdPair {
  taskId: string;
  drawingContextId: string;
}

export type ChartTaskDropEdge = "before" | "after";

export function createInitialChartTaskTabs(
  selection: { symbol: string; timeframe: Timeframe },
  ids: ChartTaskIdPair = {
    taskId: "chart-task-initial",
    drawingContextId: "chart-task-scope-initial",
  },
): ChartTaskTabsDocument {
  const task: ChartTask = {
    id: ids.taskId,
    drawingContextId: ids.drawingContextId,
    workspace: createTaskWorkspace(selection),
    activeLayoutId: null,
  };
  return {
    version: 1,
    revision: 0,
    activeTaskId: task.id,
    tasks: [task],
  };
}

export function hasPersistedChartTasks(value: unknown): boolean {
  return isRecord(value) && Array.isArray(value.tasks) && value.tasks.length > 0;
}

/** The pane the task's chart toolbar and keyboard act on. */
export function activeChartTaskPane(task: ChartTask): ChartPaneState {
  return (
    task.workspace.chartPanes.find(
      (pane) => pane.slot === task.workspace.activeChartSlot,
    ) ?? task.workspace.chartPanes[0]!
  );
}

export function normalizeChartTaskTabsDocument(
  value: unknown,
  selection: { symbol: string; timeframe: Timeframe },
): ChartTaskTabsDocument {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.tasks)) {
    return createInitialChartTaskTabs(selection);
  }

  const usedTaskIds = new Set<string>();
  const usedDrawingContexts = new Set<string>();
  const tasks: ChartTask[] = [];
  for (const candidate of value.tasks) {
    if (tasks.length >= MAX_CHART_TASKS || !isRecord(candidate)) break;
    const id = normalizeId(candidate.id);
    const drawingContextId = normalizeId(candidate.drawingContextId);
    const workspace = normalizePersistedChartWorkspaceLayout(
      candidate.workspace,
      selection,
    );
    if (
      !id ||
      !drawingContextId ||
      usedTaskIds.has(id) ||
      usedDrawingContexts.has(drawingContextId) ||
      !workspace
    ) {
      continue;
    }
    usedTaskIds.add(id);
    usedDrawingContexts.add(drawingContextId);
    tasks.push({
      id,
      drawingContextId,
      workspace,
      activeLayoutId:
        candidate.activeLayoutId === null
          ? null
          : normalizeId(candidate.activeLayoutId) || null,
    });
  }

  if (tasks.length === 0) return createInitialChartTaskTabs(selection);
  const requestedActive = normalizeId(value.activeTaskId);
  return {
    version: 1,
    revision:
      Number.isInteger(value.revision) && Number(value.revision) >= 0
        ? Number(value.revision)
        : 0,
    activeTaskId: tasks.some((task) => task.id === requestedActive)
      ? requestedActive
      : tasks[0]!.id,
    tasks,
  };
}

export function addChartTask(
  document: ChartTaskTabsDocument,
  selection: { symbol: string; timeframe: Timeframe },
  ids: ChartTaskIdPair,
): ChartTaskTabsDocument {
  const taskId = normalizeId(ids.taskId);
  const drawingContextId = normalizeId(ids.drawingContextId);
  if (
    document.tasks.length >= MAX_CHART_TASKS ||
    !taskId ||
    !drawingContextId ||
    document.tasks.some(
      (task) =>
        task.id === taskId || task.drawingContextId === drawingContextId,
    )
  ) {
    return document;
  }
  const activeIndex = document.tasks.findIndex(
    (task) => task.id === document.activeTaskId,
  );
  const insertionIndex = activeIndex < 0 ? document.tasks.length : activeIndex + 1;
  const task: ChartTask = {
    id: taskId,
    drawingContextId,
    workspace: createTaskWorkspace(selection),
    activeLayoutId: null,
  };
  const tasks = [...document.tasks];
  tasks.splice(insertionIndex, 0, task);
  return { ...document, activeTaskId: task.id, tasks };
}

export function activateChartTask(
  document: ChartTaskTabsDocument,
  taskId: string,
): ChartTaskTabsDocument {
  if (
    taskId === document.activeTaskId ||
    !document.tasks.some((task) => task.id === taskId)
  ) {
    return document;
  }
  return { ...document, activeTaskId: taskId };
}

export function updateChartTask(
  document: ChartTaskTabsDocument,
  taskId: string,
  workspace: PersistedChartWorkspaceLayout,
  activeLayoutId: string | null,
  drawingContextId?: string,
): ChartTaskTabsDocument {
  const index = document.tasks.findIndex((task) => task.id === taskId);
  if (index < 0) return document;
  const current = document.tasks[index]!;
  // Two tabs never share a scope: the server refuses such a document.
  const scope =
    drawingContextId &&
    !document.tasks.some(
      (task) => task.id !== taskId && task.drawingContextId === drawingContextId,
    )
      ? drawingContextId
      : current.drawingContextId;
  if (
    current.workspace === workspace &&
    current.activeLayoutId === activeLayoutId &&
    current.drawingContextId === scope
  ) {
    return document;
  }
  const tasks = [...document.tasks];
  tasks[index] = { ...current, drawingContextId: scope, workspace, activeLayoutId };
  return { ...document, tasks };
}

export function closeChartTask(
  document: ChartTaskTabsDocument,
  taskId: string,
): ChartTaskTabsDocument {
  if (document.tasks.length <= 1) return document;
  const index = document.tasks.findIndex((task) => task.id === taskId);
  if (index < 0) return document;
  const tasks = document.tasks.filter((task) => task.id !== taskId);
  const activeTaskId =
    document.activeTaskId === taskId
      ? (tasks[index] ?? tasks[index - 1])!.id
      : document.activeTaskId;
  return { ...document, activeTaskId, tasks };
}

export function moveChartTask(
  document: ChartTaskTabsDocument,
  sourceId: string,
  targetId: string,
  edge: ChartTaskDropEdge,
): ChartTaskTabsDocument {
  if (sourceId === targetId) return document;
  const sourceIndex = document.tasks.findIndex((task) => task.id === sourceId);
  const targetIndex = document.tasks.findIndex((task) => task.id === targetId);
  if (sourceIndex < 0 || targetIndex < 0) return document;

  const tasks = [...document.tasks];
  const [source] = tasks.splice(sourceIndex, 1);
  const targetAfterRemoval = tasks.findIndex((task) => task.id === targetId);
  tasks.splice(targetAfterRemoval + (edge === "after" ? 1 : 0), 0, source!);
  if (tasks.every((task, index) => task === document.tasks[index])) {
    return document;
  }
  return { ...document, tasks };
}

/**
 * Rebases this browser tab's edits onto a newer server document after a
 * revision conflict (another browser tab or device saved first).
 *
 * - The task this tab is showing keeps its local version and stays active, so
 *   a save from elsewhere never changes the chart under the user.
 * - Other tasks: an edit made here wins over the server copy; an untouched
 *   task takes the server copy. Tasks added on either side are kept; a task
 *   closed on either side is dropped unless the other side edited it.
 * - Order: this tab's order if it reordered tasks, otherwise the server's;
 *   tasks only one side has are placed after their predecessor on that side.
 *
 * `base` is the last server document this tab knew (an empty task list when
 * the server had none).
 */
export function rebaseChartTaskTabs(
  base: ChartTaskTabsDocument,
  local: ChartTaskTabsDocument,
  server: ChartTaskTabsDocument,
): ChartTaskTabsDocument {
  const baseById = tasksById(base);
  const localById = tasksById(local);
  const serverById = tasksById(server);
  const localActive = localById.has(local.activeTaskId)
    ? local.activeTaskId
    : null;
  const kept = new Map<string, ChartTask>();
  const usedDrawingContexts = new Set<string>();
  const keep = (task: ChartTask) => {
    if (usedDrawingContexts.has(task.drawingContextId)) return;
    usedDrawingContexts.add(task.drawingContextId);
    kept.set(task.id, task);
  };
  if (localActive) keep(localById.get(localActive)!);

  for (const id of new Set([...localById.keys(), ...serverById.keys()])) {
    if (id === localActive) continue;
    const before = baseById.get(id);
    const mine = localById.get(id);
    const theirs = serverById.get(id);
    if (mine && theirs) {
      keep(before && sameTask(mine, before) ? theirs : mine);
    } else if (mine) {
      if (!before || !sameTask(mine, before)) keep(mine);
    } else if (theirs) {
      if (!before || !sameTask(theirs, before)) keep(theirs);
    }
  }

  const localReordered = !sameOrder(
    local.tasks.map((task) => task.id).filter((id) => baseById.has(id)),
    base.tasks.map((task) => task.id).filter((id) => localById.has(id)),
  );
  const primary = localReordered ? local : server;
  const secondary = localReordered ? server : local;
  const order = primary.tasks
    .map((task) => task.id)
    .filter((id) => kept.has(id));
  const placeAfterPredecessor = (ids: string[]) => {
    ids.forEach((id, index) => {
      if (!kept.has(id) || order.includes(id)) return;
      let insertAt = 0;
      for (let previous = index - 1; previous >= 0; previous -= 1) {
        const at = order.indexOf(ids[previous]!);
        if (at >= 0) {
          insertAt = at + 1;
          break;
        }
      }
      order.splice(insertAt, 0, id);
    });
  };
  placeAfterPredecessor(secondary.tasks.map((task) => task.id));
  placeAfterPredecessor([...kept.keys()]);

  for (let at = order.length - 1; order.length > MAX_CHART_TASKS && at >= 0; at -= 1) {
    if (order[at] !== localActive) order.splice(at, 1);
  }
  const tasks = order.map((id) => kept.get(id)!);
  if (tasks.length === 0) return server;
  const activeTaskId =
    localActive ??
    (tasks.some((task) => task.id === server.activeTaskId)
      ? server.activeTaskId
      : tasks[0]!.id);
  return { version: 1, revision: server.revision, activeTaskId, tasks };
}

/** True when two documents describe the same tabs, ignoring the revision. */
export function sameChartTaskTabsContent(
  left: ChartTaskTabsDocument,
  right: ChartTaskTabsDocument,
): boolean {
  return (
    left.activeTaskId === right.activeTaskId &&
    canonicalJson(left.tasks) === canonicalJson(right.tasks)
  );
}

function tasksById(document: ChartTaskTabsDocument): Map<string, ChartTask> {
  return new Map(document.tasks.map((task) => [task.id, task]));
}

function sameTask(left: ChartTask, right: ChartTask): boolean {
  return canonicalJson(left) === canonicalJson(right);
}

/** JSON with sorted object keys: server copies come back from jsonb reordered. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        )
      : item,
  );
}

function sameOrder(left: string[], right: string[]): boolean {
  return (
    left.length === right.length && left.every((id, index) => id === right[index])
  );
}

export function chartTaskDropEdge(
  pointerX: number,
  targetLeft: number,
  targetWidth: number,
): ChartTaskDropEdge {
  return pointerX < targetLeft + targetWidth / 2 ? "before" : "after";
}

export function shouldActivateChartTaskDrag(
  startX: number,
  startY: number,
  pointerX: number,
  pointerY: number,
): boolean {
  return Math.hypot(pointerX - startX, pointerY - startY) > CHART_TASK_DRAG_THRESHOLD_PX;
}

function createTaskWorkspace(selection: {
  symbol: string;
  timeframe: Timeframe;
}): PersistedChartWorkspaceLayout {
  return {
    version: 1,
    chartLayoutPreset: "single",
    replayLayoutMode: "single_chart",
    chartPanes: updatePaneSelection(createInitialChartPanes(), 0, selection),
    activeChartSlot: 0,
    alertChartOwners: {},
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizeId(value: unknown): string {
  if (typeof value !== "string") return "";
  const id = value.trim();
  return id && id.length <= 128 ? id : "";
}
