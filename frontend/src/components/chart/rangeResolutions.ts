import type { TimeNavigationResolution, TimeRangeShortcut } from "@/services/api/resources/timeNavigationApi";

const KEPT_RESOLUTIONS = 64;

/**
 * Where each date range starts, asked once per exchange day. Symbols read ahead
 * may be on another day (closed market, no quote yet), so a range keeps one
 * answer per day: a neighbour never drops the answer of the chart's own symbol.
 */
export function createRangeResolutions(
  resolve: (id: TimeRangeShortcut, anchor: number) => Promise<TimeNavigationResolution>,
) {
  const kept = new Map<string, Promise<TimeNavigationResolution>>();
  return (id: TimeRangeShortcut, day: string, anchor: number) => {
    const key = id + "/" + day;
    const known = kept.get(key);
    if (known) return known;
    // Shared by every pick of this range, so no single pick may abort it.
    const resolution = resolve(id, anchor);
    resolution.catch(() => {
      if (kept.get(key) === resolution) kept.delete(key);
    });
    kept.set(key, resolution);
    if (kept.size > KEPT_RESOLUTIONS) kept.delete(kept.keys().next().value!);
    return resolution;
  };
}
