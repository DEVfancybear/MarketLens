import "../shims/alias";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createStore } from "jotai";
import type { Drawing, IndicatorConfig } from "../../src/types";
import type { BackendIndicatorPreset } from "../../src/services/api/resources/indicatorsApi";
import type {
  BackendDrawing,
  BackendDrawingBatchRequest,
} from "../../src/services/api/resources/drawingsApi";
import type { BackendLayout, LayoutWrite } from "../../src/services/api/resources/layoutsApi";
import { backendSessionAtom } from "../../src/store/authStore";
import {
  activeIndicatorsAtom,
  addDrawingAtom,
  applyRemoteChartSettingsAtom,
  applyRemoteIndicatorsAtom,
  drawingLayoutIdAtom,
  drawingsAtom,
  flushChartSettings,
  flushDrawingSync,
  flushIndicatorSync,
  indicatorsAtom,
  removeIndicatorAtom,
  setSymbolAtom,
} from "../../src/store/chartStore";
import {
  activeLayoutIdAtom,
  applyRemoteLayoutsAtom,
  createCurrentLayoutAtom,
  layoutsAtom,
  loadLayoutAtom,
  makeActiveLayoutDefaultAtom,
  overwriteActiveLayoutAtom,
  rememberLayoutWatchlistAtom,
} from "../../src/store/layoutStore";
import { setChartLayoutPresetAtom } from "../../src/store/replayLayoutStore";
import {
  activateChartTaskAtom,
  addNewChartTaskAtom,
  captureActiveChartTaskAtom,
  chartTaskTabsAtom,
  deleteLayoutAtom,
  hydrateChartTaskTabsAtom,
  openLayoutAtom,
} from "../../src/store/chartTaskTabsRuntimeStore";
import {
  activeWatchlistIdAtom,
  applyRemoteWatchlistsAtom,
  markWatchlistsServerOwnedAtom,
  refreshRemoteWatchlistsAtom,
  renameWatchlistAtom,
  setActiveWatchlistAtom,
  watchlistListsAtom,
} from "../../src/store/watchlistStore";

class Refused extends Error {
  constructor(readonly status: number) {
    super("refused");
  }
}

/** The account's rows, as the API would keep them between page loads. */
class FakeServer {
  indicators = new Map<string, BackendIndicatorPreset>();
  layouts: BackendLayout[] = [];
  /** False: an API deployed before `baseUpdatedAt`; it ignores the field. */
  checksLayoutVersion = true;
  /** Runs once, just before the next layout write is handled. */
  beforeLayoutWrite: (() => void) | null = null;
  private clock = 0;

  /** A new `updatedAt` for every write, like the database. */
  tick(): string {
    this.clock += 1;
    return new Date(Date.UTC(2026, 11, 22) + this.clock * 1000).toISOString();
  }
  taskTabs: unknown = null;
  chartSettings: Record<string, unknown> = {};
  activeWatchlist = "list-a";

  lists = ["list-a", "list-b"].map((id) => ({
    id,
    name: id,
    symbols: [] as string[],
    sections: [] as { title: string; index: number }[],
  }));
  refusesNewLists = false;

  watchlists() {
    return this.lists.map((list, position) => ({
      ...structuredClone(list),
      position,
      active: list.id === this.activeWatchlist,
    }));
  }

  private handleWatchlists(method: string, path: string, body: unknown): unknown {
    const id = path.split("/watchlists/")[1]?.split("/")[0];
    if (id === "active") {
      this.activeWatchlist = (body as { id: string }).id;
      return {};
    }
    if (!id && method === "GET") return this.watchlists();
    if (!id) {
      if (this.refusesNewLists) throw new Refused(400);
      const list = { id: `list-${this.lists.length + 1}`, symbols: [], sections: [], ...(body as { name: string }) };
      this.lists.push(list);
      return structuredClone(list);
    }
    const list = this.lists.find((item) => item.id === id);
    if (!list) throw new Refused(404);
    return structuredClone(Object.assign(list, body));
  }

  drawings = new Map<string, BackendDrawing>();
  /** False: an API deployed before `GET /drawings?layoutId=`. */
  listsByLayout = true;

