import type { PushAlertCondition } from "@/types/pushAlerts";
import {
  isFreshTick,
} from "@/services/market-data/tickPrice";
import { normalizeAlertTicks } from "@/services/market-data/alertTicks";
import {
  alertArmingRevision,
  findPriceConditionMatch,
  previousPriceForRevision,
} from "@/services/alertConditions";
import {
  findTechnicalAlertTrigger,
  orderedTechnicalPricePoints,
  targetAt,
  technicalTargetSignature,
} from "@/services/dynamicAlertTargets";
import { symbolAliasCandidates } from "@/services/market-data/symbolAliases";
import {
  backendFeedLabel,
  backendFeedOfSymbol,
  feedSymbol,
} from "@/services/market-data/backendFeeds";
import type {
  PendingPushAlertDelivery,
  PendingPushAlertTrigger,
  PushDeviceRecord,
  ServerPushAlert,
} from "@/types/pushAlerts";
import type { TechnicalAlertEvidence } from "@/types/technicalAlerts";
import {
  alertConditionLabel,
  formatAlertPushMessage,
} from "@/services/notifications/alertMessage";
import { alertNotificationKey } from "@/services/notifications/alertNotificationDedupe";
import { firebaseAdminConfigured, sendFirebasePush } from "./firebaseAdmin";
import { sendUserIntegrationNotifications } from "./externalNotifications";
import {
  listPushDevices,
  updatePushDevice,
} from "./pushAlertStore";
import { pushAlertStateCursor } from "./pushAlertStateMerge";
import { acknowledgeCanonicalAlertTrigger } from "./canonicalAlertTrigger";
import { fetchCanonicalActiveAlerts } from "./canonicalAlertSnapshot";
import { persistBeforeNotification } from "./pushAlertLifecycle";
import { isDeadPushTokenError } from "./pushSendErrors";
import {
  createPendingPushAlertDelivery as createDeviceDelivery,
  deliveryForCanonicalOutcome,
  externalAlertDeliveryKey,
  ownerNotificationTimeZones,
  pushDeviceOwnerKey,
  recurringRearmActive,
  recurringRearmUntil,
  splitAtRecurringRearm,
} from "./pushAlertDeliveryPolicy";

const RECURRING_REARM_MS = 60_000;
const TICK_REPLAY_LOOKBACK_MS = 60 * 60_000;
const STREAM_WARMUP_RETRY_MS = 350;

interface EvaluationResult {
  devices: number;
  alerts: number;
  triggered: number;
  expired: number;
  skipped: number;
  errors: string[];
  debug?: AlertEvaluationDebug[];
}

interface AlertEvaluationDebug {
  token: string;
  alertId: string;
  symbol: string;
  condition: PushAlertCondition;
  target: number;
  prev?: number;
  current?: number;
  open?: number;
  high?: number;
  low?: number;
  since?: number;
  candles?: number;
  met?: boolean;
  skipped?: string;
  blocked?: string;
  messageId?: string;
  external?: Array<{ channel: string; ok: boolean; error?: string }>;
}

interface PriceSnapshot {
  current: number;
  ticks: Array<{ price: number; timestamp: number; receivedAt: number }>;
  receivedThrough: number;
  open?: number;
  high?: number;
  low?: number;
  candles?: unknown[];
}

type PushAlertState = PushDeviceRecord["alertState"][string];
type ExternalChannel = "telegram" | "discord";
type ExternalDeliveryResult = {
  channel: ExternalChannel;
  ok: boolean;
  error?: string;
};
type ExternalDeliveryCache = Map<string, Promise<ExternalDeliveryResult>>;
interface EvaluationDevice {
  device: PushDeviceRecord;
  alerts: ServerPushAlert[];
  canonical: boolean;
}

function alertHasEnabledDestination(
  device: PushDeviceRecord,
  alert: ServerPushAlert,
): boolean {
  return Boolean(
    (device.settingsPush && alert.push) ||
      (device.settingsTelegram && alert.telegram) ||
      (device.settingsDiscord && alert.discord),
  );
}

