"use client";
import { atom, useAtomValue, type Getter, type Setter } from "jotai";
import { getDefaultStore } from "jotai";
import { backendSessionAtom } from "@/store/authStore";
import { pushToastAtom } from "@/store/toastStore";
import { reportFrontendError } from "@/services/feedback/errorReporter";
import {
  createWatchlist as createRemoteWatchlist,
  deleteWatchlist as deleteRemoteWatchlist,
  listWatchlists as listRemoteWatchlists,
  replaceWatchlistLayout as replaceRemoteWatchlistLayout,
  setActiveWatchlist as setRemoteActiveWatchlist,
  updateWatchlist as updateRemoteWatchlist,
  type BackendWatchlist,
  type UpdateWatchlistPayload,
} from "@/services/api/resources/watchlistsApi";
import { getAllMarketSymbols, getMarketSymbol } from "@/services/market-data/symbols";
import { legacySymbolAliases } from "@/services/market-data/symbolAliases";
import { uid } from "@/utils/id";
import {
  clampSectionIndex,
  createWatchlistSection,
  materializeDisplayedSymbolOrder,
  moveSectionInList,
  moveDisplayedSymbolRelativeInList,
  moveSymbolInList,
  moveSymbolToSectionInList,
  moveSymbolToUnsectionedStartInList,
  normalizeSectionTitle,
  removeSectionFromList,
  removeSymbolFromList,
  renameSectionInList,
  sanitizeListForCatalog,
  type SectionInsertMode,
  type SymbolDropEdge,
  type WatchlistSectionMoveTarget,
} from "./watchlistLayout";
import { WatchlistSyncQueue } from "./watchlistSyncQueue";
import { createRemoteWatchlistLayoutPayload } from "./watchlistPersistence";
import { starterWatchlistSymbols } from "./watchlistDefaults";
import {
  WatchlistLayoutVersions,
  isListGoneError,
  layoutConflictWatchlist,
} from "./watchlistLayoutVersion";
import {
  shouldRefreshWatchlists,
  watchlistsSignature,
} from "./watchlistRemoteRefresh";
import {
  clearWatchlistBootCache,
  readWatchlistBootCache,
  writeWatchlistBootCache,
} from "./watchlistBootCache";

export type SortKey =
  | "manual"
  | "symbol"
  | "price"
  | "change"
  | "changeAbs"
  | "volume";
export type SortDir = "asc" | "desc";

export interface WatchlistSection {
  id: string;
  title: string;
  /**
   * Symbol insertion index. This keeps sections stable without changing the
   * public `watchlistSymbolsAtom` contract used by market-data subscriptions.
   */
  index: number;
}

export interface WatchlistList {
  id: string;
  name: string;
  symbols: string[];
  sections: WatchlistSection[];
  shared: boolean;
  sortKey: SortKey;
  sortDir: SortDir;
}

type SymbolUpdate = string[] | ((prev: string[]) => string[]);
type AddSectionPayload = string | { title: string; index?: number };
type MoveSymbolPayload = {
  ticker: string;
  index?: number;
  mode?: SectionInsertMode;
  targetSectionId?: string;
  targetTicker?: string;
  edge?: SymbolDropEdge;
  displayedOrder?: readonly string[];
  unsectionedStart?: boolean;
};
type MoveSectionPayload = {
  sectionId: string;
  target: WatchlistSectionMoveTarget;
  displayedOrder?: readonly string[];
};

const DEFAULT_LIST_ID = "default";
const remoteLayoutSyncQueue = new WatchlistSyncQueue();
const layoutVersions = new WatchlistLayoutVersions();

const DEFAULT_LIST: WatchlistList = {
  id: DEFAULT_LIST_ID,
  name: "Watchlist",
  symbols: [],
  sections: [],
  shared: false,
  // TradingView lists start unsorted (the user's own order, no column
  // highlighted); clicking a column header sorts it (measured 2026-12-09).
  sortKey: "manual",
  sortDir: "asc",
};

function cleanSortKey(input: unknown, fallback: SortKey = "manual"): SortKey {
  return input === "manual" ||
    input === "symbol" ||
    input === "price" ||
    input === "change" ||
    input === "changeAbs" ||
    input === "volume"
    ? input
    : fallback;
}

function cleanSortDir(input: unknown, fallback: SortDir = "asc"): SortDir {
  return input === "desc" || input === "asc" ? input : fallback;
}

function cleanSymbols(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const symbols: string[] = [];
  for (const value of input) {
    if (typeof value !== "string") continue;
    const symbol = value.trim().toUpperCase();
    if (!symbol || seen.has(symbol)) continue;
    seen.add(symbol);
    symbols.push(symbol);
  }
  return symbols;
}

function cleanSections(input: unknown, symbolCount: number): WatchlistSection[] {
  if (!Array.isArray(input)) return [];
  return input
    .map((section): WatchlistSection | null => {
      if (!section || typeof section !== "object") return null;
      const raw = section as Partial<WatchlistSection>;
      const title =
        typeof raw.title === "string" ? normalizeSectionTitle(raw.title) : "Section";
      const index =
        typeof raw.index === "number"
          ? clampSectionIndex(raw.index, symbolCount)
          : symbolCount;
      return {
        id: typeof raw.id === "string" && raw.id ? raw.id : uid("wl_section"),
        title,
        index,
      };
    })
    .filter((section): section is WatchlistSection => !!section)
    .sort((a, b) => a.index - b.index);
}

function normalizeList(input: unknown, fallback = DEFAULT_LIST): WatchlistList {
  if (!input || typeof input !== "object") return fallback;
  const raw = input as Partial<WatchlistList>;
  const symbols = cleanSymbols(raw.symbols);
  return {
    id: typeof raw.id === "string" && raw.id ? raw.id : uid("wl"),
    name:
      typeof raw.name === "string" && raw.name.trim()
        ? raw.name.trim().slice(0, 40)
        : fallback.name,
    symbols,
    sections: cleanSections(raw.sections, symbols.length),
    shared: raw.shared === true,
    sortKey: cleanSortKey(raw.sortKey, fallback.sortKey),
    sortDir: cleanSortDir(raw.sortDir, fallback.sortDir),
  };
}

