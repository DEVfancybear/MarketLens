import assert from "node:assert/strict";
import test from "node:test";
import { whenIdle } from "../../src/services/whenIdle";

test("input that comes while the main thread is still busy starts the rest again", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const listeners = new Map<string, () => void>();
  const idle = new Map<number, () => void>();
  let handle = 0;
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
    clearTimeout: (timer: NodeJS.Timeout) => clearTimeout(timer),
    addEventListener: (type: string, run: () => void) => listeners.set(type, run),
    removeEventListener: (type: string) => listeners.delete(type),
    requestIdleCallback: (run: () => void) => { idle.set(++handle, run); return handle; },
    cancelIdleCallback: (id: number) => idle.delete(id),
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  });
  let rested = false;
  const done = whenIdle().then(() => { rested = true; });

  t.mock.timers.tick(250);
  assert.equal(idle.size, 1, "waits for a free main thread");
  listeners.get("pointermove")?.();
  assert.equal(idle.size, 0, "the hands move again");
  t.mock.timers.tick(249);
  assert.equal(idle.size, 0);
  assert.equal(rested, false);
  t.mock.timers.tick(1);
  idle.get(handle)?.();
  await done;
  assert.equal(listeners.size, 0, "stops listening once it is done");
});
