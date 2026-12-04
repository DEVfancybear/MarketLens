export type PriceAlertCondition = "above" | "below" | "crossUp" | "crossDown";

export function alertArmingRevision(
  condition: PriceAlertCondition,
  symbol: string,
  target: number,
  recurring: boolean,
  armingRevision: number,
): string {
  return [condition, symbol, target, recurring, armingRevision].join(":");
}

export function previousPriceForRevision(
  revision: string,
  previousRevision: string | undefined,
  previousPrice: number | undefined,
): number | undefined {
  return revision === previousRevision ? previousPrice : undefined;
}

export function conditionForTargetSide(
  base: PriceAlertCondition,
  target: number,
  current: number | undefined,
): PriceAlertCondition {
  if (current === undefined) return base;
  const targetIsAbove = target >= current;
  if (base === "crossUp" || base === "crossDown") {
    return targetIsAbove ? "crossUp" : "crossDown";
  }
  return targetIsAbove ? "above" : "below";
}

export function hasAlertArmingChange(
  current: {
    symbol: string;
    condition: PriceAlertCondition;
    price: number;
    recurring: boolean;
    enabled: boolean;
    technicalTarget?: unknown;
    note?: string;
    sound?: boolean;
    browser?: boolean;
    push?: boolean;
    telegram?: boolean;
    discord?: boolean;
  },
  patch: Partial<{
    symbol: string;
    condition: PriceAlertCondition;
    price: number;
    recurring: boolean;
    enabled: boolean;
    technicalTarget?: unknown;
    note?: string;
    sound?: boolean;
    browser?: boolean;
    push?: boolean;
    telegram?: boolean;
    discord?: boolean;
  }>,
): boolean {
  const targetChanged =
    patch.technicalTarget !== undefined &&
    JSON.stringify(patch.technicalTarget) !== JSON.stringify(current.technicalTarget);
  return (
    (patch.symbol !== undefined && patch.symbol !== current.symbol) ||
    (patch.condition !== undefined && patch.condition !== current.condition) ||
    (patch.price !== undefined && patch.price !== current.price) ||
    (patch.recurring !== undefined && patch.recurring !== current.recurring) ||
    targetChanged
  );
}

export function isPriceConditionMet(
  condition: PriceAlertCondition,
  target: number,
  previous: number | undefined,
  current: number,
): boolean {
  if (!Number.isFinite(target) || !Number.isFinite(current)) return false;

  switch (condition) {
    case "above":
      return current >= target;
    case "below":
      return current <= target;
    case "crossUp":
      return previous !== undefined && previous < target && current >= target;
    case "crossDown":
      return previous !== undefined && previous > target && current <= target;
  }
}

export interface AlertPricePoint {
  price: number;
  timestamp: number;
}

export interface AlertPriceMatch {
  point: AlertPricePoint;
  previous?: AlertPricePoint;
}

export function findPriceConditionMatch(
  condition: PriceAlertCondition,
  target: number,
  previousPoint: AlertPricePoint | undefined,
  points: AlertPricePoint[],
): AlertPriceMatch | undefined {
  let previous = previousPoint;
  for (const point of points) {
    if (isPriceConditionMet(condition, target, previous?.price, point.price)) {
      return { point, ...(previous ? { previous } : {}) };
    }
    previous = point;
  }
  return undefined;
}

export function findPriceConditionTrigger(
  condition: PriceAlertCondition,
  target: number,
  previousPrice: number | undefined,
  points: AlertPricePoint[],
): AlertPricePoint | undefined {
  return findPriceConditionMatch(
    condition,
    target,
    previousPrice === undefined
      ? undefined
      : { price: previousPrice, timestamp: Number.NaN },
    points,
  )?.point;
}

/** Final persistence guard shared by live and reconciled triggers. */
export function isTriggerPriceValid(
  condition: PriceAlertCondition,
  target: number,
  triggerPrice: number,
): boolean {
  if (!Number.isFinite(target) || !Number.isFinite(triggerPrice)) return false;
  return condition === "above" || condition === "crossUp"
    ? triggerPrice >= target
    : triggerPrice <= target;
}

/** Quotes older than this are snapshots, not live market observations. */
export const LIVE_ALERT_QUOTE_MAX_AGE_MS = 2 * 60_000;

/**
 * True when a quote's market timestamp is recent enough to trigger an alert.
 * Broker clocks may run ahead of the browser, so future timestamps are live.
 */
export function isLiveAlertQuote(
  timestampMs: number,
  nowMs: number,
  maxAgeMs = LIVE_ALERT_QUOTE_MAX_AGE_MS,
): boolean {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return false;
  const ms = timestampMs >= 100_000_000_000 ? timestampMs : timestampMs * 1000;
  return nowMs - ms <= maxAgeMs;
}

/**
 * Re-arm gate for "Every time" alerts. The gate runs on the browser clock:
 * `triggeredAtSec` is the canonical event time (broker clock), which can be
 * minutes behind for a snapshot quote or seconds ahead for a skewed broker,
 * so it only blocks while it is plausibly recent.
 */
export function recurringRearmBlocked({
  nowMs,
  localFiredAtMs,
  triggeredAtSec,
  rearmMs = 60_000,
}: {
  nowMs: number;
  localFiredAtMs?: number;
  triggeredAtSec?: number;
  rearmMs?: number;
}): boolean {
  if (localFiredAtMs !== undefined && nowMs - localFiredAtMs < rearmMs) {
    return true;
  }
  if (triggeredAtSec === undefined || !Number.isFinite(triggeredAtSec)) {
    return false;
  }
  const age = nowMs - triggeredAtSec * 1000;
  // Clamp a broker clock running ahead so it cannot block longer than rearmMs.
  return age < rearmMs && age > -rearmMs;
}
