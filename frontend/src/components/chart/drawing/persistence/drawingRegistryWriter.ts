import type { Drawing } from "../../../../types";
import { decodeDrawingList, encodeDrawing } from "./drawingCodec";
import { mergeDrawingSyncRegistry, type DrawingSyncContext } from "./drawingSyncScope";

// The chart store replaces drawings on edits. Keep serialized rows private to
// this writer: the clipboard and backend still need independent deep copies.
export function createDrawingRegistryWriter() {
  const encoded = new WeakMap<Drawing, string>();
  let previous: { key: string; raw: string; rows: Drawing[] } | undefined;

  function read(key: string) {
    try {
      // A sibling tab or another workspace writer may have changed the registry.
      const raw = window.localStorage.getItem(key);
      if (!raw) return [];
      if (previous?.key === key && previous.raw === raw) return previous.rows;
      return decodeDrawingList(JSON.parse(raw)).drawings;
    } catch {
      return [];
    }
  }

  return {
    clear() { previous = undefined; },
    write(key: string, drawings: Drawing[], context: DrawingSyncContext) {
      if (typeof window === "undefined") return;
      const rows = mergeDrawingSyncRegistry(read(key), drawings, context);
      const parts = rows.map(drawing => {
        let json = encoded.get(drawing);
        if (json === undefined) {
          json = JSON.stringify(encodeDrawing(drawing));
          encoded.set(drawing, json);
        }
        return json;
      });
      const raw = "[" + parts.join(",") + "]";
      try {
        window.localStorage.setItem(key, raw);
        previous = { key, raw, rows };
      } catch {
        // Quota/private mode: never treat an unsuccessful write as persisted.
        previous = undefined;
      }
    },
  };
}
