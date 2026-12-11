/**
 * Cross-device watchlist refresh.
 *
 * Watchlists are backend-owned, but a page read them only once, in the
 * workspace bootstrap. A tab left open on another computer kept showing its
 * old lists (no sections made elsewhere), and since every edit sends the
 * whole layout, its next edit wrote that old layout back over the newer one.
 * The page now re-reads the lists when it becomes visible or focused and
 * every `WATCHLIST_REFRESH_INTERVAL_MS` while visible; this module holds the
 * pure parts (what counts as a change, when to read) so they can be tested
 * without the store.
 */

/** Poll period while the page is visible (TradingView syncs lists across devices live). */
export const WATCHLIST_REFRESH_INTERVAL_MS = 30_000;
/** Focus and visibility events arrive in bursts: one read per this window. */
export const WATCHLIST_REFRESH_MIN_GAP_MS = 2_000;

interface ComparableSection {
  title: string;
  index: number;
}

export interface ComparableWatchlist {
  id: string;
  name: string;
  symbols: readonly string[];
  sections: readonly ComparableSection[];
  shared: boolean;
  sortKey: string;
  sortDir: string;
}

/**
 * Everything the server owns about the lists, in order. Section ids are left
 * out: a section made on this page keeps its local id until the next read,
 * and the server's id for the same divider must not count as a change.
 */
export function watchlistsSignature(
  lists: readonly ComparableWatchlist[],
  activeId: string,
): string {
  return JSON.stringify({
    activeId,
    lists: lists.map((list) => [
      list.id,
      list.name,
      list.shared,
      list.sortKey,
      list.sortDir,
      list.symbols,
      list.sections.map((section) => [section.title, section.index]),
    ]),
  });
}

/**
 * A read is due unless one is running or one started less than
 * `WATCHLIST_REFRESH_MIN_GAP_MS` ago. A hidden page is never read: the next
 * `visible` event reads it.
 */
export function shouldRefreshWatchlists(input: {
  now: number;
  lastStartedAt: number | null;
  inFlight: boolean;
  hidden: boolean;
}): boolean {
  if (input.hidden || input.inFlight) return false;
  if (input.lastStartedAt === null) return true;
  return input.now - input.lastStartedAt >= WATCHLIST_REFRESH_MIN_GAP_MS;
}
