import type { PushDeviceRecord } from "@/types/pushAlerts";

/**
 * Tokens that receive a push for an event raised by a signed-in user: every
 * device of that user with push enabled, plus the caller's own token when it
 * sent one. The triggering browser does not need push permission itself, so a
 * desktop tab with notifications blocked still reaches the phone. Devices
 * without an owner are never included (legacy rows).
 */
export function pushFanOutTokens(
  userId: string,
  devices: ReadonlyArray<Pick<PushDeviceRecord, "token" | "userId" | "settingsPush">>,
  ownToken?: string,
): string[] {
  const tokens = new Set<string>();
  if (ownToken) tokens.add(ownToken);
  if (!userId) return [...tokens];
  for (const device of devices) {
    if (device.userId === userId && device.settingsPush && device.token) {
      tokens.add(device.token);
    }
  }
  return [...tokens];
}
