import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_CHART_TASKS,
  activateChartTask,
  addChartTask,
  chartTaskDropEdge,
  closeChartTask,
  createInitialChartTaskTabs,
  moveChartTask,
  normalizeChartTaskTabsDocument,
  rebaseChartTaskTabs,
  sameChartTaskTabsContent,
  shouldActivateChartTaskDrag,
  updateChartTask,
  type ChartTaskTabsDocument,
} from "../../src/store/chartTaskTabsStore";

const selection = { symbol: "EURUSD", timeframe: "15m" as const };

test("seeds one task from the legacy active workspace", () => {
  const document = createInitialChartTaskTabs(selection, {
    taskId: "task-1",
    drawingContextId: "scope-1",
  });

  assert.equal(document.version, 1);
  assert.equal(document.revision, 0);
  assert.equal(document.activeTaskId, "task-1");
  assert.equal(document.tasks.length, 1);
  assert.equal(document.tasks[0]?.drawingContextId, "scope-1");
  assert.equal(document.tasks[0]?.workspace.chartLayoutPreset, "single");
  assert.equal(document.tasks[0]?.workspace.chartPanes[0]?.symbol, "EURUSD");
  assert.equal(document.tasks[0]?.workspace.chartPanes[0]?.timeframe, "15m");
});

test("normalization always returns one valid active task", () => {
  const malformed = {
    version: 1,
    revision: -5,
    activeTaskId: "missing",
    tasks: [
      {
        id: "duplicate",
        drawingContextId: "same",
        workspace: { version: 99 },
      },
      {
        id: "duplicate",
        drawingContextId: "same",
        workspace: null,
      },
    ],
  };
  const normalized = normalizeChartTaskTabsDocument(malformed, selection);
  assert.equal(normalized.version, 1);
  assert.equal(normalized.revision, 0);
  assert.equal(normalized.tasks.length, 1);
  assert.equal(normalized.activeTaskId, normalized.tasks[0]?.id);
  assert.equal(normalized.tasks[0]?.workspace.chartPanes[0]?.symbol, "EURUSD");
});

test("adds a fresh task to the right without copying scoped content", () => {
  const original = createInitialChartTaskTabs(selection, {
    taskId: "task-a",
    drawingContextId: "scope-a",
  });
  const next = addChartTask(
    original,
    { symbol: "XAUUSD", timeframe: "1H" },
    { taskId: "task-b", drawingContextId: "scope-b" },
  );

  assert.deepEqual(next.tasks.map((task) => task.id), ["task-a", "task-b"]);
  assert.equal(next.activeTaskId, "task-b");
  assert.equal(next.tasks[1]?.workspace.chartLayoutPreset, "single");
  assert.equal(next.tasks[1]?.workspace.replayLayoutMode, "single_chart");
  assert.deepEqual(next.tasks[1]?.workspace.alertChartOwners, {});
  assert.equal(next.tasks[1]?.workspace.chartPanes[0]?.symbol, "XAUUSD");
  assert.equal(next.tasks[1]?.workspace.chartPanes[0]?.timeframe, "1H");
  assert.equal(next.tasks[1]?.activeLayoutId, null);
  assert.notEqual(next.tasks[1]?.drawingContextId, next.tasks[0]?.drawingContextId);
});

test("refuses a thirteenth task without mutation", () => {
  const full = documentWithTasks(MAX_CHART_TASKS);
  const next = addChartTask(full, selection, {
    taskId: "task-overflow",
    drawingContextId: "scope-overflow",
  });
  assert.strictEqual(next, full);
});

test("captures outgoing and restores target workspace exactly", () => {
  let document = documentWithTasks(2);
  const workspace = structuredClone(document.tasks[0]!.workspace);
  workspace.chartLayoutPreset = "grid_2x2";
  workspace.replayLayoutMode = "all_charts";
  workspace.activeChartSlot = 3;
  workspace.chartPanes[3] = {
    ...workspace.chartPanes[3]!,
    symbol: "GBPUSD",
    timeframe: "1H",
    initialized: true,
  };
  document = updateChartTask(document, "task-0", workspace, "layout-9");
  const activated = activateChartTask(document, "task-1");

  assert.equal(activated.activeTaskId, "task-1");
  assert.deepEqual(activated.tasks[0]?.workspace, workspace);
  assert.equal(activated.tasks[0]?.activeLayoutId, "layout-9");
  assert.strictEqual(activateChartTask(activated, "missing"), activated);
});

