import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { test } from "node:test";

import {
  isLiveAlertQuote,
  recurringRearmBlocked,
} from "../../src/services/alertConditions";
import {
  alertNotificationKey,
  claimAlertNotification,
  resetAlertNotificationClaims,
} from "../../src/services/notifications/alertNotificationDedupe";
import { BrowserAlertTriggerQueue } from "../../src/services/notifications/browserAlertTriggerQueue";
import { pushFanOutTokens } from "../../src/server/pushFanOut";
import {
  createPendingPushAlertDelivery,
  deliveryForCanonicalOutcome,
  ownerNotificationTimeZones,
  pushDeviceOwnerKey,
  recurringRearmActive,
  recurringRearmUntil,
  splitAtRecurringRearm,
} from "../../src/server/pushAlertDeliveryPolicy";
import { registryRetryDelayMs } from "../../src/services/execution/registryRetry";
import { isDeadPushTokenError, pushErrorCode } from "../../src/server/pushSendErrors";
import { storedAlertTimeZone } from "../../src/services/notifications/alertMessage";
import { listPushDevices } from "../../src/server/pushAlertStore";

const NOW = Date.UTC(2026, 11, 4, 2, 36, 24);

test("a cached snapshot quote is not a live trigger observation", () => {
  // Live (2 s old) and a broker clock running 36 s ahead are live.
  assert.equal(isLiveAlertQuote(NOW - 2_000, NOW), true);
  assert.equal(isLiveAlertQuote(NOW + 36_000, NOW), true);
  // The sidecar snapshot that fired EURUSD with a 21-minute-old timestamp.
  assert.equal(isLiveAlertQuote(NOW - 21 * 60_000, NOW), false);
  // Seconds are accepted as well as milliseconds.
  assert.equal(isLiveAlertQuote((NOW - 1_000) / 1000, NOW), true);
  assert.equal(isLiveAlertQuote(Number.NaN, NOW), false);
});

test("recurring re-arm runs on the browser clock, not the broker event time", () => {
  // Fired locally 5 s ago: blocked even though the stored event time is old.
  assert.equal(
    recurringRearmBlocked({
      nowMs: NOW,
      localFiredAtMs: NOW - 5_000,
      triggeredAtSec: (NOW - 21 * 60_000) / 1000,
    }),
    true,
  );
  // An old snapshot event time alone does not block (nothing fired recently).
  assert.equal(
    recurringRearmBlocked({ nowMs: NOW, triggeredAtSec: (NOW - 21 * 60_000) / 1000 }),
    false,
  );
  // A broker clock 36 s ahead blocks, but never for longer than the window.
  assert.equal(
    recurringRearmBlocked({ nowMs: NOW, triggeredAtSec: (NOW + 36_000) / 1000 }),
    true,
  );
  assert.equal(
    recurringRearmBlocked({ nowMs: NOW, triggeredAtSec: (NOW + 10 * 60_000) / 1000 }),
    false,
  );
  assert.equal(
    recurringRearmBlocked({ nowMs: NOW, localFiredAtMs: NOW - 61_000 }),
    false,
  );
});

test("each alert event notifies a browser profile once across every path", () => {
  resetAlertNotificationClaims();
  const key = alertNotificationKey({ eventId: "evt-1", alertId: "a1", triggeredAtMs: NOW });
  assert.equal(key, "event:evt-1");
  // Open-tab evaluator first, then the foreground FCM copy and the reconcile.
  assert.equal(claimAlertNotification(key, NOW), true);
  assert.equal(claimAlertNotification(key, NOW + 500), false);
  assert.equal(claimAlertNotification(key, NOW + 60_000), false);
  // The next trigger of the same recurring alert is a new event.
  assert.equal(claimAlertNotification("event:evt-2", NOW + 61_000), true);
  // Without an event id, the alert id and trigger second identify it.
  assert.equal(
    alertNotificationKey({ alertId: "a1", triggeredAtMs: NOW + 999 }),
    alertNotificationKey({ alertId: "a1", triggeredAtMs: NOW }),
  );
  resetAlertNotificationClaims();
});

