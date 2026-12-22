"use client";

import { useState } from "react";
import { CalendarClock, Rewind } from "@/components/ui/icons";
import { useAtomValue, useSetAtom } from "jotai";
import {
  resolvedChartTimeZoneAtom,
  symbolAtom,
  timeframeAtom,
} from "@/store/chartStore";
import { useReplayClientProjection } from "@/store/replayClientStore";
import {
  activeChartSlotAtom,
  chartLayoutPresetAtom,
  chartPanesAtom,
  replayLayoutModeAtom,
} from "@/store/replayLayoutStore";
import { replayActiveChartAt } from "@/services/replay/replayActiveChart";
import { fmtDateTime, parseDateInput } from "@/utils/time";
import { fmtMoney, fmtPrice } from "@/utils/format";
import { cn } from "@/utils/cn";
import { findMarketSymbol } from "@/services/market-data/symbols";
import { useMarketSymbols } from "@/store/marketSymbolStore";
import {
  PanelEmptyState,
  SummaryItem,
  SummaryStrip,
  signTone,
  type SummaryTone,
} from "@/components/ui/SummaryStrip";
import { cancelReplaySelectionAtom } from "./replayUiState";

function utcSession(time: number): string {
  const hour = new Date(time * 1000).getUTCHours();
  if (hour >= 13 && hour < 21) return "New York";
  if (hour >= 7 && hour < 16) return "London";
  if (hour >= 23 || hour < 8) return "Asian";
  return "Closed";
}

const STATUS_LABEL: Record<string, string> = {
  preparing: "Preparing",
  playing: "Playing",
  paused: "Paused",
  completed: "Completed",
  closed: "Closed",
  failed: "Failed",
};

function statusTone(status: string): SummaryTone | undefined {
  if (status === "playing") return "bull";
  if (status === "failed") return "bear";
  if (status === "completed") return "accent";
  if (status === "paused") return "warn";
  return undefined;
}

const DOT_CLASS: Record<SummaryTone, string> = {
  bull: "bg-bull",
  bear: "bg-bear",
  accent: "bg-brand",
  warn: "bg-choch",
  muted: "bg-ink-faint",
};

function connectionLabel(connection: string): string {
  return connection.charAt(0).toUpperCase() + connection.slice(1);
}

