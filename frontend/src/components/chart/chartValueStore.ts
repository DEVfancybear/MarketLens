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
