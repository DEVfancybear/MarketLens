/**
 * Boot copy of the signed-in user's last server watchlists.
 *
 * Watchlists stay backend-owned: this copy is only painted between page load
 * and the workspace bootstrap (Firebase's user reload, `/auth/session` and
 * `/sync/bootstrap` took ~0.9 s on production before rows could show), so the
 * rows and their price stream start with the page. It is never sent back to
 * the server (`watchlistStore` blocks remote sync while it is on screen), the
 * bootstrap answer replaces it, and it is dropped when another account or no
 * account signs in. It is written only from lists the server returned.
 */

export const WATCHLIST_BOOT_CACHE_KEY = "marketlens.watchlistBootCache.v1";
/** Older copies are not worth painting: the server answer is moments away. */
export const WATCHLIST_BOOT_CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export interface WatchlistBootCache {
  uid: string;
  activeId: string;
  /** Raw lists; `watchlistStore` normalizes them like any other input. */
  lists: unknown[];
  savedAt: number;
}

export function serializeWatchlistBootCache(
  uid: string,
  lists: readonly unknown[],
  activeId: string,
  now: number,
): string {
  const cache: WatchlistBootCache = { uid, activeId, lists: [...lists], savedAt: now };
  return JSON.stringify(cache);
}

export function parseWatchlistBootCache(
  raw: string | null | undefined,
  now: number,
): WatchlistBootCache | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const cache = value as Partial<WatchlistBootCache>;
  if (typeof cache.uid !== "string" || !cache.uid) return null;
  if (typeof cache.activeId !== "string") return null;
  if (!Array.isArray(cache.lists) || cache.lists.length === 0) return null;
  if (typeof cache.savedAt !== "number" || !Number.isFinite(cache.savedAt)) return null;
  if (cache.savedAt > now || now - cache.savedAt > WATCHLIST_BOOT_CACHE_MAX_AGE_MS) {
    return null;
  }
  return { uid: cache.uid, activeId: cache.activeId, lists: cache.lists, savedAt: cache.savedAt };
}

type BootCacheStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function browserStorage(): BootCacheStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readWatchlistBootCache(
  now: number,
  storage: BootCacheStorage | null = browserStorage(),
): WatchlistBootCache | null {
  try {
    return parseWatchlistBootCache(storage?.getItem(WATCHLIST_BOOT_CACHE_KEY), now);
  } catch {
    return null;
  }
}

export function writeWatchlistBootCache(
  uid: string,
  lists: readonly unknown[],
  activeId: string,
  now: number,
  storage: BootCacheStorage | null = browserStorage(),
): void {
  try {
    storage?.setItem(
      WATCHLIST_BOOT_CACHE_KEY,
      serializeWatchlistBootCache(uid, lists, activeId, now),
    );
  } catch {
    // Quota or private mode: the page simply waits for the bootstrap.
  }
}

export function clearWatchlistBootCache(
  storage: BootCacheStorage | null = browserStorage(),
): void {
  try {
    storage?.removeItem(WATCHLIST_BOOT_CACHE_KEY);
  } catch {
    // Nothing to clear.
  }
}
