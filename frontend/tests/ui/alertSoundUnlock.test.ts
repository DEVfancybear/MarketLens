import assert from "node:assert/strict";
import test from "node:test";

// A browser stand-in: idle callbacks run when the test says so, with the idle
// time it picks, and the clock is the test's own.
let now = 0;
const idleQueue: Array<(deadline: { timeRemaining: () => number; didTimeout: boolean }) => void> = [];
const created: number[] = [];
const target = new EventTarget();
const fakeWindow = Object.assign(target, {
  requestIdleCallback: (callback: (typeof idleQueue)[number]) => {
    idleQueue.push(callback);
    return idleQueue.length;
  },
  AudioContext: class {
    state = "running";
    constructor() {
      created.push(now);
    }
    resume() {
      return Promise.resolve();
    }
  },
});
Object.assign(globalThis, { window: fakeWindow });
Object.defineProperty(globalThis, "navigator", { value: { userActivation: {} }, configurable: true });
Object.defineProperty(globalThis, "performance", { value: { now: () => now }, configurable: true });

const { installAlertSoundUnlock } = require("../../src/services/notifications/sound") as typeof import(
  "../../src/services/notifications/sound"
);

function runIdle(idleMs: number) {
  const pending = idleQueue.splice(0);
  for (const callback of pending) callback({ timeRemaining: () => idleMs, didTimeout: false });
}

// Production 2026-12-12: the ~75 ms AudioContext constructor ran in a 40-50 ms
// idle gap between the moves of a trend line preview and dropped a 50 ms frame.
test("the alert AudioContext waits until the user stops moving, not just for an idle gap", () => {
  installAlertSoundUnlock();
  window.dispatchEvent(new Event("pointerdown"));
  assert.equal(created.length, 0, "never inside the first gesture");

  // Drawing: a move every 16 ms with 45 ms idle reported in between, for 15 s.
  for (let t = 0; t < 15_000; t += 16) {
    now = t;
    window.dispatchEvent(new Event("pointermove"));
    runIdle(45);
  }
  assert.equal(created.length, 0, "not while the cursor keeps moving");

  now += 500;
  runIdle(50);
  assert.equal(created.length, 0, "not half a second after the last move");

  now += 600;
  runIdle(20);
  assert.equal(created.length, 0, "not in a short idle period");
  runIdle(50);
  assert.equal(created.length, 1, "once quiet for a second, in a long idle period");
  assert.equal(idleQueue.length, 0, "no more idle work");
});
