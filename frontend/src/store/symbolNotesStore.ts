"use client";
/**
 * Notes on symbols: kept in this browser, and with the account when signed in
 * (`settings.ui.symbolNotes`, merged note by note by the backend). Another
 * device's notes arrive with the bootstrap, with every save, and when the page
 * is looked at again.
 */
import { atom, getDefaultStore, type Getter, type Setter } from "jotai";
import { createSettingsMutationQueue } from "@/services/api/settingsMutationQueue";
import { getSettings, patchSettings } from "@/services/api/resources/settingsApi";
import { localStore } from "@/services/storage";
import {
  joinUnsynced,
  listedNoteIds,
  MAX_NOTE_LENGTH,
  mergeSymbolNotes,
  normalizeSymbolNotes,
  unsyncedPatch,
  withoutSaved,
  type StoredSymbolNotes,
  type SymbolNote,
  type SymbolNotes,
  type UnsyncedNotes,
} from "@/services/symbolDetails/symbolNotes";
import { backendSessionAtom } from "./authStore";
import { logAtom } from "./uiStore";

const STORAGE_KEY = "symbolNotes";

interface NotesState {
  notes: SymbolNotes;
  unsynced: UnsyncedNotes;
}

const EMPTY_NOTES: SymbolNotes = {};
const NO_NOTES: readonly SymbolNote[] = [];

/** Null until the browser copy is read. */
const notesStateAtom = atom<NotesState | null>(null);

function storedState(): NotesState {
  const stored = localStore.get<Partial<Record<keyof NotesState, unknown>> | null>(STORAGE_KEY, null);
  const notes = normalizeSymbolNotes(stored?.notes);
  return { notes, unsynced: storedUnsynced(stored?.unsynced, notes) };
}

function storedUnsynced(value: unknown, notes: SymbolNotes): UnsyncedNotes {
  if (!value || typeof value !== "object") return {};
  if (Array.isArray(value)) {
    // The first version listed symbols: all their notes.
    const symbols = value.filter((symbol): symbol is string => typeof symbol === "string");
    return listedNoteIds(Object.fromEntries(symbols.map((symbol) => [symbol, notes[symbol] ?? NO_NOTES])));
  }
  return Object.fromEntries(
    Object.entries(value).map(([symbol, ids]) => [
      symbol,
      Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [],
    ]),
  );
}

const currentState = (get: Getter) => get(notesStateAtom) ?? storedState();

function saveState(set: Setter, state: NotesState): void {
  set(notesStateAtom, state);
  localStore.set(STORAGE_KEY, state);
}

/** Counts saves and sign-outs: an older read of the account must not undo them. */
let accountWrites = 0;

const savedAtom = atom(null, (get, set, sent: StoredSymbolNotes, account: unknown) => {
  const { notes, unsynced } = currentState(get);
  const left = withoutSaved(notes, unsynced, sent);
  saveState(set, { notes: mergeSymbolNotes(notes, normalizeSymbolNotes(account), left), unsynced: left });
});

const notesSync = createSettingsMutationQueue("ui", 350, async (patch) => {
  accountWrites += 1;
  const write = accountWrites;
  const { ui } = await patchSettings(patch);
  if (write !== accountWrites) return;
  accountWrites += 1;
  getDefaultStore().set(savedAtom, patch.ui?.symbolNotes as StoredSymbolNotes, ui.symbolNotes);
});

function queueUnsynced(get: Getter, set: Setter): void {
  const { notes, unsynced } = currentState(get);
  if (!get(backendSessionAtom) || !Object.keys(unsynced).length) return;
  notesSync.enqueue({ symbolNotes: unsyncedPatch(notes, unsynced) }, (error) => {
    const message = error instanceof Error ? error.message : String(error);
    set(logAtom, "error", `Notes sync failed: ${message}`);
  });
}

const writeNotesAtom = atom(
  null,
  (
    get,
    set,
    symbol: string,
    id: string,
    update: (list: readonly SymbolNote[]) => readonly SymbolNote[],
  ) => {
    const { notes, unsynced } = currentState(get);
    saveState(set, {
      notes: { ...notes, [symbol]: update(notes[symbol] ?? NO_NOTES) },
      unsynced: joinUnsynced(unsynced, { [symbol]: [id] }),
    });
    queueUnsynced(get, set);
  },
);

/** Every symbol's notes, newest first. */
export const symbolNotesAtom = atom((get) => get(notesStateAtom)?.notes ?? EMPTY_NOTES);

export const hydrateSymbolNotesAtom = atom(null, (get, set) => {
  if (get(notesStateAtom) === null) set(notesStateAtom, storedState());
});

export const addSymbolNoteAtom = atom(null, (_get, set, symbol: string, text: string) => {
  const content = text.trim().slice(0, MAX_NOTE_LENGTH);
  if (!content) return;
  const now = Date.now();
  const note = { id: crypto.randomUUID(), text: content, createdAt: now, updatedAt: now };
  set(writeNotesAtom, symbol, note.id, (list) => [note, ...list]);
});

export const editSymbolNoteAtom = atom(
  null,
  (_get, set, symbol: string, id: string, text: string) => {
    const content = text.trim().slice(0, MAX_NOTE_LENGTH);
    if (!content) return;
    set(writeNotesAtom, symbol, id, (list) =>
      list.map((note) =>
        note.id === id ? { ...note, text: content, updatedAt: Date.now() } : note,
      ),
    );
  },
);

export const removeSymbolNoteAtom = atom(null, (_get, set, symbol: string, id: string) => {
  set(writeNotesAtom, symbol, id, (list) => list.filter((note) => note.id !== id));
});

/** The account's notes as just read from it. */
export const applyRemoteSymbolNotesAtom = atom(null, (get, set, payload: unknown) => {
  const { notes, unsynced } = currentState(get);
  const merged = mergeSymbolNotes(notes, normalizeSymbolNotes(payload), unsynced);
  // Lists of the first version are written back by id once.
  saveState(set, { notes: merged, unsynced: joinUnsynced(unsynced, listedNoteIds(payload)) });
  queueUnsynced(get, set);
});

let reading: Promise<void> | null = null;

/** Read another device's changes; a failed read waits for the next look at the page. */
export function refreshSymbolNotes(): Promise<void> {
  // Returning to a tab reports both its focus and its visibility.
  reading ??= readAccountNotes().finally(() => {
    reading = null;
  });
  return reading;
}

async function readAccountNotes(): Promise<void> {
  const writes = accountWrites;
  const settings = await getSettings().catch(() => null);
  const store = getDefaultStore();
  if (!settings || writes !== accountWrites || !store.get(backendSessionAtom)) return;
  store.set(applyRemoteSymbolNotesAtom, settings.ui.symbolNotes);
}

/** Sign-out: the next user of this browser must not see them. */
export const resetSymbolNotesAtom = atom(null, (_get, set) => {
  notesSync.cancelPending();
  accountWrites += 1;
  localStore.remove(STORAGE_KEY);
  set(notesStateAtom, { notes: EMPTY_NOTES, unsynced: {} });
});

/** Send queued notes while the authenticated session still exists. */
export function flushSymbolNotes(): Promise<void> {
  return notesSync.flush();
}
