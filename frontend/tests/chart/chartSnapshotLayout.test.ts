import assert from "node:assert/strict";
import { test } from "node:test";

import {
  SNAPSHOT_LAYOUT,
  snapshotFileName,
  snapshotFrameLayout,
  snapshotHeaderText,
} from "../../src/components/chart/chartSnapshotLayout";

test("a single chart gets TradingView's frame: 9px sides, 26px header, 59px footer", () => {
  // TradingView exported a 1034x819 chart as a 1054x906 PNG (measured 2026-12-04).
  const layout = snapshotFrameLayout([{ x: 56, y: 42, width: 1034, height: 819 }]);
  assert.ok(layout);
  assert.equal(layout.width, 1054);
  assert.equal(layout.height, 906);
  assert.deepEqual(layout.content, { x: 10, y: 27, width: 1034, height: 819 });
  assert.equal(56 + layout.offsetX, 10);
  assert.equal(42 + layout.offsetY, 27);
  assert.equal(layout.height - SNAPSHOT_LAYOUT.footer, 847);
});

test("multi-chart tiles keep their on-screen arrangement", () => {
  const layout = snapshotFrameLayout([
    { x: 100, y: 50, width: 400, height: 300 },
    { x: 501, y: 50, width: 400, height: 300 },
  ]);
  assert.ok(layout);
  assert.equal(layout.content.width, 801);
  assert.equal(layout.content.height, 300);
  assert.equal(501 + layout.offsetX, layout.content.x + 401);
});

test("no visible chart gives no layout", () => {
  assert.equal(snapshotFrameLayout([]), null);
  assert.equal(snapshotFrameLayout([{ x: 0, y: 0, width: 0, height: 10 }]), null);
});

test("header uses UTC time like TradingView's 'Created with ...' line", () => {
  const now = new Date(Date.UTC(2026, 11, 4, 8, 27, 44));
  assert.equal(snapshotHeaderText(now), "Created with MarketLens, Dec 04, 2026 08:27 UTC");
});

test("file name is symbol plus local date and time", () => {
  const now = new Date(2026, 11, 4, 15, 26, 44);
  assert.equal(snapshotFileName("XAUUSD", now), "XAUUSD_2026-12-04_15-26-44.png");
  assert.equal(snapshotFileName("BTC/USD:spot", now), "BTC_USD_spot_2026-12-04_15-26-44.png");
  assert.equal(snapshotFileName("", now), "chart_2026-12-04_15-26-44.png");
});
