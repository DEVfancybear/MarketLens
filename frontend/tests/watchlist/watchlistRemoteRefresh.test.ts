import assert from "node:assert/strict";
import test from "node:test";
import {
  WATCHLIST_REFRESH_MIN_GAP_MS,
  shouldRefreshWatchlists,
  watchlistsSignature,
  type ComparableWatchlist,
} from "../../src/store/watchlistRemoteRefresh";

function list(overrides: Partial<ComparableWatchlist> = {}): ComparableWatchlist {
  return {
    id: "6f1c2d3e-0000-4000-8000-000000000001",
    name: "Watchlist",
    symbols: ["XAUUSDM", "USDCADM", "BTCUSDT.P"],
    sections: [],
    shared: false,
    sortKey: "manual",
    sortDir: "asc",
    ...overrides,
  };
}

test("a section made on another device is a change", () => {
  const here = watchlistsSignature([list()], list().id);
  const server = watchlistsSignature(
    [
      list({
        sections: [
          { title: "FOREX MT5", index: 0 },
          { title: "CRYPTO", index: 2 },
        ],
      }),
    ],
    list().id,
  );
  assert.notEqual(server, here);
});

test("section ids do not count: a local divider matches the server's copy", () => {
  const local = list({ sections: [{ id: "wl_section_local", title: "FOREX MT5", index: 0 } as never] });
  const server = list({ sections: [{ id: "uuid-from-server", title: "FOREX MT5", index: 0 } as never] });
  assert.equal(
    watchlistsSignature([local], local.id),
    watchlistsSignature([server], server.id),
  );
});

test("symbol order, sort, name, list order and active list are changes", () => {
  const base = watchlistsSignature([list(), list({ id: "b", name: "B" })], list().id);
  const variants = [
    watchlistsSignature([list({ symbols: ["USDCADM", "XAUUSDM", "BTCUSDT.P"] }), list({ id: "b", name: "B" })], list().id),
    watchlistsSignature([list({ sortKey: "change" }), list({ id: "b", name: "B" })], list().id),
    watchlistsSignature([list({ name: "Main" }), list({ id: "b", name: "B" })], list().id),
    watchlistsSignature([list({ id: "b", name: "B" }), list()], list().id),
    watchlistsSignature([list(), list({ id: "b", name: "B" })], "b"),
    watchlistsSignature([list({ sections: [{ title: "FX", index: 1 }] }), list({ id: "b", name: "B" })], list().id),
  ];
  for (const variant of variants) assert.notEqual(variant, base);
});

test("reads are throttled, skipped while one runs and while the page is hidden", () => {
  assert.equal(shouldRefreshWatchlists({ now: 1000, lastStartedAt: null, inFlight: false, hidden: false }), true);
  assert.equal(shouldRefreshWatchlists({ now: 1000, lastStartedAt: null, inFlight: false, hidden: true }), false);
  assert.equal(shouldRefreshWatchlists({ now: 1000, lastStartedAt: null, inFlight: true, hidden: false }), false);
  assert.equal(
    shouldRefreshWatchlists({ now: 1000 + WATCHLIST_REFRESH_MIN_GAP_MS - 1, lastStartedAt: 1000, inFlight: false, hidden: false }),
    false,
  );
  assert.equal(
    shouldRefreshWatchlists({ now: 1000 + WATCHLIST_REFRESH_MIN_GAP_MS, lastStartedAt: 1000, inFlight: false, hidden: false }),
    true,
  );
});
