import assert from "node:assert/strict";
import test from "node:test";

type Idle = typeof import("../../src/services/whenIdle");

/** A page with a clock of its own; `load` gives a fresh copy of the module, as a new page does. */
function fakePage(t: import("node:test").TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  t.mock.method(performance, "now", () => Date.now());
  const listeners = new Map<string, () => void>();
  const idle: (() => void)[] = [];
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
    addEventListener: (type: string, run: () => void) => listeners.set(type, run),
    requestIdleCallback: (run: () => void) => idle.push(run),
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  });
  const path = require.resolve("../../src/services/whenIdle");
  delete require.cache[path];
  const { whenIdle } = require(path) as Idle;
  const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
  const pass = async (ms: number) => { t.mock.timers.tick(ms); await flush(); };
  const freeThread = async () => { idle.splice(0).forEach((run) => run()); await flush(); };
  return { whenIdle, listeners, idle, pass, freeThread };
}

test("input that comes while the main thread is still busy starts the rest again", async (t) => {
  const { whenIdle, listeners, idle, pass, freeThread } = fakePage(t);
  let rested = false;
  void whenIdle().then(() => { rested = true; });
  await pass(250);
  assert.equal(idle.length, 1, "waits for a free main thread");
  await pass(100);
  listeners.get("pointermove")?.();
  await freeThread();
  assert.equal(rested, false, "the hands moved again");
  await pass(249);
  assert.equal(idle.length, 0);
  await pass(1);
  await freeThread();
  assert.equal(rested, true);
});

test("hands that rest already are not waited for again", async (t) => {
  const { whenIdle, idle, pass, freeThread } = fakePage(t);
  const first = whenIdle();
  await pass(250);
  await freeThread();
  await first;
  let rested = false;
  void whenIdle().then(() => { rested = true; });
  await pass(0);
  assert.equal(idle.length, 1, "only the main thread is awaited");
  await freeThread();
  assert.equal(rested, true);
});
