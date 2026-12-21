import type { AnalyticsReport } from "./analyticsEngine";

/**
 * The report the Analytics tab shows. The server report covers the active
 * simulator account only; the journal holds every closed trade (simulator
 * closes are journaled too, plus older or offline entries). An empty or
 * smaller server report must not hide trades the journal has (it used to
 * win whenever it existed, even with zero trades).
 */
export function pickAnalyticsReport(
  remote: AnalyticsReport | null,
  local: AnalyticsReport,
): AnalyticsReport {
  if (!remote) return local;
  return remote.summary.totalTrades >= local.summary.totalTrades ? remote : local;
}
