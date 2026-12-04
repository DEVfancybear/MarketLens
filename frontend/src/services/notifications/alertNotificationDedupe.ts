/**
 * One popup/sound per canonical alert event per browser.
 *
 * The same trigger can reach a browser along several paths: the open tab's
 * own evaluator, another tab of the same profile, the closed-browser worker's
 * reconcile, and a foreground FCM message. Every path claims the event key
 * first; only the first claim notifies. Keys live in localStorage so tabs of
 * one profile share them.
 */

const STORAGE_KEY = "alertNotifiedEvents";
const MAX_KEYS = 200;
const KEY_TTL_MS = 24 * 60 * 60_000;

type ClaimedKeys = Record<string, number>;

const memoryKeys: ClaimedKeys = {};

function readKeys(): ClaimedKeys {
  if (typeof window === "undefined") return memoryKeys;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return { ...memoryKeys, ...(parsed as ClaimedKeys) };
    }
  } catch {
    /* fall back to the in-memory set */
  }
  return memoryKeys;
}

function writeKeys(keys: ClaimedKeys): void {
  for (const key of Object.keys(memoryKeys)) delete memoryKeys[key];
  Object.assign(memoryKeys, keys);
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(keys));
  } catch {
    /* storage full or blocked: the in-memory set still dedupes this tab */
  }
}

/** Stable key for one trigger: the canonical event id when known. */
export function alertNotificationKey(input: {
  eventId?: string;
  alertId: string;
  triggeredAtMs?: number;
}): string {
  const eventId = input.eventId?.trim();
  if (eventId) return `event:${eventId}`;
  const second =
    input.triggeredAtMs !== undefined && Number.isFinite(input.triggeredAtMs)
      ? Math.floor(input.triggeredAtMs / 1000)
      : "unknown";
  return `alert:${input.alertId}:${second}`;
}

/** Returns true only for the first claim of `key` in this browser profile. */
export function claimAlertNotification(key: string, nowMs = Date.now()): boolean {
  const keys = readKeys();
  if (keys[key] !== undefined && nowMs - keys[key] < KEY_TTL_MS) return false;
  const next: ClaimedKeys = { [key]: nowMs };
  const kept = Object.entries(keys)
    .filter(([existing, at]) => existing !== key && nowMs - at < KEY_TTL_MS)
    .sort((left, right) => right[1] - left[1])
    .slice(0, MAX_KEYS - 1);
  for (const [existing, at] of kept) next[existing] = at;
  writeKeys(next);
  return true;
}

/** Test helper. */
export function resetAlertNotificationClaims(): void {
  for (const key of Object.keys(memoryKeys)) delete memoryKeys[key];
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}
