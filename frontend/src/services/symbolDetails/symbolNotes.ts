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

/** Stored or remote notes with broken entries dropped. */
export function normalizeSymbolNotes(value: unknown): SymbolNotes {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const notes: Record<string, SymbolNote[]> = {};
  for (const [symbol, list] of Object.entries(value)) {
    if (!Array.isArray(list)) continue;
    const valid = list.map(normalizeNote).filter((note) => note !== null);
    if (valid.length) notes[symbol] = valid.sort(newestFirst);
  }
  return notes;
}

/**
 * The account's notes after a sign-in or reload. The server wins, except on
 * symbols this browser changed without saving them (`unsynced`): there both
 * lists are kept, the newer edit of a note first.
 */
export function mergeSymbolNotes(
  local: SymbolNotes,
  remote: SymbolNotes,
  unsynced: readonly string[],
): SymbolNotes {
  const merged: Record<string, readonly SymbolNote[]> = { ...remote };
  for (const symbol of unsynced) {
    const byId = new Map((remote[symbol] ?? []).map((note) => [note.id, note]));
    for (const note of local[symbol] ?? []) {
      const saved = byId.get(note.id);
      if (!saved || note.updatedAt > saved.updatedAt) byId.set(note.id, note);
    }
    merged[symbol] = [...byId.values()].sort(newestFirst);
  }
  return merged;
}
