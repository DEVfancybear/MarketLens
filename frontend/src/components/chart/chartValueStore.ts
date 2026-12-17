/**
 * One value outside React state, read with useSyncExternalStore. PriceChart
 * keeps values that follow every viewport frame here (the current price
 * marker): as PriceChart state, each pan or zoom frame and each countdown
 * second re-rendered the whole chart component (legends, pane buttons,
 * overlays) to move one label.
 */
export interface ChartValueStore<T> {
  get: () => T;
  set: (value: T) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createChartValueStore<T>(
  initial: T,
  equal: (a: T, b: T) => boolean = Object.is,
): ChartValueStore<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next) {
      if (equal(value, next)) return;
      value = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * The value a render-time memo returned last, so its next run can keep that
 * object when the new one is equivalent (consumers keyed on identity then
 * skip work). Create it once with `useState`; call `update` inside the memo.
 * A ref cannot do this: the React Compiler rejects `ref.current` in render.
 */
export interface PreviousValueCell<T> {
  update: (next: (previous: T) => T) => T;
}

export function createPreviousValueCell<T>(initial: T): PreviousValueCell<T> {
  let value = initial;
  return {
    update(next) {
      value = next(value);
      return value;
    },
  };
}
