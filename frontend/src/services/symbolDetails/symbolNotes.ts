/** Text notes a user keeps on a symbol (TradingView's "Add note"). */
export interface SymbolNote {
  id: string;
  text: string;
  /** Epoch ms. */
  createdAt: number;
  updatedAt: number;
}

/** Notes per symbol id, newest first. */
export type SymbolNotes = Readonly<Record<string, readonly SymbolNote[]>>;

/** Ids of the notes changed or deleted here that the account has not saved, per symbol. */
export type UnsyncedNotes = Readonly<Record<string, readonly string[]>>;

/**
 * Notes as the account stores them: by id, null once deleted. The backend
 * merges objects key by key, so two devices writing on one symbol keep both
 * notes; a list would be replaced whole by the last writer.
 */
export type StoredSymbolNotes = Record<string, Record<string, SymbolNote | null>>;

export const MAX_NOTE_LENGTH = 5_000;

const newestFirst = (a: SymbolNote, b: SymbolNote) => b.createdAt - a.createdAt;

function normalizeNote(value: unknown): SymbolNote | null {
  if (!value || typeof value !== "object") return null;
  const { id, text, createdAt, updatedAt } = value as Record<string, unknown>;
  if (typeof id !== "string" || !id || typeof text !== "string" || !text.trim()) return null;
  if (typeof createdAt !== "number" || !Number.isFinite(createdAt)) return null;
  return {
    id,
    text: text.slice(0, MAX_NOTE_LENGTH),
    createdAt,
    updatedAt:
      typeof updatedAt === "number" && Number.isFinite(updatedAt) ? updatedAt : createdAt,
  };
}

/** Stored or remote notes, as lists or by id, with broken and deleted entries dropped. */
export function normalizeSymbolNotes(value: unknown): SymbolNotes {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const notes: Record<string, SymbolNote[]> = {};
  for (const [symbol, list] of Object.entries(value)) {
    if (!list || typeof list !== "object") continue;
    const valid = Object.values(list).map(normalizeNote).filter((note) => note !== null);
    if (valid.length) notes[symbol] = valid.sort(newestFirst);
  }
  return notes;
}

/** Symbols whose notes the account still holds as a list, with every id in it. */
export function listedNoteIds(value: unknown): UnsyncedNotes {
  if (!value || typeof value !== "object") return {};
  const lists = Object.fromEntries(Object.entries(value).filter(([, list]) => Array.isArray(list)));
  return Object.fromEntries(
    Object.entries(normalizeSymbolNotes(lists)).map(([symbol, notes]) => [symbol, notes.map(({ id }) => id)]),
  );
}

export function joinUnsynced(first: UnsyncedNotes, second: UnsyncedNotes): UnsyncedNotes {
  const joined: Record<string, readonly string[]> = { ...first };
  for (const [symbol, ids] of Object.entries(second)) {
    joined[symbol] = [...new Set([...(joined[symbol] ?? []), ...ids])];
  }
  return joined;
}

const findNote = (notes: SymbolNotes, symbol: string, id: string) =>
  notes[symbol]?.find((note) => note.id === id);

/** What the account must be sent for the `unsynced` notes. */
export function unsyncedPatch(notes: SymbolNotes, unsynced: UnsyncedNotes): StoredSymbolNotes {
  return Object.fromEntries(
    Object.entries(unsynced).map(([symbol, ids]) => [
      symbol,
      Object.fromEntries(ids.map((id) => [id, findNote(notes, symbol, id) ?? null])),
    ]),
  );
}

/** `unsynced` without the notes `sent` saved; one edited again meanwhile stays. */
export function withoutSaved(
  notes: SymbolNotes,
  unsynced: UnsyncedNotes,
  sent: StoredSymbolNotes,
): UnsyncedNotes {
  const left: Record<string, readonly string[]> = {};
  for (const [symbol, ids] of Object.entries(unsynced)) {
    const waiting = ids.filter(
      (id) => sent[symbol]?.[id] === undefined || sent[symbol][id] !== (findNote(notes, symbol, id) ?? null),
    );
    if (waiting.length) left[symbol] = waiting;
  }
  return left;
}

/**
 * The account's notes with this browser's unsaved ones on top: a note deleted
 * here is left out, of one edited on both sides the newer text stays.
 */
export function mergeSymbolNotes(
  local: SymbolNotes,
  remote: SymbolNotes,
  unsynced: UnsyncedNotes,
): SymbolNotes {
  const merged: Record<string, readonly SymbolNote[]> = { ...remote };
  for (const [symbol, ids] of Object.entries(unsynced)) {
    const byId = new Map((remote[symbol] ?? []).map((note) => [note.id, note]));
    for (const id of ids) {
      const note = findNote(local, symbol, id);
      const saved = byId.get(id);
      if (!note) byId.delete(id);
      else if (!saved || note.updatedAt > saved.updatedAt) byId.set(id, note);
    }
    merged[symbol] = [...byId.values()].sort(newestFirst);
  }
  return merged;
}