export function ReplayDashboard() {
  const projection = useReplayClientProjection();
  const symbol = useAtomValue(symbolAtom);
  const timeframe = useAtomValue(timeframeAtom);
  const timeZone = useAtomValue(resolvedChartTimeZoneAtom);
  const activeSlot = useAtomValue(activeChartSlotAtom);
  const layoutPreset = useAtomValue(chartLayoutPresetAtom);
  const replayMode = useAtomValue(replayLayoutModeAtom);
  const panes = useAtomValue(chartPanesAtom);
  const cancelSelection = useSetAtom(cancelReplaySelectionAtom);
  const [dateInput, setDateInput] = useState("");
  const catalog = useMarketSymbols();
  const snapshot = projection.snapshot;
  // The selected chart's track, else the chart Replay runs on: never live
  // bars, and every price in its own symbol's precision.
  const track = snapshot?.tracks.find((item) => item.slot === activeSlot) ??
    snapshot?.tracks[0];
  const lastBar = track ? projection.barsByTrack[track.id]?.at(-1) : undefined;
  const current = lastBar
    ? { time: Math.floor(Date.parse(lastBar.time) / 1000), close: lastBar.close }
    : undefined;
  const precisionOf = (trackSymbol: string) =>
    findMarketSymbol(catalog, trackSymbol)?.pricePrecision ?? 2;
  const dateValid = dateInput.trim() !== "" && parseDateInput(dateInput, timeZone) != null;

  const jump = () => {
    if (!snapshot) return;
    const time = parseDateInput(dateInput, timeZone);
    if (time == null) return;
    // A date typed while a bar is being picked answers that question.
    cancelSelection();
    void replayActiveChartAt(time, {
      symbol,
      timeframe,
      mode: replayMode,
      preset: layoutPreset,
      panes,
      activeSlot,
    }).catch(() => undefined);
  };

  if (!snapshot) {
    return (
      <PanelEmptyState icon={<Rewind size={20} />} title="Bar Replay">
        Pick a starting bar, then play the market forward bar by bar.
        {projection.error && <div className="mt-1 text-bear">{projection.error}</div>}
      </PanelEmptyState>
    );
  }

  const cursor = track?.cursorSeq ?? 0;
  const rowCount = track?.dataset.rowCount ?? 0;
  const progress = rowCount > 0 ? Math.min(100, Math.max(0, (cursor / rowCount) * 100)) : 0;
  const tone = statusTone(snapshot.status);
  const connectionOk = projection.connection === "connected";
  const trading = snapshot.trading;
  const openPositions = trading?.positions.filter((position) => position.netQuantity !== 0) ?? [];
  const unrealized = openPositions.reduce((sum, position) => sum + position.unrealizedPnl, 0);
  const realized = trading ? trading.account.balance - trading.account.startingEquity : 0;

  return (
    <div className="flex min-h-full flex-col gap-3 p-3" data-replay-dashboard>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <SummaryStrip label="Replay status">
          <SummaryItem
            label="Replay date"
            value={current ? fmtDateTime(current.time, timeZone) : "—"}
            sub={track ? `${track.symbol} · ${track.chartTimeframe}` : undefined}
          />
          <SummaryItem
            label="Status"
            tone={tone}
            value={
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className={cn("h-2 w-2 rounded-full", DOT_CLASS[tone ?? "muted"])} />
                {STATUS_LABEL[snapshot.status] ?? snapshot.status}
              </span>
            }
            title={snapshot.pauseReason ? `Pause reason: ${snapshot.pauseReason}` : undefined}
          />
          <SummaryItem label="Speed" value={`${snapshot.speed}x`} />
          <SummaryItem
            label="Price"
            value={current && track ? fmtPrice(current.close, precisionOf(track.symbol)) : "—"}
          />
          <SummaryItem
            label="Session"
            value={current ? utcSession(current.time) : "—"}
            sub="UTC"
          />
          <SummaryItem
            label="Bar"
            value={`${cursor.toLocaleString()} / ${rowCount.toLocaleString()}`}
            title={`Source row ${cursor}/${rowCount}`}
          >
            <div
              role="progressbar"
              aria-label="Replay progress"
              aria-valuemin={0}
              aria-valuemax={rowCount}
              aria-valuenow={cursor}
              className="mt-1 h-[3px] w-full min-w-[96px] overflow-hidden rounded-full bg-terminal-hover"
            >
              <div className="h-full rounded-full bg-brand" style={{ width: `${progress}%` }} />
            </div>
          </SummaryItem>
        </SummaryStrip>

        <form
          className="flex items-center gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            jump();
          }}
        >
          <label className="flex h-[34px] items-center gap-2 rounded-[6px] border border-terminal-border-strong bg-terminal-input pl-2.5 pr-1 focus-within:border-brand">
            <CalendarClock size={16} className="shrink-0 text-ink-faint" aria-hidden="true" />
            <span className="sr-only">Go to date</span>
            <input
              value={dateInput}
              onChange={(event) => setDateInput(event.target.value)}
              placeholder="YYYY-MM-DD HH:mm"
              aria-invalid={dateInput.trim() !== "" && !dateValid}
              className="h-full w-40 bg-transparent text-[13px] text-ink outline-hidden placeholder:text-ink-faint"
            />
          </label>
          <button type="submit" disabled={!dateValid} className="tv-button">
            Go to
          </button>
        </form>
      </div>

      {trading && (
        <SummaryStrip label="Replay trading account" className="border-t border-(--menu-separator) pt-3">
          <SummaryItem label="Account balance" value={fmtMoney(trading.account.balance)} sub={trading.account.baseCurrency} />
          <SummaryItem label="Equity" value={fmtMoney(trading.account.equity)} />
          <SummaryItem label="Realized P&L" value={fmtMoney(realized)} tone={signTone(realized)} />
          <SummaryItem label="Unrealized P&L" value={fmtMoney(unrealized)} tone={signTone(unrealized)} />
          <SummaryItem label="Open positions" value={openPositions.length} />
        </SummaryStrip>
      )}

      {snapshot.tracks.length > 1 && (
        <table className="w-full border-collapse" aria-label="Synchronized server tracks">
          <thead>
            <tr className="border-b border-(--menu-separator) text-[12px] text-ink-faint">
              <th scope="col" className="py-1.5 pr-4 text-left font-normal">Chart</th>
              <th scope="col" className="py-1.5 pr-4 text-left font-normal">Symbol</th>
              <th scope="col" className="py-1.5 pr-4 text-left font-normal">Interval</th>
              <th scope="col" className="py-1.5 pr-4 text-right font-normal">Last</th>
              <th scope="col" className="py-1.5 text-right font-normal">Bar</th>
            </tr>
          </thead>
          <tbody>
            {snapshot.tracks.map((item) => {
              const bars = projection.barsByTrack[item.id] ?? [];
              const last = bars[bars.length - 1];
              return (
                <tr
                  key={item.id}
                  className={cn(
                    "border-b border-(--menu-separator) text-[13px] tabular-nums",
                    item.id === track?.id ? "text-ink" : "text-ink-muted",
                  )}
                >
                  <td className="py-1.5 pr-4">{item.slot + 1}</td>
                  <td className="py-1.5 pr-4 font-medium">{item.symbol}</td>
                  <td className="py-1.5 pr-4">{item.chartTimeframe}</td>
                  <td className="py-1.5 pr-4 text-right">{last ? fmtPrice(last.close, precisionOf(item.symbol)) : "—"}</td>
                  <td className="py-1.5 text-right">{item.cursorSeq.toLocaleString()} / {item.dataset.rowCount.toLocaleString()}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <div className="mt-auto flex items-center gap-1.5 text-[12px] text-ink-faint">
        <span
          aria-hidden="true"
          className={cn("h-1.5 w-1.5 rounded-full", connectionOk ? "bg-bull" : "bg-choch")}
        />
        <span>Server {connectionLabel(projection.connection)}</span>
        {projection.error ? <span className="ml-2 text-bear">{projection.error}</span> : null}
      </div>
    </div>
  );
}
