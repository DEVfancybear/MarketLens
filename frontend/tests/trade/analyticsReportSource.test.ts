import assert from "node:assert/strict";
import { test } from "node:test";

import { pickAnalyticsReport } from "../../src/services/analyticsReportSource";
import type { AnalyticsReport } from "../../src/services/analyticsEngine";

function report(totalTrades: number, netPnl: number): AnalyticsReport {
  return {
    summary: {
      totalTrades, wins: 0, losses: 0, breakeven: 0, winRate: 0, profitFactor: 0,
      avgRR: 0, avgWin: 0, avgLoss: 0, expectancy: 0, netPnl, grossProfit: 0,
      grossLoss: 0, maxDrawdown: 0, maxDrawdownPct: 0, largestWin: 0, largestLoss: 0,
      longestWinStreak: 0, longestLossStreak: 0,
    },
    equity: [],
    monthly: [],
    distribution: [],
  };
}

// Production 2026-12-21: the Journal tab listed 10 closed trades (net
// -$4,113) while Analytics said "No closed trades yet": the simulator
// account's server report always replaced the report built from the journal.
test("an empty server report does not hide journaled trades", () => {
  const local = report(10, -4113);
  assert.equal(pickAnalyticsReport(report(0, 0), local), local);
});

test("the server report wins when it covers at least the journal's trades", () => {
  const local = report(1, 120);
  const remote = report(2, 170);
  assert.equal(pickAnalyticsReport(remote, local), remote);
  assert.equal(pickAnalyticsReport(report(1, 120), local).summary.totalTrades, 1);
  assert.equal(pickAnalyticsReport(null, local), local);
});
