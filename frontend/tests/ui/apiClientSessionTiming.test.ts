import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";

type ApiClientModule = typeof import("../../src/services/api/client");

process.env.NEXT_PUBLIC_API_BASE_URL = "http://backend.test";

const HINT_KEY = "marketlens.backendSession.v1";

let clientPromise: Promise<ApiClientModule> | null = null;
function loadClient(): Promise<ApiClientModule> {
  clientPromise ??= import("../../src/services/api/client");
  return clientPromise;
}

class MemoryStorage {
  values = new Map<string, string>();
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
  hint(): { accessExpiresAt: number; writtenAt: number } | null {
    const raw = this.values.get(HINT_KEY);
    return raw ? JSON.parse(raw) : null;
  }
}

interface Reply {
  status: number;
  body?: unknown;
}

/**
 * Fetch mock answering by path. Records call order and the most auth
 * operations (session/refresh/google) that were in flight at once.
 */
function installBackend(
  t: TestContext,
  handler: (method: string, path: string) => Reply,
) {
  const originalFetch = globalThis.fetch;
  const calls: string[] = [];
  let authInFlight = 0;
  let maxAuthInFlight = 0;
  globalThis.fetch = (async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const path = new URL(request.url).pathname.replace("/api/v1/", "");
    const auth = path.startsWith("auth/");
    calls.push(`${request.method} ${path}`);
    if (auth) {
      authInFlight += 1;
      maxAuthInFlight = Math.max(maxAuthInFlight, authInFlight);
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (auth) authInFlight -= 1;
    const reply = handler(request.method, path);
    return new Response(JSON.stringify(reply.body ?? {}), {
      status: reply.status,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  t.after(async () => {
    globalThis.fetch = originalFetch;
    const client = await loadClient();
    client.__setSessionHintStorageForTests(undefined);
    client.__setCurrentIdTokenProviderForTests(null);
  });
  return { calls, maxAuthInFlight: () => maxAuthInFlight };
}

async function withStorage(hint: { accessExpiresAt: number; writtenAt: number } | null) {
  const storage = new MemoryStorage();
  if (hint) storage.setItem(HINT_KEY, JSON.stringify(hint));
  (await loadClient()).__setSessionHintStorageForTests(storage);
  return storage;
}

const later = () => Date.now() + 15 * 60_000;
const unauthorized: Reply = { status: 401, body: { error: { code: "unauthorized" } } };

test("a lapsing session is refreshed before the request, so no request gets a 401", async (t) => {
  const { getJson } = await loadClient();
  const storage = await withStorage({
    accessExpiresAt: Date.now() - 1_000,
    writtenAt: Date.now() - 16 * 60_000,
  });
  const expiry = later();
  const backend = installBackend(t, (_method, path) =>
    path === "auth/refresh"
      ? { status: 200, body: { ok: true, accessExpiresAt: expiry } }
      : { status: 200, body: { path } },
  );

  const results = await Promise.all(
    ["settings", "watchlists", "drawings"].map((path) => getJson<{ path: string }>(path)),
  );

  assert.deepEqual(results.map((result) => result.path), ["settings", "watchlists", "drawings"]);
  assert.equal(backend.calls[0], "POST auth/refresh");
  assert.equal(backend.calls.filter((call) => call === "POST auth/refresh").length, 1);
  assert.equal(backend.calls.length, 4);
  assert.equal(storage.hint()?.accessExpiresAt, expiry);

  // Fresh now: the next request goes straight out.
  await getJson("settings");
  assert.deepEqual(backend.calls.slice(4), ["GET settings"]);
});

test("the bootstrap session call and a refresh never rotate at the same time", async (t) => {
  const { getJson } = await loadClient();
  const { ensureBackendGoogleSession } = await import(
    "../../src/services/api/resources/authApi"
  );
  await withStorage({ accessExpiresAt: Date.now() - 1_000, writtenAt: Date.now() - 16 * 60_000 });
  const backend = installBackend(t, (_method, path) => {
    if (path === "auth/refresh") return { status: 200, body: { ok: true, accessExpiresAt: later() } };
    if (path === "auth/session") {
      return { status: 200, body: { user: { id: "user-1" }, isNewUser: false, accessExpiresAt: later() } };
    }
    return { status: 200, body: {} };
  });

  await Promise.all([
    ensureBackendGoogleSession("firebase-id-token"),
    getJson("settings"),
    getJson("layouts"),
  ]);

  assert.equal(backend.maxAuthInFlight(), 1);
  assert.equal(backend.calls.filter((call) => call === "POST auth/session").length, 1);
  assert.ok(backend.calls.filter((call) => call === "POST auth/refresh").length <= 1);
});

test("parallel 401s share one refresh and both retry", async (t) => {
  const { getJson } = await loadClient();
  await withStorage({ accessExpiresAt: later(), writtenAt: Date.now() - 60_000 });
  let refreshed = false;
  let settingsAttempts = 0;
  const backend = installBackend(t, (_method, path) => {
    if (path === "auth/refresh") {
      refreshed = true;
      return { status: 200, body: { ok: true, accessExpiresAt: later() } };
    }
    if (path === "settings") {
      settingsAttempts += 1;
      // The server rejects the old cookie for both first attempts.
      return settingsAttempts <= 2 && !refreshed ? unauthorized : { status: 200, body: {} };
    }
    return { status: 200, body: {} };
  });

  await Promise.all([getJson("settings"), getJson("settings")]);

  assert.equal(backend.calls.filter((call) => call === "POST auth/refresh").length, 1);
  assert.equal(settingsAttempts, 4);
});

test("a dead refresh token and sign-out stop proactive refreshes", async (t) => {
  const { getJson, postJson, clearBackendSessionHint } = await loadClient();
  const storage = await withStorage({
    accessExpiresAt: Date.now() - 1_000,
    writtenAt: Date.now() - 16 * 60_000,
  });
  const backend = installBackend(t, (_method, path) =>
    path === "auth/refresh" ? unauthorized : { status: 200, body: { ok: true } },
  );

  await getJson("market/symbols");
  assert.equal(storage.hint(), null);
  assert.deepEqual(backend.calls, ["POST auth/refresh", "GET market/symbols"]);

  storage.setItem(HINT_KEY, JSON.stringify({ accessExpiresAt: later(), writtenAt: Date.now() }));
  await postJson("auth/logout");
  assert.equal(storage.hint(), null);

  storage.setItem(HINT_KEY, JSON.stringify({ accessExpiresAt: later(), writtenAt: Date.now() }));
  clearBackendSessionHint();
  assert.equal(storage.hint(), null);
});

test("an older backend without accessExpiresAt still gets a refresh schedule", async (t) => {
  const { postJson } = await loadClient();
  const storage = await withStorage(null);
  installBackend(t, () => ({ status: 200, body: { ok: true } }));

  const before = Date.now();
  await postJson("auth/refresh");
  const hint = storage.hint();
  assert.ok(hint);
  assert.ok(hint.accessExpiresAt >= before + 15 * 60_000 - 1_000);
});

test("the access expiry follows this browser's clock, not the server's", async () => {
  const { accessExpiryFromAuthBody } = await loadClient();
  const now = 1_000_000;
  // Relative lifetime wins: exact whatever the clock skew.
  assert.equal(
    accessExpiryFromAuthBody({ accessExpiresIn: 900_000, accessExpiresAt: now + 940_000 }, now),
    now + 900_000,
  );
  // Absolute only (server clock 40 s ahead): capped at the default 15 min.
  assert.equal(accessExpiryFromAuthBody({ accessExpiresAt: now + 940_000 }, now), now + 900_000);
  // A reused cookie with 5 min left keeps its earlier expiry.
  assert.equal(accessExpiryFromAuthBody({ accessExpiresAt: now + 300_000 }, now), now + 300_000);
  // Nothing reported: default lifetime.
  assert.equal(accessExpiryFromAuthBody({ ok: true }, now), now + 900_000);
});

test("after sign-out a 401 does not try to refresh or re-create the session", async (t) => {
  const { getJson, postJson } = await loadClient();
  const { ensureBackendGoogleSession } = await import(
    "../../src/services/api/resources/authApi"
  );
  await withStorage({ accessExpiresAt: later(), writtenAt: Date.now() });
  let signedIn = true;
  let rejectNext = false;
  const backend = installBackend(t, (_method, path) => {
    if (path === "auth/logout") {
      signedIn = false;
      return { status: 200, body: { ok: true } };
    }
    if (path === "auth/session") {
      signedIn = true;
      return { status: 200, body: { user: { id: "user-1" }, isNewUser: false, accessExpiresAt: later() } };
    }
    if (path === "auth/refresh") return signedIn ? { status: 200, body: { ok: true, accessExpiresAt: later() } } : unauthorized;
    if (rejectNext) {
      rejectNext = false;
      return unauthorized;
    }
    return signedIn ? { status: 200, body: {} } : unauthorized;
  });

  await postJson("auth/logout");
  // A poller that has not stopped yet (push credential) asks again.
  await assert.rejects(getJson("settings/integrations"), { status: 401 });
  await assert.rejects(getJson("settings/integrations"), { status: 401 });
  assert.deepEqual(backend.calls, [
    "POST auth/logout",
    "GET settings/integrations",
    "GET settings/integrations",
  ]);

  // Signing in again restores the normal 401 recovery.
  await ensureBackendGoogleSession("firebase-id-token");
  rejectNext = true; // the access cookie is rejected once; the refresh succeeds.
  await getJson("settings/integrations");
  assert.deepEqual(backend.calls.slice(-3), [
    "GET settings/integrations",
    "POST auth/refresh",
    "GET settings/integrations",
  ]);
});
