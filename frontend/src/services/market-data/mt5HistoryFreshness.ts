import type { Timeframe } from "../../types";

export interface Mt5FreshnessSnapshot {
  lastError?: string;
  stale?: boolean;
  refreshPending?: boolean;
  freshnessKnown?: boolean;
  lastBarTime?: number;
  minimumFreshBarTime?: number;
  refreshExhausted?: boolean;
}

/**
 * Whether a latest-window MT5 snapshot contains the current bar. A window that
 * does is coherent and may be painted even while the backend still fills
 * older bars (`refreshPending`): the full window only prepends history.
 */
export function isCurrentMt5HistorySnapshot(snapshot: Mt5FreshnessSnapshot): boolean {
  if (snapshot.lastError || snapshot.stale || snapshot.refreshExhausted) return false;
  if (snapshot.freshnessKnown === true) {
    return (
      Number.isFinite(snapshot.lastBarTime) &&
      Number.isFinite(snapshot.minimumFreshBarTime) &&
      (snapshot.lastBarTime ?? 0) >= (snapshot.minimumFreshBarTime ?? Number.POSITIVE_INFINITY)
    );
  }
  if (snapshot.freshnessKnown === false) return false;
  // Older backends omit freshness evidence; only their pending flag says the
  // cached window may be outdated.
  return !snapshot.refreshPending;
}

/** A current latest window whose backend fill is finished. */
export function isAuthoritativeMt5HistorySnapshot(snapshot: Mt5FreshnessSnapshot): boolean {
  return isCurrentMt5HistorySnapshot(snapshot) && !snapshot.refreshPending;
}

/**
 * A latest MT5 window may be shown when it contains the current bar. A stale
 * or unverifiable window must never reach the chart: it can lack the current
 * bar, and replacing it would shift the time and price scales twice.
 */
export function canPublishMt5HistoryPage(snapshot: Mt5FreshnessSnapshot): boolean {
  return isCurrentMt5HistorySnapshot(snapshot);
}

/** A publishable latest window that the backend will not extend any more. */
export function isCompleteMt5HistoryPage(snapshot: Mt5FreshnessSnapshot): boolean {
  return isAuthoritativeMt5HistorySnapshot(snapshot);
}

export function mt5HistoryFreshnessError(
  snapshot: Mt5FreshnessSnapshot,
  symbol: string,
  timeframe: Timeframe,
): string {
  if (snapshot.lastError) return snapshot.lastError;
  if (snapshot.refreshExhausted) {
    return `MT5 ${symbol} ${timeframe} refresh exhausted before reaching the current bar`;
  }
  if (snapshot.stale) return `MT5 ${symbol} ${timeframe} history is stale`;
  if (snapshot.refreshPending) return `MT5 ${symbol} ${timeframe} history refresh is still pending`;
  return `MT5 ${symbol} ${timeframe} freshness could not be verified`;
}
