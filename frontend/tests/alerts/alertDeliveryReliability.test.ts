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
  const own = { token: "desktop", userId: "user-1" };
  const tokens = pushFanOutTokens(own, [
    { token: "desktop", userId: "user-1", settingsPush: true },
    { token: "phone", userId: "user-1", settingsPush: true },
    { token: "laptop-off", userId: "user-1", settingsPush: false },
    { token: "someone-else", userId: "user-2", settingsPush: true },
    { token: "legacy", userId: undefined, settingsPush: true },
  ]);
  assert.deepEqual(tokens.sort(), ["desktop", "phone"]);
  // A legacy row without an owner only ever pushes to itself.
  assert.deepEqual(
    pushFanOutTokens({ token: "legacy" }, [
      { token: "phone", userId: "user-1", settingsPush: true },
    ]),
    ["legacy"],
  );
});