  private handleDrawings(method: string, query: URLSearchParams, body: unknown): unknown {
    const rows = [...this.drawings.values()];
    if (method === "GET") {
      const layoutId = query.get("layoutId");
      if (layoutId && this.listsByLayout) {
        return rows.filter((row) => row.payload.sync?.layoutId === layoutId);
      }
      const symbol = query.get("symbol");
      if (!symbol) throw new Refused(400);
      return rows.filter((row) => row.symbol === symbol.toUpperCase());
    }
    const { upserts, deletes } = body as BackendDrawingBatchRequest;
    for (const item of deletes) this.drawings.delete(item.clientId!);
    return {
      deleted: deletes.length,
      upserted: upserts.map((item) => {
        const id = item.clientId!;
        const row = {
          ...item,
          id: `row-${id}`,
          symbol: item.symbol.toUpperCase(),
          revision: (this.drawings.get(id)?.revision ?? 0) + 1,
        } as BackendDrawing;
        this.drawings.set(id, row);
        return row;
      }),
    };
  }

  handle(method: string, path: string, query: URLSearchParams, body: unknown): unknown {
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
      const now = this.tick();
      const row = {
        ...(structuredClone(body) as LayoutWrite),
        id: `layout-${this.layouts.length + 1}`,
        createdAt: now,
        updatedAt: now,
      };
      this.layouts.push(row);
      return structuredClone(row);
    }
    if (path.endsWith("/layouts") && method === "GET") return structuredClone(this.layouts);
    if (path.includes("/layouts/") && method === "PUT") {
      const race = this.beforeLayoutWrite;
      this.beforeLayoutWrite = null;
      race?.();
      const id = path.split("/").at(-1);
      const row = this.layouts.find((item) => item.id === id);
      if (!row) throw new Refused(404);
      const { baseUpdatedAt, ...write } = structuredClone(body) as LayoutWrite & { baseUpdatedAt?: string };
      if (this.checksLayoutVersion && baseUpdatedAt && baseUpdatedAt !== row.updatedAt) throw new Refused(409);
      if (write.isDefault) for (const item of this.layouts) item.isDefault = false;
      return structuredClone(Object.assign(row, write, { updatedAt: this.tick() }));
    }
    if (path.includes("/layouts/") && method === "DELETE") {
      const id = path.split("/").at(-1);
      this.layouts = this.layouts.filter((row) => row.id !== id);
      return { ok: true };
    }
    if (path.endsWith("/settings") && method === "PATCH") {
      Object.assign(this.chartSettings, (body as { chart?: object }).chart);
      return {};
    }
    if (path.includes("/watchlists")) return this.handleWatchlists(method, path, body);
    if (path.includes("/drawings")) return this.handleDrawings(method, query, body);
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
        new URL(request.url).searchParams,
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
  store.set(applyRemoteWatchlistsAtom, server.watchlists());
  store.set(applyRemoteChartSettingsAtom, { ...server.chartSettings, symbol: "EURUSDm" });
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
  const saved = server.layouts[0]!;
  saved.state.drawingContextId = "layout-scope-a";
  for (const indicator of saved.state.indicators) {
    indicator.chartScope = { layoutId: "layout-scope-a", chartId: "main" };
  }
  first.set(removeIndicatorAtom, "rsi");
  await saveTabs(server, first);
  assert.deepEqual(shown(openPage(server)), []);

  await first.set(openLayoutAtom, layout);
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

  await first.set(openLayoutAtom, a);
  await saveTabs(server, first);
  assert.deepEqual(shown(openPage(server)), ["ema"]);
  await first.set(openLayoutAtom, b);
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

  await store.set(openLayoutAtom, layout);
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
  await store.set(deleteLayoutAtom, layout.id);
  assert.deepEqual(store.get(layoutsAtom), []);
});

async function draw(store: Store, text: string, patch: Partial<Drawing> = {}): Promise<void> {
  store.set(addDrawingAtom, {
    id: `dw-${text}`,
    tool: "trendline",
    color: "#2962ff",
    lineWidth: 1,
    points: [{ time: 1, price: 1 }, { time: 2, price: 2 }],
    text,
    ...patch,
  });
  await flushDrawingSync();
}

/** The scope's drawings on the server, for every symbol. */
const stored = (server: FakeServer, layoutId: string) =>
  [...server.drawings.values()]
    .filter((row) => row.payload.sync?.layoutId === layoutId)
    .map((row) => `${row.symbol}:${row.payload.text}`)
    .sort();