test("closing active selects right then left neighbor", () => {
  let document = documentWithTasks(3);
  document = activateChartTask(document, "task-1");
  const closedMiddle = closeChartTask(document, "task-1");
  assert.deepEqual(closedMiddle.tasks.map((task) => task.id), ["task-0", "task-2"]);
  assert.equal(closedMiddle.activeTaskId, "task-2");

  const closedLast = closeChartTask(closedMiddle, "task-2");
  assert.deepEqual(closedLast.tasks.map((task) => task.id), ["task-0"]);
  assert.equal(closedLast.activeTaskId, "task-0");
});

test("closing inactive preserves active workspace and final task cannot close", () => {
  const document = activateChartTask(documentWithTasks(3), "task-2");
  const activeTask = document.tasks[2];
  const closed = closeChartTask(document, "task-0");
  assert.equal(closed.activeTaskId, "task-2");
  assert.strictEqual(closed.tasks.find((task) => task.id === "task-2"), activeTask);

  const one = createInitialChartTaskTabs(selection, {
    taskId: "only",
    drawingContextId: "only-scope",
  });
  assert.strictEqual(closeChartTask(one, "only"), one);
});

test("moves a task before or after without changing active identity", () => {
  const document = activateChartTask(documentWithTasks(3), "task-1");
  const taskRefs = new Map(document.tasks.map((task) => [task.id, task]));
  const moved = moveChartTask(document, "task-0", "task-2", "after");

  assert.deepEqual(moved.tasks.map((task) => task.id), ["task-1", "task-2", "task-0"]);
  assert.equal(moved.activeTaskId, "task-1");
  for (const task of moved.tasks) assert.strictEqual(task, taskRefs.get(task.id));
});

test("reorder boundary and same-target drops preserve document identity", () => {
  const document = documentWithTasks(3);
  assert.strictEqual(moveChartTask(document, "task-0", "task-0", "before"), document);
  assert.strictEqual(moveChartTask(document, "missing", "task-1", "before"), document);
  assert.strictEqual(moveChartTask(document, "task-0", "missing", "after"), document);
  assert.strictEqual(moveChartTask(document, "task-0", "task-1", "before"), document);
  assert.strictEqual(moveChartTask(document, "task-2", "task-1", "after"), document);
});

test("generated reorder permutations preserve every task exactly once", () => {
  const document = documentWithTasks(12);
  const expected = document.tasks.map((task) => task.id).sort();
  for (const source of document.tasks) {
    for (const target of document.tasks) {
      for (const edge of ["before", "after"] as const) {
        const moved = moveChartTask(document, source.id, target.id, edge);
        assert.deepEqual(moved.tasks.map((task) => task.id).sort(), expected);
        assert.equal(new Set(moved.tasks.map((task) => task.id)).size, 12);
        assert.equal(moved.activeTaskId, document.activeTaskId);
      }
    }
  }
});

test("horizontal drag threshold and drop edge match existing reorder behavior", () => {
  assert.equal(shouldActivateChartTaskDrag(10, 20, 13, 24), false);
  assert.equal(shouldActivateChartTaskDrag(10, 20, 16, 20), true);
  assert.equal(shouldActivateChartTaskDrag(10, 20, 10, 26), true);
  assert.equal(chartTaskDropEdge(124, 100, 50), "before");
  assert.equal(chartTaskDropEdge(125, 100, 50), "after");
});

test("rebase keeps this tab's active task and the server's other edits", () => {
  const base = { ...documentWithTasks(3), revision: 5 };
  const local = withSymbol(base, "task-0", "XAUUSD");
  const server = { ...withSymbol(base, "task-1", "BTCUSD"), activeTaskId: "task-1", revision: 6 };

  const merged = rebaseChartTaskTabs(base, local, server);

  assert.equal(merged.revision, 6);
  assert.equal(merged.activeTaskId, "task-0");
  assert.deepEqual(merged.tasks.map((task) => task.id), ["task-0", "task-1", "task-2"]);
  assert.equal(symbolOf(merged, "task-0"), "XAUUSD");
  assert.equal(symbolOf(merged, "task-1"), "BTCUSD");
});

