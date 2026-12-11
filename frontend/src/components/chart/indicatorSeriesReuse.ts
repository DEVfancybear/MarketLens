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
  nextKinds.forEach((kind, index) => {
    if (items[index] !== null) return;
    const found = pool.findIndex((entry, poolIndex) => !used.has(poolIndex) && entry.kind === kind);
    if (found < 0) return;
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
  const slots = paneSeries.flatMap((item, index) => (own.has(item) ? [index] : []));
  if (slots.length !== outputs.length) return [];
  const desired = [...paneSeries];
  slots.forEach((slot, index) => {
    desired[slot] = outputs[index];
  });
  const current = [...paneSeries];
  const moves: Array<{ item: T; order: number }> = [];
  for (let order = 0; order < desired.length; order += 1) {
    if (current[order] === desired[order]) continue;
    const from = current.indexOf(desired[order]);
    current.splice(from, 1);
    current.splice(order, 0, desired[order]);
    moves.push({ item: desired[order], order });
  }
  return moves;
}
