"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import {
  journalEntriesAtom,
  journalErrorAtom,
  journalLoadedAtom,
  journalLoadingAtom,
  loadJournalAtom,
} from "@/store/journalStore";
import { startingEquityAtom } from "@/store/analyticsStore";
import { computeAnalytics } from "@/services/analyticsEngine";
import { pickAnalyticsReport } from "@/services/analyticsReportSource";
import type { AnalyticsReport } from "@/services/analyticsEngine";
import { EquityChart } from "./EquityChart";
import { fmtMoney, fmtPct, fmtPrice } from "@/utils/format";
import { findMarketSymbol } from "@/services/market-data/symbols";
import { useMarketSymbols } from "@/store/marketSymbolStore";
import { fmtDateTime } from "@/utils/time";
import { cn } from "@/utils/cn";
import { backendSessionAtom } from "@/store/authStore";
import { resolvedChartTimeZoneAtom } from "@/store/chartStore";
import { activeSimAccountAtom, simMutationVersionAtom } from "@/store/tradeStore";
import { getSimAnalytics } from "@/services/api/resources/simTradingApi";
import { useSimTradingPersistence } from "@/hooks/useSimTradingPersistence";
import { BarChart3, CloudOff, LoaderCircle } from "@/components/ui/icons";
import {
  PanelEmptyState,
  SummaryItem,
  SummaryStrip,
  signTone,
} from "@/components/ui/SummaryStrip";
import type { JournalEntry } from "@/types";

type AnalyticsView = "overview" | "summary" | "trades";

const VIEWS: { key: AnalyticsView; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "summary", label: "Performance summary" },
  { key: "trades", label: "List of trades" },
];

/**
 * Performance analytics, laid out like TradingView's Strategy Tester:
 * Overview (headline metrics + equity curve), Performance summary (full
 * metric table, R distribution, months) and List of trades.
 */
export function AnalyticsPanel() {
  useSimTradingPersistence();
  const entries = useAtomValue(journalEntriesAtom);
  const loaded = useAtomValue(journalLoadedAtom);
  const loading = useAtomValue(journalLoadingAtom);
  const journalError = useAtomValue(journalErrorAtom);
  const startingEquity = useAtomValue(startingEquityAtom);
  const backendSession = useAtomValue(backendSessionAtom);
  const loadJournal = useSetAtom(loadJournalAtom);
  const simAccount = useAtomValue(activeSimAccountAtom);
  const mutationVersion = useAtomValue(simMutationVersionAtom);
  const [remoteReport, setRemoteReport] = useState<AnalyticsReport | null>(null);
  const [view, setView] = useState<AnalyticsView>("overview");

  useEffect(() => {
    void loadJournal();
  }, [backendSession, loadJournal]);

  useEffect(() => {
    if (!backendSession || !simAccount) {
      setRemoteReport(null);
      return;
    }
    let cancelled = false;
    void getSimAnalytics(simAccount.id)
      .then((value) => { if (!cancelled) setRemoteReport(value); })
      .catch(() => { if (!cancelled) setRemoteReport(null); });
    return () => { cancelled = true; };
  }, [backendSession, mutationVersion, simAccount]);

  const localReport = useMemo(
    () => computeAnalytics(entries, startingEquity),
    [entries, startingEquity],
  );
  const report = pickAnalyticsReport(remoteReport, localReport);
  const empty = report.summary.totalTrades === 0;

  return (
    <div className="flex h-full min-h-0 flex-col" data-analytics-panel>
      <div
        role="tablist"
        aria-label="Analytics views"
        className="flex h-9 shrink-0 items-center gap-1 border-b border-(--menu-separator) px-3"
      >
        {VIEWS.map((item) => {
          const selected = view === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setView(item.key)}
              className={cn(
                "relative flex h-full items-center px-2 text-[13px] transition-colors focus-ring",
                selected ? "text-ink" : "text-ink-muted hover:text-ink",
              )}
            >
              {item.label}
              {selected && (
                <span aria-hidden="true" className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-(--text)" />
              )}
            </button>
          );
        })}
        <span className="ml-auto text-[12px] text-ink-faint tabular-nums">
          {report.summary.totalTrades} closed {report.summary.totalTrades === 1 ? "trade" : "trades"}
        </span>
      </div>

      {journalError && (
        <div
          role="alert"
          className="flex shrink-0 items-center gap-2 border-b border-(--menu-separator) px-3 py-1.5 text-[12px] text-choch"
        >
          <CloudOff size={14} aria-hidden="true" />
          Journal sync is limited: showing cached trades. {journalError}
        </div>
      )}

      <div role="tabpanel" className="min-h-0 flex-1 overflow-auto">
        {empty && !loaded && loading ? (
          <PanelEmptyState icon={<LoaderCircle size={20} className="animate-spin motion-reduce:animate-none" />} title="Loading analytics" />
        ) : empty ? (
          <PanelEmptyState icon={<BarChart3 size={20} />} title="No closed trades yet">
            Close a trade in Replay or in the Trade panel. Net profit, win rate, profit factor,
            drawdown and the equity curve appear here automatically.
          </PanelEmptyState>
        ) : view === "overview" ? (
          <OverviewView report={report} startingEquity={startingEquity} />
        ) : view === "summary" ? (
          <SummaryView report={report} startingEquity={startingEquity} />
        ) : (
          <TradesView entries={entries} />
        )}
      </div>
    </div>
  );
}