export function alertSignature(alert: ServerPushAlert): string {
  return `${alertArmingRevision(
    alert.condition,
    alert.symbol,
    alert.price,
    alert.recurring,
    alert.armingRevision,
  )}:${technicalTargetSignature(alert.technicalTarget)}`;
}

async function deliverExternalOnce({
  cache,
  channel,
  device,
  alert,
  delivery,
}: {
  cache: ExternalDeliveryCache;
  channel: ExternalChannel;
  device: PushDeviceRecord;
  alert: ServerPushAlert;
  delivery: PendingPushAlertDelivery;
}): Promise<ExternalDeliveryResult> {
  const key = externalAlertDeliveryKey(delivery.eventId, channel);
  const existing = cache.get(key);
  if (existing) return existing;

  const work = sendUserIntegrationNotifications(
    device.deliveryToken,
    {
      alertId: alert.id,
      symbol: alert.symbol,
      condition: alert.condition,
      conditionLabel: alertConditionLabel(alert.condition, alert.technicalTarget),
      targetPrice: delivery.candidate.targetPrice,
      triggerPrice: delivery.candidate.triggerPrice,
      note: alert.note,
      triggeredAt: delivery.candidate.triggeredAt,
      // No "UTC" default: the Go API resolves a missing zone from the
      // account's saved chart setting.
      timeZone: delivery.notificationTimeZone ?? device.notificationTimeZone,
      source: "closed-browser-worker",
    },
    {
      telegram: channel === "telegram",
      discord: channel === "discord",
    },
  )
    .then((items): ExternalDeliveryResult => {
      const item = items.find((candidate) => candidate.channel === channel);
      return item
        ? { channel, ok: item.ok, error: item.error }
        : { channel, ok: false, error: `${channel} returned no delivery result` };
    })
    .catch((error): ExternalDeliveryResult => ({
      channel,
      ok: false,
      error: error instanceof Error ? error.message : `${channel} send failed`,
    }));
  cache.set(key, work);
  const outcome = await work;
  if (!outcome.ok && cache.get(key) === work) cache.delete(key);
  return outcome;
}

async function deliverTriggerNotifications({
  device,
  alert,
  delivery,
  canSendFirebase,
  debugEntry,
  result,
  externalCache,
}: {
  device: PushDeviceRecord;
  alert: ServerPushAlert;
  delivery: PendingPushAlertDelivery;
  canSendFirebase: boolean;
  debugEntry: AlertEvaluationDebug;
  result: EvaluationResult;
  externalCache: ExternalDeliveryCache;
}): Promise<PendingPushAlertDelivery | undefined> {
  const { candidate } = delivery;
  const message = formatAlertPushMessage({
    symbol: alert.symbol,
    condition: alert.condition,
    technicalTarget: alert.technicalTarget,
    targetPrice: candidate.targetPrice,
    triggerPrice: candidate.triggerPrice,
    triggeredAt: candidate.triggeredAt,
    timeZone:
      delivery.notificationTimeZone ??
      device.notificationTimeZone ??
      "UTC",
    note: alert.note,
    source: "closed-browser-worker",
  });
  let push = delivery.push;
  let telegram = delivery.telegram;
  let discord = delivery.discord;

  if (push) {
    try {
      if (!canSendFirebase) throw new Error("Firebase Admin is not configured.");
      debugEntry.messageId = await sendFirebasePush({
        token: device.token,
        title: message.title,
        body: message.body,
        data: {
          // Same key the open tab claims (alertNotificationDedupe), so the
          // service worker tag and a foreground tab collapse duplicates.
          eventKey: alertNotificationKey({
            eventId: delivery.eventId,
            alertId: alert.id,
            triggeredAtMs: candidate.triggeredAt,
          }),
          alertId: alert.id,
          symbol: alert.symbol,
          condition: alert.condition,
          targetPrice: String(candidate.targetPrice),
          triggerPrice: String(candidate.triggerPrice),
          triggeredAt: String(candidate.triggeredAt),
          timeZone:
            delivery.notificationTimeZone ??
            device.notificationTimeZone ??
            "UTC",
          source: "server-worker",
        },
      });
      push = false;
    } catch (error) {
      result.errors.push(
        `${alert.symbol}/${alert.id}/push: ${error instanceof Error ? error.message : "push send failed"}`,
      );
      // An unregistered token never delivers: retrying it every run only
      // keeps this event pending. The device re-registers when its app opens.
      if (isDeadPushTokenError(error)) push = false;
    }
  }

  const externalResults: ExternalDeliveryResult[] = [];
  for (const channel of ["telegram", "discord"] as const) {
    if (channel === "telegram" ? !telegram : !discord) continue;
    const item = await deliverExternalOnce({
      cache: externalCache,
      channel,
      device,
      alert,
      delivery,
    });
    externalResults.push(item);
    if (item.ok) {
      if (channel === "telegram") telegram = false;
      else discord = false;
    }
    if (!item.ok) {
      result.errors.push(
        `${alert.symbol}/${alert.id}/${item.channel}: ${item.error ?? "external send failed"}`,
      );
    }
  }
  if (externalResults.length > 0) {
    debugEntry.external = [
      ...(debugEntry.external ?? []),
      ...externalResults,
    ];
  }

  return push || telegram || discord
    ? { ...delivery, push, telegram, discord }
    : undefined;
}

