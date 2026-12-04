export const EMBEDDED_BROWSER_AUTH_CODE = "auth/disallowed-useragent";

const EMBEDDED_BROWSER_MARKERS =
  /FBAN|FBAV|Instagram|Line\/|Zalo|TikTok|BytedanceWebview|GSA\/|; wv\)|\bwv\b/i;
const IOS_DEVICE = /iPhone|iPad|iPod/i;
const IOS_SYSTEM_BROWSER = /Safari|CriOS|FxiOS|EdgiOS|OPiOS/i;

/** iPhone/iPod, or an iPad (iPadOS reports a Mac user agent with touch). */
export function isIosDevice(userAgent: string, maxTouchPoints = 0): boolean {
  return IOS_DEVICE.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1);
}

/**
 * Google OAuth rejects embedded app browsers with `disallowed_useragent`.
 * `standalone` is true for a site opened from the iOS Home Screen: that web
 * app's user agent also lacks the "Safari" token but it is Safari itself.
 */
export function isEmbeddedAppBrowser(userAgent: string, standalone = false): boolean {
  if (EMBEDDED_BROWSER_MARKERS.test(userAgent)) return true;
  if (standalone) return false;

  // iOS webviews expose AppleWebKit but omit every known system-browser token.
  return (
    IOS_DEVICE.test(userAgent) &&
    /AppleWebKit/i.test(userAgent) &&
    !IOS_SYSTEM_BROWSER.test(userAgent)
  );
}

export function assertGoogleAuthBrowser(userAgent: string, standalone = false): void {
  if (!isEmbeddedAppBrowser(userAgent, standalone)) return;

  throw Object.assign(
    new Error(
      "Google blocks sign-in inside this app browser. Use the top-right menu to open tradingterminal.io.vn in Safari or Chrome, then sign in again.",
    ),
    { code: EMBEDDED_BROWSER_AUTH_CODE },
  );
}
