import assert from "node:assert/strict";
import { test } from "node:test";

import { DEFAULT_UI_SETTINGS } from "../../src/store/workspaceDefaults";

test("workspace UI defaults keep the bottom panel collapsed", () => {
  assert.equal(DEFAULT_UI_SETTINGS.bottomOpen, false);
  assert.deepEqual(DEFAULT_UI_SETTINGS.panels, {
    right: 302,
    bottom: 240,
    left: 52,
  });
});

test("session breaks are off by default, like TradingView", () => {
  assert.equal(DEFAULT_UI_SETTINGS.sessionBreaksVisible, false);
  assert.equal(DEFAULT_UI_SETTINGS.gridVisible, true);
});
