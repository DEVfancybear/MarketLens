/**
 * Stale-write protection for watchlist layouts.
 *
 * Every edit PUTs the whole layout (symbols + sections) or PATCHes the name,
 * sharing or sort. The server keeps a `layoutVersion` per list; a write names
 * the version its copy was read at (`baseVersion`) and an older one is refused
 * with 409 plus the stored list, so a page open on another device can no
 * longer erase newer sections or undo a rename/sort made elsewhere. This
 * module holds the versions this page knows and recognises the 409; it has no
 * `@/` imports so node tests can load it.
 */

export const WATCHLIST_LAYOUT_CONFLICT_CODE = "watchlist_layout_conflict";

interface VersionedList {
  id?: unknown;
  layoutVersion?: unknown;
}

export class WatchlistLayoutVersions {
  private readonly versions = new Map<string, number>();
  private readonly conflicts = new Map<string, number>();

  /** Version this page's copy of the list was read at; undefined when the server sent none (older API). */
  get(listId: string): number | undefined {
    return this.versions.get(listId);
  }

  /** Records the version of a list the server returned. */
  remember(list: VersionedList | null | undefined): void {
    if (!list || typeof list.id !== "string") return;
    const version = list.layoutVersion;
    if (typeof version === "number" && Number.isSafeInteger(version)) {
      this.versions.set(list.id, version);
    } else {
      this.versions.delete(list.id);
    }
  }

  /**
   * Counts conflicts per list. A write captures it when queued and is dropped
   * if a conflict happened before it ran: it was made from the older copy.
   */
  conflictCount(listId: string): number {
    return this.conflicts.get(listId) ?? 0;
  }

  markConflict(listId: string): void {
    this.conflicts.set(listId, this.conflictCount(listId) + 1);
  }
}

/** 404 on a list write: the list no longer exists (deleted on another device). */
export function isListGoneError(error: unknown): boolean {
  return (
    !!error &&
    typeof error === "object" &&
    (error as { status?: unknown }).status === 404
  );
}

/** The stored list a 409 layout conflict carries, or null for any other error. */
export function layoutConflictWatchlist(error: unknown): VersionedList | null {
  if (!error || typeof error !== "object") return null;
  const candidate = error as { status?: unknown; code?: unknown; details?: unknown };
  if (candidate.status !== 409 || candidate.code !== WATCHLIST_LAYOUT_CONFLICT_CODE) {
    return null;
  }
  const details = candidate.details;
  if (!details || typeof details !== "object") return null;
  const watchlist = (details as { watchlist?: unknown }).watchlist;
  if (!watchlist || typeof watchlist !== "object") return null;
  return typeof (watchlist as VersionedList).id === "string"
    ? (watchlist as VersionedList)
    : null;
}