const drawn = (store: Store) => store.get(drawingsAtom).map((item) => item.text).sort();
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const row = (store: Store, id: string) => store.get(layoutsAtom).find((item) => item.id === id)!;

for (const listsByLayout of [true, false]) {
  test(`Save as makes an independent copy of every symbol (list by layout: ${listsByLayout})`, async () => {
    const server = new FakeServer();
    server.listsByLayout = listsByLayout;
    serve(server);
    addIndicator(server, "ema", "workspace");
    const store = openPage(server);
    await draw(store, "eur");
    const a = await store.set(createCurrentLayoutAtom, { name: "A", isDefault: true });
    store.set(setSymbolAtom, "XAUUSDm");
    await settle();
    await draw(store, "gold");
    if (!listsByLayout) {
      // Older API: the symbols come from this browser's cache and the panes.
      store.set(setSymbolAtom, "EURUSDm");
      await settle();
    }

    const b = await store.set(createCurrentLayoutAtom, { name: "B" });
    await settle();
    const scopeB = store.get(drawingLayoutIdAtom);
    assert.notEqual(scopeB, "workspace");
    assert.equal(b.state.drawingContextId, scopeB);
    if (listsByLayout) {
      assert.deepEqual(stored(server, scopeB), ["EURUSDM:eur", "XAUUSDM:gold"]);
    } else {
      assert.ok(stored(server, scopeB).includes("EURUSDM:eur"));
    }

    // Edits in B stay in B.
    await draw(store, "only-b");
    store.set(removeIndicatorAtom, shown(store)[0]!);
    assert.ok(!stored(server, "workspace").some((item) => item.endsWith("only-b")));

    await store.set(openLayoutAtom, a);
    await settle();
    assert.equal(store.get(drawingLayoutIdAtom), "workspace");
    assert.ok(!drawn(store).includes("only-b"));
    assert.deepEqual(shown(store), ["ema"]);

    await store.set(openLayoutAtom, row(store, b.id));
    await settle();
    assert.ok(drawn(store).includes("only-b"));
    assert.deepEqual(shown(store), []);
    await saveTabs(server, store);
    assert.equal(openPage(server).get(drawingLayoutIdAtom), scopeB);
  });
}

test("a copied layout keeps drawings on its own copy of the indicator pane", async () => {
  const server = new FakeServer();
  serve(server);
  addIndicator(server, "rsi", "workspace");
  addIndicator(server, "macd", "workspace");
  server.indicators.get("macd")!.config.pane = "rsi#2";
  const store = openPage(server);
  await store.set(createCurrentLayoutAtom, { name: "A" });
  await draw(store, "on-rsi", { ownerIndicatorId: "rsi" });
  await store.set(createCurrentLayoutAtom, { name: "B" });

  const [rsi, macd] = store.get(activeIndicatorsAtom);
  assert.notEqual(rsi!.id, "rsi");
  assert.equal(macd!.pane, `${rsi!.id}#2`);
  assert.equal(store.get(drawingsAtom)[0]?.ownerIndicatorId, rsi!.id);
});

test("layouts saved on one scope before the fix are separated when opened", async () => {
  const server = new FakeServer();
  serve(server);
  const store = openPage(server);
  await draw(store, "shared");
  const a = await store.set(createCurrentLayoutAtom, { name: "A", isDefault: true });
  const legacy = structuredClone(a);
  server.layouts.push({ ...legacy, id: "layout-old", name: "Old", isDefault: false });
  store.set(applyRemoteLayoutsAtom, structuredClone(server.layouts));
  store.set(activeLayoutIdAtom, a.id);

  await store.set(openLayoutAtom, row(store, "layout-old"));
  await settle();
  const scope = store.get(drawingLayoutIdAtom);
  assert.notEqual(scope, "workspace");
  assert.equal(server.layouts.find((item) => item.id === "layout-old")!.state.drawingContextId, scope);
  assert.deepEqual(drawn(store), ["shared"]);

  await draw(store, "old-only");
  await store.set(openLayoutAtom, row(store, a.id));
  await settle();
  assert.equal(store.get(drawingLayoutIdAtom), "workspace");
  assert.deepEqual(drawn(store), ["shared"]);
});

