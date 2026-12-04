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

/** Whether a latest-window MT5 snapshot contains the current bar. */
function isCurrentMt5HistorySnapshot(snapshot: Mt5FreshnessSnapshot): boolean {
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
 * A latest MT5 window reaches the chart only when it contains the current bar
 * and the backend is not still filling it. A stale window can lack the current
 * bar; a pending seed (e.g. 24 of 60 monthly bars) would be replaced moments
 * later, so the chart would load in two steps and indicators computed on the
 * seed (an EMA over 24 bars) would flicker to their real values.
 */
export function canPublishMt5HistoryPage(snapshot: Mt5FreshnessSnapshot): boolean {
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
