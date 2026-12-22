import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing } from "../../src/types/drawing";
import type { Candle } from "../../src/types/market";
import {
  ProfileDetailLoader,
  profileDetailRequests,
  type ProfileDetail,
  type ProfileHistoryLoader,
} from "../../src/components/chart/drawing/data/profileDetail";
import "../../src/components/chart/drawing/tools/adapters";

const HOUR = 3_600;
const hours = (count: number) => Array.from({ length: count }, (_, index) => ({ time: index * HOUR }));
const profile = (tool: "fixedVolumeProfile" | "anchoredVolumeProfile", ...times: number[]): Drawing => ({
  id: tool, tool, color: "#fff", lineWidth: 1, points: times.map((time) => ({ time, price: 0 })),
});
const market = (count: number, timeframe: "1H" | "1m" = "1H") =>
  ({ symbol: "X", timeframe, candles: hours(count), barIntervalSeconds: HOUR });

test("a profile asks for the finest timeframe that covers it in fewer than 5000 bars", () => {
  const finest = (tool: Parameters<typeof profile>[0], bars: number) =>
    profileDetailRequests([profile(tool, 0, (bars - 1) * HOUR)], market(bars + 5))[0]?.timeframe;
  assert.equal(finest("fixedVolumeProfile", 83), "1m");
  assert.equal(finest("fixedVolumeProfile", 84), "5m");
  assert.equal(finest("fixedVolumeProfile", 2_000), "30m");
  assert.equal(finest("fixedVolumeProfile", 2_600), undefined);
  const anchored = profileDetailRequests([profile("anchoredVolumeProfile", 0)], market(100))[0];
  assert.equal(anchored.timeframe, "3m", "only the anchored profile knows 3 minutes");
  assert.deepEqual([anchored.start, anchored.end], [0, 99 * HOUR], "the forming bar keeps its live volume");
  assert.deepEqual(profileDetailRequests([profile("fixedVolumeProfile", 0, HOUR)], market(9, "1m")), []);
  assert.deepEqual(profileDetailRequests([{ ...profile("fixedVolumeProfile", 0, HOUR), tool: "trendline" }], market(9)), []);
});

test("only the part a new chart bar adds is loaded again", async () => {
  const asked: { limit: number; before: number }[] = [];
  const load: ProfileHistoryLoader = async ({ limit, before }) => {
    asked.push({ limit, before });
    return Array.from({ length: limit }, (_, index): Candle => ({
      time: before - (limit - index) * 60, open: 1, high: 1, low: 1, close: 1, volume: 1,
    }));
  };
  let detail: ProfileDetail = new Map();
  const loader = new ProfileDetailLoader(load, (next) => { detail = next; });
  const request = { drawingId: "a", symbol: "X", timeframe: "1m" as const, start: 0, end: 600 };
  loader.sync([request]);
  loader.sync([request]);
  await Promise.resolve();
  await Promise.resolve();
  loader.sync([{ ...request, end: 720 }]);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(asked, [{ limit: 10, before: 600 }, { limit: 2, before: 720 }]);
  assert.deepEqual(detail.get("a")?.map(({ time }) => time / 60), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  loader.sync([]);
  assert.equal(detail.size, 0, "a removed drawing keeps nothing");
});

test("history that fails or arrives for an older request changes nothing", async () => {
  const answers: ((bars: Candle[]) => void)[] = [];
  const published: ProfileDetail[] = [];
  const loader = new ProfileDetailLoader(
    ({ symbol }) => symbol === "GONE" ? Promise.reject(new Error("no history")) : new Promise((resolve) => answers.push(resolve)),
    (detail) => published.push(detail),
  );
  const request = { drawingId: "a", symbol: "X", timeframe: "1m" as const, start: 0, end: 600 };
  loader.sync([request]);
  loader.sync([{ ...request, symbol: "GONE" }]);
  answers[0]([{ time: 0, open: 1, high: 1, low: 1, close: 1, volume: 1 }]);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(published.length, 0);
});
