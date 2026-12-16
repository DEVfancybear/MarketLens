import assert from "node:assert/strict";
import test from "node:test";
import {
  ChartTaskTabsSyncQueue,
  MAX_CHART_TASK_TABS_REBASES,
  type ChartTaskTabsSyncEvents,
  type ChartTaskTabsSyncRecovery,
  type ChartTaskTabsSyncTransport,
} from "../../src/services/api/chartTaskTabsSyncQueue";
import {
  activateChartTask,
  addChartTask,
  createInitialChartTaskTabs,
  updateChartTask,
  type ChartTaskTabsDocument,
} from "../../src/store/chartTaskTabsStore";

test("serializes debounce and advances acknowledged revision", async () => {
  const calls: Array<{ expectedRevision: number; document: ChartTaskTabsDocument }> = [];
  const acknowledgements: ChartTaskTabsDocument[] = [];
  const harness = syncHarness({
    put: async (expectedRevision, document) => {
      calls.push({ expectedRevision, document });
      return { ...document, revision: expectedRevision + 1 };
    },
    acknowledged: (document) => acknowledgements.push(document),
  });
  const first = taskDocument(4, 1);
  const latest = activateChartTask(addChartTask(first, selection, ids(2)), "task-2");

  harness.queue.prime("user-1", first);
  harness.queue.enqueue("user-1", first);
  harness.queue.enqueue("user-1", latest);
  await harness.queue.flush();

  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.expectedRevision, 4);
  assert.equal(calls[0]?.document.activeTaskId, "task-2");
  assert.equal(acknowledgements.at(-1)?.revision, 5);
  assert.deepEqual(harness.cleared, ["user-1"]);
});

test("older acknowledgement cannot overwrite a newer queued document", async () => {
  const firstResponse = deferred<ChartTaskTabsDocument>();
  const calls: Array<{ expectedRevision: number; document: ChartTaskTabsDocument }> = [];
  const acknowledged: ChartTaskTabsDocument[] = [];
  const harness = syncHarness({
    put: async (expectedRevision, document) => {
      calls.push({ expectedRevision, document });
      if (calls.length === 1) return firstResponse.promise;
      return { ...document, revision: expectedRevision + 1 };
    },
    acknowledged: (document) => acknowledged.push(document),
  });
  const first = taskDocument(7, 1);
  const second = addChartTask(first, selection, ids(2));

  harness.queue.prime("user-1", first);
  harness.queue.enqueue("user-1", first);
  const flushing = harness.queue.flush();
  await Promise.resolve();
  harness.queue.enqueue("user-1", second);
  firstResponse.resolve({ ...first, revision: 8 });
  await flushing;

  assert.equal(calls.length, 2);
  assert.equal(calls[1]?.expectedRevision, 8);
  assert.equal(calls[1]?.document.tasks.length, 2);
  assert.equal(acknowledged.at(-1)?.tasks.length, 2);
  assert.equal(acknowledged.at(-1)?.revision, 9);
});

test("a conflict rebases local edits onto the server copy and saves again", async () => {
  const base = taskDocument(3, 1);
  const local = addChartTask(base, selection, ids(2));
  const server = { ...addChartTask(base, selection, ids(3)), activeTaskId: "task-1", revision: 4 };
  const calls: Array<{ expectedRevision: number; document: ChartTaskTabsDocument }> = [];
  const rebased: ChartTaskTabsDocument[] = [];
  const acknowledged: ChartTaskTabsDocument[] = [];
  const harness = syncHarness({
    put: async (expectedRevision, document) => {
      calls.push({ expectedRevision, document });
      if (calls.length === 1) throw new ConflictError();
      return { ...document, revision: expectedRevision + 1 };
    },
    get: async () => server,
    rebased: (document) => rebased.push(document),
    acknowledged: (document) => acknowledged.push(document),
  });

  harness.queue.prime("user-9", base);
  harness.queue.enqueue("user-9", local);
  await harness.queue.flush();

  assert.equal(calls.length, 2);
  assert.equal(calls[1]?.expectedRevision, 4);
  assert.deepEqual(calls[1]?.document.tasks.map((task) => task.id), ["task-1", "task-2", "task-3"]);
  assert.equal(calls[1]?.document.activeTaskId, "task-2");
  assert.strictEqual(rebased[0], calls[1]?.document);
  assert.equal(acknowledged.at(-1)?.revision, 5);
  assert.equal(harness.conflicts.length, 0);
  assert.equal(harness.cleared.at(-1), "user-9");
});

