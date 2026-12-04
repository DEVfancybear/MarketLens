import assert from "node:assert/strict";
import { test } from "node:test";

import {
  assertGoogleAuthBrowser,
  EMBEDDED_BROWSER_AUTH_CODE,
  isEmbeddedAppBrowser,
  isIosDevice,
} from "../../src/services/auth/browserAuthPolicy";

test("detects common embedded app browsers", () => {
  assert.equal(
    isEmbeddedAppBrowser(
      "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148 Zalo/24.1",
    ),
    true,
  );
  assert.equal(
    isEmbeddedAppBrowser(
      "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UP1A; wv) AppleWebKit/537.36 Version/4.0 Chrome/121 Mobile Safari/537.36",
    ),
    true,
  );
});

test("allows Safari and Chrome on iOS", () => {
  assert.equal(
    isEmbeddedAppBrowser(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_3 like Mac OS X) AppleWebKit/605.1.15 Version/17.3 Mobile/15E148 Safari/604.1",
    ),
    false,
  );
  assert.equal(
    isEmbeddedAppBrowser(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_3 like Mac OS X) AppleWebKit/605.1.15 CriOS/121.0 Mobile/15E148 Safari/604.1",
    ),
    false,
  );
});

test("fails before opening Google OAuth in an embedded browser", () => {
  assert.throws(
    () =>
      assertGoogleAuthBrowser(
        "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148 Instagram 320.0",
      ),
    (error: unknown) =>
      (error as { code?: string }).code === EMBEDDED_BROWSER_AUTH_CODE,
  );
});

const IOS_HOME_SCREEN_APP =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";

test("allows the iOS Home Screen web app, which has no Safari token", () => {
  // Without the display-mode signal this UA is indistinguishable from a webview.
  assert.equal(isEmbeddedAppBrowser(IOS_HOME_SCREEN_APP), true);
  assert.equal(isEmbeddedAppBrowser(IOS_HOME_SCREEN_APP, true), false);
  assert.doesNotThrow(() => assertGoogleAuthBrowser(IOS_HOME_SCREEN_APP, true));
  // Standalone never whitelists a known in-app browser.
  assert.equal(
    isEmbeddedAppBrowser("Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148 Zalo/24.1", true),
    true,
  );
});

test("detects iPhone and iPadOS (Mac user agent with touch)", () => {
  assert.equal(isIosDevice(IOS_HOME_SCREEN_APP), true);
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.3 Safari/605.1.15";
  assert.equal(isIosDevice(mac, 5), true);
  assert.equal(isIosDevice(mac, 0), false);
  assert.equal(isIosDevice("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/121"), false);
});
