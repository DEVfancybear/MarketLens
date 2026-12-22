import type {
  BackendDrawing,
  BackendDrawingBatchRequest,
} from "@/services/api/resources/drawingsApi";
import type { Drawing } from "@/types/drawing";

/**
 * Merges this browser's cached drawings of a symbol with the server list on
 * load. The cache (localStorage, shared by every tab) may be older than the
 * server: another tab or device can have edited or deleted a drawing since.
 *
 * - On the server and in the cache: the cached copy is uploaded only when it
 *   has newer local edits (higher clientRevision) AND the server has not moved
 *   since this browser last saw it (same revision). If the server moved, the
 *   server copy wins; a real unsynced edit is still in the outbox.
 * - Only in the cache: uploaded only if it never reached the server (no
 *   serverRevision). A drawing the server once acknowledged and no longer
 *   lists was deleted elsewhere and is dropped, not re-created.
 * - `unlisted`: edits this browser made that the server list may not include
 *   yet (still in the outbox, or made while the list was loading). For these
 *   the cache is right; the outbox uploads them.
 */
export function reconcileCachedDrawings(
  cached: readonly Drawing[],
  remote: readonly Drawing[],
  unlisted: ReadonlyMap<string, "upsert" | "delete"> = new Map(),
): { registry: Drawing[]; uploads: Drawing[] } {
  const byId = new Map(
    remote
      .filter((drawing) => unlisted.get(drawing.id) !== "delete")
      .map((drawing) => [drawing.id, drawing]),
  );
  const uploads: Drawing[] = [];
  for (const drawing of cached) {
    if (unlisted.get(drawing.id) === "upsert") {
      byId.set(drawing.id, drawing);
      continue;
    }
    const server = byId.get(drawing.id);
    const acknowledged = (drawing.serverRevision ?? 0) > 0;
    if (!server) {
      if (acknowledged) continue;
    } else if (
      (drawing.clientRevision ?? 0) <= (server.clientRevision ?? 0) ||
      drawing.serverRevision !== server.serverRevision
    ) {
      continue;
    }
    byId.set(drawing.id, drawing);
    uploads.push(drawing);
  }
  return { registry: [...byId.values()], uploads };
}

/**
 * Last-write-wins conflict policy: after observing the current server revision,
 * retry the pending local operation against that revision. Missing rows clear
 * the precondition so a later local create can resurrect a tombstoned client id.
 */
export function rebaseDrawingBatchForLastWriteWins(
  request: BackendDrawingBatchRequest,
  remote: readonly BackendDrawing[],
): BackendDrawingBatchRequest {
  const revisions = new Map(
    remote.map((row) => [row.clientId || row.payload.id, row.revision]),
  );
  return {
    upserts: request.upserts.map((item) => ({
      ...item,
      expectedRevision: revisions.get(item.clientId || item.payload.id),
    })),
    deletes: request.deletes.map((item) => ({
      ...item,
      expectedRevision: revisions.get(item.clientId || item.id || ""),
    })),
  };
}