test("an event another evaluator committed first is still handed to notify", async () => {
  const notified: Array<{ value: string; alreadyTriggered: boolean }> = [];
  const queue = new BrowserAlertTriggerQueue<string>({
    isCurrent: () => true,
    attempt: async () => ({
      status: "committed",
      value: "fired",
      alreadyTriggered: true,
    }),
    notify: (value, _candidate, alreadyTriggered) => {
      notified.push({ value, alreadyTriggered });
    },
  });
  queue.enqueue({
    alertId: "a1",
    revision: "crossUp:XAUUSDM:3716.7:false:1:fixed",
    triggerPrice: 3716.731,
    targetPrice: 3716.7,
  });
  await setImmediate();
  await setImmediate();
  assert.deepEqual(notified, [{ value: "fired", alreadyTriggered: true }]);
  queue.dispose();
});

test("push fan-out reaches every push-enabled device of the same user only", () => {
  const devices = [
    { token: "desktop", userId: "user-1", settingsPush: true },
    { token: "phone", userId: "user-1", settingsPush: true },
    { token: "laptop-off", userId: "user-1", settingsPush: false },
    { token: "someone-else", userId: "user-2", settingsPush: true },
    { token: "legacy", userId: undefined, settingsPush: true },
  ];
  assert.deepEqual(
    pushFanOutTokens("user-1", devices, "desktop").sort(),
    ["desktop", "phone"],
  );
  // A tab without push permission (no token of its own) still reaches the
  // user's phone: fan-out is keyed by the signed-in user.
  assert.deepEqual(pushFanOutTokens("user-1", devices), ["desktop", "phone"]);
  // An unknown owner only ever pushes to the caller itself.
  assert.deepEqual(pushFanOutTokens("", devices, "legacy"), ["legacy"]);
  assert.deepEqual(pushFanOutTokens("", devices), []);
});

test("a device that lost the canonical race keeps its push but never re-sends chat", () => {
  const delivery = {
    eventId: "evt-1",
    alert: { id: "a1" } as never,
    candidate: { triggerPrice: 1.3, targetPrice: 1.2, triggeredAt: NOW } as never,
    notificationTimeZone: "Asia/Ho_Chi_Minh",
    push: true,
    telegram: true,
    discord: true,
  };
  assert.equal(deliveryForCanonicalOutcome(delivery, false), delivery);
  assert.deepEqual(deliveryForCanonicalOutcome(delivery, true), {
    ...delivery,
    telegram: false,
    discord: false,
  });
  assert.equal(
    deliveryForCanonicalOutcome({ ...delivery, push: false }, true),
    undefined,
  );
  assert.equal(deliveryForCanonicalOutcome(undefined, true), undefined);
});

test("recurring rearm is shared by the open tab and every device of the user", () => {
  // Browser committed 2 s ago (canonical snapshot): the worker must not fire.
  assert.equal(recurringRearmActive(NOW, [undefined, NOW - 2_000], 60_000), true);
  // Another device committed earlier in the same evaluator run.
  assert.equal(recurringRearmActive(NOW, [undefined, undefined, NOW - 17_000], 60_000), true);
  assert.equal(recurringRearmActive(NOW, [NOW - 61_000, undefined], 60_000), false);
  assert.equal(recurringRearmActive(NOW, [Number.NaN], 60_000), false);
});

test("recurring evaluator matches only ticks past the market-time rearm window", () => {
  // Last event at market time T; the evaluator replays ticks received since its
  // previous run. Matching T+20 s would return alreadyTriggered and the next
  // real event would slip a whole schedule (seen live: 64 s then 119 s gaps).
  const T = 1_750_000_000_000;
  const until = recurringRearmUntil([undefined, T, T - 5_000], 60_000);
  assert.equal(until, T + 60_000);
  const ticks = [
    { price: 10, timestamp: T + 20_000 },
    { price: 11, timestamp: T + 59_999 },
    { price: 12, timestamp: T + 60_000 },
  ];
  const window = splitAtRecurringRearm({ price: 9, timestamp: T }, ticks, until);
  assert.deepEqual(window.previous, ticks[1]);
  assert.deepEqual(window.ticks, [ticks[2]]);
  assert.equal(window.held, 2);
  // Second-based timestamps are normalised; one-time alerts are not filtered.
  assert.equal(
    splitAtRecurringRearm(undefined, [{ price: 1, timestamp: (T + 30_000) / 1000 }], until).ticks.length,
    0,
  );
  assert.deepEqual(splitAtRecurringRearm(undefined, ticks, undefined).ticks, ticks);
  assert.equal(recurringRearmUntil([undefined, Number.NaN], 60_000), undefined);
});

