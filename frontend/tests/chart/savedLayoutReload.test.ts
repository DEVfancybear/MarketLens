import "../shims/alias";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createStore } from "jotai";
import type { IndicatorConfig } from "../../src/types";
import type { BackendIndicatorPreset } from "../../src/services/api/resources/indicatorsApi";
import type { BackendLayout, LayoutWrite } from "../../src/services/api/resources/layoutsApi";
import { backendSessionAtom } from "../../src/store/authStore";
import {
  activeIndicatorsAtom,
  applyRemoteChartSettingsAtom,
  applyRemoteIndicatorsAtom,
  drawingLayoutIdAtom,
  flushIndicatorSync,
  removeIndicatorAtom,
} from "../../src/store/chartStore";
import {
  activeLayoutIdAtom,
  applyRemoteLayoutsAtom,
  createCurrentLayoutAtom,
  deleteActiveLayoutAtom,
  loadLayoutAtom,
} from "../../src/store/layoutStore";
import {
  addNewChartTaskAtom,
  captureActiveChartTaskAtom,
  chartTaskTabsAtom,
  hydrateChartTaskTabsAtom,
  openLayoutAtom,
} from "../../src/store/chartTaskTabsRuntimeStore";

class Refused extends Error {
  constructor(readonly status: number) {
    super("refused");
  }
}

/** The account's rows, as the API would keep them between page loads. */
class FakeServer {
  indicators = new Map<string, BackendIndicatorPreset>();
  layouts: BackendLayout[] = [];
  taskTabs: unknown = null;

  handle(method: string, path: string, body: unknown): unknown {
    if (path.endsWith("/indicators") && method === "POST") {
      const write = body as BackendIndicatorPreset;
      const row = { ...write, id: `row-${write.clientId}` };
      this.indicators.set(write.clientId!, row);
      return row;
    }
    if (path.includes("/indicators/") && method === "DELETE") {
      const id = decodeURIComponent(path.split("/").at(-1)!);
      if (!this.indicators.delete(id)) throw new Refused(404);
      return { ok: true };
    }
    if (path.endsWith("/layouts") && method === "POST") {
      const now = "2026-12-22T00:00:00Z";
      const row = {
        ...(structuredClone(body) as LayoutWrite),
        id: `layout-${this.layouts.length + 1}`,
        createdAt: now,
        updatedAt: now,
      };
      this.layouts.push(row);
      return row;
    }
    if (path.includes("/layouts/") && method === "DELETE") {
      const id = path.split("/").at(-1);
      this.layouts = this.layouts.filter((row) => row.id !== id);
      return { ok: true };
    }
    if (path.includes("/drawings")) return method === "GET" ? [] : { upserted: [], deleted: [] };
    return {};
  }
}

type Store = ReturnType<typeof createStore>;

function serve(server: FakeServer): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(new URL(String(input), "http://localhost"), init);
    const text = await request.text();
    let status = 200;
    let body: unknown;
    try {
      body = server.handle(
        request.method,
        new URL(request.url).pathname,
        text ? JSON.parse(text) : undefined,
      );
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      status = error.status;
      body = { error: { code: "refused", message: "refused" } };
    }
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
}

/** What a page load (F5, another computer, a new sign-in) applies. */
function openPage(server: FakeServer): Store {
  const store = createStore();
  store.set(backendSessionAtom, true);
  store.set(applyRemoteLayoutsAtom, structuredClone(server.layouts));
  store.set(applyRemoteChartSettingsAtom, { symbol: "EURUSDm" });
  store.set(applyRemoteIndicatorsAtom, structuredClone([...server.indicators.values()]));
  store.set(hydrateChartTaskTabsAtom, structuredClone(server.taskTabs));
  return store;
}

async function saveTabs(server: FakeServer, store: Store): Promise<void> {
  store.set(captureActiveChartTaskAtom);
  await flushIndicatorSync();
  server.taskTabs = structuredClone(store.get(chartTaskTabsAtom));
}

function addIndicator(server: FakeServer, id: string, layoutId: string): void {
  const config = {
    id,
    type: "EMA",
    visible: true,
    chartScope: { layoutId, chartId: "main" },
  } as unknown as IndicatorConfig;
  server.indicators.set(id, {
    id: `row-${id}`,
    clientId: id,
    indicatorType: "EMA",
    config,
    visible: true,
    position: 0,
    createdAt: "",
    updatedAt: "",
  });
}