function activeList(lists: WatchlistList[], activeId: string): WatchlistList {
  return lists.find((list) => list.id === activeId) ?? lists[0] ?? DEFAULT_LIST;
}

function persist(lists: WatchlistList[], activeId: string): void {
  void lists;
  void activeId;
  // Watchlists are backend-owned. Jotai keeps only an in-memory optimistic cache
  // so browser localStorage cannot become a stale second source of truth.
}

function updateActive(
  lists: WatchlistList[],
  activeId: string,
  updater: (list: WatchlistList) => WatchlistList,
): WatchlistList[] {
  const current = activeList(lists, activeId);
  return lists.map((list) => (list.id === current.id ? updater(list) : list));
}

export const watchlistListsAtom = atom<WatchlistList[]>([DEFAULT_LIST]);
/**
 * Firebase uid whose boot copy (`watchlistBootCache.ts`) is on screen instead
 * of a server answer. While set, nothing is synced to the server.
 */
export const watchlistBootCacheOwnerAtom = atom<string | null>(null);
/** Firebase uid whose server lists are in the atoms; their changes refresh the boot copy. */
export const watchlistServerOwnerAtom = atom<string | null>(null);
export const activeWatchlistIdAtom = atom<string>(DEFAULT_LIST_ID);
export const watchlistSortKeyAtom = atom<SortKey>(DEFAULT_LIST.sortKey);
export const watchlistSortDirAtom = atom<SortDir>("asc");

export const activeWatchlistAtom = atom((get) =>
  activeList(get(watchlistListsAtom), get(activeWatchlistIdAtom)),
);

export const watchlistSymbolsAtom = atom(
  (get) => get(activeWatchlistAtom).symbols,
  (get, set, update: SymbolUpdate) => {
    const activeId = get(activeWatchlistIdAtom);
    const current = get(activeWatchlistAtom);
    const nextSymbols = cleanSymbols(
      typeof update === "function" ? update(current.symbols) : update,
    );
    const lists = updateActive(get(watchlistListsAtom), activeId, (list) => ({
      ...list,
      symbols: nextSymbols,
      sections: list.sections.filter((section) => section.index <= nextSymbols.length),
    }));
    set(watchlistListsAtom, lists);
    persist(lists, activeId);
    const nextList = activeList(lists, activeId);

    runRemoteSync(get, set, "set symbols", async () => {
      await replaceRemoteLayoutFromLocal(get, set, nextList);
    });
  },
);

export const watchlistSectionsAtom = atom(
  (get) => get(activeWatchlistAtom).sections,
);

export const setActiveWatchlistAtom = atom(null, (get, set, listId: string) => {
  const lists = get(watchlistListsAtom);
  const nextActive = lists.some((list) => list.id === listId)
    ? listId
    : activeList(lists, get(activeWatchlistIdAtom)).id;
  set(activeWatchlistIdAtom, nextActive);
  const nextList = activeList(lists, nextActive);
  set(watchlistSortKeyAtom, nextList.sortKey);
  set(watchlistSortDirAtom, nextList.sortDir);
  persist(lists, nextActive);

  runRemoteSync(get, set, "set active list", async () => {
    await setRemoteActiveOrDrop(get, set, nextActive);
  });
});

function showDefaultList(set: Setter): void {
  set(watchlistListsAtom, [DEFAULT_LIST]);
  set(activeWatchlistIdAtom, DEFAULT_LIST_ID);
  set(watchlistSortKeyAtom, DEFAULT_LIST.sortKey);
  set(watchlistSortDirAtom, DEFAULT_LIST.sortDir);
}

/**
 * Runs once after mount. Paints the last signed-in user's server lists from
 * the boot copy so rows and their quote stream start with the page; the
 * workspace bootstrap replaces them (or drops them for another account).
 */
export const hydrateWatchlistAtom = atom(null, (_get, set) => {
  const cache = readWatchlistBootCache(Date.now());
  if (!cache) {
    set(watchlistBootCacheOwnerAtom, null);
    showDefaultList(set);
    return;
  }
  const lists = cache.lists.map((list) => normalizeList(list));
  const current = activeList(lists, cache.activeId);
  set(watchlistListsAtom, lists);
  set(activeWatchlistIdAtom, current.id);
  set(watchlistSortKeyAtom, current.sortKey);
  set(watchlistSortDirAtom, current.sortDir);
  set(watchlistBootCacheOwnerAtom, cache.uid);
});

/**
 * Another account (or none) signed in: drop the boot copy from the screen and
 * from storage. Lists the server already answered stay.
 */
export const discardWatchlistBootCacheAtom = atom(null, (get, set) => {
  set(watchlistServerOwnerAtom, null);
  clearWatchlistBootCache();
  if (get(watchlistBootCacheOwnerAtom) === null) return;
  set(watchlistBootCacheOwnerAtom, null);
  showDefaultList(set);
});

/** The lists on screen are now `uid`'s server answer: keep a boot copy of them. */
export const markWatchlistsServerOwnedAtom = atom(null, (get, set, uid: string) => {
  set(watchlistServerOwnerAtom, uid);
  writeWatchlistBootCache(uid, get(watchlistListsAtom), get(activeWatchlistIdAtom), Date.now());
});

/**
 * Refreshes the boot copy whenever the server-owned lists change (edits,
 * active list, sort). Returns the unsubscribe function.
 */
export function subscribeWatchlistBootCache(
  store: ReturnType<typeof getDefaultStore> = getDefaultStore(),
): () => void {
  const write = () => {
    const uid = store.get(watchlistServerOwnerAtom);
    if (!uid || store.get(watchlistBootCacheOwnerAtom) !== null) return;
    writeWatchlistBootCache(
      uid,
      store.get(watchlistListsAtom),
      store.get(activeWatchlistIdAtom),
      Date.now(),
    );
  };
  const unsubscribers = [
    store.sub(watchlistListsAtom, write),
    store.sub(activeWatchlistIdAtom, write),
  ];
  return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
}

type RemoteWatchlist = BackendWatchlist;