test("devices without a zone borrow a sibling device's zone instead of UTC", () => {
  const zones = ownerNotificationTimeZones([
    { token: "phone", userId: "user-1", notificationTimeZone: undefined },
    { token: "desktop", userId: "user-1", notificationTimeZone: "Asia/Ho_Chi_Minh" },
    { token: "other", userId: "user-2", notificationTimeZone: "Europe/London" },
  ]);
  assert.equal(zones.get(pushDeviceOwnerKey({ token: "phone", userId: "user-1" })), "Asia/Ho_Chi_Minh");
  assert.equal(zones.get("user-2"), "Europe/London");
});

test("a device without a zone stays without one so the worker can fall back", async (t) => {
  // Loading a device used to turn a missing zone into "UTC", so the sibling
  // fallback above never ran and Discord/Telegram from the closed-browser
  // worker showed UTC instead of the chart time zone.
  assert.equal(storedAlertTimeZone(undefined), undefined);
  assert.equal(storedAlertTimeZone(""), undefined);
  assert.equal(storedAlertTimeZone("exchange"), undefined);
  assert.equal(storedAlertTimeZone("not/a-zone"), undefined);
  assert.equal(storedAlertTimeZone("UTC"), "UTC");
  assert.equal(storedAlertTimeZone(" Asia/Ho_Chi_Minh "), "Asia/Ho_Chi_Minh");

  const delivery = createPendingPushAlertDelivery(
    "event-1",
    { settingsPush: false, settingsTelegram: false, settingsDiscord: true, notificationTimeZone: undefined },
    { id: "a1", symbol: "ETHUSDM", condition: "crossUp", price: 1, discord: true } as never,
    { targetPrice: 1, triggerPrice: 1, triggeredAt: 1 } as never,
  );
  assert.equal(delivery?.notificationTimeZone, undefined);

  const originalFetch = globalThis.fetch;
  const originalBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  const originalSecret = process.env.PUSH_WORKER_SECRET;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://api.example.test";
  process.env.PUSH_WORKER_SECRET = "worker-secret";
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalBase === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = originalBase;
    if (originalSecret === undefined) delete process.env.PUSH_WORKER_SECRET;
    else process.env.PUSH_WORKER_SECRET = originalSecret;
  });
  const stored = (token: string, notificationTimeZone?: string) => ({
    token,
    userId: "user-1",
    ...(notificationTimeZone ? { notificationTimeZone } : {}),
    alerts: [],
    settingsPush: false,
    settingsTelegram: false,
    settingsDiscord: true,
    lastPrices: {},
    alertState: {},
    createdAt: 1_750_000_000_000,
    updatedAt: 1_750_000_000_000,
    version: 1,
  });
  globalThis.fetch = async () =>
    Response.json({
      ok: true,
      devices: [stored("phone-token-123456789"), stored("desk-token-123456789", "Asia/Ho_Chi_Minh")],
    });
  const devices = await listPushDevices();
  assert.deepEqual(devices.map((device) => device.notificationTimeZone), [undefined, "Asia/Ho_Chi_Minh"]);
  assert.equal(
    ownerNotificationTimeZones(devices).get(pushDeviceOwnerKey(devices[0])),
    "Asia/Ho_Chi_Minh",
  );
});

test("execution registry polling backs off while the gateway fails", () => {
  assert.equal(registryRetryDelayMs(0), 0);
  assert.equal(registryRetryDelayMs(1), 2_000);
  assert.equal(registryRetryDelayMs(3), 8_000);
  assert.equal(registryRetryDelayMs(50), 60_000);
});

test("push send prunes only tokens FCM reports as unregistered", () => {
  const dead = Object.assign(new Error("Requested entity was not found."), {
    code: "messaging/registration-token-not-registered",
  });
  const transient = Object.assign(new Error("Internal error"), {
    code: "messaging/internal-error",
  });
  assert.equal(isDeadPushTokenError(dead), true);
  assert.equal(isDeadPushTokenError({ code: "messaging/invalid-registration-token" }), true);
  assert.equal(isDeadPushTokenError(transient), false);
  assert.equal(isDeadPushTokenError(new Error("network")), false);
  assert.equal(pushErrorCode(transient), "messaging/internal-error");
  assert.equal(pushErrorCode("boom"), "unknown");
});
