/**
 * FCM error codes that mean the token will never deliver again (the browser
 * unsubscribed, the app data was cleared, or the token rotated). Keeping such
 * a device makes every fan-out count a "device" nobody receives on.
 */
const DEAD_PUSH_TOKEN_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
]);

/** The firebase-admin error code (`messaging/...`), or "unknown". */
export function pushErrorCode(error: unknown): string {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string" && code) return code;
  }
  return "unknown";
}

export function isDeadPushTokenError(error: unknown): boolean {
  return DEAD_PUSH_TOKEN_CODES.has(pushErrorCode(error));
}