test("switching layouts saves the one left behind", async () => {
  const server = new FakeServer();
  serve(server);
  const store = openPage(server);
  const a = await store.set(createCurrentLayoutAtom, { name: "A" });
  const b = await store.set(createCurrentLayoutAtom, { name: "B" });
  store.set(applyRemoteIndicatorsAtom, [{
    id: "row-new", clientId: "new", indicatorType: "EMA", visible: true, position: 0, createdAt: "", updatedAt: "",
    config: { id: "new", type: "EMA", visible: true, chartScope: { layoutId: b.state.drawingContextId!, chartId: "main" } },
  }]);
  assert.deepEqual(shown(store), ["new"]);

  await store.set(openLayoutAtom, a);
  await settle();
  assert.deepEqual(server.layouts.find((item) => item.id === b.id)!.state.indicators.map((item) => item.id), ["new"]);
  await store.set(openLayoutAtom, row(store, b.id));
  assert.deepEqual(shown(store), ["new"]);
});

test("deleting a layout that is not open leaves the chart alone", async () => {
  const server = new FakeServer();
  serve(server);
  const store = openPage(server);
  const a = await store.set(createCurrentLayoutAtom, { name: "A" });
  const b = await store.set(createCurrentLayoutAtom, { name: "B" });
  const scope = store.get(drawingLayoutIdAtom);
  await store.set(deleteLayoutAtom, a.id);
  assert.deepEqual(server.layouts.map((item) => item.id), [b.id]);
  assert.equal(store.get(activeLayoutIdAtom), b.id);
  assert.equal(store.get(drawingLayoutIdAtom), scope);
});

test("a drawing deleted after the layout was saved does not come back", async () => {
  const server = new FakeServer();
  serve(server);
  const store = openPage(server);
  await settle();
  await draw(store, "gone");
  const a = await store.set(createCurrentLayoutAtom, { name: "A" });
  delete a.state.drawings[0]!.serverRevision; // saved before the server confirmed it
  server.drawings.clear();
  store.set(drawingsAtom, []);
  store.set(setSymbolAtom, "XAUUSDm");
  await settle();
  store.set(loadLayoutAtom, a);
  await settle();
  await flushDrawingSync();
  assert.deepEqual(drawn(store), []);
  assert.equal(server.drawings.size, 0);
});

/** What `useChartLayoutPersistence` does when the list on screen changes. */
async function pickWatchlist(store: Store, id: string): Promise<void> {
  store.set(setActiveWatchlistAtom, id);
  await store.set(rememberLayoutWatchlistAtom);
  await flushChartSettings();
  await settle();
}
const list = (store: Store) => store.get(activeWatchlistIdAtom);

test("each layout opens with the watchlist last used in it, also after a page load", async () => {
  const server = new FakeServer();
  serve(server);
  const store = openPage(server);
  const a = await store.set(createCurrentLayoutAtom, { name: "A" });
  await pickWatchlist(store, "list-a");
  const b = await store.set(createCurrentLayoutAtom, { name: "B" });
  await pickWatchlist(store, "list-b");

  await store.set(openLayoutAtom, a);
  assert.equal(list(store), "list-a");
  await store.set(openLayoutAtom, row(store, b.id));
  assert.equal(list(store), "list-b");
  await saveTabs(server, store);

  // Another page left the account on the other list.
  server.activeWatchlist = "list-a";
  const next = openPage(server);
  assert.equal(next.get(activeLayoutIdAtom), b.id);
  assert.equal(list(next), "list-b");
});

test("a chart tab shows its layout's watchlist; a chart without a layout keeps the current one", async () => {
  const server = new FakeServer();
  serve(server);
  const store = openPage(server);
  await store.set(createCurrentLayoutAtom, { name: "A" });
  await pickWatchlist(store, "list-a");
  const first = store.get(chartTaskTabsAtom).activeTaskId;
  store.set(addNewChartTaskAtom);
  assert.equal(list(store), "list-a");
  await pickWatchlist(store, "list-b");
  store.set(activateChartTaskAtom, first);
  assert.equal(list(store), "list-a");
});

test("a layout whose watchlist was deleted keeps the list on screen", async () => {
  const server = new FakeServer();
  serve(server);
  const store = openPage(server);
  const a = await store.set(createCurrentLayoutAtom, { name: "A" });
  await pickWatchlist(store, "list-b");
  await store.set(createCurrentLayoutAtom, { name: "B" });
  await pickWatchlist(store, "list-a");
  store.set(applyRemoteWatchlistsAtom, server.watchlists().slice(0, 1));
  await store.set(openLayoutAtom, a);
  assert.equal(list(store), "list-a");
});

