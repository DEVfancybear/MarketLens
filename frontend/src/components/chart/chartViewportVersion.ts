/**
 * Monotonic viewport revision of one chart (pan, zoom, resize, pane layout).
 *
 * It lives outside React state: bumping it on every pan frame re-rendered the
 * whole PriceChart. Overlays read it through the chart context provider
 * (`useSyncExternalStore`), and PriceChart's own coordinate effects subscribe
 * to it directly, so a viewport frame re-renders only what is positioned in
 * chart coordinates.
 */
export interface ChartViewportVersionStore {
  get(): number;
  subscribe(listener: () => void): () => void;
  bump(): void;
}

export function createChartViewportVersionStore(): ChartViewportVersionStore {
  let version = 0;
  const listeners = new Set<() => void>();
  return {
    get: () => version,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    bump() {
      version += 1;
      for (const listener of [...listeners]) listener();
    },
  };
}