const shown = (store: Store) => store.get(activeIndicatorsAtom).map((item) => item.id);

test("indicators of a layout saved with Save as are back on the next page load", async () => {
  const server = new FakeServer();
  serve(server);
  addIndicator(server, "ema", "workspace");
  const first = openPage(server);
  await saveTabs(server, first);
  assert.deepEqual(shown(first), ["ema"]);

  await first.set(createCurrentLayoutAtom, { name: "12345", isDefault: true });
  await saveTabs(server, first);

  const next = openPage(server);
  assert.deepEqual(shown(next), ["ema"]);
  assert.equal(next.get(activeLayoutIdAtom), "layout-1");
});

test("a layout opened from the menu is still there on the next page load", async () => {
  const server = new FakeServer();
  serve(server);
  addIndicator(server, "rsi", "workspace");
  const first = openPage(server);
  const layout = await first.set(createCurrentLayoutAtom, { name: "A", isDefault: true });
  // Layouts saved before 2026-12-22 own a scope no chart tab has.
  layout.state.drawingContextId = "layout-scope-a";
  for (const indicator of layout.state.indicators) {
    indicator.chartScope = { layoutId: "layout-scope-a", chartId: "main" };
  }
  first.set(removeIndicatorAtom, "rsi");
  await saveTabs(server, first);
  assert.deepEqual(shown(openPage(server)), []);

  first.set(openLayoutAtom, layout);
  await saveTabs(server, first);

  const next = openPage(server);
  assert.equal(next.get(drawingLayoutIdAtom), "layout-scope-a");
  assert.deepEqual(shown(next), ["rsi"]);
});

test("switching between two layouts of one tab saves the one on screen", async () => {
  const server = new FakeServer();
  serve(server);
  addIndicator(server, "ema", "workspace");
  const first = openPage(server);
  const a = await first.set(createCurrentLayoutAtom, { name: "A", isDefault: true });
  first.set(removeIndicatorAtom, "ema");
  const b = await first.set(createCurrentLayoutAtom, { name: "B" });

  first.set(openLayoutAtom, a);
  await saveTabs(server, first);
  assert.deepEqual(shown(openPage(server)), ["ema"]);
  first.set(openLayoutAtom, b);
  await saveTabs(server, first);
  assert.deepEqual(shown(openPage(server)), []);
});

test("a delete the server refuses with 404 does not hold back later saves", async () => {
  const server = new FakeServer();
  serve(server);
  addIndicator(server, "ema", "workspace");
  addIndicator(server, "rsi", "workspace");
  const page = openPage(server);
  server.indicators.delete("ema"); // removed on another device
  server.indicators.delete("rsi"); // must be written back by the next save
  page.set(removeIndicatorAtom, "ema");
  await flushIndicatorSync();
  assert.deepEqual([...server.indicators.keys()], ["rsi"]);
});

test("a layout already open in another chart tab is shown in that tab", async () => {
  const server = new FakeServer();
  serve(server);
  const store = openPage(server);
  const layout = await store.set(createCurrentLayoutAtom, { name: "A" });
  store.set(captureActiveChartTaskAtom);
  const owner = store.get(chartTaskTabsAtom).activeTaskId;
  store.set(addNewChartTaskAtom);
  assert.notEqual(store.get(chartTaskTabsAtom).activeTaskId, owner);

  store.set(openLayoutAtom, layout);
  store.set(captureActiveChartTaskAtom);

  const document = store.get(chartTaskTabsAtom);
  assert.equal(document.activeTaskId, owner);
  // The server refuses two tabs with one scope.
  assert.equal(new Set(document.tasks.map((task) => task.drawingContextId)).size, 2);
});

test("two chart tabs never share a scope, even when a layout is loaded twice", async () => {
  const server = new FakeServer();
  serve(server);
  const store = openPage(server);
  const layout = await store.set(createCurrentLayoutAtom, { name: "A" });
  store.set(captureActiveChartTaskAtom);
  store.set(addNewChartTaskAtom);
  store.set(loadLayoutAtom, layout);
  store.set(captureActiveChartTaskAtom);
  const { tasks } = store.get(chartTaskTabsAtom);
  assert.equal(new Set(tasks.map((task) => task.drawingContextId)).size, 2);
  await store.set(deleteActiveLayoutAtom);
});