test("repeated conflicts stop rebasing, keep recovery and adopt the server", async () => {
  const base = taskDocument(3, 1);
  const local = addChartTask(base, selection, ids(2));
  let serverRevision = 4;
  let puts = 0;
  const harness = syncHarness({
    put: async () => {
      puts += 1;
      throw new ConflictError();
    },
    get: async () => ({ ...base, revision: serverRevision++ }),
  });

  harness.queue.prime("user-9", base);
  harness.queue.enqueue("user-9", local);
  await harness.queue.flush();

  assert.equal(puts, MAX_CHART_TASK_TABS_REBASES + 1);
  assert.equal(harness.conflicts.length, 1);
  assert.equal(harness.conflicts[0]?.server.revision, 4 + MAX_CHART_TASK_TABS_REBASES);
  assert.equal(harness.recovered.length, 1);
  assert.equal(harness.recovered[0]?.document.activeTaskId, "task-2");
});

test("nothing is saved before the server document primes the queue", async () => {
  const calls: ChartTaskTabsDocument[] = [];
  const harness = syncHarness({
    put: async (revision, document) => {
      calls.push(document);
      return { ...document, revision: revision + 1 };
    },
  });
  // Offline/late-session placeholder: built locally at revision 0.
  harness.queue.enqueue("user-1", taskDocument(0, 1));
  await harness.queue.flush();
  assert.equal(calls.length, 0);
  assert.equal(harness.pending.length, 0);

  const server = taskDocument(6, 2);
  harness.queue.prime("user-1", server);
  harness.queue.enqueue("user-1", activateChartTask(server, "task-1"));
  await harness.queue.flush();
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.activeTaskId, "task-1");
});

test("transient failure retains only latest pending document", async () => {
  let fail = true;
  const sent: ChartTaskTabsDocument[] = [];
  const harness = syncHarness({
    put: async (revision, document) => {
      sent.push(document);
      if (fail) throw new Error("offline");
      return { ...document, revision: revision + 1 };
    },
  });
  const first = taskDocument(2, 1);
  const latest = addChartTask(first, selection, ids(2));

  harness.queue.prime("user-1", first);
  harness.queue.enqueue("user-1", first);
  await harness.queue.flush();
  assert.equal(harness.failures.length, 1);
  assert.strictEqual(harness.pending.at(-1)?.document, first);

  fail = false;
  harness.queue.enqueue("user-1", latest);
  await harness.queue.flush();
  assert.strictEqual(sent.at(-1), latest);
  assert.equal(harness.cleared.at(-1), "user-1");
});

test("reset isolates pending state by authenticated uid", async () => {
  const calls: ChartTaskTabsDocument[] = [];
  const harness = syncHarness({
    put: async (revision, document) => {
      calls.push(document);
      return { ...document, revision: revision + 1 };
    },
  });
  harness.queue.prime("user-a", taskDocument(0, 1));
  harness.queue.enqueue("user-a", taskDocument(0, 1));
  harness.queue.reset("user-a");
  await harness.queue.flush();
  assert.equal(calls.length, 0);
  assert.equal(harness.cleared.at(-1), "user-a");
});

test("a new uid drains after an older in-flight request is reset", async () => {
  const oldResponse = deferred<ChartTaskTabsDocument>();
  const calls: Array<{ uid: string; document: ChartTaskTabsDocument }> = [];
  let activeUid = "user-a";
  const pending: Array<{ uid: string; document: ChartTaskTabsDocument }> = [];
  const queue = new ChartTaskTabsSyncQueue(
    {
      put: async (revision, document) => {
        calls.push({ uid: activeUid, document });
        if (calls.length === 1) return oldResponse.promise;
        return { ...document, revision: revision + 1 };
      },
      get: async () => taskDocument(1, 1),
      isConflict: () => false,
    },
    {
      savePending: (uid, document) => pending.push({ uid, document }),
      clearPending: () => undefined,
      saveConflict: () => undefined,
    },
    {
      acknowledged: () => undefined,
      rebased: () => undefined,
      refreshed: () => undefined,
      conflicted: () => undefined,
      failed: () => undefined,
    },
    0,
  );

  queue.prime("user-a", taskDocument(0, 1));
  queue.enqueue("user-a", taskDocument(0, 1));
  const oldFlush = queue.flush();
  await Promise.resolve();
  queue.reset("user-a");
  activeUid = "user-b";
  const next = taskDocument(4, 2);
  queue.prime("user-b", next);
  queue.enqueue("user-b", next);
  oldResponse.resolve(taskDocument(1, 1));
  await oldFlush;
  await new Promise<void>((resolve) => setImmediate(resolve));

  assert.equal(calls.length, 2);
  assert.equal(calls[1]?.uid, "user-b");
  assert.strictEqual(calls[1]?.document, next);
  assert.equal(pending.at(-1)?.uid, "user-b");
});