function remoteWatchlistToLocal(input: RemoteWatchlist): WatchlistList {
  const fallback: WatchlistList = {
    ...DEFAULT_LIST,
    id: input.id || uid("wl"),
    name: input.name || DEFAULT_LIST.name,
  };
  return normalizeList(
    {
      id: input.id,
      name: input.name,
      symbols: input.symbols ?? [],
      sections: input.sections ?? [],
      shared: input.shared === true,
      sortKey: input.sortKey,
      sortDir: input.sortDir,
    },
    fallback,
  );
}

const EMPTY_REMOTE_LIST: WatchlistList = {
  ...DEFAULT_LIST,
  symbols: [],
  sections: [],
};

function isRemoteSyncEnabled(get: Getter): boolean {
  // A boot copy on screen is not the server's answer yet: never write it back.
  return get(backendSessionAtom) && get(watchlistBootCacheOwnerAtom) === null;
}

export function isServerWatchlistId(id: string): boolean {
  return id !== DEFAULT_LIST_ID && !id.startsWith("wl");
}

function logRemoteSyncError(action: string, error: unknown): void {
  reportFrontendError(error, {
    title: "Watchlist sync failed",
    logPrefix: `Watchlist sync failed (${action})`,
  });
}

/**
 * Local writes started (`localWriteGeneration`) and still running
 * (`localWritesInFlight`). A server read that overlaps either is older than
 * the screen and is dropped (`refreshRemoteWatchlistsAtom`).
 */
let localWriteGeneration = 0;
let localWritesInFlight = 0;

function runRemoteSync(
  get: Getter,
  _set: Setter,
  action: string,
  work: () => Promise<unknown>,
): void {
  if (!isRemoteSyncEnabled(get)) return;
  localWriteGeneration += 1;
  localWritesInFlight += 1;
  void work()
    .catch((error) => logRemoteSyncError(action, error))
    .finally(() => {
      localWritesInFlight -= 1;
    });
}

function currentCatalogSet(): Set<string> {
  return new Set(getAllMarketSymbols().map((symbol) => symbol.id.toUpperCase()));
}

function sanitizeListsForCatalog(
  lists: WatchlistList[],
  catalogSymbols: ReadonlySet<string>,
): WatchlistList[] {
  return lists.map((list) =>
    sanitizeListForCatalog(list, catalogSymbols, legacySymbolAliases()),
  );
}

function listLayoutChanged(a: WatchlistList, b: WatchlistList): boolean {
  return (
    a.symbols.join("\0") !== b.symbols.join("\0") ||
    JSON.stringify(createRemoteWatchlistLayoutPayload(a).sections) !==
      JSON.stringify(createRemoteWatchlistLayoutPayload(b).sections)
  );
}

function syncSanitizedRemoteLayouts(
  get: Getter,
  set: Setter,
  previous: WatchlistList[],
  next: WatchlistList[],
  action: string,
): void {
  runRemoteSync(get, set, action, async () => {
    for (const list of next) {
      if (!isServerWatchlistId(list.id)) continue;
      const before = previous.find((item) => item.id === list.id);
      if (before && !listLayoutChanged(before, list)) continue;
      await replaceRemoteLayoutFromLocal(get, set, list);
    }
  });
}

async function replaceRemoteLayoutFromLocal(
  get: Getter,
  set: Setter,
  list: WatchlistList,
): Promise<void> {
  if (!isServerWatchlistId(list.id)) return;
  const payload = createRemoteWatchlistLayoutPayload(list);
  await writeListAtVersion(get, set, list.id, (baseVersion) =>
    replaceRemoteWatchlistLayout(
      list.id,
      baseVersion === undefined ? payload : { ...payload, baseVersion },
    ),
  );
}

/** Rename, sharing or sort of a server list, checked against its version like a layout write. */
async function updateRemoteListFromLocal(
  get: Getter,
  set: Setter,
  listId: string,
  patch: UpdateWatchlistPayload,
): Promise<void> {
  if (!isServerWatchlistId(listId)) return;
  await writeListAtVersion(get, set, listId, (baseVersion) =>
    updateRemoteWatchlist(
      listId,
      baseVersion === undefined ? patch : { ...patch, baseVersion },
    ),
  );
}

/**
 * Every write to one server list (layout, rename, sharing, sort, delete) runs in that
 * list's queue and names the version this page read (`baseVersion`), so the
 * server refuses it with 409 when another device changed the list meanwhile.
 * Serializing them also keeps this page from conflicting with itself: each
 * write starts from the version the previous one returned.
 */
async function writeListAtVersion(
  get: Getter,
  set: Setter,
  listId: string,
  send: (baseVersion: number | undefined) => Promise<RemoteWatchlist | null>,
  restoreAt?: number,
): Promise<boolean> {
  const conflictsWhenQueued = layoutVersions.conflictCount(listId);
  let applied = false;
  await remoteLayoutSyncQueue.enqueue(listId, async () => {
    // A conflict while this write waited showed the server's list: this
    // write was made from the older copy and would overwrite it.
    if (layoutVersions.conflictCount(listId) !== conflictsWhenQueued) return;
    try {
      const saved = await send(layoutVersions.get(listId));
      if (saved) layoutVersions.remember(saved);
      applied = true;
    } catch (error) {
      if (isListGoneError(error)) {
        dropListDeletedElsewhere(get, set, listId);
        return;
      }
      const stored = layoutConflictWatchlist(error);
      if (!stored) throw error;
      layoutVersions.markConflict(listId);
      showStoredListAfterConflict(get, set, stored as RemoteWatchlist, restoreAt);
    }
  });
  return applied;
}

async function setRemoteActiveOrDrop(
  get: Getter,
  set: Setter,
  listId: string,
): Promise<void> {
  if (!isServerWatchlistId(listId)) return;
  try {
    await setRemoteActiveWatchlist(listId);
  } catch (error) {
    if (!isListGoneError(error)) throw error;
    dropListDeletedElsewhere(get, set, listId);
  }
}

/**
 * The server answered 404 for a list: another device deleted it. Drop it here
 * too, with the writes still queued for it, and say so, instead of reporting a
 * sync error and showing the list until the next refresh. When it was the
 * active list, the first list becomes active, as the server does
 * (`watchlist_preferences` falls back to the first list by position).
 */