test("another page's watchlist choice does not replace the open layout's", async () => {
  const server = new FakeServer();
  serve(server);
  const store = openPage(server);
  store.set(markWatchlistsServerOwnedAtom, "user");
  await pickWatchlist(store, "list-b");
  server.activeWatchlist = "list-a";
  await store.set(refreshRemoteWatchlistsAtom, { hidden: false, now: 1e12, keepSelection: true });
  assert.equal(list(store), "list-b");
  await store.set(refreshRemoteWatchlistsAtom, { hidden: false, now: 2e12, keepSelection: false });
  assert.equal(list(store), "list-a");
});

/** One account list named like layout "Duong 1", and two layouts without a list of their own. */
async function openTwoLayoutsOnOneList(server: FakeServer): Promise<{ store: Store; ids: string[] }> {
  server.lists = [{ id: "list-1", name: "Duong1", symbols: [], sections: [{ title: "FOREX 1", index: 0 }] }];
  server.activeWatchlist = "list-1";
  serve(server);
  const store = openPage(server);
  const own = await store.set(createCurrentLayoutAtom, { name: "Duong 1" });
  const other = await store.set(createCurrentLayoutAtom, { name: "test" });
  return { store, ids: [own.id, other.id] };
}
const listName = (server: FakeServer, id: string) => server.lists.find((item) => item.id === id)?.name;

test("renaming a watchlist in one layout leaves the other layout's list alone", async () => {
  const server = new FakeServer();
  const { store, ids } = await openTwoLayoutsOnOneList(server);
  // "test" is open: the list named after "Duong 1" stays with that layout.
  await store.set(rememberLayoutWatchlistAtom);
  await flushChartSettings();
  assert.deepEqual(server.chartSettings.layoutWatchlists, { [ids[0]!]: "list-1", [ids[1]!]: "list-2" });
  assert.equal(list(store), "list-2");
  assert.equal(listName(server, "list-2"), "test");
  assert.deepEqual(server.lists[1]!.sections.map((section) => section.title), ["FOREX 1"]);

  store.set(renameWatchlistAtom, "Duong 2");
  await settle();
  await store.set(openLayoutAtom, row(store, ids[0]!));
  await store.set(rememberLayoutWatchlistAtom);
  assert.equal(list(store), "list-1");
  store.set(renameWatchlistAtom, "Renamed");
  await settle();
  assert.deepEqual(server.lists.map((item) => item.name), ["Renamed", "Duong 2"]);

  // Nothing is copied again on the next visits.
  await store.set(openLayoutAtom, row(store, ids[1]!));
  await store.set(rememberLayoutWatchlistAtom);
  assert.equal(list(store), "list-2");
  assert.equal(server.lists.length, 2);
});

test("opening another layout while a list is being copied keeps each layout's own", async () => {
  const server = new FakeServer();
  const { store, ids } = await openTwoLayoutsOnOneList(server);
  const copying = store.set(rememberLayoutWatchlistAtom);
  await store.set(openLayoutAtom, row(store, ids[0]!));
  await copying;
  await flushChartSettings();
  assert.deepEqual(server.chartSettings.layoutWatchlists, { [ids[0]!]: "list-1", [ids[1]!]: "list-2" });
  assert.equal(list(store), "list-1");
});

/** Two pages of one account: layout "A" is open on both, "B" is another layout. */
async function openOnTwoPages(server: FakeServer) {
  serve(server);
  addIndicator(server, "ema", "workspace");
  const setup = openPage(server);
  const a = await setup.set(createCurrentLayoutAtom, { name: "A", isDefault: true });
  await saveTabs(server, setup);
  const tabs = structuredClone(server.taskTabs);
  const b = await setup.set(createCurrentLayoutAtom, { name: "B" });
  await settle();
  server.taskTabs = tabs;
  return { a: a.id, b: b.id, desk: openPage(server), laptop: openPage(server) };
}
const savedRow = (server: FakeServer, id: string) => server.layouts.find((item) => item.id === id)!;
const savedIds = (server: FakeServer, id: string) =>
  savedRow(server, id).state.indicators.map((item) => item.id).sort();