function committedAlertState(
  base: PushAlertState | undefined,
  signature: string,
  alert: ServerPushAlert,
  candidate: PendingPushAlertTrigger,
  pendingDelivery?: PendingPushAlertDelivery,
): PushAlertState {
  return {
    signature,
    lastTriggeredAt: candidate.triggeredAt,
    lastEvaluatedAt: base?.lastEvaluatedAt ?? candidate.triggeredAt,
    oneTimeFired: !alert.recurring,
    triggerPrice: candidate.triggerPrice,
    targetPrice: candidate.targetPrice,
    // The trigger itself is the newest broker-time cursor. Keeping the old
    // cursor here replays the same crossing after a recurring alert re-arms.
    lastMarketTimestamp: candidate.triggerEvidence.current.timestamp * 1000,
    triggerEvidence: candidate.triggerEvidence,
    pendingDelivery,
    expiredAt: base?.expiredAt,
  };
}

function epochSeconds(value: number): number {
  return value >= 100_000_000_000 ? value / 1000 : value;
}

function epochMillis(value: number): number {
  return value >= 100_000_000_000 ? value : value * 1000;
}

async function fetchFeedPrice(symbol: string): Promise<PriceSnapshot | undefined> {
  const configuredBase = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  const apiBase = (configuredBase || "http://localhost:8080").replace(/\/+$/, "");
  const normalized = symbol.trim().toUpperCase();
  const feed = backendFeedOfSymbol(normalized);
  // Broker aliases (BTCUSDT ↔ BTCUSD) are an MT5 concept; Binance names are exact.
  const candidates = feed === "mt5" ? symbolAliasCandidates(normalized) : [feedSymbol(normalized)];

  let lastError: unknown;
  for (const candidate of candidates) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res = await fetch(
          `${apiBase}/api/v1/${feed}/ticks?symbols=${encodeURIComponent(candidate)}&since=${Date.now() - TICK_REPLAY_LOOKBACK_MS}`,
          { cache: "no-store" },
        );
        if (!res.ok) {
          throw new Error(
            `${backendFeedLabel(feed)} ticks request failed (${res.status} ${res.statusText})`,
          );
        }
        const body = (await res.json()) as {
          connected?: boolean;
          ticks?: Array<{
            symbol?: string;
            bid?: number;
            ask?: number;
            timestamp?: number;
            time_msc?: number;
            received_at?: number;
          }>;
        };
        if (body.connected === false) return undefined;
        const receivedTicks = normalizeAlertTicks(body.ticks ?? [], candidate);
        const receivedLatest = receivedTicks[receivedTicks.length - 1];
        if (receivedLatest && isFreshTick(receivedLatest.receivedAt)) {
          const ticks = orderedTechnicalPricePoints(undefined, receivedTicks);
          const latest = ticks[ticks.length - 1];
          if (latest) {
            return {
              current: latest.price,
              ticks,
              receivedThrough: receivedLatest.receivedAt,
            };
          }
        }
      } catch (error) {
        lastError = error;
        if (attempt === 0) {
          // A cold bridge can briefly return a transport/5xx error while its
          // on-demand symbol subscription is being installed. Retry once
          // before falling through to the next known alias.
          await new Promise((resolve) =>
            setTimeout(resolve, STREAM_WARMUP_RETRY_MS),
          );
          continue;
        }
        break;
      }
      if (attempt === 0) {
        // The first request also asks Go/Python to select catalog-only symbols.
        // Give that on-demand subscription one short chance to publish its first
        // tick instead of skipping the symbol for an entire evaluator interval.
        await new Promise((resolve) =>
          setTimeout(resolve, STREAM_WARMUP_RETRY_MS),
        );
      }
    }
  }
  if (lastError) throw lastError;
  return undefined;
}

