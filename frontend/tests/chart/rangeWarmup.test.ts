import assert from "node:assert/strict";
import test from "node:test";

import { createRangeWarmup } from "../../src/components/chart/rangeWarmup";

const IDS = ["1D", "5D", "1M", "YTD", "1Y", "5Y", "All"] as const;
type Id = (typeof IDS)[number];

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

function harness() {
  const reads: { id: Id; signal: AbortSignal; finish: () => void }[] = [];
  const warmup = createRangeWarmup<Id>(IDS, (id, signal) => new Promise<void>((resolve) => {
    reads.push({ id, signal, finish: resolve });
    signal.addEventListener("abort", () => resolve(), { once: true });
  }), 5);
  const started = () => reads.map((read) => read.id);
  const finishLast = async () => {
    reads[reads.length - 1].finish();
    await tick();
  };
  return { warmup, reads, started, finishLast };
}

test("reads the range under the pointer first, then its neighbours, one at a time", async () => {
  const { warmup, started, finishLast } = harness();
  warmup.point("5Y");
  assert.deepEqual(started(), [], "a pointer crossing the button reads nothing");
  await tick(15);
  assert.deepEqual(started(), ["5Y"]);
  await finishLast();
  await finishLast();
  await finishLast();
  assert.deepEqual(started(), ["5Y", "1Y", "All", "YTD"]);
  warmup.dispose();
});

test("follows the pointer without reading a range twice", async () => {
  const { warmup, started, finishLast } = harness();
  warmup.point("All");
  await tick(15);
  warmup.point("1D");
  await tick(15);
  assert.deepEqual(started(), ["All"], "one read at a time");
  await finishLast();
  await finishLast();
  warmup.point("All");
  await tick(15);
  assert.deepEqual(started(), ["All", "1D", "5D"]);
  await finishLast();
  assert.equal(started()[3], "5Y", "All is in memory, its neighbour is next");
  warmup.dispose();
});

test("stops when the pointer leaves the bar", async () => {
  const { warmup, reads, started, finishLast } = harness();
  warmup.point("1Y");
  await tick(15);
  warmup.leave();
  assert.equal(reads[0].signal.aborted, false, "a running read is still worth its answer");
  await finishLast();
  assert.deepEqual(started(), ["1Y"]);
  warmup.point("5D");
  warmup.leave();
  await tick(15);
  assert.deepEqual(started(), ["1Y"]);
});

test("a click keeps the read it can join and frees the slot from any other", async () => {
  const same = harness();
  same.warmup.point("5Y");
  await tick(15);
  same.warmup.yieldTo("5Y");
  assert.equal(same.reads[0].signal.aborted, false);
  await same.finishLast();
  assert.deepEqual(same.started(), ["5Y"], "the click owns the bar now");

  const other = harness();
  other.warmup.point("5Y");
  await tick(15);
  other.warmup.yieldTo("1D");
  assert.equal(other.reads[0].signal.aborted, true);
  await tick();
  other.warmup.point("5Y");
  await tick(15);
  assert.deepEqual(other.started(), ["5Y", "5Y"], "an aborted read may start again");
  other.warmup.dispose();
  assert.equal(other.reads[1].signal.aborted, true);
});

test("a failed read does not stop the others and is not repeated", async () => {
  const started: Id[] = [];
  const warmup = createRangeWarmup<Id>(IDS, async (id) => {
    started.push(id);
    if (id === "All") throw new Error("offline");
  }, 1);
  warmup.point("All");
  await tick(20);
  assert.deepEqual(started, ["All", "5Y", "1Y", "YTD", "1M", "5D", "1D"]);
  warmup.point("All");
  await tick(20);
  assert.equal(started.length, IDS.length);
});
