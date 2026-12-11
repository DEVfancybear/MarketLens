import { strict as assert } from "node:assert";
import { test } from "node:test";

import {
  CHART_BOOT_SELECTION_KEY,
  CHART_BOOT_SELECTION_MAX_AGE_MS,
  parseChartBootSelection,
  readChartBootSelection,
  serializeChartBootSelection,
  writeChartBootSelection,
} from "../../src/services/market-data/chartBootSelection";

const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

function memoryStorage() {
  const items = new Map<string, string>();
  let writes = 0;
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      writes += 1;
      items.set(key, value);
    },
    get writes() {
      return writes;
    },
  };
}

test("a saved selection round-trips", () => {
  const raw = serializeChartBootSelection("EURAUDM", "1m", NOW);
  assert.deepEqual(parseChartBootSelection(raw, NOW + 1000), {
    symbol: "EURAUDM",
    timeframe: "1m",
    savedAt: NOW,
  });
});

test("unknown intervals, empty symbols, bad JSON and stale or future copies are ignored", () => {
  assert.equal(parseChartBootSelection(serializeChartBootSelection("EURAUDM", "7m" as never, NOW), NOW), null);
  assert.equal(parseChartBootSelection(serializeChartBootSelection("  ", "1m", NOW), NOW), null);
  assert.equal(parseChartBootSelection("{not json", NOW), null);
  assert.equal(parseChartBootSelection(null, NOW), null);
  const raw = serializeChartBootSelection("EURAUDM", "1m", NOW);
  assert.equal(parseChartBootSelection(raw, NOW + CHART_BOOT_SELECTION_MAX_AGE_MS + 1), null);
  assert.equal(parseChartBootSelection(raw, NOW - 1), null);
});

test("an unchanged selection is written once a day, a changed one at once", () => {
  const storage = memoryStorage();
  writeChartBootSelection("EURAUDM", "1m", NOW, storage);
  writeChartBootSelection("EURAUDM", "1m", NOW + 1000, storage);
  assert.equal(storage.writes, 1);
  writeChartBootSelection("EURAUDM", "5m", NOW + 2000, storage);
  assert.equal(storage.writes, 2);
  writeChartBootSelection("EURAUDM", "5m", NOW + 2000 + DAY, storage);
  assert.equal(storage.writes, 3);
  assert.equal(readChartBootSelection(NOW + 2000 + DAY, storage)?.timeframe, "5m");
  assert.ok(storage.getItem(CHART_BOOT_SELECTION_KEY));
});

test("a failing storage never throws", () => {
  const broken = {
    getItem: () => {
      throw new Error("denied");
    },
    setItem: () => {
      throw new Error("quota");
    },
  };
  assert.equal(readChartBootSelection(NOW, broken), null);
  assert.doesNotThrow(() => writeChartBootSelection("EURAUDM", "1m", NOW, broken));
});
