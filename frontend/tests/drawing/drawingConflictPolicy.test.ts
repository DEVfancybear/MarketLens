import assert from "node:assert/strict";
import { test } from "node:test";

import {
  rebaseDrawingBatchForLastWriteWins,
  reconcileCachedDrawings,
} from "../../src/components/chart/drawing/persistence/drawingConflictPolicy";
import type { Drawing } from "../../src/types/drawing";
import type {
  BackendDrawing,
  BackendDrawingBatchRequest,
} from "../../src/services/api/resources/drawingsApi";

const payload = {
  schemaVersion: 1,
  id: "dw-1",
  tool: "trendline" as const,
  color: "#2962ff",
  lineWidth: 1.5,
  points: [
    { time: 1, price: 1 },
    { time: 2, price: 2 },
  ],
};

test("last-write-wins rebases updates and deletes to observed server revision", () => {
  const request: BackendDrawingBatchRequest = {
    upserts: [{ symbol: "EURUSD", toolType: "trendline", clientId: "dw-1", payload }],
    deletes: [{ symbol: "EURUSD", clientId: "dw-2", expectedRevision: 1 }],
  };
  const remote = [
    { id: "server-1", symbol: "EURUSD", toolType: "trendline", clientId: "dw-1", payload, locked: false, hidden: false, revision: 7, createdAt: "", updatedAt: "" },
    { id: "server-2", symbol: "EURUSD", toolType: "trendline", clientId: "dw-2", payload: { ...payload, id: "dw-2" }, locked: false, hidden: false, revision: 4, createdAt: "", updatedAt: "" },
  ] satisfies BackendDrawing[];
  const rebased = rebaseDrawingBatchForLastWriteWins(request, remote);
  assert.equal(rebased.upserts[0].expectedRevision, 7);
  assert.equal(rebased.deletes[0].expectedRevision, 4);
});

function drawing(id: string, clientRevision: number, serverRevision?: number): Drawing {
  return { ...payload, id, clientRevision, serverRevision } as Drawing;
}

test("cache reconcile never re-creates a drawing deleted elsewhere", () => {
  // dw-gone was saved (serverRevision 5) and no longer listed: deleted by another tab/device.
  const result = reconcileCachedDrawings([drawing("dw-gone", 9, 5)], []);
  assert.deepEqual(result.uploads, []);
  assert.deepEqual(result.registry, []);
});

test("cache reconcile uploads a drawing that never reached the server", () => {
  const offline = drawing("dw-new", 1);
  const result = reconcileCachedDrawings([offline], []);
  assert.deepEqual(result.uploads, [offline]);
  assert.deepEqual(result.registry, [offline]);
});

test("cache reconcile keeps a newer server copy saved elsewhere", () => {
  const server = drawing("dw-1", 3, 8);
  // This browser last saw revision 6; its cache counter is ahead, but the server moved on.
  const result = reconcileCachedDrawings([drawing("dw-1", 7, 6)], [server]);
  assert.deepEqual(result.uploads, []);
  assert.strictEqual(result.registry[0], server);
});

test("cache reconcile uploads local edits when the server has not moved", () => {
  const cached = drawing("dw-1", 4, 6);
  const result = reconcileCachedDrawings([cached], [drawing("dw-1", 3, 6), drawing("dw-2", 1, 2)]);
  assert.deepEqual(result.uploads, [cached]);
  assert.deepEqual(result.registry.map((item) => item.id), ["dw-1", "dw-2"]);
  assert.strictEqual(result.registry[0], cached);
});

test("cache reconcile leaves an unchanged cache alone", () => {
  const server = drawing("dw-1", 3, 6);
  const result = reconcileCachedDrawings([drawing("dw-1", 3, 6)], [server]);
  assert.deepEqual(result.uploads, []);
  assert.strictEqual(result.registry[0], server);
});