test("transient failure does not spin an automatic retry loop", async () => {
  let calls = 0;
  const failed = deferred<void>();
  const queue = new ChartTaskTabsSyncQueue(
    {
      put: async () => {
        calls += 1;
        throw new Error("offline");
      },
      get: async () => taskDocument(1, 1),
      isConflict: () => false,
    },
    {
      savePending: () => undefined,
      clearPending: () => undefined,
      saveConflict: () => undefined,
    },
    {
      acknowledged: () => undefined,
      rebased: () => undefined,
      refreshed: () => undefined,
      conflicted: () => undefined,
      failed: () => failed.resolve(),
    },
    0,
  );

  queue.prime("user-a", taskDocument(0, 1));
  queue.enqueue("user-a", taskDocument(0, 1));
  await failed.promise;
  await new Promise<void>((resolve) => setTimeout(resolve, 20));
  queue.reset("user-a");
  assert.equal(calls, 1);
});

test("two browser tabs on one account both keep their edits", async () => {
  // Server with the Go handler's rule: PUT succeeds only at the current revision.
  let stored = taskDocument(10, 2);
  const server: Pick<ChartTaskTabsSyncTransport, "put" | "get"> = {
    put: async (expectedRevision, document) => {
      if (expectedRevision !== stored.revision) throw new ConflictError();
      stored = structuredClone({ ...document, revision: stored.revision + 1 });
      return structuredClone(stored);
    },
    get: async () => structuredClone(stored),
  };
  const tab = (activeTaskId: string) => {
    let view = activateChartTask(structuredClone(stored), activeTaskId);
    const rebases: ChartTaskTabsDocument[] = [];
    const queue = new ChartTaskTabsSyncQueue(
      { ...server, isConflict: (error) => error instanceof ConflictError },
      { savePending: () => undefined, clearPending: () => undefined, saveConflict: () => undefined },
      {
        acknowledged: (saved) => { view = saved; },
        rebased: (merged) => { view = merged; rebases.push(merged); },
        refreshed: () => assert.fail("this test never refreshes"),
        conflicted: () => assert.fail("no tab should fall back to the server copy"),
        failed: (error) => assert.fail(String(error)),
      },
      60_000,
    );
    queue.prime("user-1", structuredClone(stored));
    return {
      queue,
      rebases,
      view: () => view,
      edit: (next: ChartTaskTabsDocument) => { view = next; queue.enqueue("user-1", next); },
    };
  };

  const first = tab("task-1");
  const second = tab("task-2");
  first.edit(withSymbol(first.view(), "task-1", "XAUUSD"));
  await first.queue.flush();
  second.edit(withSymbol(second.view(), "task-2", "BTCUSD"));
  await second.queue.flush();
  first.edit(addChartTask(first.view(), selection, ids(3)));
  await first.queue.flush();

  assert.equal(second.rebases.length, 1);
  assert.equal(first.rebases.length, 1);
  assert.equal(stored.revision, 13);
  assert.deepEqual(stored.tasks.map((task) => task.id), ["task-1", "task-3", "task-2"]);
  assert.equal(symbolOf(stored, "task-1"), "XAUUSD");
  assert.equal(symbolOf(stored, "task-2"), "BTCUSD");
  // Each tab still shows its own task.
  assert.equal(second.view().activeTaskId, "task-2");
  assert.equal(first.view().activeTaskId, "task-3");
});

test("a refresh learns another tab's save so the next save is not a conflict", async () => {
  // Server with the Go handler's rule: PUT succeeds only at the current revision.
  let stored = taskDocument(20, 2);
  const puts: number[] = [];
  const refreshed: Array<{ server: ChartTaskTabsDocument; base: ChartTaskTabsDocument }> = [];
  const harness = syncHarness({
    put: async (expectedRevision, document) => {
      puts.push(expectedRevision);
      if (expectedRevision !== stored.revision) throw new ConflictError();
      stored = structuredClone({ ...document, revision: stored.revision + 1 });
      return structuredClone(stored);
    },
    get: async () => structuredClone(stored),
    refreshed: (server, base) => refreshed.push({ server, base }),
    rebased: () => assert.fail("a refreshed save must not need a rebase"),
  });
  harness.queue.prime("user-1", structuredClone(stored));

  // Another browser tab or device saves.
  stored = { ...withSymbol(stored, "task-2", "BTCUSD"), revision: 21 };
  await harness.queue.refresh();
  assert.equal(refreshed.length, 1);
  assert.equal(refreshed[0]?.base.revision, 20);
  assert.equal(refreshed[0]?.server.revision, 21);

  harness.queue.enqueue("user-1", withSymbol(refreshed[0]!.server, "task-1", "XAUUSD"));
  await harness.queue.flush();
  assert.deepEqual(puts, [21]);
  assert.equal(stored.revision, 22);
  assert.equal(symbolOf(stored, "task-1"), "XAUUSD");
  assert.equal(symbolOf(stored, "task-2"), "BTCUSD");

  // Nothing new on the server: no event.
  await harness.queue.refresh();
  assert.equal(refreshed.length, 1);
});

