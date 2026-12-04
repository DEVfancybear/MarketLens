import type { PushDeviceRecord } from "@/types/pushAlerts";

/**
 * Tokens that should receive a push for an event raised by `own`: the caller
 * itself plus every other device of the same backend user that has push
 * enabled. Devices without an owner are never included (legacy rows).
 */
export function pushFanOutTokens(
  own: Pick<PushDeviceRecord, "token" | "userId">,
  devices: ReadonlyArray<Pick<PushDeviceRecord, "token" | "userId" | "settingsPush">>,
): string[] {
  const tokens = new Set<string>([own.token]);
  if (!own.userId) return [...tokens];
  for (const device of devices) {
    if (device.userId === own.userId && device.settingsPush && device.token) {
      tokens.add(device.token);
    }
  }
  return [...tokens];
}