function dropListDeletedElsewhere(get: Getter, set: Setter, listId: string): void {
  layoutVersions.markConflict(listId);
  layoutVersions.remember({ id: listId });
  const lists = get(watchlistListsAtom);
  const removed = lists.find((list) => list.id === listId);
  // Not shown: this page deleted it as well, nothing to tell.
  if (!removed) return;
  const remaining = lists.filter((list) => list.id !== listId);
  const nextLists = remaining.length ? remaining : [EMPTY_REMOTE_LIST];
  const currentActiveId = get(activeWatchlistIdAtom);
  const nextActiveId = currentActiveId === listId ? nextLists[0].id : currentActiveId;
  set(watchlistListsAtom, nextLists);
  set(activeWatchlistIdAtom, nextActiveId);
  const nextActive = activeList(nextLists, nextActiveId);
  set(watchlistSortKeyAtom, nextActive.sortKey);
  set(watchlistSortDirAtom, nextActive.sortDir);
  persist(nextLists, nextActiveId);
  set(pushToastAtom, {
    title: "Watchlist deleted on another device",
    message: `"${removed.name}" was deleted there; your last change to it was not saved.`,
    variant: "warn",
  });
}

/**
 * Another device changed the list since this page read it: show the stored
 * list (the server refused this page's older layout) and say so.
 */
function showStoredListAfterConflict(
  get: Getter,
  set: Setter,
  stored: RemoteWatchlist,
  /** Where a list this page deleted goes back (the server kept it). */
  restoreAt?: number,
): void {
  layoutVersions.remember(stored);
  const lists = get(watchlistListsAtom);
  const shown = lists.some((list) => list.id === stored.id);
  if (!shown && restoreAt === undefined) return;
  const local = remoteWatchlistToLocal(stored);
  const catalogSymbols = currentCatalogSet();
  const [next] = catalogSymbols.size
    ? sanitizeListsForCatalog([local], catalogSymbols)
    : [local];
  const nextLists = shown
    ? lists.map((list) => (list.id === stored.id ? next : list))
    : [
        ...lists.slice(0, restoreAt),
        next,
        ...lists.slice(restoreAt),
      ];
  const activeId = get(activeWatchlistIdAtom);
  set(watchlistListsAtom, nextLists);
  if (activeId === next.id) {
    set(watchlistSortKeyAtom, next.sortKey);
    set(watchlistSortDirAtom, next.sortDir);
  }
  persist(nextLists, activeId);
  set(pushToastAtom, {
    title: "Watchlist changed on another device",
    message: shown
      ? `"${next.name}" now shows the saved version; your last change to it was not saved.`
      : `"${next.name}" was changed there, so it was not deleted.`,
    variant: "warn",
  });
}

async function replaceLocalListWithRemote(
  get: Getter,
  set: Setter,
  localId: string,
  remote: RemoteWatchlist,
): Promise<WatchlistList | null> {
  const lists = get(watchlistListsAtom);
  const activeId = get(activeWatchlistIdAtom);
  const local = lists.find((list) => list.id === localId);
  if (!local) return null;

  const nextList: WatchlistList = {
    ...local,
    id: remote.id,
    name: remote.name || local.name,
    // A list the server has just created only carries the server's default
    // sort ('symbol'); keep the local choice and push it below.
    sortKey: local.sortKey,
    sortDir: local.sortDir,
  };
  const nextLists = lists.map((list) => (list.id === localId ? nextList : list));
  const nextActiveId = activeId === localId ? nextList.id : activeId;
  set(watchlistListsAtom, nextLists);
  set(activeWatchlistIdAtom, nextActiveId);
  if (nextActiveId === nextList.id) {
    set(watchlistSortKeyAtom, nextList.sortKey);
    set(watchlistSortDirAtom, nextList.sortDir);
  }
  persist(nextLists, nextActiveId);
  return nextList;
}

async function createRemoteListFromLocal(
  get: Getter,
  set: Setter,
  localId: string,
  name: string,
): Promise<string> {
  const remote = await createRemoteWatchlist(name);
  layoutVersions.remember(remote);
  const synced = await replaceLocalListWithRemote(get, set, localId, remote);
  if (!synced) return remote.id;
  await replaceRemoteLayoutFromLocal(get, set, synced);
  if (synced.sortKey !== remote.sortKey || synced.sortDir !== remote.sortDir) {
    await updateRemoteListFromLocal(get, set, synced.id, {
      sortKey: synced.sortKey,
      sortDir: synced.sortDir,
    });
  }
  if (get(activeWatchlistIdAtom) === synced.id) {
    await setRemoteActiveOrDrop(get, set, synced.id);
  }
  return synced.id;
}

export const applyRemoteWatchlistsAtom = atom(
  null,
  (get, set, payload: unknown, keepSelection?: boolean) => {
    if (!Array.isArray(payload)) return;
    // The server answer replaces any boot copy before its sanitize sync runs.
    set(watchlistBootCacheOwnerAtom, null);

    const { rawLists, lists, activeId, catalogKnown } = readRemoteWatchlists(
      get,
      payload,
      keepSelection,
    );
    rememberLayoutVersions(payload);
    set(watchlistListsAtom, lists);
    set(activeWatchlistIdAtom, activeId);
    const nextActiveList = activeList(lists, activeId);
    set(watchlistSortKeyAtom, nextActiveList.sortKey);
    set(watchlistSortDirAtom, nextActiveList.sortDir);
    persist(lists, activeId);
    if (catalogKnown) {
      syncSanitizedRemoteLayouts(
        get,
        set,
        rawLists,
        lists,
        "sanitize remote watchlist symbols",
      );
    }
  },
);

/**
 * Turns a server answer into the lists the screen shows: the order, catalog
 * sanitizing and active list `applyRemoteWatchlistsAtom` applies. Shared with
 * the cross-device refresh so it compares like with like.
 */
