import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { test } from "node:test";
import type { Drawing } from "../../src/types/drawing";

// Same setup as drawingSignOutReset.test.ts: load the real chartStore.
const srcRoot = path.resolve(__dirname, "../../src");
type ResolveFilename = (request: string, ...rest: unknown[]) => string;
const moduleWithResolve = Module as unknown as { _resolveFilename: ResolveFilename };
const resolveFilename = moduleWithResolve._resolveFilename;
moduleWithResolve._resolveFilename = function resolveAlias(request, ...rest) {
  const target = request.startsWith("@/") ? path.join(srcRoot, request.slice(2)) : request;
  return resolveFilename.call(this, target, ...rest);
};
process.env.NEXT_PUBLIC_API_BASE_URL = "http://api.test";
const items = new Map<string, string>();
const localStorage = {
  getItem: (key: string) => items.get(key) ?? null,
  setItem: (key: string, value: string) => void items.set(key, String(value)),
  removeItem: (key: string) => void items.delete(key),
};
Object.assign(globalThis, {
  localStorage,
  window: {
    localStorage, sessionStorage: localStorage, navigator: {},
    addEventListener: () => undefined, removeEventListener: () => undefined,
    location: { origin: "http://127.0.0.1:3000", href: "http://127.0.0.1:3000/" },
  },
});

const points = [{ time: 1_796_600_000, price: 0.79 }, { time: 1_796_620_000, price: 0.8 }];
const row = (symbol: string, id: string) => ({
  id, symbol, toolType: "trendline", clientId: id, locked: false, hidden: false, revision: 4, clientRevision: 2,
  createdAt: "2026-12-07T00:00:00Z", updatedAt: "2026-12-07T00:00:00Z",
  payload: {
    schemaVersion: 1, id, tool: "trendline", color: "#2962ff", lineWidth: 2, points,
    sync: { mode: "chart-only", symbol, layoutId: "workspace", chartId: "main" },
  },
});
type Batch = { upserts: { symbol: string; clientId?: string }[]; deletes: { symbol?: string; clientId?: string }[] };
const batches: Batch[] = [];
let rows: ReturnType<typeof row>[] = [];
/** Answers the pending list request with the rows the server had when it was sent. */
let answer: (() => void) | null = null;
const answers = new Map<string, () => void>();
/** Holds the answer to a batch until called; null answers at once. */
let holdBatch: Promise<void> | null = null;
let savedRevision = 0;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const request = input instanceof Request ? input : new Request(String(input), init);
  const url = new URL(request.url);
  if (url.pathname.endsWith("/drawings/batch")) {
    const batch = (await request.json()) as Batch;
    batches.push(batch);
    await holdBatch;
    const upserted = savedRevision
      ? batch.upserts.map((item) => ({ ...item, id: item.clientId, revision: savedRevision }))
      : [];
    return Response.json({ upserted, deleted: batch.deletes.length });
  }
  if (url.pathname.endsWith("/drawings")) {
    const sent = rows.filter((item) => item.symbol === url.searchParams.get("symbol"));
    await new Promise<void>((resolve) => {
      answer = resolve;
      answers.set(url.searchParams.get("symbol")!, resolve);
    });
    return Response.json(sent);
  }
  return Response.json({});
}) as typeof fetch;

/* eslint-disable @typescript-eslint/no-require-imports */
const { getDefaultStore } = require("jotai") as typeof import("jotai");
const chart = require("../../src/store/chartStore") as typeof import("../../src/store/chartStore");
const auth = require("../../src/store/authStore") as typeof import("../../src/store/authStore");
const history = require("../../src/components/chart/drawing/history/CommandManager") as
  typeof import("../../src/components/chart/drawing/history/CommandManager");
/* eslint-enable @typescript-eslint/no-require-imports */
const store = getDefaultStore();
const ids = () => store.get(chart.drawingsAtom).map((drawing) => drawing.id).sort();
const cached = (symbol: string): Drawing[] => {
  const key = [...items.keys()].find((item) => item.endsWith(`drawings:${symbol}`));
  return key ? JSON.parse(items.get(key)!) as Drawing[] : [];
};
const cachedIds = (symbol: string) => cached(symbol).map((drawing) => drawing.id).sort();
const line = (id: string): Drawing => ({ id, tool: "trendline", color: "#2962ff", lineWidth: 2, points });