const paneSymbol = (server: FakeServer, id: string, slot: number) =>
  savedRow(server, id).state.chartPanes!.find((pane) => pane.slot === slot)!.symbol;

/** Adds an indicator to the open layout, as the indicator menu does. */
function addToOpenLayout(store: Store, id: string): void {
  store.set(indicatorsAtom, [...store.get(indicatorsAtom), {
    id, type: "RSI", visible: true,
    chartScope: { layoutId: store.get(drawingLayoutIdAtom), chartId: "main" },
  } as unknown as IndicatorConfig]);
}
async function switchTo(store: Store, id: string): Promise<void> {
  await store.set(openLayoutAtom, row(store, id));
  await settle();
}

for (const checksLayoutVersion of [true, false]) {
  test(`a page left open does not save its old layout over a newer one (server checks: ${checksLayoutVersion})`, async () => {
    const server = new FakeServer();
    server.checksLayoutVersion = checksLayoutVersion;
    const { a, b, desk, laptop } = await openOnTwoPages(server);
    addToOpenLayout(laptop, "rsi");
    laptop.set(setChartLayoutPresetAtom, "grid_2x2");
    await switchTo(laptop, b);
    assert.deepEqual(savedIds(server, a), ["ema", "rsi"]);

    await switchTo(desk, b);
    assert.deepEqual(savedIds(server, a), ["ema", "rsi"]);
    assert.equal(savedRow(server, a).state.chartLayoutPreset, "grid_2x2");
  });
}

test("edits of one layout on two pages are both kept", async () => {
  const server = new FakeServer();
  const { a, b, desk, laptop } = await openOnTwoPages(server);
  addToOpenLayout(laptop, "rsi");
  laptop.set(setChartLayoutPresetAtom, "grid_2x2");
  await switchTo(laptop, b);

  desk.set(setSymbolAtom, "XAUUSDm");
  addToOpenLayout(desk, "macd");
  desk.set(indicatorsAtom, desk.get(indicatorsAtom).filter((item) => item.id !== "ema"));
  await switchTo(desk, b);
  assert.deepEqual(savedIds(server, a), ["macd", "rsi"]);
  assert.equal(savedRow(server, a).state.chartLayoutPreset, "grid_2x2");
  assert.equal(paneSymbol(server, a, 0), "XAUUSDM");
  assert.equal(savedRow(server, a).symbol, "XAUUSDM");
});

test("a layout opens as last saved on another page, and keeps its indicators there", async () => {
  const server = new FakeServer();
  const { a, b, desk, laptop } = await openOnTwoPages(server);
  await switchTo(desk, b);
  await switchTo(laptop, b);
  await switchTo(laptop, a);
  addToOpenLayout(laptop, "rsi");
  await switchTo(laptop, b);

  await switchTo(desk, a);
  await flushIndicatorSync();
  assert.deepEqual(shown(desk).sort(), ["ema", "rsi"]);
  assert.ok(server.indicators.has("rsi"));
});

test("a save that lands between reading and writing is merged, not lost", async () => {
  const server = new FakeServer();
  const { a, b, desk } = await openOnTwoPages(server);
  addToOpenLayout(desk, "macd");
  server.beforeLayoutWrite = () => {
    const saved = savedRow(server, a);
    saved.state.indicators.push({ ...structuredClone(saved.state.indicators[0]!), id: "rsi" });
    saved.updatedAt = server.tick();
  };
  await switchTo(desk, b);
  assert.deepEqual(savedIds(server, a), ["ema", "macd", "rsi"]);
});

test("Save on an old page keeps the newer layout and shows it", async () => {
  const server = new FakeServer();
  const { a, b, desk, laptop } = await openOnTwoPages(server);
  addToOpenLayout(laptop, "rsi");
  await switchTo(laptop, b);
  addToOpenLayout(desk, "macd");
  await desk.set(overwriteActiveLayoutAtom);
  assert.deepEqual(savedIds(server, a), ["ema", "macd", "rsi"]);
  assert.deepEqual(shown(desk).sort(), ["ema", "macd", "rsi"]);

  // What came from the other page is now this page's too: removing it is an edit.
  desk.set(removeIndicatorAtom, "rsi");
  await desk.set(overwriteActiveLayoutAtom);
  assert.deepEqual(savedIds(server, a), ["ema", "macd"]);
});