function readRemoteWatchlists(
  get: Getter,
  payload: readonly unknown[],
  /** Keep the list on screen instead of the account's last active one. */
  keepSelection = false,
): {
  rawLists: WatchlistList[];
  lists: WatchlistList[];
  activeId: string;
  catalogKnown: boolean;
} {
  const remoteLists = payload
    .filter((item): item is RemoteWatchlist => {
      return (
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as RemoteWatchlist).id === "string" &&
        typeof (item as RemoteWatchlist).name === "string"
      );
    })
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map((item) => remoteWatchlistToLocal(item));

  const rawLists = remoteLists.length
    ? remoteLists
    : [EMPTY_REMOTE_LIST];
  const catalogSymbols = currentCatalogSet();
  const lists = catalogSymbols.size
    ? sanitizeListsForCatalog(rawLists, catalogSymbols)
    : rawLists;

  const previousActiveId = get(activeWatchlistIdAtom);
  const remoteActive = payload.find(
    (item): item is RemoteWatchlist =>
      Boolean(item) &&
      typeof item === "object" &&
      (item as RemoteWatchlist).active === true &&
      typeof (item as RemoteWatchlist).id === "string",
  );
  const previousExists = lists.some((list) => list.id === previousActiveId);
  const activeId = remoteActive?.id && !(keepSelection && previousExists)
    ? remoteActive.id
    : previousExists
    ? previousActiveId
    : lists[0].id;
  return { rawLists, lists, activeId, catalogKnown: catalogSymbols.size > 0 };
}

function rememberLayoutVersions(payload: readonly unknown[]): void {
  for (const item of payload) {
    if (item && typeof item === "object") {
      layoutVersions.remember(item as RemoteWatchlist);
    }
  }
}

let refreshInFlight = false;
let refreshStartedAt: number | null = null;

/**
 * Re-reads the server's lists (another device may have changed them) and
 * shows them when they differ from the screen. Skipped while the boot copy is
 * on screen, before the bootstrap, or while a local write runs; a read that a
 * local write overlapped is dropped, the next read picks the result up.
 */
export const refreshRemoteWatchlistsAtom = atom(
  null,
  async (
    get,
    set,
    // A saved layout has its own watchlist: another page's choice must not replace it.
    input: { hidden: boolean; now: number; keepSelection?: boolean },
  ) => {
    if (!isRemoteSyncEnabled(get) || get(watchlistServerOwnerAtom) === null) return;
    if (localWritesInFlight > 0) return;
    if (
      !shouldRefreshWatchlists({
        now: input.now,
        lastStartedAt: refreshStartedAt,
        inFlight: refreshInFlight,
        hidden: input.hidden,
      })
    ) {
      return;
    }
    refreshInFlight = true;
    refreshStartedAt = input.now;
    const generation = localWriteGeneration;
    const owner = get(watchlistServerOwnerAtom);
    try {
      const payload = await listRemoteWatchlists();
      if (!Array.isArray(payload)) return;
      if (localWriteGeneration !== generation || localWritesInFlight > 0) return;
      if (get(watchlistServerOwnerAtom) !== owner || !isRemoteSyncEnabled(get)) return;
      const next = readRemoteWatchlists(get, payload, input.keepSelection);
      const current = watchlistsSignature(
        get(watchlistListsAtom),
        get(activeWatchlistIdAtom),
      );
      if (watchlistsSignature(next.lists, next.activeId) === current) {
        // Same lists, maybe a newer version (an edit undone elsewhere): the
        // next write must name it.
        rememberLayoutVersions(payload);
        return;
      }
      set(applyRemoteWatchlistsAtom, payload, input.keepSelection);
    } catch (error) {
      // A missed read is retried on the next focus or interval; no toast.
      console.warn("Watchlist refresh failed", error);
    } finally {
      refreshInFlight = false;
    }
  },
);

export const sanitizeWatchlistsForCatalogAtom = atom(
  null,
  (get, set, catalogSymbolIds: readonly string[] | ReadonlySet<string>) => {
    const catalogSymbols = new Set(
      [...catalogSymbolIds].map((symbol) => symbol.trim().toUpperCase()),
    );
    if (!catalogSymbols.size) return;

    const previous = get(watchlistListsAtom);
    const lists = sanitizeListsForCatalog(previous, catalogSymbols);
    if (lists.every((list, index) => !listLayoutChanged(previous[index], list))) {
      return;
    }

    const activeId = get(activeWatchlistIdAtom);
    set(watchlistListsAtom, lists);
    const nextActive = activeList(lists, activeId);
    set(watchlistSortKeyAtom, nextActive.sortKey);
    set(watchlistSortDirAtom, nextActive.sortDir);
    persist(lists, activeId);
    syncSanitizedRemoteLayouts(
      get,
      set,
      previous,
      lists,
      "sanitize catalog symbols",
    );
  },
);

/**
 * Fills the only, still empty watchlist with the starter symbols (anonymous
 * visitor, or the list the bootstrap has just created for a new account). A
 * list the user emptied later is never refilled: callers run this once, at
 * those two moments.
 */
export const seedStarterWatchlistAtom = atom(null, (get, set) => {
  const lists = get(watchlistListsAtom);
  if (lists.length !== 1) return;
  const symbols = starterWatchlistSymbols(lists[0], currentCatalogSet());
  if (!symbols) return;
  const activeId = get(activeWatchlistIdAtom);
  const nextList: WatchlistList = { ...lists[0], symbols };
  set(watchlistListsAtom, [nextList]);
  persist([nextList], activeId);
  runRemoteSync(get, set, "seed starter symbols", async () => {
    await replaceRemoteLayoutFromLocal(get, set, nextList);
  });
});

export const addWatchlistSymbolAtom = atom(null, (get, set, ticker: string) => {
  const symbol = ticker.trim().toUpperCase();
  if (!getMarketSymbol(symbol)) return;
  const symbols = get(watchlistSymbolsAtom);
  if (symbols.includes(symbol)) return;
  const activeId = get(activeWatchlistIdAtom);
  const lists = updateActive(get(watchlistListsAtom), activeId, (list) => ({
    ...list,
    symbols: [...list.symbols, symbol],
  }));
  set(watchlistListsAtom, lists);
  persist(lists, activeId);
  const nextList = activeList(lists, activeId);

  runRemoteSync(get, set, "add symbol", async () => {
    await replaceRemoteLayoutFromLocal(get, set, nextList);
  });
});

