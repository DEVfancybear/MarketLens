/**
 * Reuse of an indicator's Lightweight Charts series when its outputs change.
 *
 * Pine indicators that draw boxes (a box per day, per gap) name their
 * outputs after the box index (`bxHigh_35`, `stateful:box:122`), so every
 * interval switch or new box renamed them. PriceChart used to remove every
 * series of the indicator and add new ones, and removing / adding a series
 * rebuilds the chart's time scale: with all eight catalog indicators an
 * interval switch re-created 84-241 series in one frame. A series only has to
 * be re-created when its kind changes (line, histogram, baseline area, band
 * carrier); data, style and primitives are written again anyway.
 */

export interface ReusableSeries<T> {
  kind: string;
  item: T;
}

export interface IndicatorSeriesAssignment<T> {
  /** Series for every next output; null where a new one must be created. */
  items: Array<T | null>;
  /** True where the output keeps the very series it had at that index. */
  samePosition: boolean[];
  /** Series no output needs any more (kept as spares, not removed). */
  surplus: Array<ReusableSeries<T>>;
}

/**
 * Assigns existing series to the next outputs: first the series already at
 * the same index when its kind matches, then the first unused series of that
 * kind (current ones in order, then spares).
 */
export function assignIndicatorSeries<T>(
  current: ReadonlyArray<ReusableSeries<T>>,
  spares: ReadonlyArray<ReusableSeries<T>>,
  nextKinds: readonly string[],
): IndicatorSeriesAssignment<T> {
  const used = new Set<number>();
  const pool = [...current, ...spares];
  const items: Array<T | null> = nextKinds.map(() => null);
  const samePosition = nextKinds.map(() => false);
  nextKinds.forEach((kind, index) => {
    if (index < current.length && current[index].kind === kind) {
      items[index] = current[index].item;
      samePosition[index] = true;
      used.add(index);
    }
  });
  // Build stacks backwards so pop() preserves current-before-spare order.
  // Reserve all same-position matches first, including those later in the list.
  const available = new Map<string, number[]>();
  for (let index = pool.length - 1; index >= 0; index--) {
    if (used.has(index)) continue;
    const kind = pool[index].kind;
    const stack = available.get(kind);
    if (stack) stack.push(index);
    else available.set(kind, [index]);
  }
  nextKinds.forEach((kind, index) => {
    if (samePosition[index]) return;
    const found = available.get(kind)?.pop();
    if (found === undefined) return;
    used.add(found);
    items[index] = pool[found].item;
  });
  const surplus = pool.filter((_entry, poolIndex) => !used.has(poolIndex));
  return { items, samePosition, surplus };
}

/**
 * Moves that put an indicator's series back in output order (Pine paint
 * order) inside their pane, keeping the slots they hold. `paneSeries` is the
 * pane's series list (`IPaneApi.getSeries()`); each move is one
 * `setSeriesOrder(order)`, which removes the series and inserts it at
 * `order`, shifting the others. Placing slot by slot from the top keeps every
 * earlier slot in place, so the moves are applied in the order returned.
 */
export function seriesOrderMoves<T>(
  paneSeries: readonly T[],
  outputs: readonly T[],
): Array<{ item: T; order: number }> {
  const own = new Set(outputs);
  // Removing an item from the unplaced suffix preserves the relative order
  // of the rest. Its next head is the first original item not yet placed.
  // This simulates the exact same moves without indexOf/splice per slot.
  const placed = new Set<T>();
  const moves: Array<{ item: T; order: number }> = [];
  let head = 0;
  let output = 0;
  for (let order = 0; order < paneSeries.length; order++) {
    const original = paneSeries[order];
    const item = own.has(original) ? outputs[output++] : original;
    while (head < paneSeries.length && placed.has(paneSeries[head])) head++;
    if (paneSeries[head] !== item) moves.push({ item, order });
    placed.add(item);
  }
  return output === outputs.length ? moves : [];
}
