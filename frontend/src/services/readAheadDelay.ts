let openedOn: string | null = null;

/**
 * How long a chart rests before its neighbours are read ahead. The symbol the
 * page opens on waits for nothing but its own chart: the first click comes
 * soon, and it is one burst per visit. Later symbols keep `restMs`, or walking
 * through a watchlist would read every range of every row.
 */
export function readAheadDelay(symbol: string, restMs: number) {
  openedOn ??= symbol;
  return symbol === openedOn ? 0 : restMs;
}
