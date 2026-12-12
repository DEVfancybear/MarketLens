import ky, { HTTPError, type Options } from "ky";
import { ApiError, type BackendErrorEnvelope } from "./errors";

const configuredApiBase = process.env.NEXT_PUBLIC_API_BASE_URL?.trim() ?? "";

// Resolve the backend origin the browser should call.
// A production bundle may be served both from localhost and from the machine's
// LAN/public hostname. Keep localhost self-contained even when the bundle was
// built with a LAN/public API URL; non-local hosts use the explicit deployment
// URL from NEXT_PUBLIC_API_BASE_URL.
function resolveApiBase(): string {
  // The loopback development server forwards API requests and WebSocket upgrades.
  // Keep cookies same-site without changing the production transport.
  if (
    process.env.NODE_ENV === "development" &&
    process.env.NEXT_PUBLIC_DEV_API_PROXY === "true" &&
    typeof window !== "undefined"
  ) {
    return window.location.origin;
  }
  if (typeof window !== "undefined") {
    const { hostname, protocol } = window.location;
    // Only the opt-in chart benchmark build uses the same loopback proxy as dev.
    if (process.env.NEXT_PUBLIC_CHART_BENCHMARK === "true" &&
        window.location.origin === "http://127.0.0.1:3000") {
      return window.location.origin;
    }
    if (hostname === "localhost" || hostname === "127.0.0.1") {
      return `${protocol}//${hostname}:8080`;
    }

    // When the local bundle is opened through a LAN address while its env
    // still points at localhost, keep the API on the same host. This is
    // important for browser cookie/site rules: localhost and 192.168.x.x are
    // different sites even when they resolve to the same machine.
    if (configuredApiBase) {
      try {
        const configured = new URL(configuredApiBase);
        if (
          configured.hostname === "localhost" ||
          configured.hostname === "127.0.0.1"
        ) {
          return `${protocol}//${hostname}:8080`;
        }
      } catch {
        // Fall through to the configured value below when it is malformed.
      }
    }
  }
  if (configuredApiBase) return configuredApiBase.replace(/\/+$/, "");
  if (process.env.NODE_ENV === "development") return "http://localhost:8080";
  return "";
}

function apiUrl(path: string): string {
  const cleanPath = path.replace(/^\/+/, "");
  const apiBase = resolveApiBase();
  if (!apiBase) return `/api/v1/${cleanPath}`;
  return `${apiBase}/api/v1/${cleanPath}`;
}

export function apiWebSocketUrl(path: string): string {
  const cleanPath = path.replace(/^\/+/, "");
  const httpUrl = apiUrl(cleanPath);
  const base =
    typeof window !== "undefined" ? window.location.origin : "http://localhost";
  const url = new URL(httpUrl, base);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}

const apiDefaults = {
  credentials: "include" as const,
  timeout: 15_000,
  retry: {
    limit: 1,
    methods: ["get"],
    statusCodes: [408, 429, 500, 502, 503, 504],
  },
};

export function isBackendApiConfigured(): boolean {
  return resolveApiBase().length > 0;
}

export const apiClient = ky.create(apiDefaults);

let sessionRefreshPromise: Promise<boolean> | null = null;
let sessionExchangePromise: Promise<boolean> | null = null;
let currentIdTokenProviderForTests: (() => Promise<string | null>) | null = null;

// ---------------------------------------------------------------------------
// Backend session coordination
//
// The access cookie is httpOnly and short-lived (backend AUTH_ACCESS_TTL,
// 15 min by default). Without coordination every request of a page load that
// starts after it lapsed got a 401 (one console error each), and the 401
// recovery's /auth/refresh could rotate the same refresh token as the
// bootstrap /auth/session. The backend treats a replayed refresh token as
// theft and revokes every session of the user.
//
// So: session operations (/auth/session, /auth/google, /auth/refresh, Firebase
// exchange) run one at a time in this tab and under a Web Lock across tabs;
// other requests wait for a running one; and a signed-in browser refreshes
// shortly before the expiry the backend reported (`accessExpiresAt`).
// ---------------------------------------------------------------------------

