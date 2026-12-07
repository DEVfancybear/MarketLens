import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { test } from "node:test";

// The CommonJS test build keeps `@/` in emitted requires; resolve it to the
// built src tree so the real chartStore (and everything it imports) loads.
const srcRoot = path.resolve(__dirname, "../../src");
type ResolveFilename = (request: string, ...rest: unknown[]) => string;
const moduleWithResolve = Module as unknown as { _resolveFilename: ResolveFilename };
const resolveFilename = moduleWithResolve._resolveFilename;
moduleWithResolve._resolveFilename = function resolveAlias(request, ...rest) {
  const target = request.startsWith("@/") ? path.join(srcRoot, request.slice(2)) : request;
  return resolveFilename.call(this, target, ...rest);
};

class MemoryStorage {
  private readonly items = new Map<string, string>();
  get length() {
    return this.items.size;
  }
  key(index: number) {
    return [...this.items.keys()][index] ?? null;
  }
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.items.set(key, String(value));
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
  clear() {
    this.items.clear();
  }
}

process.env.NEXT_PUBLIC_API_BASE_URL = "http://api.test";

const storage = new MemoryStorage();
// Object.keys(window.localStorage) must list the stored keys, like a browser.
const localStorageProxy = new Proxy(storage, {
  ownKeys: (target) => [...(target as unknown as { items: Map<string, string> }).items.keys()],
  getOwnPropertyDescriptor: (target, key) =>
    typeof key === "string" && target.getItem(key) !== null
      ? { enumerable: true, configurable: true, value: target.getItem(key) }
      : undefined,
});
const windowStub = {
  localStorage: localStorageProxy,
  sessionStorage: new MemoryStorage(),
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
  location: { origin: "http://127.0.0.1:3000", href: "http://127.0.0.1:3000/" },
  navigator: {},
};
Object.assign(globalThis, { window: windowStub, localStorage: localStorageProxy });

const symbol = "USDCHFM";
// A browser that signed out with the old code still holds reset-queued deletes.
storage.setItem(
  "drawingSyncOutbox:v1",
  JSON.stringify({
    upserts: [],
    deletes: [{ clientId: "dw_legacy_reset_delete", symbol, expectedRevision: 3 }],
    retryAttempt: 0,
  }),
);
const serverDrawing = {
  id: "11111111-1111-4111-8111-111111111111",
  symbol,
  toolType: "trendline",
  clientId: "dw_signout_reset",
  payload: {
    schemaVersion: 1,
    id: "dw_signout_reset",
    tool: "trendline",
    color: "#2962ff",
    lineWidth: 2,
    points: [
      { time: 1796600000, price: 0.79 },
      { time: 1796620000, price: 0.8 },
    ],
    sync: { mode: "chart-only", symbol, layoutId: "workspace", chartId: "main" },
  },
  locked: false,
  hidden: false,
  revision: 4,
  clientRevision: 2,
  createdAt: "2026-12-07T00:00:00Z",
  updatedAt: "2026-12-07T00:00:00Z",
};
const batches: Array<{ upserts: unknown[]; deletes: Array<{ clientId?: string }> }> = [];
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const request = input instanceof Request ? input : new Request(String(input), init);
  const url = new URL(request.url);
  if (url.pathname.endsWith("/drawings/batch")) {
    const body = (await request.json()) as (typeof batches)[number];
    batches.push(body);
    return Response.json({ upserted: [], deleted: body.deletes.length });
  }
  if (url.pathname.endsWith("/drawings")) return Response.json([serverDrawing]);
  return Response.json({});
}) as typeof fetch;

test("signing out and back in never deletes the account's drawings", async () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getDefaultStore } = require("jotai") as typeof import("jotai");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const chart = require("../../src/store/chartStore") as typeof import("../../src/store/chartStore");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const auth = require("../../src/store/authStore") as typeof import("../../src/store/authStore");
  const store = getDefaultStore();

  // Signed in, chart on a symbol with one saved drawing.
  store.set(auth.backendSessionAtom, true);
  store.set(chart.symbolAtom, symbol);
  await store.set(chart.loadDrawingsForSymbolAtom, symbol);
  await settle();
  assert.deepEqual(store.get(chart.drawingsAtom).map((drawing) => drawing.id), ["dw_signout_reset"]);
  assert.equal(batches.length, 0);

  // Sign-out: useWorkspaceBootstrap resets the workspace after the session ends.
  store.set(auth.backendSessionAtom, false);
  store.set(chart.resetChartWorkspaceToDefaultsAtom, { clearLocal: true });
  assert.deepEqual(store.get(chart.drawingsAtom), []);

  // Sign back in: the symbol's drawings load and any outbox is resumed.
  store.set(auth.backendSessionAtom, true);
  await store.set(chart.loadDrawingsForSymbolAtom, symbol);
  await settle();

  const deleted = batches.flatMap((batch) => batch.deletes.map((item) => item.clientId));
  assert.deepEqual(deleted, [], "a local reset must not delete drawings on the server");
  assert.deepEqual(store.get(chart.drawingsAtom).map((drawing) => drawing.id), ["dw_signout_reset"]);
});

async function settle() {
  for (let index = 0; index < 5; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
