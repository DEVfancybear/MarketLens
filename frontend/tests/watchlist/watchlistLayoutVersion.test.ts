import assert from "node:assert/strict";
import test from "node:test";
import {
  WATCHLIST_LAYOUT_CONFLICT_CODE,
  WatchlistLayoutVersions,
  isListGoneError,
  layoutConflictWatchlist,
} from "../../src/store/watchlistLayoutVersion";

const LIST_ID = "6f1c2d3e-0000-4000-8000-000000000001";

test("remembers the version the server returned, forgets it when an older API sends none", () => {
  const versions = new WatchlistLayoutVersions();
  assert.equal(versions.get(LIST_ID), undefined);
  versions.remember({ id: LIST_ID, layoutVersion: 3 });
  assert.equal(versions.get(LIST_ID), 3);
  versions.remember({ id: LIST_ID, layoutVersion: 4 });
  assert.equal(versions.get(LIST_ID), 4);
  versions.remember({ id: LIST_ID });
  assert.equal(versions.get(LIST_ID), undefined);
  versions.remember(null);
  versions.remember({ layoutVersion: 9 });
  assert.equal(versions.get(LIST_ID), undefined);
});

test("conflicts are counted per list so writes queued before one can be dropped", () => {
  const versions = new WatchlistLayoutVersions();
  const queuedAt = versions.conflictCount(LIST_ID);
  versions.markConflict(LIST_ID);
  assert.notEqual(versions.conflictCount(LIST_ID), queuedAt);
  assert.equal(versions.conflictCount("other"), 0);
});

test("a 409 layout conflict yields the stored list", () => {
  const stored = { id: LIST_ID, layoutVersion: 2, sections: [{ title: "FOREX MT5", index: 0 }] };
  const error = Object.assign(new Error("watchlist layout changed on another device"), {
    status: 409,
    code: WATCHLIST_LAYOUT_CONFLICT_CODE,
    details: { watchlist: stored },
  });
  assert.equal(layoutConflictWatchlist(error), stored);
});

test("a 404 means the list is gone; other errors do not", () => {
  assert.equal(isListGoneError(Object.assign(new Error("not found"), { status: 404, code: "http_error" })), true);
  assert.equal(isListGoneError({ status: 409, code: WATCHLIST_LAYOUT_CONFLICT_CODE }), false);
  assert.equal(isListGoneError({ status: 500 }), false);
  assert.equal(isListGoneError(new Error("offline")), false);
  assert.equal(isListGoneError(null), false);
});

test("other errors are not layout conflicts", () => {
  const stored = { id: LIST_ID, layoutVersion: 2 };
  assert.equal(layoutConflictWatchlist(new Error("offline")), null);
  assert.equal(layoutConflictWatchlist({ status: 409, code: "other", details: { watchlist: stored } }), null);
  assert.equal(layoutConflictWatchlist({ status: 500, code: WATCHLIST_LAYOUT_CONFLICT_CODE, details: { watchlist: stored } }), null);
  assert.equal(layoutConflictWatchlist({ status: 409, code: WATCHLIST_LAYOUT_CONFLICT_CODE, details: {} }), null);
  assert.equal(layoutConflictWatchlist(null), null);
});