const SESSION_HINT_KEY = "marketlens.backendSession.v1";
const SESSION_LOCK_NAME = "marketlens-backend-session";
/** Used when an older backend does not report `accessExpiresAt`. */
const FALLBACK_ACCESS_TTL_MS = 15 * 60_000;
/** Refresh this long before the reported expiry (clock skew, slow requests). */
const SESSION_REFRESH_LEAD_MS = 30_000;

interface BackendSessionHint {
  accessExpiresAt: number;
  writtenAt: number;
}

type HintStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

let hintStorageForTests: HintStorage | null | undefined;
let sessionOpChain: Promise<unknown> = Promise.resolve();
let pendingSessionOps = 0;

function hintStorage(): HintStorage | null {
  if (hintStorageForTests !== undefined) return hintStorageForTests;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readSessionHint(): BackendSessionHint | null {
  try {
    const raw = hintStorage()?.getItem(SESSION_HINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BackendSessionHint>;
    return Number.isFinite(parsed.accessExpiresAt) && Number.isFinite(parsed.writtenAt)
      ? { accessExpiresAt: parsed.accessExpiresAt!, writtenAt: parsed.writtenAt! }
      : null;
  } catch {
    return null;
  }
}

/**
 * When the access cookie just issued (or reused) by the backend lapses, in
 * this browser's clock. The browser applies the cookie Max-Age on its own
 * clock, so the relative `accessExpiresIn` is exact; the absolute
 * `accessExpiresAt` is on the server clock (a client 40 s slow read it 40 s
 * late, after the cookie was gone), so it is capped at the default lifetime.
 */
export function accessExpiryFromAuthBody(body: unknown, now = Date.now()): number {
  const fields = body && typeof body === "object"
    ? (body as { accessExpiresIn?: unknown; accessExpiresAt?: unknown })
    : {};
  const expiresIn = fields.accessExpiresIn;
  if (typeof expiresIn === "number" && Number.isFinite(expiresIn) && expiresIn >= 0) {
    return now + expiresIn;
  }
  const expiresAt = fields.accessExpiresAt;
  if (typeof expiresAt === "number" && Number.isFinite(expiresAt) && expiresAt > now) {
    return Math.min(expiresAt, now + FALLBACK_ACCESS_TTL_MS);
  }
  return now + FALLBACK_ACCESS_TTL_MS;
}

/** Record when the access cookie just issued (or reused) by the backend lapses. */
function writeSessionHint(body: unknown): void {
  const now = Date.now();
  const accessExpiresAt = accessExpiryFromAuthBody(body, now);
  try {
    hintStorage()?.setItem(
      SESSION_HINT_KEY,
      JSON.stringify({ accessExpiresAt, writtenAt: now } satisfies BackendSessionHint),
    );
  } catch {
    // Storage full or blocked: fall back to 401-driven recovery.
  }
}

/**
 * True once this tab signed out (backend logout succeeded or Firebase reports
 * no user) and until a call establishes a new session. While set, a 401 is the
 * expected answer, so it must not trigger /auth/refresh or a Firebase
 * exchange: those would only fail again and spam 401s.
 */
let backendSignedOut = false;

/** This tab is signed out: stop recovering the backend session on 401. */
export function markBackendSignedOut(): void {
  backendSignedOut = true;
  clearBackendSessionHint();
}

/** Forget the session timing (sign-out, dead refresh token). */
export function clearBackendSessionHint(): void {
  try {
    hintStorage()?.removeItem(SESSION_HINT_KEY);
  } catch {
    // Nothing stored.
  }
}

function sessionHintIsFresh(hint: BackendSessionHint | null): boolean {
  return hint !== null && hint.accessExpiresAt - SESSION_REFRESH_LEAD_MS > Date.now();
}

/** Run a session operation exclusively in this tab and across tabs. */
function runSessionOp<T>(op: () => Promise<T>): Promise<T> {
  pendingSessionOps += 1;
  const exclusive = () => {
    const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
    return locks?.request
      ? (locks.request(SESSION_LOCK_NAME, op) as Promise<T>)
      : op();
  };
  const run = sessionOpChain.then(exclusive, exclusive);
  sessionOpChain = run.catch(() => undefined).finally(() => {
    pendingSessionOps -= 1;
  });
  return run;
}

/**
 * Before a regular request: wait for a running session operation, then
 * refresh first if this browser's access cookie is about to lapse.
 */
async function ensureFreshSession(): Promise<void> {
  // A fresh cookie stays valid while a session operation runs (/auth/session
  // reuses it), so only a lapsing or unknown session waits.
  if (sessionHintIsFresh(readSessionHint())) return;
  while (pendingSessionOps > 0) await sessionOpChain;
  const hint = readSessionHint();
  if (!hint || sessionHintIsFresh(hint)) return;
  await refreshBackendSession(hint.writtenAt);
}

export function __setSessionHintStorageForTests(storage: HintStorage | null | undefined): void {
  hintStorageForTests = storage;
}

async function apiErrorFromHTTP(error: HTTPError): Promise<ApiError> {
  const { response } = error;
  const fallback =
    response.statusText.trim() || `Request failed with status ${response.status}.`;
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  // Ky 2 pre-parses and consumes non-2xx response bodies into HTTPError.data.
  // Only fall back to reading the response for older Ky/error instances.
  let payload: unknown = error.data;
  if (payload === undefined && !response.bodyUsed) {
    try {
      payload = contentType.includes("json")
        ? await response.clone().json()
        : await response.clone().text();
    } catch {
      payload = undefined;
    }
  }
  if (typeof payload === "string") {
    const text = payload.trim();
    const safeText =
      text &&
      text.length <= 1_000 &&
      !contentType.includes("text/html") &&
      !/^<!doctype html/i.test(text)
        ? text
        : "";
    return new ApiError(response.status, "http_error", safeText || fallback);
  }
  const body =
    payload && typeof payload === "object"
      ? (payload as BackendErrorEnvelope)
      : null;
  if (!body) return new ApiError(response.status, "http_error", fallback);
  if (typeof body.error === "string") {
    return new ApiError(
      response.status,
      body.code ?? "http_error",
      body.error.trim() || body.message?.trim() || fallback,
      body.details,
    );
  }
  const code = body.error?.code ?? body.code ?? "http_error";
  const message =
    body.error?.message?.trim() || body.message?.trim() || fallback;
  return new ApiError(
    response.status,
    code,
    message,
    body.error?.details ?? body.details,
  );
}

function cleanApiPath(path: string): string {
  return path.replace(/^\/+/, "").split("?")[0] ?? "";
}

function shouldAttemptSessionRecovery(path: string): boolean {
  const cleanPath = cleanApiPath(path);
  return (
    cleanPath !== "auth/refresh" &&
    cleanPath !== "auth/google" &&
    cleanPath !== "auth/session"
  );
}

/**
 * Rotate the backend cookies. `staleBefore`: if another tab or call already
 * refreshed after this moment, reuse its cookies instead of rotating again
 * (a second rotation of the same refresh token revokes every session).
 */
async function refreshBackendSession(staleBefore?: number): Promise<boolean> {
  sessionRefreshPromise ??= runSessionOp(async () => {
    const hint = readSessionHint();
    if (
      staleBefore !== undefined &&
      hint !== null &&
      hint.writtenAt > staleBefore &&
      sessionHintIsFresh(hint)
    ) {
      return true;
    }
    try {
      const body = await apiClient
        .post(apiUrl("auth/refresh"), {
          retry: { limit: 0 },
          timeout: 15_000,
        })
        .json<unknown>();
      writeSessionHint(body);
      return true;
    } catch (error) {
      if (error instanceof HTTPError && error.response.status === 401) {
        clearBackendSessionHint();
      }
      return false;
    }
  }).finally(() => {
    sessionRefreshPromise = null;
  });
  return sessionRefreshPromise;
}

async function exchangeFirebaseSession(): Promise<boolean> {
  if (typeof window === "undefined" && !currentIdTokenProviderForTests) {
    return false;
  }
  sessionExchangePromise ??= runSessionOp(async () => {
    try {
      const idToken = currentIdTokenProviderForTests
        ? await currentIdTokenProviderForTests()
        : await import("../auth/firebaseAuth").then((mod) =>
            mod.currentIdToken(),
          );
      if (!idToken) return false;
      try {
        writeSessionHint(
          await apiClient
            .post(apiUrl("auth/session"), {
              json: { idToken },
              retry: { limit: 0 },
              timeout: 15_000,
            })
            .json<unknown>(),
        );
      } catch (error) {
        if (
          !(error instanceof HTTPError) ||
          (error.response.status !== 404 && error.response.status !== 405)
        ) {
          throw error;
        }
        // Rolling-deploy compatibility only. Remove after every backend has
        // /auth/session; never fall back on 401/403/429/5xx because those are
        // real auth/security/availability decisions.
        writeSessionHint(
          await apiClient
            .post(apiUrl("auth/google"), {
              json: { idToken },
              retry: { limit: 0 },
              timeout: 15_000,
            })
            .json<unknown>(),
        );
      }
      return true;
    } catch {
      return false;
    }
  }).finally(() => {
    sessionExchangePromise = null;
  });
  return sessionExchangePromise;
}

async function recoverBackendSession(requestStartedAt: number): Promise<boolean> {
  if (await refreshBackendSession(requestStartedAt)) return true;
  return exchangeFirebaseSession();
}

export function __setCurrentIdTokenProviderForTests(
  provider: (() => Promise<string | null>) | null,
): void {
  currentIdTokenProviderForTests = provider;
}

export async function normalizeApiError(error: unknown): Promise<never> {
  if (error instanceof HTTPError) {
    throw await apiErrorFromHTTP(error);
  }
  throw error;
}

/** Calls that set the backend cookies; they run as session operations. */
function establishesSession(path: string): boolean {
  const cleanPath = cleanApiPath(path);
  return (
    cleanPath === "auth/session" ||
    cleanPath === "auth/google" ||
    cleanPath === "auth/refresh"
  );
}

async function withSessionRefresh<T>(
  path: string,
  request: () => Promise<T>,
): Promise<T> {
  if (establishesSession(path)) {
    try {
      const result = await runSessionOp(request);
      backendSignedOut = false;
      writeSessionHint(result);
      return result;
    } catch (error) {
      if (
        error instanceof HTTPError &&
        error.response.status === 401 &&
        cleanApiPath(path) === "auth/refresh"
      ) {
        clearBackendSessionHint();
      }
      return normalizeApiError(error);
    }
  }
  if (cleanApiPath(path) === "auth/logout") {
    try {
      const result = await withRegularSession(path, request);
      backendSignedOut = true;
      return result;
    } finally {
      clearBackendSessionHint();
    }
  }
  return withRegularSession(path, request);
}

async function withRegularSession<T>(
  path: string,
  request: () => Promise<T>,
): Promise<T> {
  await ensureFreshSession();
  const startedAt = Date.now();
  try {
    return await request();
  } catch (error) {
    if (
      error instanceof HTTPError &&
      error.response.status === 401 &&
      shouldAttemptSessionRecovery(path) &&
      !backendSignedOut &&
      (await recoverBackendSession(startedAt))
    ) {
      try {
        return await request();
      } catch (retryError) {
        return normalizeApiError(retryError);
      }
    }
    return normalizeApiError(error);
  }
}

export async function getJson<T>(path: string, options?: Options): Promise<T> {
  return withSessionRefresh(path, () =>
    apiClient.get(apiUrl(path), options).json<T>(),
  );
}

export async function postJson<T>(
  path: string,
  json?: unknown,
  options?: Options,
): Promise<T> {
  return withSessionRefresh(path, () =>
    apiClient.post(apiUrl(path), { ...options, json }).json<T>(),
  );
}

/** POST a body that is already JSON (built by the caller from cached parts). */
export async function postJsonBody<T>(
  path: string,
  body: string | Blob,
  options?: Options,
): Promise<T> {
  const headers = new Headers(options?.headers as HeadersInit | undefined);
  headers.set("content-type", "application/json");
  return withSessionRefresh(path, () =>
    apiClient.post(apiUrl(path), { ...options, body, headers }).json<T>(),
  );
}

export async function putJson<T>(
  path: string,
  json?: unknown,
  options?: Options,
): Promise<T> {
  return withSessionRefresh(path, () =>
    apiClient.put(apiUrl(path), { ...options, json }).json<T>(),
  );
}

export async function patchJson<T>(
  path: string,
  json?: unknown,
  options?: Options,
): Promise<T> {
  return withSessionRefresh(path, () =>
    apiClient.patch(apiUrl(path), { ...options, json }).json<T>(),
  );
}

export async function deleteJson<T>(
  path: string,
  options?: Options,
): Promise<T> {
  return withSessionRefresh(path, () =>
    apiClient.delete(apiUrl(path), options).json<T>(),
  );
}