export const removeWatchlistSymbolAtom = atom(
  null,
  (get, set, ticker: string) => {
    const symbol = ticker.trim().toUpperCase();
    const current = get(activeWatchlistAtom);
    if (!current.symbols.includes(symbol)) return;
    const activeId = get(activeWatchlistIdAtom);
    const lists = updateActive(get(watchlistListsAtom), activeId, (list) =>
      removeSymbolFromList(list, symbol),
    );
    set(watchlistListsAtom, lists);
    persist(lists, activeId);
    const nextList = activeList(lists, activeId);

    runRemoteSync(get, set, "remove symbol", async () => {
      await replaceRemoteLayoutFromLocal(get, set, nextList);
    });
  },
);

export const renameWatchlistAtom = atom(null, (get, set, name: string) => {
  const nextName = name.trim().slice(0, 40);
  if (!nextName) return;
  const current = get(activeWatchlistAtom);
  const activeId = get(activeWatchlistIdAtom);
  const lists = updateActive(get(watchlistListsAtom), activeId, (list) => ({
    ...list,
    name: nextName,
  }));
  set(watchlistListsAtom, lists);
  persist(lists, activeId);

  runRemoteSync(get, set, "rename list", async () => {
    await updateRemoteListFromLocal(get, set, current.id, { name: nextName });
  });
});

export const setWatchlistSharedAtom = atom(
  null,
  (get, set, shared?: boolean) => {
    const activeId = get(activeWatchlistIdAtom);
    const current = get(activeWatchlistAtom);
    const nextShared = shared ?? !current.shared;
    const lists = updateActive(get(watchlistListsAtom), activeId, (list) => ({
      ...list,
      shared: nextShared,
    }));
    set(watchlistListsAtom, lists);
    persist(lists, activeId);

    runRemoteSync(get, set, "set shared", async () => {
      await updateRemoteListFromLocal(get, set, current.id, { shared: nextShared });
    });
  },
);

export const copyWatchlistAtom = atom(null, (
  get,
  set,
  name?: string,
  onSynced?: (serverId: string | null, copyId: string) => void,
) => {
  const current = get(activeWatchlistAtom);
  const copy: WatchlistList = {
    ...current,
    id: uid("wl"),
    name: (name?.trim() || `${current.name} copy`).slice(0, 40),
    shared: false,
    sortKey: current.sortKey,
    sortDir: current.sortDir,
    sections: current.sections.map((section) => ({
      ...section,
      id: uid("wl_section"),
    })),
  };
  const lists = [...get(watchlistListsAtom), copy];
  set(watchlistListsAtom, lists);
  set(activeWatchlistIdAtom, copy.id);
  set(watchlistSortKeyAtom, copy.sortKey);
  set(watchlistSortDirAtom, copy.sortDir);
  persist(lists, copy.id);

  runRemoteSync(get, set, "copy list", async () => {
    try {
      const serverId = await createRemoteListFromLocal(get, set, copy.id, copy.name);
      onSynced?.(serverId, copy.id);
    } catch (error) {
      onSynced?.(null, copy.id);
      throw error;
    }
  });
});

