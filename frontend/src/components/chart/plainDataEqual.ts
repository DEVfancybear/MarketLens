/**
 * Deep equality for plain data (numbers, strings, booleans, null, arrays and
 * plain objects); functions and class instances compare by reference.
 *
 * Series primitives use it before `requestUpdate()`: in Lightweight Charts
 * 5.3 that is a full invalidation, and a full invalidation repaints every pane
 * twice (the paint resizes the panes, which invalidates again for the next
 * frame). An unchanged shape must not request one.
 */
export function plainDataEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let index = 0; index < a.length; index += 1) {
      if (!plainDataEqual(a[index], b[index])) return false;
    }
    return true;
  }
  if (Array.isArray(b)) return false;
  const prototypeA = Object.getPrototypeOf(a);
  if (prototypeA !== Object.prototype && prototypeA !== null) return false;
  if (Object.getPrototypeOf(b) !== prototypeA) return false;
  const keysA = Object.keys(a);
  if (keysA.length !== Object.keys(b).length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    if (!plainDataEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) return false;
  }
  return true;
}

/**
 * True when every option in `patch` already has that value in `current`
 * (`current` is an `options()` snapshot). Skips applyOptions calls that would
 * change nothing but still invalidate the whole chart.
 */
export function optionsContain(current: unknown, patch: unknown): boolean {
  if (typeof patch !== "object" || patch === null || Array.isArray(patch)) return plainDataEqual(current, patch);
  if (typeof current !== "object" || current === null) return false;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (!optionsContain((current as Record<string, unknown>)[key], value)) return false;
  }
  return true;
}