test("a refresh rebases an edit queued while it read the server", async () => {
  const base = taskDocument(5, 2);
  const server = { ...withSymbol(base, "task-1", "BTCUSD"), revision: 6 };
  const read = deferred<ChartTaskTabsDocument>();
  const puts: Array<{ expectedRevision: number; document: ChartTaskTabsDocument }> = [];
  const rebased: ChartTaskTabsDocument[] = [];
  const harness = syncHarness({
    get: () => read.promise,
    put: async (expectedRevision, document) => {
      puts.push({ expectedRevision, document });
      return { ...document, revision: expectedRevision + 1 };
    },
    rebased: (merged) => rebased.push(merged),
    refreshed: () => assert.fail("a queued edit is rebased, not refreshed"),
  });
  harness.queue.prime("user-1", base);

  const refreshing = harness.queue.refresh();
  harness.queue.enqueue("user-1", withSymbol(base, "task-2", "XAUUSD"));
  read.resolve(server);
  await refreshing;
  await harness.queue.flush();

  assert.equal(rebased.length, 1);
  assert.equal(puts.length, 1);
  assert.equal(puts[0]?.expectedRevision, 6);
  assert.equal(symbolOf(puts[0]!.document, "task-2"), "XAUUSD");
  assert.equal(symbolOf(puts[0]!.document, "task-1"), "BTCUSD");
});

test("a refresh leaves a save in flight and a failed read alone", async () => {
  const base = taskDocument(8, 1);
  const save = deferred<ChartTaskTabsDocument>();
  let reads = 0;
  const harness = syncHarness({
    put: () => save.promise,
    get: async () => {
      reads += 1;
      throw new Error("offline");
    },
    refreshed: () => assert.fail("nothing to merge"),
    failed: () => assert.fail("a failed refresh is not a failed save"),
  });
  harness.queue.prime("user-1", base);
  harness.queue.enqueue("user-1", addChartTask(base, selection, ids(2)));
  const flushing = harness.queue.flush();
  await harness.queue.refresh();
  assert.equal(reads, 0);
  save.resolve({ ...addChartTask(base, selection, ids(2)), revision: 9 });
  await flushing;

  await harness.queue.refresh();
  assert.equal(reads, 1);
  assert.equal(harness.failures.length, 0);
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

const selection = { symbol: "EURUSD", timeframe: "15m" as const };

function ids(index: number) {
  return { taskId: `task-${index}`, drawingContextId: `scope-${index}` };
}

function taskDocument(revision: number, count: number): ChartTaskTabsDocument {
  let document = createInitialChartTaskTabs(selection, ids(1));
  for (let index = 2; index <= count; index += 1) {
    document = addChartTask(document, selection, ids(index));
  }
  return { ...document, revision };
}

class ConflictError extends Error {}

function syncHarness(overrides: Partial<ChartTaskTabsSyncTransport & ChartTaskTabsSyncEvents> = {}) {
  const pending: Array<{ uid: string; document: ChartTaskTabsDocument }> = [];
  const recovered: Array<{ uid: string; document: ChartTaskTabsDocument }> = [];
  const cleared: string[] = [];
  const conflicts: Array<{ server: ChartTaskTabsDocument; local: ChartTaskTabsDocument }> = [];
  const failures: unknown[] = [];
  const recovery: ChartTaskTabsSyncRecovery = {
    savePending: (uid, document) => pending.push({ uid, document }),
    clearPending: (uid) => cleared.push(uid),
    saveConflict: (uid, document) => recovered.push({ uid, document }),
  };
  const transport: ChartTaskTabsSyncTransport = {
    put: overrides.put ?? (async (revision, document) => ({ ...document, revision: revision + 1 })),
    get: overrides.get ?? (async () => taskDocument(1, 1)),
    isConflict: overrides.isConflict ?? ((error) => error instanceof ConflictError),
  };
  const events: ChartTaskTabsSyncEvents = {
    acknowledged: overrides.acknowledged ?? (() => undefined),
    rebased: overrides.rebased ?? (() => undefined),
    refreshed: overrides.refreshed ?? (() => undefined),
    conflicted: overrides.conflicted ?? ((server, local) => conflicts.push({ server, local })),
    failed: overrides.failed ?? ((error) => failures.push(error)),
  };
  return {
    queue: new ChartTaskTabsSyncQueue(transport, recovery, events, 60_000),
    pending,
    recovered,
    cleared,
    conflicts,
    failures,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((accept) => { resolve = accept; });
  return { promise, resolve };
}
