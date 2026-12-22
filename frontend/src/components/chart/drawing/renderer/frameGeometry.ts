import type { ScreenProjector } from "../coordinates/screenAnchor";

/**
 * Geometry shared inside one paint. A paint projects every drawing twice with
 * the same coordinates, first for its culling box and then to render it, and a
 * third time for the hover halo. `oncePerFrame` keeps the first projection for
 * the rest of that paint.
 *
 * Only the projectors that the render loop opened the frame with take part.
 * Drawings in an indicator pane or anchored to the screen, hit tests and unit
 * tests bring their own projectors and always project afresh.
 */
interface GeometryFrame {
  toX: ScreenProjector;
  toY: ScreenProjector;
  values: Map<unknown, Map<object, unknown>>;
}

let frame: GeometryFrame | null = null;

/** Run one paint. The chart must not move or rescale inside `paint`. */
export function withGeometryFrame<T>(toX: ScreenProjector, toY: ScreenProjector, paint: () => T): T {
  const outer = frame;
  frame = { toX, toY, values: new Map() };
  try {
    return paint();
  } finally {
    frame = outer;
  }
}

/**
 * `project` computed at most once per source object and paint. The result is
 * shared: callers must not change it.
 */
export function oncePerFrame<K extends object, T>(
  project: (source: K, toX: ScreenProjector, toY: ScreenProjector) => T,
): (source: K, toX: ScreenProjector, toY: ScreenProjector) => T {
  return (source, toX, toY) => {
    if (!frame || frame.toX !== toX || frame.toY !== toY) return project(source, toX, toY);
    let results = frame.values.get(project) as Map<object, T> | undefined;
    if (!results) {
      results = new Map();
      frame.values.set(project, results);
    }
    if (results.has(source)) return results.get(source) as T;
    const result = project(source, toX, toY);
    results.set(source, result);
    return result;
  };
}
