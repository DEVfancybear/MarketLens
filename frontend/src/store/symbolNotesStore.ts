"use client";
/**
 * Notes on symbols: kept in this browser, and with the account when signed in
 * (`settings.ui.symbolNotes`, merged per symbol by the backend).
 */
import { atom, getDefaultStore, type Getter, type Setter } from "jotai";
import { createSettingsMutationQueue } from "@/services/api/settingsMutationQueue";
import { patchSettings } from "@/services/api/resources/settingsApi";
import { localStore } from "@/services/storage";
import {
  MAX_NOTE_LENGTH,
  mergeSymbolNotes,
  normalizeSymbolNotes,
  type SymbolNote,
  type SymbolNotes,
} from "@/services/symbolDetails/symbolNotes";
import { backendSessionAtom } from "./authStore";
import { logAtom } from "./uiStore";

const STORAGE_KEY = "symbolNotes";

interface NotesState {
  notes: SymbolNotes;
  /** Symbols whose notes the account has not saved yet. */
  unsynced: readonly string[];
}

const EMPTY_NOTES: SymbolNotes = {};
const NO_NOTES: readonly SymbolNote[] = [];

/** Null until the browser copy is read. */
const notesStateAtom = atom<NotesState | null>(null);

function storedState(): NotesState {
  const stored = localStore.get<Partial<Record<keyof NotesState, unknown>> | null>(STORAGE_KEY, null);
  return {
    notes: normalizeSymbolNotes(stored?.notes),
    unsynced: Array.isArray(stored?.unsynced)
      ? stored.unsynced.filter((symbol): symbol is string => typeof symbol === "string")
      : [],
  };
}

const currentState = (get: Getter) => get(notesStateAtom) ?? storedState();

function saveState(set: Setter, state: NotesState): void {
  set(notesStateAtom, state);
  localStore.set(STORAGE_KEY, state);
}

const markSyncedAtom = atom(null, (get, set, sent: SymbolNotes) => {
  const state = currentState(get);
  saveState(set, {
    ...state,
    // Edited again while the request ran: still to be saved.
    unsynced: state.unsynced.filter((symbol) => state.notes[symbol] !== sent[symbol]),
  });
});

const notesSync = createSettingsMutationQueue("ui", 350, async (patch) => {
  await patchSettings(patch);
  getDefaultStore().set(markSyncedAtom, patch.ui?.symbolNotes as SymbolNotes);
});

function queueUnsynced(get: Getter, set: Setter): void {
  const { notes, unsynced } = currentState(get);
  if (!get(backendSessionAtom) || !unsynced.length) return;
  const changed = Object.fromEntries(unsynced.map((symbol) => [symbol, notes[symbol] ?? NO_NOTES]));
  notesSync.enqueue({ symbolNotes: changed }, (error) => {
    const message = error instanceof Error ? error.message : String(error);
    set(logAtom, "error", `Notes sync failed: ${message}`);
  });
}

const writeNotesAtom = atom(
  null,
  (get, set, symbol: string, update: (list: readonly SymbolNote[]) => readonly SymbolNote[]) => {
    const { notes, unsynced } = currentState(get);
    saveState(set, {
      notes: { ...notes, [symbol]: update(notes[symbol] ?? NO_NOTES) },
      unsynced: unsynced.includes(symbol) ? unsynced : [...unsynced, symbol],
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
  set(writeNotesAtom, symbol, (list) => [note, ...list]);
});

export const editSymbolNoteAtom = atom(
  null,
  (_get, set, symbol: string, id: string, text: string) => {
    const content = text.trim().slice(0, MAX_NOTE_LENGTH);
    if (!content) return;
    set(writeNotesAtom, symbol, (list) =>
      list.map((note) =>
        note.id === id ? { ...note, text: content, updatedAt: Date.now() } : note,
      ),
    );
  },
);

export const removeSymbolNoteAtom = atom(null, (_get, set, symbol: string, id: string) => {
  set(writeNotesAtom, symbol, (list) => list.filter((note) => note.id !== id));
});

/** The account's notes, from the workspace bootstrap. */
export const applyRemoteSymbolNotesAtom = atom(null, (get, set, payload: unknown) => {
  const { notes, unsynced } = currentState(get);
  saveState(set, { notes: mergeSymbolNotes(notes, normalizeSymbolNotes(payload), unsynced), unsynced });
  queueUnsynced(get, set);
});

/** Sign-out: the next user of this browser must not see them. */
export const resetSymbolNotesAtom = atom(null, (_get, set) => {
  notesSync.cancelPending();
  localStore.remove(STORAGE_KEY);
  set(notesStateAtom, { notes: EMPTY_NOTES, unsynced: [] });
});

/** Send queued notes while the authenticated session still exists. */
export function flushSymbolNotes(): Promise<void> {
  return notesSync.flush();
}