async function fetchCurrentPrice(symbol: string): Promise<PriceSnapshot | undefined> {
  // Alerts read the same backend feed as the chart (MT5 or Binance). Never
  // silently evaluate one against OANDA/TwelveData: small feed and spread
  // differences can report a crossing that never appeared on the chart.
  return fetchFeedPrice(symbol);
}

function shouldEvaluate(device: PushDeviceRecord, alert: ServerPushAlert) {
  const signature = alertSignature(alert);
  const state = device.alertState[alert.id];
  // A pending delivery owns a frozen alert snapshot. It must be drained even
  // when the browser has already edited/re-armed the same client id; otherwise
  // the new signature would hide the old notification forever.
  if (
    !state ||
    (state.signature !== signature && state.pendingDelivery === undefined)
  ) {
    if (
      alert.lastTriggeredAt !== undefined &&
      alert.triggerPrice !== undefined
    ) {
      const lifecycleCursor = Math.max(
        alert.lastTriggeredAt,
        alert.updatedAt,
      );
      return {
        signature,
        state: {
          signature,
          lastTriggeredAt: alert.lastTriggeredAt,
          // A later edit may have re-armed this definition without clearing
          // legacy recurring trigger fields. Never replay observations from
          // before the latest canonical definition timestamp.
          lastEvaluatedAt: lifecycleCursor,
          lastMarketTimestamp: lifecycleCursor,
          oneTimeFired: !alert.recurring,
          triggerPrice: alert.triggerPrice,
          targetPrice: alert.targetPrice,
          triggerEvidence: alert.triggerEvidence,
        },
      };
    }
    return { signature };
  }
  return { signature, state };
}

// Serializes evaluate calls within this process. PostgreSQL optimistic
// versions and canonical trigger idempotency protect cross-instance overlaps.
let inFlight: Promise<EvaluationResult> | null = null;

export function evaluatePushAlerts(
  options: { debug?: boolean } = {},
): Promise<EvaluationResult> {
  if (inFlight) return inFlight;
  const run = runEvaluation(options).finally(() => {
    if (inFlight === run) inFlight = null;
  });
  inFlight = run;
  return run;
}

