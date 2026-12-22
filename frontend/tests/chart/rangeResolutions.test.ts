import assert from "node:assert/strict";
import test from "node:test";

import { createRangeResolutions } from "../../src/components/chart/rangeResolutions";
import type { TimeNavigationResolution, TimeRangeShortcut } from "../../src/services/api/resources/timeNavigationApi";

function server(answer: (id: TimeRangeShortcut, anchor: number) => Promise<TimeNavigationResolution> =
  async (id, anchor) => ({ shortcut: id, timeframe: "1W", tooltip: "", mode: "range", from: anchor - 10, to: anchor })) {
  const asked: string[] = [];
  const resolve = createRangeResolutions((id, anchor) => { asked.push(id + "@" + anchor); return answer(id, anchor); });
  return { asked, resolve };
}

test("a neighbour on another day does not drop the answer of the chart's symbol", async () => {
  const { asked, resolve } = server();
  const own = await resolve("5Y", "UTC/2026-12-22", 200);
  await resolve("5Y", "UTC/2026-12-20", 100);
  assert.equal(await resolve("5Y", "UTC/2026-12-22", 205), own);
  assert.deepEqual(asked, ["5Y@200", "5Y@100"]);
});

test("a failed answer is asked again and old days are let go", async () => {
  let fail = true;
  const { asked, resolve } = server(async (id, anchor) => {
    if (fail) throw new Error("offline");
    return { shortcut: id, timeframe: "1W", tooltip: "", mode: "range", from: 0, to: anchor };
  });
  await assert.rejects(resolve("1Y", "UTC/day", 1));
  fail = false;
  await resolve("1Y", "UTC/day", 1);
  assert.equal(asked.length, 2);
  for (let day = 0; day < 64; day++) await resolve("5D", "UTC/" + day, day);
  await resolve("1Y", "UTC/day", 1);
  assert.equal(asked.length, 2 + 64 + 1);
});
