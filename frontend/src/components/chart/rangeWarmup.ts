/** Long enough to skip the buttons a moving pointer only crosses. */
export const RANGE_WARMUP_DELAY_MS = 80;

export interface RangeWarmup<Id> {
  /** The pointer is on `id`: warm it, then the others from near to far. */
  point(id: Id): void;
  /** The pointer left the bar: finish the running step, go on only at rest. */
  leave(): void;
  /** A click reads `id` itself: keep only a running step it can join. */
  yieldTo(id: Id): void;
  dispose(): void;
}

export interface RangeWarmupOptions {
  hoverMs?: number;
  /** Without a pointer for this long, read every range, the last id first. */
  restMs?: number;
  /** Resolves when a step nobody asked for may start. */
  idle?: () => Promise<void>;
}

/** False while reading for a pick that may never come would only cost the user. */
function mayReadAtRest() {
  if (typeof document !== "undefined" && document.hidden) return false;
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  return !connection?.saveData;
}

/**
 * Decides which date range to read ahead. One step runs at a time, so reading
 * ahead never takes more than one history slot, and each range is read once:
 * hovering does not retry a failed read, a click does.
 */
export function createRangeWarmup<Id>(
  ids: readonly Id[],
  warm: (id: Id, signal: AbortSignal) => Promise<unknown>,
  { hoverMs = RANGE_WARMUP_DELAY_MS, restMs, idle = () => Promise.resolve() }: RangeWarmupOptions = {},
): RangeWarmup<Id> {
  const visited = new Set<Id>();
  let pointed: Id | null = null;
  let resting = false;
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
      next();
    };
    void warm(id, controller.signal).then(settle, settle);
  }

  function next() {
    if (!resting) step();
    else void idle().then(() => resting && step());
  }

  function rest() {
    pointed = null;
    resting = false;
    clearTimeout(timer);
    if (restMs === undefined || visited.size === ids.length) return;
    timer = setTimeout(() => {
      if (!mayReadAtRest()) return rest();
      resting = true;
      pointed = ids[ids.length - 1];
      next();
    }, restMs);
  }

  function abortOther(keep?: Id) {
    if (running && running.id !== keep) running.controller.abort();
  }

  rest();

  return {
    point(id) {
      pointed = id;
      resting = false;
      clearTimeout(timer);
      timer = setTimeout(step, hoverMs);
    },
    leave: rest,
    yieldTo(id) {
      abortOther(id);
      rest();
    },
    dispose() {
      abortOther();
      pointed = null;
      resting = false;
      clearTimeout(timer);
    },
  };
}
