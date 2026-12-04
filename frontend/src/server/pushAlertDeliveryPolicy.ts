import type {
  PendingPushAlertDelivery,
  PendingPushAlertTrigger,
  PushDeviceRecord,
  ServerPushAlert,
} from "@/types/pushAlerts";

export function createPendingPushAlertDelivery(
  eventId: string,
  device: Pick<
    PushDeviceRecord,
    | "settingsPush"
    | "settingsTelegram"
    | "settingsDiscord"
    | "notificationTimeZone"
  >,
  alert: ServerPushAlert,
  candidate: PendingPushAlertTrigger,
): PendingPushAlertDelivery | undefined {
  const delivery: PendingPushAlertDelivery = {
    eventId,
    alert: { ...alert },
    candidate,
    notificationTimeZone: device.notificationTimeZone ?? "UTC",
    push: device.settingsPush && Boolean(alert.push),
    telegram: device.settingsTelegram && Boolean(alert.telegram),
    discord: device.settingsDiscord && Boolean(alert.discord),
  };
  return delivery.push || delivery.telegram || delivery.discord
    ? delivery
    : undefined;
}

/** One external attempt per canonical event/channel within an evaluator run. */
export function externalAlertDeliveryKey(
  eventId: string,
  channel: "telegram" | "discord",
): string {
  return `${eventId}:${channel}`;
}

export function shouldRetainPushAlertState(
  alertIsActive: boolean,
  state: { pendingDelivery?: PendingPushAlertDelivery },
): boolean {
  return alertIsActive || state.pendingDelivery !== undefined;
}

/**
 * Telegram/Discord are user-scoped: only the evaluator that committed the
 * canonical event sends them. A device that loses the race (the open tab or
 * another device already committed) still gets its own device-scoped push.
 */
export function deliveryForCanonicalOutcome(
  delivery: PendingPushAlertDelivery | undefined,
  alreadyTriggered: boolean,
): PendingPushAlertDelivery | undefined {
  if (!delivery || !alreadyTriggered) return delivery;
  return delivery.push
    ? { ...delivery, telegram: false, discord: false }
    : undefined;
}

/** Owner key shared by every push device of one signed-in user. */
export function pushDeviceOwnerKey(
  device: Pick<PushDeviceRecord, "userId" | "deliveryToken" | "token">,
): string {
  return device.userId?.trim() || device.deliveryToken?.trim() || device.token;
}

/**
 * Devices registered before the chart zone was synced have no zone. Use a
 * sibling device of the same user instead of falling back to UTC.
 */
export function ownerNotificationTimeZones(
  devices: readonly Pick<
    PushDeviceRecord,
    "userId" | "deliveryToken" | "token" | "notificationTimeZone"
  >[],
): Map<string, string> {
  const zones = new Map<string, string>();
  for (const device of devices) {
    const zone = device.notificationTimeZone?.trim();
    if (!zone) continue;
    const owner = pushDeviceOwnerKey(device);
    if (!zones.has(owner)) zones.set(owner, zone);
  }
  return zones;
}

/**
 * "Every time" fires at most once per rearm window across the open tab and
 * every device of the user. `lastTriggeredAtMs` values come from the device's
 * own state, the canonical alert snapshot and triggers committed earlier in
 * the same evaluator run.
 */
export function recurringRearmActive(
  nowMs: number,
  lastTriggeredAtMs: readonly (number | undefined)[],
  rearmMs: number,
): boolean {
  return lastTriggeredAtMs.some(
    (value) =>
      value !== undefined &&
      Number.isFinite(value) &&
      nowMs - value < rearmMs &&
      value - nowMs < rearmMs,
  );
}