function profitFactorText(value: number): string {
  return value === Infinity ? "∞" : value.toFixed(2);
}

function pctOf(value: number, base: number): string {
  return base ? fmtPct((value / base) * 100) : "—";
}

function OverviewView({ report, startingEquity }: { report: AnalyticsReport; startingEquity: number }) {
  const s = report.summary;
  const avgTrade = s.totalTrades ? s.netPnl / s.totalTrades : 0;
  return (
    <div className="flex h-full min-h-[260px] flex-col gap-3 p-3">
      <SummaryStrip label="Performance overview">
        <SummaryItem
          label="Net profit"
          value={fmtMoney(s.netPnl)}
          tone={signTone(s.netPnl)}
          sub={pctOf(s.netPnl, startingEquity)}
          subTone={signTone(s.netPnl)}
        />
        <SummaryItem label="Total closed trades" value={s.totalTrades} />
        <SummaryItem label="Percent profitable" value={`${s.winRate.toFixed(2)}%`} sub={`${s.wins} / ${s.totalTrades}`} />
        <SummaryItem label="Profit factor" value={profitFactorText(s.profitFactor)} />
        <SummaryItem
          label="Max drawdown"
          value={fmtMoney(Math.abs(s.maxDrawdown))}
          tone={s.maxDrawdown < 0 ? "bear" : undefined}
          sub={fmtPct(s.maxDrawdownPct)}
        />
        <SummaryItem label="Avg trade" value={fmtMoney(avgTrade)} tone={signTone(avgTrade)} />
        <SummaryItem label="Avg R" value={`${s.avgRR.toFixed(2)}R`} tone={signTone(s.avgRR)} />
      </SummaryStrip>
      <div className="relative min-h-[180px] flex-1 rounded-[6px] border border-(--menu-separator)">
        <div className="absolute left-3 top-2 z-10 flex items-center gap-3 text-[12px] text-ink-faint">
          <span className="flex items-center gap-1.5"><span className="h-0.5 w-3 rounded-full bg-bull" />Equity</span>
          <span className="flex items-center gap-1.5"><span className="h-0.5 w-3 rounded-full bg-bear" />Drawdown</span>
        </div>
        <div className="absolute inset-0 pt-6">
          <EquityChart equity={report.equity} />
        </div>
      </div>
    </div>
  );
}

function SummaryRow({ label, value, tone, sub }: { label: string; value: ReactNode; tone?: "bull" | "bear"; sub?: ReactNode }) {
  return (
    <tr className="border-b border-(--menu-separator) last:border-b-0">
      <th scope="row" className="py-1.5 pr-4 text-left text-[13px] font-normal text-ink-muted">{label}</th>
      <td
        className={cn(
          "py-1.5 text-right text-[13px] tabular-nums text-ink",
          tone === "bull" && "text-bull",
          tone === "bear" && "text-bear",
        )}
      >
        {value}
        {sub != null && <span className="ml-2 text-[12px] text-ink-faint">{sub}</span>}
      </td>
    </tr>
  );
}

