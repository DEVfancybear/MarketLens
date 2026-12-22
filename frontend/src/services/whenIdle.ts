// An answer read ahead takes a frame or two to decode on a slow computer.
const INPUT_QUIET_MS = 250;
const INPUT_EVENTS = ["pointermove", "pointerdown", "wheel", "keydown"] as const;

let lastInput: number | null = null;

function noteInput() {
  lastInput = performance.now();
}

/** Remembered for the page, so that reads in a row do not each wait for the hands again. */
function quietForMs() {
  if (lastInput === null) {
    // Nobody listened until now: the hands may be moving.
    noteInput();
    for (const type of INPUT_EVENTS) window.addEventListener(type, noteInput, { capture: true, passive: true });
  }
  return performance.now() - (lastInput ?? 0);
}

function mainThreadFree() {
  return new Promise<void>((resolve) => {
    if (window.requestIdleCallback) window.requestIdleCallback(() => resolve(), { timeout: 1_000 });
    else resolve();
  });
}

/** Resolves once the user's hands and the main thread rest, so reading ahead never meets a gesture. */
export async function whenIdle() {
  for (;;) {
    const left = INPUT_QUIET_MS - quietForMs();
    if (left > 0) {
      await new Promise((resolve) => window.setTimeout(resolve, left));
      continue;
    }
    await mainThreadFree();
    // The hands may have moved again while the main thread was busy.
    if (quietForMs() >= INPUT_QUIET_MS) return;
  }
}
