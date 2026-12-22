/** Long enough to skip the buttons a moving pointer only crosses. */
export const RANGE_WARMUP_DELAY_MS = 80;

export interface RangeWarmup<Id> {
  /** The pointer is on `id`: warm it, then the others from near to far. */
  point(id: Id): void;
  /** The pointer left the bar: finish the running step and start no other. */
  leave(): void;
  /** A click reads `id` itself: keep only a running step it can join. */
  yieldTo(id: Id): void;
  dispose(): void;
}

/**
 * Decides which date range to read ahead. One step runs at a time, so reading
 * ahead never takes more than one history slot, and each range is read once:
 * hovering does not retry a failed read, a click does.
 */
export function createRangeWarmup<Id>(
  ids: readonly Id[],
  warm: (id: Id, signal: AbortSignal) => Promise<unknown>,
  delayMs = RANGE_WARMUP_DELAY_MS,
): RangeWarmup<Id> {
  const visited = new Set<Id>();
  let pointed: Id | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: { id: Id; controller: AbortController } | null = null;

  function nearest(): Id | undefined {
    if (pointed === null) return undefined;
    const center = ids.indexOf(pointed);
    let best: Id | undefined;
    let distance = Infinity;
    for (const [index, id] of ids.entries()) {
      const away = Math.abs(index - center);
      if (visited.has(id) || away >= distance) continue;
      best = id;
      distance = away;
    }
    return best;
  }

  function step() {
    if (running) return;
    const id = nearest();
    if (id === undefined) return;
    const controller = new AbortController();
    const current = { id, controller };
    running = current;
    visited.add(id);
    const settle = () => {
      if (controller.signal.aborted) visited.delete(id);
      if (running === current) running = null;
      step();
    };
    void warm(id, controller.signal).then(settle, settle);
  }

  function stop(keep?: Id) {
    pointed = null;
    clearTimeout(timer);
    if (running && running.id !== keep) running.controller.abort();
  }

  return {
    point(id) {
      pointed = id;
      clearTimeout(timer);
      timer = setTimeout(step, delayMs);
    },
    leave() {
      pointed = null;
      clearTimeout(timer);
    },
    yieldTo: stop,
    dispose: () => stop(),
  };
}