function SummaryView({ report, startingEquity }: { report: AnalyticsReport; startingEquity: number }) {
  const s = report.summary;
  const avgTrade = s.totalTrades ? s.netPnl / s.totalTrades : 0;
  const winLossRatio = s.avgLoss ? s.avgWin / s.avgLoss : 0;
  const maxBucket = Math.max(...report.distribution.map((d) => d.count), 1);
  const maxMonth = Math.max(...report.monthly.map((m) => Math.abs(m.pnl)), 1);
  const pnlTone = (value: number) => (value > 0 ? "bull" : value < 0 ? "bear" : undefined);
  return (
    <div className="grid gap-x-8 gap-y-4 p-3 lg:grid-cols-[minmax(320px,1fr)_minmax(280px,1fr)]">
      <table className="w-full border-collapse">
        <caption className="mb-1 text-left text-[12px] font-semibold uppercase tracking-wide text-ink-faint">
          Performance
        </caption>
        <tbody>
          <SummaryRow label="Net profit" value={fmtMoney(s.netPnl)} tone={pnlTone(s.netPnl)} sub={pctOf(s.netPnl, startingEquity)} />
          <SummaryRow label="Gross profit" value={fmtMoney(s.grossProfit)} tone="bull" />
          <SummaryRow label="Gross loss" value={fmtMoney(-s.grossLoss)} tone={s.grossLoss ? "bear" : undefined} />
          <SummaryRow label="Max drawdown" value={fmtMoney(Math.abs(s.maxDrawdown))} sub={fmtPct(s.maxDrawdownPct)} />
          <SummaryRow label="Profit factor" value={profitFactorText(s.profitFactor)} />
          <SummaryRow label="Expectancy" value={fmtMoney(s.expectancy)} tone={pnlTone(s.expectancy)} />
          <SummaryRow label="Total closed trades" value={s.totalTrades} />
          <SummaryRow label="Winning / losing / even trades" value={`${s.wins} / ${s.losses} / ${s.breakeven}`} />
          <SummaryRow label="Percent profitable" value={`${s.winRate.toFixed(2)}%`} />
          <SummaryRow label="Avg trade" value={fmtMoney(avgTrade)} tone={pnlTone(avgTrade)} />
          <SummaryRow label="Avg winning trade" value={fmtMoney(s.avgWin)} tone={s.avgWin ? "bull" : undefined} />
          <SummaryRow label="Avg losing trade" value={fmtMoney(-s.avgLoss)} tone={s.avgLoss ? "bear" : undefined} />
          <SummaryRow label="Ratio avg win / avg loss" value={winLossRatio ? winLossRatio.toFixed(3) : "—"} />
          <SummaryRow label="Avg R multiple" value={`${s.avgRR.toFixed(2)}R`} />
          <SummaryRow label="Largest winning trade" value={fmtMoney(s.largestWin)} tone={s.largestWin ? "bull" : undefined} />
          <SummaryRow label="Largest losing trade" value={fmtMoney(s.largestLoss)} tone={s.largestLoss ? "bear" : undefined} />
          <SummaryRow label="Max consecutive wins" value={s.longestWinStreak} />
          <SummaryRow label="Max consecutive losses" value={s.longestLossStreak} />
        </tbody>
      </table>

      <div className="flex flex-col gap-4">
        <section aria-label="R multiple distribution">
          <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-ink-faint">R distribution</h3>
          <div className="space-y-1.5">
            {report.distribution.map((bucket, index) => (
              <div key={bucket.label} className="flex items-center gap-2 text-[12px]">
                <span className="w-16 shrink-0 text-ink-muted">{bucket.label}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-terminal-hover">
                  <div
                    className={cn("h-full rounded-full", index >= 3 ? "bg-bull" : "bg-bear")}
                    style={{ width: `${(bucket.count / maxBucket) * 100}%` }}
                  />
                </div>
                <span className="w-6 text-right tabular-nums text-ink">{bucket.count}</span>
              </div>
            ))}
          </div>
        </section>

        <section aria-label="Monthly performance">
          <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-ink-faint">Monthly</h3>
          <div className="space-y-1.5">
            {[...report.monthly].reverse().map((month) => (
              <div key={month.month} className="flex items-center gap-2 text-[12px]">
                <span className="w-16 shrink-0 text-ink-muted tabular-nums">{month.month}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-terminal-hover">
                  <div
                    className={cn("h-full rounded-full", month.pnl >= 0 ? "bg-bull" : "bg-bear")}
                    style={{ width: `${(Math.abs(month.pnl) / maxMonth) * 100}%` }}
                  />
                </div>
                <span className={cn("w-24 text-right tabular-nums", month.pnl >= 0 ? "text-bull" : "text-bear")}>
                  {fmtMoney(month.pnl)}
                </span>
                <span className="w-20 text-right tabular-nums text-ink-faint">
                  {month.trades}t · {month.winRate.toFixed(0)}%
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function TradesView({ entries }: { entries: JournalEntry[] }) {
  const timeZone = useAtomValue(resolvedChartTimeZoneAtom);
  const catalog = useMarketSymbols();
  const price = (symbol: string, value: number) => {
    const precision = findMarketSymbol(catalog, symbol)?.pricePrecision;
    return precision == null ? String(value) : fmtPrice(value, precision);
  };
  const trades = useMemo(
    () => [...entries].sort((a, b) => b.exitTime - a.exitTime),
    [entries],
  );
  if (trades.length === 0) {
    return (
      <PanelEmptyState icon={<BarChart3 size={20} />} title="No journaled trades">
        The totals come from your simulator account; individual trades appear here once they are journaled.
      </PanelEmptyState>
    );
  }
  const head = "sticky top-0 z-10 bg-terminal-panel px-3 py-2 text-[12px] font-normal text-ink-faint";
  const cell = "px-3 py-1.5 text-[13px] tabular-nums";
  return (
    <table className="w-full border-collapse">
      <thead>
        <tr className="border-b border-(--menu-separator)">
          <th scope="col" className={cn(head, "text-left")}>Trade #</th>
          <th scope="col" className={cn(head, "text-left")}>Type</th>
          <th scope="col" className={cn(head, "text-left")}>Symbol</th>
          <th scope="col" className={cn(head, "text-left")}>Entry</th>
          <th scope="col" className={cn(head, "text-left")}>Exit</th>
          <th scope="col" className={cn(head, "text-right")}>Qty</th>
          <th scope="col" className={cn(head, "text-right")}>Profit</th>
          <th scope="col" className={cn(head, "text-right")}>R</th>
        </tr>
      </thead>
      <tbody>
        {trades.map((trade, index) => (
          <tr key={trade.id} className="border-b border-(--menu-separator) hover:bg-terminal-hover">
            <td className={cn(cell, "text-ink-muted")}>{trades.length - index}</td>
            <td className={cn(cell, trade.side === "long" ? "text-bull" : "text-bear")}>
              {trade.side === "long" ? "Long" : "Short"}
            </td>
            <td className={cn(cell, "text-ink")}>{trade.symbol}</td>
            <td className={cn(cell, "text-ink")}>
              <div>{fmtDateTime(trade.entryTime, timeZone)}</div>
              <div className="text-[12px] text-ink-faint">{price(trade.symbol, trade.entryPrice)}</div>
            </td>
            <td className={cn(cell, "text-ink")}>
              <div>{fmtDateTime(trade.exitTime, timeZone)}</div>
              <div className="text-[12px] text-ink-faint">{price(trade.symbol, trade.exitPrice)}</div>
            </td>
            <td className={cn(cell, "text-right text-ink")}>{trade.quantity}</td>
            <td className={cn(cell, "text-right", trade.pnl > 0 ? "text-bull" : trade.pnl < 0 ? "text-bear" : "text-ink")}>
              {fmtMoney(trade.pnl)}
            </td>
            <td className={cn(cell, "text-right text-ink")}>{trade.rr.toFixed(2)}R</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
