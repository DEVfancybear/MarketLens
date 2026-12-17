/**
 * Immutable same-time snapshots. Keep a single plain array of closed bars
 * and expose a new last value without copying the prefix on every quote.
 * Never chain views or infer a shared prefix from matching timestamps.
 * Consumers that transfer a snapshot across a worker boundary must use
 * Array.from first (structured clone does not support proxies).
 */
const bases = new WeakMap<readonly unknown[], readonly unknown[]>();

export function closedBars<T>(snapshot: readonly T[]): readonly T[] {
  return (bases.get(snapshot) as readonly T[] | undefined) ?? snapshot;
}

export function withFormingBar<T extends { time: number }>(snapshot: readonly T[], value: T): T[] {
  const base = closedBars(snapshot);
  const index = base.length - 1;
  if (index < 0 || base[index].time !== value.time) throw new Error("Expected an existing forming bar");
  const key = String(index);
  // Non-writable array elements cannot be overridden by a proxy.
  if (Object.getOwnPropertyDescriptor(base, key)?.writable !== true) {
    const copy = base.slice();
    copy[index] = value;
    return copy;
  }
  const view = new Proxy(base as T[], {
    get: (array, name, receiver) => name === key ? value : Reflect.get(array, name, receiver),
    getOwnPropertyDescriptor(array, name) {
      const descriptor = Reflect.getOwnPropertyDescriptor(array, name);
      return name === key ? { ...descriptor, value } : descriptor;
    },
    set: () => false,
    defineProperty: () => false,
    deleteProperty: () => false,
    preventExtensions: () => false,
    setPrototypeOf: () => false,
  });
  bases.set(view, base);
  return view;
}