test("Set as default on an old page does not write the old layout back", async () => {
  const server = new FakeServer();
  const { a, b, desk, laptop } = await openOnTwoPages(server);
  addToOpenLayout(laptop, "rsi");
  await switchTo(laptop, b);
  await desk.set(makeActiveLayoutDefaultAtom);
  assert.deepEqual(savedIds(server, a), ["ema", "rsi"]);
  assert.equal(savedRow(server, a).isDefault, true);
});

test("a layout deleted on another page is neither opened nor saved back", async () => {
  const server = new FakeServer();
  const { a, b, desk, laptop } = await openOnTwoPages(server);
  await switchTo(laptop, b);
  await laptop.set(deleteLayoutAtom, a);
  await assert.rejects(desk.set(overwriteActiveLayoutAtom), /deleted on another device/);
  assert.deepEqual(server.layouts.map((item) => item.id), [b]);
  await switchTo(desk, b);
  await assert.rejects(desk.set(openLayoutAtom, { ...savedRow(server, b), id: a }), /deleted on another device/);
  assert.deepEqual(server.layouts.map((item) => item.id), [b]);
});

test("a layout open in another chart tab keeps what a second device saved in it", async () => {
  const server = new FakeServer();
  const { a, b, desk, laptop } = await openOnTwoPages(server);
  addToOpenLayout(laptop, "rsi");
  await switchTo(laptop, b);

  const first = desk.get(chartTaskTabsAtom).activeTaskId;
  desk.set(addNewChartTaskAtom);
  await switchTo(desk, b); // reads the list while A waits in the first tab
  desk.set(activateChartTaskAtom, first);
  addToOpenLayout(desk, "macd");
  await desk.set(overwriteActiveLayoutAtom);
  assert.deepEqual(savedIds(server, a), ["ema", "macd", "rsi"]);
});

test("changes of a layout whose save failed are kept and saved later", async () => {
  const server = new FakeServer();
  const { a, b, desk, laptop } = await openOnTwoPages(server);
  addToOpenLayout(desk, "macd");
  server.beforeLayoutWrite = () => { throw new Refused(422); };
  await switchTo(desk, b);
  assert.deepEqual(savedIds(server, a), ["ema"]);

  addToOpenLayout(laptop, "rsi");
  await switchTo(laptop, b);
  await switchTo(desk, a);
  assert.deepEqual(shown(desk).sort(), ["ema", "macd", "rsi"]);
  assert.deepEqual(savedIds(server, a), ["ema", "macd", "rsi"]);
});

test("switching layouts without a change writes nothing", async () => {
  const server = new FakeServer();
  const { a, b, desk } = await openOnTwoPages(server);
  const before = savedRow(server, a).updatedAt;
  await switchTo(desk, b);
  await switchTo(desk, a);
  assert.equal(savedRow(server, a).updatedAt, before);
});

test("a chart tab picked while a layout is being read stays as it is", async () => {
  const server = new FakeServer();
  const { a, b, desk } = await openOnTwoPages(server);
  const first = desk.get(chartTaskTabsAtom).activeTaskId;
  desk.set(addNewChartTaskAtom);
  const opening = desk.set(openLayoutAtom, row(desk, b));
  desk.set(activateChartTaskAtom, first);
  await opening;
  assert.equal(desk.get(activeLayoutIdAtom), a);
});

test("picking a layout that is open in another chart tab keeps that tab's changes", async () => {
  const server = new FakeServer();
  const { a, desk } = await openOnTwoPages(server);
  addToOpenLayout(desk, "macd");
  desk.set(addNewChartTaskAtom);
  await switchTo(desk, a);
  assert.deepEqual(shown(desk).sort(), ["ema", "macd"]);
  assert.deepEqual(savedIds(server, a), ["ema", "macd"]);
});

// Last: a refused layout id is not tried again, and every test here reuses the same ids.
test("a watchlist copy the server refuses leaves the original on screen, once", async () => {
  const server = new FakeServer();
  const { store } = await openTwoLayoutsOnOneList(server);
  server.refusesNewLists = true;
  await store.set(rememberLayoutWatchlistAtom);
  assert.equal(list(store), "list-1");
  assert.equal(store.get(watchlistListsAtom).length, 1);
  server.refusesNewLists = false;
  await store.set(rememberLayoutWatchlistAtom);
  assert.equal(server.lists.length, 1);
});
