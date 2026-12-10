import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { test } from "node:test";
import type { IndicatorConfig } from "../../src/types";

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

const items = new Map<string, string>();
const localStorageStub = {
  get length() {
    return items.size;
  },
  key: (index: number) => [...items.keys()][index] ?? null,
  getItem: (key: string) => items.get(key) ?? null,
  setItem: (key: string, value: string) => void items.set(key, String(value)),
  removeItem: (key: string) => void items.delete(key),
  clear: () => items.clear(),
};
process.env.NEXT_PUBLIC_API_BASE_URL = "http://api.test";
Object.assign(globalThis, {
  window: {
    localStorage: localStorageStub,
    sessionStorage: localStorageStub,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    location: { origin: "http://127.0.0.1:3000", href: "http://127.0.0.1:3000/" },
    navigator: {},
  },
  localStorage: localStorageStub,
});

const saved: Array<{ clientId?: string; position: number }> = [];
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const request = input instanceof Request ? input : new Request(String(input), init);
  if (request.method === "POST" && new URL(request.url).pathname.endsWith("/indicators")) {
    const body = (await request.json()) as { clientId?: string; position: number };
    saved.push(body);
    return Response.json({ ...body, id: body.clientId });
  }
  return Response.json({});
}) as typeof fetch;

function pane(id: string): IndicatorConfig {
  return { id, type: id, visible: true, separatePane: true };
}

test("moveIndicatorPaneAtom reorders the chart's panes and saves the order", async () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getDefaultStore } = require("jotai") as typeof import("jotai");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const chart = require("../../src/store/chartStore") as typeof import("../../src/store/chartStore");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const auth = require("../../src/store/authStore") as typeof import("../../src/store/authStore");
  const store = getDefaultStore();
  const ids = () => store.get(chart.activeIndicatorsAtom).map((item) => item.id);
  const storedIds = () =>
    (JSON.parse(items.get("indicators") ?? "[]") as IndicatorConfig[]).map((item) => item.id);

  store.set(auth.backendSessionAtom, true);
  store.set(chart.indicatorsAtom, [
    pane("vsa"),
    { id: "ema", type: "EMA", visible: true },
    pane("rsi"),
  ]);

  // The user's case: VSA was added first; move Better RSI above it.
  store.set(chart.moveIndicatorPaneAtom, { id: "rsi", direction: "up" });
  assert.deepEqual(ids(), ["rsi", "ema", "vsa"]);
  assert.deepEqual(storedIds(), ["rsi", "ema", "vsa"], "order survives a reload");

  // Nothing to swap with (the price pane is already on top, overlays are
  // not panes): no write at all.
  const before = store.get(chart.indicatorsAtom);
  store.set(chart.moveIndicatorPaneAtom, { id: "price", direction: "up" });
  store.set(chart.moveIndicatorPaneAtom, { id: "ema", direction: "down" });
  assert.equal(store.get(chart.indicatorsAtom), before);

  // TradingView: the first indicator pane moves above the price pane, and the
  // collapsed flag is saved too.
  store.set(chart.moveIndicatorPaneAtom, { id: "rsi", direction: "up" });
  store.set(chart.setIndicatorPaneCollapsedAtom, { id: "vsa", collapsed: true });
  const stored = JSON.parse(items.get("indicators") ?? "[]") as IndicatorConfig[];
  assert.equal(stored.find((item) => item.id === "rsi")?.paneAbovePrice, true);
  assert.equal(stored.find((item) => item.id === "vsa")?.paneCollapsed, true);

  // Signed in, the presets are saved with their new positions.
  await new Promise((resolve) => setTimeout(resolve, 700));
  for (let index = 0; index < 5; index += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  const positions = Object.fromEntries(saved.map((item) => [item.clientId, item.position]));
  assert.deepEqual(positions, { rsi: 0, ema: 1, vsa: 2 });
});
