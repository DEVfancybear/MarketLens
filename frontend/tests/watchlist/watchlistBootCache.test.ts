import assert from "node:assert/strict";
import test from "node:test";
import {
  clearWatchlistBootCache,
  parseWatchlistBootCache,
  readWatchlistBootCache,
  serializeWatchlistBootCache,
  WATCHLIST_BOOT_CACHE_MAX_AGE_MS,
  writeWatchlistBootCache,
} from "../../src/store/watchlistBootCache";

// Store behaviour (paint on load, read-only until the bootstrap, dropped for
// another account) is checked in the browser: node tests cannot load
// watchlistStore (it imports through the "@/" alias).

const serverList = {
  id: "11111111-2222-3333-4444-555555555555",
  name: "Watchlist",
  symbols: ["XAUUSDM", "EURAUDM"],
  sections: [{ id: "s1", title: "FOREX MT5", index: 0 }],
  shared: false,
  sortKey: "manual",
  sortDir: "asc",
};

test("a boot copy parses back; stale, future, empty or foreign data is ignored", () => {
  const now = 1_800_000_000_000;
  const raw = serializeWatchlistBootCache("uid-1", [serverList], serverList.id, now);
  const parsed = parseWatchlistBootCache(raw, now + 1000);
  assert.equal(parsed?.uid, "uid-1");
  assert.equal(parsed?.activeId, serverList.id);
  assert.deepEqual(parsed?.lists, [serverList]);
  assert.equal(parseWatchlistBootCache(raw, now + WATCHLIST_BOOT_CACHE_MAX_AGE_MS + 1), null);
  assert.equal(parseWatchlistBootCache(raw, now - 1), null);
  assert.equal(parseWatchlistBootCache(serializeWatchlistBootCache("uid-1", [], "x", now), now), null);
  assert.equal(parseWatchlistBootCache("{not json", now), null);
  assert.equal(parseWatchlistBootCache(JSON.stringify({ lists: [serverList] }), now), null);
  assert.equal(parseWatchlistBootCache(null, now), null);
});

test("storage round trip; a full or missing storage never throws", () => {
  const items = new Map<string, string>();
  const storage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
  writeWatchlistBootCache("uid-1", [serverList], serverList.id, Date.now(), storage);
  assert.equal(readWatchlistBootCache(Date.now(), storage)?.uid, "uid-1");
  clearWatchlistBootCache(storage);
  assert.equal(readWatchlistBootCache(Date.now(), storage), null);

  const full = {
    ...storage,
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  };
  assert.doesNotThrow(() =>
    writeWatchlistBootCache("uid-1", [serverList], "x", Date.now(), full),
  );
  assert.equal(readWatchlistBootCache(Date.now(), null), null);
});
