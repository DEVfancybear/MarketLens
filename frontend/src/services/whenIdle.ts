// An answer read ahead takes a frame or two to decode on a slow computer.
const INPUT_QUIET_MS = 250;
const INPUT_EVENTS = ["pointermove", "pointerdown", "wheel", "keydown"] as const;

/** Resolves once the user's hands and the main thread rest, so reading ahead never meets a gesture. */
export function whenIdle() {
  return new Promise<void>((resolve) => {
    let timer = window.setTimeout(rested, INPUT_QUIET_MS);
    function restart() {
      window.clearTimeout(timer);
      timer = window.setTimeout(rested, INPUT_QUIET_MS);
    }
    function rested() {
      for (const type of INPUT_EVENTS) window.removeEventListener(type, restart, true);
      if (window.requestIdleCallback) window.requestIdleCallback(() => resolve(), { timeout: 1_000 });
      else resolve();
    }
    for (const type of INPUT_EVENTS) window.addEventListener(type, restart, { capture: true, passive: true });
  });
}
