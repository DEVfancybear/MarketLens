import assert from "node:assert/strict";
import { test } from "node:test";
import { createStore } from "jotai";
import "../shims/alias";

process.env.NEXT_PUBLIC_API_BASE_URL = "http://backend.test";

test("a feed that is off is not offered, whether the backend says so or has no route for it", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const { refreshMarketSymbolCatalogAtom, marketSymbolCatalogStatusAtom, marketSymbolCatalogFailedFeedsAtom, marketSymbolsAtom } =
    await import("../../src/store/marketSymbolStore");
  const { logsAtom } = await import("../../src/store/uiStore");
  const eurusd = { name: "EURUSD", description: "Euro", visible: true, digits: 5, point: 0.00001, spread: 0, trade_mode: 4, currency_base: "EUR", currency_profit: "USD" };
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const feed = new URL(input instanceof Request ? input.url : String(input)).pathname.split("/").at(-2)!;
    if (feed === "fxcm") return Response.json({ error: { code: "http_error", message: "Cannot GET" } }, { status: 404 });
    const live = feed === "mt5";
    return Response.json({
      connected: live, source: feed, count: live ? 1 : 0, streamSymbols: live ? ["EURUSD"] : [], symbols: live ? [eurusd] : [],
      ...(live ? {} : { disabled: true, lastError: `${feed} stream service is not configured` }),
    });
  }) as typeof fetch;
  const store = createStore();
  await store.set(refreshMarketSymbolCatalogAtom);
  assert.equal(store.get(marketSymbolCatalogStatusAtom), "ready");
  assert.deepEqual(store.get(marketSymbolCatalogFailedFeedsAtom), []);
  assert.deepEqual(store.get(marketSymbolsAtom).map(({ id }) => id), ["EURUSD"]);
  assert.deepEqual(store.get(logsAtom).filter(({ level }) => level !== "info"), []);
});