async function runEvaluation(
  options: { debug?: boolean },
): Promise<EvaluationResult> {
  const result: EvaluationResult = {
    devices: 0,
    alerts: 0,
    triggered: 0,
    expired: 0,
    skipped: 0,
    errors: [],
  };
  if (options.debug) result.debug = [];

  const canSendFirebase = firebaseAdminConfigured();
  const externalCache: ExternalDeliveryCache = new Map();

  const devices = await listPushDevices();
  result.devices = devices.length;
  const canonicalByOwner = new Map<string, Promise<ServerPushAlert[]>>();
  const reportedSnapshotFailures = new Set<string>();
  const evaluationDevices: EvaluationDevice[] = await Promise.all(
    devices.map(async (device) => {
      const token = device.deliveryToken?.trim();
      if (
        !token ||
        (!device.settingsPush &&
          !device.settingsTelegram &&
          !device.settingsDiscord)
      ) {
        return { device, alerts: device.alerts, canonical: false };
      }
      try {
        let request = canonicalByOwner.get(token);
        if (!request) {
          request = fetchCanonicalActiveAlerts(token);
          canonicalByOwner.set(token, request);
        }
        const alerts = (await request).filter((alert) =>
          alertHasEnabledDestination(device, alert),
        );
        return { device, alerts, canonical: true };
      } catch (error) {
        if (!reportedSnapshotFailures.has(token)) {
          reportedSnapshotFailures.add(token);
          result.errors.push(
            `${device.token.slice(-8)}: canonical alert snapshot unavailable; using durable browser fallback (${error instanceof Error ? error.message : "request failed"}).`,
          );
        }
        return { device, alerts: device.alerts, canonical: false };
      }
    }),
  );

  const symbols = new Set<string>();
  for (const { device, alerts } of evaluationDevices) {
    if (
      !device.deliveryToken ||
      !device.settingsPush &&
      !device.settingsTelegram &&
      !device.settingsDiscord
    ) {
      continue;
    }
    for (const alert of alerts) symbols.add(alert.symbol);
  }

  const prices: Record<string, PriceSnapshot> = {};
  await Promise.all(
    [...symbols].map(async (symbol) => {
      try {
        const price = await fetchCurrentPrice(symbol);
        if (price !== undefined) prices[symbol] = price;
      } catch (error) {
        result.errors.push(
          `${symbol}: ${error instanceof Error ? error.message : "price fetch failed"}`,
        );
      }
    }),
  );

  const now = Date.now();
  const ownerZones = ownerNotificationTimeZones(devices);
  // Recurring triggers committed earlier in this run, per user and alert id.
  // Every device of one user evaluates the same canonical alert; without this
  // each device commits its own event seconds apart.
  const committedThisRun = new Map<string, number>();
  for (const evaluationDevice of evaluationDevices) {
    const sourceDevice = evaluationDevice.device;
    const ownerKey = pushDeviceOwnerKey(sourceDevice);
    const device: PushDeviceRecord = sourceDevice.notificationTimeZone
      ? sourceDevice
      : {
          ...sourceDevice,
          notificationTimeZone: ownerZones.get(ownerKey),
        };
    const runKey = (alertId: string) => `${ownerKey}\u0000${alertId}`;
    const createPendingPushAlertDelivery = (
      canonical: { eventId: string; alreadyTriggered?: boolean },
      target: PushDeviceRecord,
      alert: ServerPushAlert,
      candidate: PendingPushAlertTrigger,
    ) =>
      deliveryForCanonicalOutcome(
        createDeviceDelivery(canonical.eventId, target, alert, candidate),
        canonical.alreadyTriggered === true,
      );
    const alertsForDevice = [...evaluationDevice.alerts];
    const authoritativeIds = evaluationDevice.canonical
      ? new Set(alertsForDevice.map((alert) => alert.id))
      : undefined;
    const activeIds = new Set(alertsForDevice.map((alert) => alert.id));
    for (const state of Object.values(device.alertState)) {
      const retained = state.pendingDelivery?.alert;
      if (retained && !activeIds.has(retained.id)) {
        alertsForDevice.push(retained);
        activeIds.add(retained.id);
      }
    }
    const hasPendingDelivery = alertsForDevice.some(
      (alert) => device.alertState[alert.id]?.pendingDelivery !== undefined,
    );
    if (
      ((!device.settingsPush &&
        !device.settingsTelegram &&
        !device.settingsDiscord) &&
        !hasPendingDelivery) ||
      alertsForDevice.length === 0
    ) {
      continue;
    }
    if (!device.deliveryToken) {
      result.skipped += alertsForDevice.length;
      result.errors.push(
        `${device.token.slice(-8)}: closed-browser alerts skipped because the signed delivery token is missing.`,
      );
      continue;
    }
    const lastPrices = { ...device.lastPrices };
    const previousPrices = { ...device.lastPrices };
    const alertState = { ...device.alertState };
    const alertSignatures: Record<string, string> = {};
    const authoritativeAlertSignatures: Record<string, string> | undefined =
      evaluationDevice.canonical ? {} : undefined;
    const removedAlertState: Record<
      string,
      { signature: string; eventId?: string; cursor: number }
    > = {};

    for (const alert of alertsForDevice) {
      result.alerts += 1;
      const { signature, state } = shouldEvaluate(device, alert);
      alertSignatures[alert.id] = signature;
      if (authoritativeIds?.has(alert.id) && authoritativeAlertSignatures) {
        authoritativeAlertSignatures[alert.id] = signature;
      }
      if (
        state?.signature === signature &&
        state.canonicalRejectedAt !== undefined
      ) {
        result.skipped += 1;
        result.debug?.push({
          token: device.token.slice(-8),
          alertId: alert.id,
          symbol: alert.symbol,
          condition: alert.condition,
          target: alert.price,
          skipped: state.canonicalRejectedReason ?? "canonical trigger rejected",
        });
        continue;
      }
      const pendingTrigger = state?.pendingTrigger;
      if (pendingTrigger) {
        const debugEntry: AlertEvaluationDebug = {
          token: device.token.slice(-8),
          alertId: alert.id,
          symbol: alert.symbol,
          condition: alert.condition,
          target: pendingTrigger.targetPrice,
          current: pendingTrigger.triggerPrice,
          met: true,
          blocked: "pending canonical persistence",
        };
        result.debug?.push(debugEntry);
        const retry = await persistBeforeNotification(
          () =>
            acknowledgeCanonicalAlertTrigger(
              device.deliveryToken,
              alert,
              pendingTrigger,
            ),
          (canonical) => {
            const delivery = createPendingPushAlertDelivery(
              canonical,
              device,
              alert,
              pendingTrigger,
            );
            return delivery
              ? deliverTriggerNotifications({
                  device,
                  alert,
                  delivery,
                  canSendFirebase,
                  debugEntry,
                  result,
                  externalCache,
                })
              : Promise.resolve(undefined);
          },
        );
        if (!retry.committed) {
          result.skipped += 1;
          result.errors.push(
            `${alert.symbol}/${alert.id}: ${retry.persistenceError}`,
          );
          alertState[alert.id] = retry.retryable
            ? { ...state, signature, pendingTrigger }
            : {
                ...state,
                signature,
                pendingTrigger: undefined,
                canonicalRejectedAt: now,
                canonicalRejectedReason: retry.persistenceError,
              };
          continue;
        }
        if (!retry.canonical.alreadyTriggered) result.triggered += 1;
        if (retry.notificationError) {
          result.errors.push(
            `${alert.symbol}/${alert.id}: ${retry.notificationError}`,
          );
        }
        committedThisRun.set(runKey(alert.id), pendingTrigger.triggeredAt);
        alertState[alert.id] = committedAlertState(
          state,
          signature,
          alert,
          pendingTrigger,
          retry.notificationError
            ? createPendingPushAlertDelivery(
                retry.canonical,
                device,
                alert,
                pendingTrigger,
              )
            : retry.notification,
        );
        continue;
      }

      const pendingDelivery = state?.pendingDelivery;
      if (pendingDelivery) {
        const debugEntry: AlertEvaluationDebug = {
          token: device.token.slice(-8),
          alertId: alert.id,
          symbol: alert.symbol,
          condition: alert.condition,
          target: pendingDelivery.candidate.targetPrice,
          current: pendingDelivery.candidate.triggerPrice,
          met: true,
          blocked: "pending notification delivery",
        };
        result.debug?.push(debugEntry);
        const remaining = await deliverTriggerNotifications({
          device,
          // Use the immutable snapshot captured at canonical commit. The
          // active browser definition may have been edited since then.
          alert: pendingDelivery.alert,
          delivery: pendingDelivery,
          canSendFirebase,
          debugEntry,
          result,
          externalCache,
        });
        if (!remaining) {
          removedAlertState[alert.id] = {
            signature: state?.signature ?? signature,
            eventId: pendingDelivery.eventId,
            cursor: pushAlertStateCursor(state),
          };
        }
        if (
          !remaining &&
          !evaluationDevice.alerts.some((item) => item.id === alert.id)
        ) {
          delete alertState[alert.id];
        } else if (!remaining && state?.signature !== signature) {
          // The old event is fully delivered, but this id now represents a
          // newly armed definition. Start that revision with a clean cursor on
          // the next evaluator pass.
          alertState[alert.id] = { signature };
        } else {
          alertState[alert.id] = { ...state, pendingDelivery: remaining };
        }
        if (remaining) result.skipped += 1;
        continue;
      }

      const price = prices[alert.symbol];
      if (price === undefined) {
        result.skipped += 1;
        result.debug?.push({
          token: device.token.slice(-8),
          alertId: alert.id,
          symbol: alert.symbol,
          condition: alert.condition,
          target: alert.price,
          skipped: "price unavailable",
        });
        continue;
      }

      const sameAlertState = state?.signature === signature;
      const since =
        sameAlertState && state?.lastEvaluatedAt !== undefined
          ? state.lastEvaluatedAt
          : alert.updatedAt;
      const prev = previousPriceForRevision(
        signature,
        state?.signature,
        previousPrices[alert.symbol],
      );
      const oneTimeFired = state?.oneTimeFired && !alert.recurring;
      // The open tab and the user's other devices commit to the same canonical
      // alert: its snapshot time and this run's commits block a re-fire too.
      // Trigger times are market times (tick `time_msc`), like the canonical
      // event's `triggered_at`.
      const lastTriggers = [
        state?.lastTriggeredAt,
        alert.lastTriggeredAt,
        committedThisRun.get(runKey(alert.id)),
      ];
      const rearmBlocked =
        alert.recurring &&
        recurringRearmActive(now, lastTriggers, RECURRING_REARM_MS);
      const replayTicks = orderedTechnicalPricePoints(
        state?.lastMarketTimestamp,
        price.ticks.filter((tick) => tick.receivedAt > since),
      );
      const matchWindow = splitAtRecurringRearm(
        prev === undefined || state?.lastMarketTimestamp === undefined
          ? undefined
          : { price: prev, timestamp: state.lastMarketTimestamp },
        replayTicks,
        alert.recurring
          ? recurringRearmUntil(lastTriggers, RECURRING_REARM_MS)
          : undefined,
      );
      const matchedTechnical = alert.technicalTarget
        ? findTechnicalAlertTrigger(
            alert.condition,
            alert.technicalTarget,
            matchWindow.previous,
            matchWindow.ticks,
          )
        : undefined;
      const matchedLegacy = alert.technicalTarget
        ? undefined
        : findPriceConditionMatch(
            alert.condition,
            alert.price,
            matchWindow.previous,
            matchWindow.ticks,
          );
      const matchedTick = matchedTechnical?.point ?? matchedLegacy?.point;
      const matchedTargetPrice = matchedTechnical?.targetPrice ?? alert.price;
      const triggerEvidence: TechnicalAlertEvidence | undefined = matchedTick
        ? matchedTechnical?.evidence ?? {
            ...(matchedLegacy?.previous && Number.isFinite(matchedLegacy.previous.timestamp)
              ? {
                  previous: {
                    price: matchedLegacy.previous.price,
                    timestamp: epochSeconds(matchedLegacy.previous.timestamp),
                  },
                }
              : {}),
            current: {
              price: matchedTick.price,
              timestamp: epochSeconds(matchedTick.timestamp),
            },
          }
        : undefined;
      const met = matchedTick !== undefined;
      const finalTick = replayTicks[replayTicks.length - 1];
      const evaluatedThrough = price.receivedThrough;
      const lastMarketTimestamp = finalTick?.timestamp ?? state?.lastMarketTimestamp;
      const acceptedCurrent = finalTick?.price ?? previousPrices[alert.symbol] ?? price.current;
      const finalTarget = alert.technicalTarget && finalTick
        ? targetAt(alert.technicalTarget, finalTick.timestamp)
        : undefined;
      const expiredAt = finalTarget && !finalTarget.active && finalTarget.reason === "expired"
        ? epochMillis(finalTick!.timestamp)
        : state?.expiredAt;
      const alreadyExpired = state?.expiredAt !== undefined;
      if (!alreadyExpired && expiredAt !== undefined) result.expired += 1;

      const debugEntry: AlertEvaluationDebug = {
        token: device.token.slice(-8),
        alertId: alert.id,
        symbol: alert.symbol,
        condition: alert.condition,
        target: alert.price,
        prev,
        current: acceptedCurrent,
        since,
        candles: replayTicks.length,
        met,
        blocked: oneTimeFired
          ? "one-time fired"
          : alreadyExpired
            ? "expired"
          : rearmBlocked
            ? "recurring rearm"
            : undefined,
      };
      result.debug?.push(debugEntry);

      if (
        !oneTimeFired &&
        !alreadyExpired &&
        !rearmBlocked &&
        matchedTick &&
        triggerEvidence
      ) {
        const candidate: PendingPushAlertTrigger = {
          triggerPrice: matchedTick.price,
          targetPrice: matchedTargetPrice,
          triggeredAt: epochMillis(matchedTick.timestamp),
          triggerEvidence,
        };
        const cursorState: PushAlertState = {
          signature,
          lastTriggeredAt: state?.lastTriggeredAt,
          lastEvaluatedAt: evaluatedThrough,
          triggerPrice: state?.triggerPrice,
          targetPrice: state?.targetPrice,
          lastMarketTimestamp,
          oneTimeFired: state?.oneTimeFired,
          triggerEvidence: state?.triggerEvidence,
          expiredAt,
        };
        const attempt = await persistBeforeNotification(
          () =>
            acknowledgeCanonicalAlertTrigger(
              device.deliveryToken,
              alert,
              candidate,
            ),
          (canonical) => {
            const delivery = createPendingPushAlertDelivery(
              canonical,
              device,
              alert,
              candidate,
            );
            return delivery
              ? deliverTriggerNotifications({
                  device,
                  alert,
                  delivery,
                  canSendFirebase,
                  debugEntry,
                  result,
                  externalCache,
                })
              : Promise.resolve(undefined);
          },
        );
        if (!attempt.committed) {
          result.skipped += 1;
          result.errors.push(
            `${alert.symbol}/${alert.id}: ${attempt.persistenceError}`,
          );
          alertState[alert.id] = attempt.retryable
            ? { ...cursorState, pendingTrigger: candidate }
            : {
                ...cursorState,
                pendingTrigger: undefined,
                canonicalRejectedAt: now,
                canonicalRejectedReason: attempt.persistenceError,
              };
        } else {
          if (!attempt.canonical.alreadyTriggered) result.triggered += 1;
          if (attempt.notificationError) {
            result.errors.push(
              `${alert.symbol}/${alert.id}: ${attempt.notificationError}`,
            );
          }
          committedThisRun.set(runKey(alert.id), candidate.triggeredAt);
          alertState[alert.id] = committedAlertState(
            cursorState,
            signature,
            alert,
            candidate,
            attempt.notificationError
              ? createPendingPushAlertDelivery(
                  attempt.canonical,
                  device,
                  alert,
                  candidate,
                )
              : attempt.notification,
          );
        }
      } else {
        alertState[alert.id] = {
          signature,
          lastTriggeredAt: state?.lastTriggeredAt,
          lastEvaluatedAt: evaluatedThrough,
          oneTimeFired: state?.oneTimeFired,
          triggerPrice: state?.triggerPrice,
          targetPrice: state?.targetPrice,
          lastMarketTimestamp,
          triggerEvidence: state?.triggerEvidence,
          expiredAt,
        };
      }

      lastPrices[alert.symbol] = acceptedCurrent;
    }

    await updatePushDevice(sourceDevice, {
      lastPrices,
      alertState,
      alertSignatures,
      authoritativeAlertSignatures,
      removedAlertState,
    });
  }

  return result;
}