async function until(ready: () => boolean) {
  for (let index = 0; index < 200 && !ready(); index += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.ok(ready(), "timed out");
}
async function load(symbol: string, during: () => void = () => undefined) {
  answer = null;
  const done = store.set(chart.loadDrawingsForSymbolAtom, symbol);
  await until(() => answer !== null);
  during();
  answer!();
  await done;
}

test("edits made while a chart's drawings load survive the older server list", async () => {
  rows = [row("EURUSD", "kept"), row("EURUSD", "moved"), row("EURUSD", "deleted")];
  store.set(auth.backendSessionAtom, true);
  store.set(chart.symbolAtom, "EURUSD");
  await load("EURUSD");
  assert.deepEqual(ids(), ["deleted", "kept", "moved"]);

  const movedPoints = points.map((point) => ({ ...point, price: point.price + 0.01 }));
  await load("EURUSD", () => {
    store.set(chart.addDrawingAtom, line("drawn"));
    store.set(chart.updateDrawingAtom, { id: "moved", patch: { points: movedPoints } });
    store.set(chart.removeDrawingAtom, "deleted");
  });
  assert.deepEqual(ids(), ["drawn", "kept", "moved"]);
  assert.deepEqual(store.get(chart.drawingsAtom).find((drawing) => drawing.id === "moved")?.points, movedPoints);
});

test("undoing a delete from another symbol's chart restores and uploads it to its own symbol", async () => {
  rows = [row("AUDUSD", "line")];
  store.set(chart.symbolAtom, "AUDUSD");
  await load("AUDUSD");
  const drawing = store.get(chart.drawingsAtom)[0]!;
  history.drawingCommandManager.execute(new history.DeleteDrawingCommand(
    (item) => store.set(chart.addDrawingAtom, item),
    (id) => store.set(chart.removeDrawingAtom, id),
    drawing,
  ));
  assert.deepEqual(ids(), []);
  await until(() => batches.some((batch) => batch.deletes.some((item) => item.clientId === "line")));
  rows = [];

  store.set(chart.setDrawingLayoutContextAtom, { layoutId: "workspace", chartId: "chart-2" });
  store.set(chart.setSymbolAtom, "NZDUSD");
  history.drawingCommandManager.undo();
  assert.deepEqual(ids(), []);

  // Back before the upload finished: the server list does not have it yet.
  store.set(chart.setDrawingLayoutContextAtom, { layoutId: "workspace", chartId: "main" });
  store.set(chart.setSymbolAtom, "AUDUSD");
  await load("AUDUSD");
  assert.deepEqual(ids(), ["line"]);
  await until(() => batches.some((batch) => batch.upserts.some((item) => item.clientId === "line")));
  const uploads = batches.flatMap((batch) => batch.upserts).filter((item) => item.clientId === "line");
  assert.deepEqual([...new Set(uploads.map((item) => item.symbol))], ["AUDUSD"]);
});

test("a save confirmed after moving to another symbol still records its revision", async () => {
  rows = [];
  store.set(chart.symbolAtom, "USDJPY");
  await load("USDJPY");
  let release = () => undefined as void;
  holdBatch = new Promise<void>((resolve) => { release = resolve; });
  savedRevision = 7;
  store.set(chart.addDrawingAtom, line("left-behind"));
  await until(() => batches.some((batch) => batch.upserts.some((item) => item.clientId === "left-behind")));
  store.set(chart.setSymbolAtom, "EURJPY");
  release();
  await until(() => cached("USDJPY")[0]?.serverRevision === 7);
  holdBatch = null;
  savedRevision = 0;

  // Known to the server now: once deleted on another device it stays deleted.
  store.set(chart.setSymbolAtom, "USDJPY");
  await load("USDJPY");
  assert.deepEqual(ids(), []);
});

test("another chart's symbol loads into the cache and leaves the active chart alone", async () => {
  rows = [row("AUDCAD", "other"), row("USDCHF", "own")];
  store.set(chart.symbolAtom, "USDCHF");
  await load("USDCHF");
  const before = store.get(chart.drawingsAtom);
  await load("AUDCAD");
  assert.deepEqual(cachedIds("AUDCAD"), ["other"]);
  assert.deepEqual(ids(), ["own"]);
  assert.notEqual(store.get(chart.drawingsAtom), before, "read-only charts repaint on a new list");
});

test("charts of two symbols loading at once both arrive and keep edits made meanwhile", async () => {
  rows = [row("GBPJPY", "gone"), row("CADJPY", "other")];
  store.set(chart.symbolAtom, "GBPJPY");
  await load("GBPJPY");
  answers.clear();
  const active = store.set(chart.loadDrawingsForSymbolAtom, "GBPJPY");
  await until(() => answers.has("GBPJPY"));
  store.set(chart.removeDrawingAtom, "gone");
  store.set(chart.addDrawingAtom, line("fresh"));
  const sent = () => batches.some((batch) => batch.deletes.some((item) => item.clientId === "gone"));
  await until(sent);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const other = store.set(chart.loadDrawingsForSymbolAtom, "CADJPY");
  await until(() => answers.has("CADJPY"));
  answers.get("CADJPY")!();
  await other;
  answers.get("GBPJPY")!();
  await active;
  assert.deepEqual(ids(), ["fresh"]);
  assert.deepEqual(cachedIds("GBPJPY"), ["fresh"]);
  assert.deepEqual(cachedIds("CADJPY"), ["other"]);
});

test("a list that arrives after a sign-out reset is not written to the cache", async () => {
  rows = [row("NZDJPY", "private")];
  store.set(chart.symbolAtom, "NZDJPY");
  await load("NZDJPY", () => {
    store.set(chart.resetChartWorkspaceToDefaultsAtom, { clearLocal: true });
  });
  assert.deepEqual(cachedIds("NZDJPY"), []);
  assert.deepEqual(ids(), []);
});
