import assert from "node:assert/strict";
import { test } from "node:test";
import { createStore } from "jotai";
import {
  setAuthUserAtom,
  setWorkspaceReadyAtom,
  workspaceReadyAtom,
  workspaceVisibleAtom,
} from "../../src/store/authStore";

const user = (uid: string) => ({ uid, email: null, displayName: null, photoUrl: null });

// User 2026-12-22: after a successful sign-in the page looked reloaded.
test("signing in keeps the anonymous chart painted but closes saving", () => {
  const store = createStore();
  store.set(setAuthUserAtom, null);
  store.set(setWorkspaceReadyAtom, true);

  store.set(setAuthUserAtom, user("a"));
  store.set(setWorkspaceReadyAtom, false); // the bootstrap starts
  assert.equal(store.get(workspaceReadyAtom), false);
  assert.equal(store.get(workspaceVisibleAtom), true);
});

test("a page load paints nothing before the account's workspace", () => {
  const store = createStore();
  store.set(setAuthUserAtom, user("a"));
  store.set(setWorkspaceReadyAtom, false);
  assert.equal(store.get(workspaceVisibleAtom), false);
});

test("an account's chart is hidden when it signs out or another one signs in", () => {
  for (const next of [null, user("b")]) {
    const store = createStore();
    store.set(setAuthUserAtom, user("a"));
    store.set(setWorkspaceReadyAtom, true);
    store.set(setAuthUserAtom, next);
    assert.equal(store.get(workspaceVisibleAtom), false);
  }
});