/** "Name", or "Name 2", "Name 3"… when a list already has it. */
function freeWatchlistName(lists: readonly WatchlistList[], wanted: string): string {
  const taken = new Set(lists.map((list) => list.name.toLowerCase()));
  for (let index = 1; ; index += 1) {
    const suffix = index === 1 ? "" : ` ${index}`;
    const name = `${wanted.trim().slice(0, 40 - suffix.length)}${suffix}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

/**
 * Copies the list on screen for a saved layout, shows the copy and returns its
 * server id. Null when the server refused it: the original is shown again.
 */
export const copyWatchlistForLayoutAtom = atom(
  null,
  async (get, set, layoutName: string): Promise<string | null> => {
    if (!isRemoteSyncEnabled(get)) return null;
    const source = get(activeWatchlistAtom);
    const name = freeWatchlistName(get(watchlistListsAtom), layoutName || source.name);
    return new Promise((resolve) => {
      set(copyWatchlistAtom, name, (serverId, copyId) => {
        if (serverId === null) {
          const lists = get(watchlistListsAtom).filter((list) => list.id !== copyId);
          set(watchlistListsAtom, lists);
          if (get(activeWatchlistIdAtom) === copyId) {
            const shown = activeList(lists, source.id);
            set(activeWatchlistIdAtom, shown.id);
            set(watchlistSortKeyAtom, shown.sortKey);
            set(watchlistSortDirAtom, shown.sortDir);
          }
        }
        resolve(serverId);
      });
    });
  },
);

export const createWatchlistAtom = atom(null, (get, set, name?: string) => {
  const list: WatchlistList = {
    id: uid("wl"),
    name: (name?.trim() || "Untitled list").slice(0, 40),
    symbols: [],
    sections: [],
    shared: false,
    sortKey: DEFAULT_LIST.sortKey,
    sortDir: DEFAULT_LIST.sortDir,
  };
  const lists = [...get(watchlistListsAtom), list];
  set(watchlistListsAtom, lists);
  set(activeWatchlistIdAtom, list.id);
  set(watchlistSortKeyAtom, list.sortKey);
  set(watchlistSortDirAtom, list.sortDir);
  persist(lists, list.id);

  runRemoteSync(get, set, "create list", async () => {
    await createRemoteListFromLocal(get, set, list.id, list.name);
  });
});

/**
 * "Upload list…": one new list with its symbols and sections, created and
 * synced in a single step (sections start at the symbol count reached when
 * their `###` line was read).
 */
export const importWatchlistAtom = atom(
  null,
  (
    get,
    set,
    payload: {
      name: string;
      items: ({ kind: "section"; title: string } | { kind: "symbol"; symbol: string })[];
    },
  ) => {
    const symbols: string[] = [];
    const sections: WatchlistSection[] = [];
    for (const item of payload.items) {
      if (item.kind === "symbol") {
        const symbol = item.symbol.trim().toUpperCase();
        if (getMarketSymbol(symbol) && !symbols.includes(symbol)) symbols.push(symbol);
        continue;
      }
      const label = normalizeSectionTitle(item.title);
      if (label) sections.push(createWatchlistSection(label, symbols.length, symbols.length));
    }
    const list: WatchlistList = {
      id: uid("wl"),
      name: (payload.name.trim() || "Untitled list").slice(0, 40),
      symbols,
      sections,
      shared: false,
      sortKey: "manual",
      sortDir: "asc",
    };
    const lists = [...get(watchlistListsAtom), list];
    set(watchlistListsAtom, lists);
    set(activeWatchlistIdAtom, list.id);
    set(watchlistSortKeyAtom, list.sortKey);
    set(watchlistSortDirAtom, list.sortDir);
    persist(lists, list.id);

    runRemoteSync(get, set, "upload list", async () => {
      await createRemoteListFromLocal(get, set, list.id, list.name);
    });
  },
);

export const removeWatchlistAtom = atom(null, (get, set, listId: string) => {
  const lists = get(watchlistListsAtom);
  if (lists.length <= 1) return;
  const target = lists.find((list) => list.id === listId);
  if (!target) return;

  const targetIndex = lists.findIndex((list) => list.id === listId);
  const nextLists = lists.filter((list) => list.id !== listId);
  const currentActiveId = get(activeWatchlistIdAtom);
  const fallbackIndex = Math.min(targetIndex, nextLists.length - 1);
  const nextActiveId =
    currentActiveId === listId
      ? nextLists[Math.max(0, fallbackIndex)].id
      : currentActiveId;

  set(watchlistListsAtom, nextLists);
  set(activeWatchlistIdAtom, nextActiveId);
  const nextActiveList = activeList(nextLists, nextActiveId);
  set(watchlistSortKeyAtom, nextActiveList.sortKey);
  set(watchlistSortDirAtom, nextActiveList.sortDir);
  persist(nextLists, nextActiveId);

  runRemoteSync(get, set, "delete list", async () => {
    if (!isServerWatchlistId(target.id)) return;
    // Queued after this list's pending writes and checked against its
    // version: a list changed on another device is kept and shown again.
    const deleted = await writeListAtVersion(
      get,
      set,
      target.id,
      async (baseVersion) => {
        await deleteRemoteWatchlist(target.id, baseVersion);
        return null;
      },
      targetIndex,
    );
    if (!deleted) return;
    await setRemoteActiveOrDrop(get, set, nextActiveId);
  });
});

export const clearWatchlistAtom = atom(null, (get, set) => {
  const activeId = get(activeWatchlistIdAtom);
  const lists = updateActive(get(watchlistListsAtom), activeId, (list) => ({
    ...list,
    symbols: [],
    sections: [],
  }));
  set(watchlistListsAtom, lists);
  persist(lists, activeId);
  const nextList = activeList(lists, activeId);

  runRemoteSync(get, set, "clear list", async () => {
    await replaceRemoteLayoutFromLocal(get, set, nextList);
  });
});

export const addWatchlistSectionAtom = atom(
  null,
  (get, set, payload: AddSectionPayload) => {
    const title = typeof payload === "string" ? payload : payload.title;
    const label = normalizeSectionTitle(title);
    if (!label) return;
    const activeId = get(activeWatchlistIdAtom);
    const current = get(activeWatchlistAtom);
    const requestedIndex =
      typeof payload === "string" ? undefined : payload.index;
    const index =
      typeof requestedIndex === "number" && Number.isFinite(requestedIndex)
        ? clampSectionIndex(requestedIndex, current.symbols.length)
        : current.symbols.length;
    const lists = updateActive(get(watchlistListsAtom), activeId, (list) => ({
      ...list,
      sections: [
        ...list.sections,
        createWatchlistSection(label, index, list.symbols.length),
      ],
    }));
    set(watchlistListsAtom, lists);
    persist(lists, activeId);
    const nextList = activeList(lists, activeId);

    runRemoteSync(get, set, "add section", async () => {
      await replaceRemoteLayoutFromLocal(get, set, nextList);
    });
  },
);

export const renameWatchlistSectionAtom = atom(
  null,
  (get, set, sectionId: string, title: string) => {
    const activeId = get(activeWatchlistIdAtom);
    const lists = updateActive(get(watchlistListsAtom), activeId, (list) =>
      renameSectionInList(list, sectionId, title),
    );
    set(watchlistListsAtom, lists);
    persist(lists, activeId);
    const nextList = activeList(lists, activeId);

    runRemoteSync(get, set, "rename section", async () => {
      await replaceRemoteLayoutFromLocal(get, set, nextList);
    });
  },
);

export const removeWatchlistSectionAtom = atom(
  null,
  (get, set, sectionId: string) => {
    const activeId = get(activeWatchlistIdAtom);
    const lists = updateActive(get(watchlistListsAtom), activeId, (list) =>
      removeSectionFromList(list, sectionId),
    );
    set(watchlistListsAtom, lists);
    persist(lists, activeId);
    const nextList = activeList(lists, activeId);

    runRemoteSync(get, set, "remove section", async () => {
      await replaceRemoteLayoutFromLocal(get, set, nextList);
    });
  },
);

export const moveWatchlistSymbolAtom = atom(
  null,
  (get, set, payload: MoveSymbolPayload) => {
    const activeId = get(activeWatchlistIdAtom);
    const lists = updateActive(get(watchlistListsAtom), activeId, (list) => {
      const baseline = materializeDisplayedSymbolOrder(list, payload.displayedOrder);
      const moved = payload.unsectionedStart
        ? moveSymbolToUnsectionedStartInList(baseline, payload.ticker)
        : payload.targetSectionId
          ? moveSymbolToSectionInList(
              baseline,
              payload.ticker,
              payload.targetSectionId,
              payload.mode,
            )
          : payload.targetTicker && payload.edge
            ? moveDisplayedSymbolRelativeInList(
                list,
                payload.ticker,
                payload.targetTicker,
                payload.edge,
                payload.displayedOrder ?? list.symbols,
              )
            : moveSymbolInList(
                baseline,
                payload.ticker,
                payload.index ?? 0,
                payload.mode,
              );
      return { ...moved, sortKey: "manual", sortDir: "asc" };
    });
    set(watchlistListsAtom, lists);
    set(watchlistSortKeyAtom, "manual");
    set(watchlistSortDirAtom, "asc");
    persist(lists, activeId);
    const nextList = activeList(lists, activeId);

    runRemoteSync(get, set, "move symbol", async () => {
      await replaceRemoteLayoutFromLocal(get, set, nextList);
    });
  },
);

export const moveWatchlistSectionAtom = atom(
  null,
  (get, set, payload: MoveSectionPayload) => {
    const activeId = get(activeWatchlistIdAtom);
    const lists = updateActive(get(watchlistListsAtom), activeId, (list) => {
      const baseline = materializeDisplayedSymbolOrder(list, payload.displayedOrder);
      const moved = moveSectionInList(baseline, payload.sectionId, payload.target);
      return { ...moved, sortKey: "manual", sortDir: "asc" };
    });
    set(watchlistListsAtom, lists);
    set(watchlistSortKeyAtom, "manual");
    set(watchlistSortDirAtom, "asc");
    persist(lists, activeId);
    const nextList = activeList(lists, activeId);

    runRemoteSync(get, set, "move section", async () => {
      await replaceRemoteLayoutFromLocal(get, set, nextList);
    });
  },
);

/**
 * Column-header sort cycle: ascending, descending, then back to the list's
 * custom order (the watchlist has no separate "Sort by" menu, as on
 * TradingView, so the header is the only way back to manual order).
 */
export const setWatchlistSortAtom = atom(null, (get, set, requested: SortKey) => {
  const curKey = get(watchlistSortKeyAtom);
  const curDir = get(watchlistSortDirAtom);
  const key: SortKey =
    requested !== "manual" && curKey === requested && curDir === "desc"
      ? "manual"
      : requested;
  const nextDir: SortDir =
    key === "manual" ? "asc" : curKey === key && curDir === "asc" ? "desc" : "asc";
  const activeId = get(activeWatchlistIdAtom);
  const current = get(activeWatchlistAtom);
  set(watchlistSortKeyAtom, key);
  set(watchlistSortDirAtom, nextDir);
  const lists = updateActive(get(watchlistListsAtom), activeId, (list) => ({
    ...list,
    sortKey: key,
    sortDir: nextDir,
  }));
  set(watchlistListsAtom, lists);
  persist(lists, activeId);

  runRemoteSync(get, set, "set sort", async () => {
    await updateRemoteListFromLocal(get, set, current.id, {
      sortKey: key,
      sortDir: nextDir,
    });
  });
});

interface WatchlistState {
  lists: WatchlistList[];
  activeList: WatchlistList;
  symbols: string[];
  sections: WatchlistSection[];
  sortKey: SortKey;
  sortDir: SortDir;
}

export interface WatchlistActions {
  add: (ticker: string) => void;
  remove: (ticker: string) => void;
  rename: (name: string) => void;
  setShared: (shared?: boolean) => void;
  copy: () => void;
  create: (name?: string) => void;
  setActive: (listId: string) => void;
  removeList: (listId: string) => void;
  clear: () => void;
  addSection: (title: string, index?: number) => void;
  renameSection: (sectionId: string, title: string) => void;
  removeSection: (sectionId: string) => void;
  moveSection: (sectionId: string, target: WatchlistSectionMoveTarget) => void;
  moveSymbol: (
    ticker: string,
    index: number,
    mode?: SectionInsertMode,
    targetSectionId?: string,
    unsectionedStart?: boolean,
  ) => void;
  setSort: (key: SortKey) => void;
  hydrate: () => void;
}

type WatchlistStoreInterface = WatchlistState & WatchlistActions;

const watchlistStateAtom = atom<WatchlistState>((get) => ({
  lists: get(watchlistListsAtom),
  activeList: get(activeWatchlistAtom),
  symbols: get(watchlistSymbolsAtom),
  sections: get(watchlistSectionsAtom),
  sortKey: get(watchlistSortKeyAtom),
  sortDir: get(watchlistSortDirAtom),
}));

const watchlistCombinedAtom = atom<WatchlistStoreInterface>((get) => {
  const state = get(watchlistStateAtom);
  const store = getDefaultStore();
  return {
    ...state,
    add: (ticker) => store.set(addWatchlistSymbolAtom, ticker),
    remove: (ticker) => store.set(removeWatchlistSymbolAtom, ticker),
    rename: (name) => store.set(renameWatchlistAtom, name),
    setShared: (shared) => store.set(setWatchlistSharedAtom, shared),
    copy: () => store.set(copyWatchlistAtom),
    create: (name) => store.set(createWatchlistAtom, name),
    setActive: (listId) => store.set(setActiveWatchlistAtom, listId),
    removeList: (listId) => store.set(removeWatchlistAtom, listId),
    clear: () => store.set(clearWatchlistAtom),
    addSection: (title, index) =>
      store.set(addWatchlistSectionAtom, { title, index }),
    renameSection: (sectionId, title) =>
      store.set(renameWatchlistSectionAtom, sectionId, title),
    removeSection: (sectionId) => store.set(removeWatchlistSectionAtom, sectionId),
    moveSection: (sectionId, target) =>
      store.set(moveWatchlistSectionAtom, { sectionId, target }),
    moveSymbol: (ticker, index, mode, targetSectionId, unsectionedStart) =>
      store.set(moveWatchlistSymbolAtom, {
        ticker,
        index,
        mode,
        targetSectionId,
        unsectionedStart,
      }),
    setSort: (key) => store.set(setWatchlistSortAtom, key),
    hydrate: () => store.set(hydrateWatchlistAtom),
  };
});

export function useWatchlistStore(): WatchlistStoreInterface;
export function useWatchlistStore<T>(
  selector: (state: WatchlistStoreInterface) => T,
): T;
export function useWatchlistStore<T>(
  selector?: (state: WatchlistStoreInterface) => T,
): WatchlistStoreInterface | T {
  const combined = useAtomValue(watchlistCombinedAtom);
  if (!selector) return combined;
  return selector(combined);
}