test("rebase: the visible task wins even when the server edited it too", () => {
  const base = { ...documentWithTasks(2), revision: 1 };
  const local = withSymbol(base, "task-0", "XAUUSD");
  const server = { ...withSymbol(base, "task-0", "BTCUSD"), revision: 2 };
  assert.equal(symbolOf(rebaseChartTaskTabs(base, local, server), "task-0"), "XAUUSD");
});

test("rebase honours closes, adds and a local reorder from both sides", () => {
  const base = { ...documentWithTasks(4), revision: 2 };
  // Here: close task-3, move task-2 to the front, add task-L.
  let local = closeChartTask(base, "task-3");
  local = moveChartTask(local, "task-2", "task-0", "before");
  local = activateChartTask(
    addChartTask(local, selection, { taskId: "task-L", drawingContextId: "scope-L" }),
    "task-0",
  );
  // Elsewhere: close task-1, add task-R after task-3.
  let server = closeChartTask(base, "task-1");
  server = addChartTask(activateChartTask(server, "task-3"), selection, {
    taskId: "task-R",
    drawingContextId: "scope-R",
  });
  server = { ...server, revision: 3 };

  const merged = rebaseChartTaskTabs(base, local, server);

  // Local order wins; task-R follows its nearest kept server predecessor (task-3 was closed here).
  assert.deepEqual(merged.tasks.map((task) => task.id), ["task-2", "task-R", "task-0", "task-L"]);
  assert.equal(merged.activeTaskId, "task-0");
});

test("rebase keeps a task closed elsewhere when this tab edited it", () => {
  const base = { ...documentWithTasks(2), revision: 1 };
  const local = withSymbol(activateChartTask(base, "task-0"), "task-1", "XAUUSD");
  const server = { ...closeChartTask(base, "task-1"), revision: 2 };
  assert.deepEqual(
    rebaseChartTaskTabs(base, local, server).tasks.map((task) => task.id),
    ["task-0", "task-1"],
  );
});

test("rebase stays within the task limit and keeps the visible task", () => {
  const base = { ...documentWithTasks(MAX_CHART_TASKS - 1), revision: 1 };
  const local = activateChartTask(
    addChartTask(base, selection, { taskId: "task-L", drawingContextId: "scope-L" }),
    "task-L",
  );
  const server = {
    ...addChartTask(base, selection, { taskId: "task-R", drawingContextId: "scope-R" }),
    revision: 2,
  };
  const merged = rebaseChartTaskTabs(base, local, server);
  assert.equal(merged.tasks.length, MAX_CHART_TASKS);
  assert.equal(merged.activeTaskId, "task-L");
  assert.ok(merged.tasks.some((task) => task.id === "task-L"));
});

test("content comparison ignores key order from the server", () => {
  const document = documentWithTasks(2);
  const reordered = JSON.parse(
    JSON.stringify(document, (_key, value: unknown) =>
      value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).reverse())
        : value,
    ),
  ) as ChartTaskTabsDocument;
  assert.notEqual(JSON.stringify(reordered.tasks), JSON.stringify(document.tasks));
  assert.equal(sameChartTaskTabsContent(document, reordered), true);
});

function withSymbol(
  document: ChartTaskTabsDocument,
  taskId: string,
  symbol: string,
): ChartTaskTabsDocument {
  const task = document.tasks.find((candidate) => candidate.id === taskId)!;
  return updateChartTask(
    document,
    taskId,
    {
      ...task.workspace,
      chartPanes: task.workspace.chartPanes.map((pane) =>
        pane.slot === task.workspace.activeChartSlot ? { ...pane, symbol } : pane,
      ),
    },
    task.activeLayoutId,
  );
}

function symbolOf(document: ChartTaskTabsDocument, taskId: string): string | undefined {
  const task = document.tasks.find((candidate) => candidate.id === taskId);
  return task?.workspace.chartPanes.find(
    (pane) => pane.slot === task.workspace.activeChartSlot,
  )?.symbol;
}

function documentWithTasks(count: number): ChartTaskTabsDocument {
  let document = createInitialChartTaskTabs(selection, {
    taskId: "task-0",
    drawingContextId: "scope-0",
  });
  for (let index = 1; index < count; index += 1) {
    document = addChartTask(document, selection, {
      taskId: `task-${index}`,
      drawingContextId: `scope-${index}`,
    });
  }
  return activateChartTask(document, "task-0");
}
