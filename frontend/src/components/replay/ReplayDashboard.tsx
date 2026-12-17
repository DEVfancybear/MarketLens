"use client";

import { useState } from "react";
import { CalendarClock } from "@/components/ui/icons";
import { useAtomValue } from "jotai";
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
import { fmtPrice } from "@/utils/format";
import { findMarketSymbol } from "@/services/market-data/symbols";
import { useMarketSymbols } from "@/store/marketSymbolStore";

function Stat({ label, value, accent }: { label: string; value: React.ReactNode; accent?: string }) {
  return (
    <div className="rounded-[6px] bg-terminal-hover px-3 py-1.5">
      <div className="text-[12px] text-ink-faint">{label}</div>
      <div className="text-[14px] font-semibold text-ink" style={{ color: accent }}>{value}</div>
    </div>
  );
}

function utcSession(time: number): string {
  const hour = new Date(time * 1000).getUTCHours();
  if (hour >= 13 && hour < 21) return "New York";
  if (hour >= 7 && hour < 16) return "London";
  if (hour >= 23 || hour < 8) return "Asian";
  return "Closed";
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

  const jump = () => {
    if (!snapshot) return;
    const time = parseDateInput(dateInput, timeZone);
    if (time == null) return;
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
      <div className="flex h-full flex-col items-center justify-center gap-1 px-4 py-6 text-center">
        <div className="text-[16px] font-semibold text-ink">Bar Replay</div>
        <div className="max-w-[460px] text-[14px] text-ink-faint">
          Pick a starting bar, then play the market forward bar by bar.
        </div>
        {projection.error && <div className="text-[13px] text-bear">{projection.error}</div>}
      </div>
    );
  }

  return (
    <div className="space-y-3 p-3">
      <div className="flex items-center gap-3">
        <span className="shrink-0 text-[13px] text-ink-faint">
          Source row {track?.cursorSeq ?? 0}/{track?.dataset.rowCount ?? 0}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <CalendarClock size={18} className="text-ink-faint" />
          <input
            value={dateInput}
            onChange={(event) => setDateInput(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && jump()}
            placeholder="YYYY-MM-DD HH:mm"
            className="tv-input w-44"
          />
          <button onClick={jump} className="tv-button">
            Jump
          </button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 md:grid-cols-6">
        <Stat label="Replay date" value={current ? fmtDateTime(current.time, timeZone) : "—"} />
        <Stat label="Status" value={snapshot.status.toUpperCase()} />
        <Stat label="Speed" value={`${snapshot.speed}x`} accent="var(--accent)" />
        <Stat label="Price" value={current && track ? fmtPrice(current.close, precisionOf(track.symbol)) : "—"} />
        <Stat label="Session" value={current ? utcSession(current.time) : "—"} accent="var(--choch)" />
      </div>


      {snapshot.tracks.length > 1 && (
        <div>
          <div className="mb-1 text-[12px] text-ink-faint">
            Synchronized server tracks
          </div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {snapshot.tracks.map((item) => {
              const bars = projection.barsByTrack[item.id] ?? [];
              const last = bars[bars.length - 1];
              return (
                <div key={item.id} className="rounded-[6px] bg-terminal-hover px-2.5 py-1.5">
                  <div className="text-[14px] font-semibold text-ink">{item.symbol} · {item.chartTimeframe}</div>
                  <div className="text-[13px] text-ink-muted">{last ? fmtPrice(last.close, precisionOf(item.symbol)) : "—"}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="text-[13px] text-ink-faint">
        Connection: {projection.connection}{snapshot.pauseReason ? ` · ${snapshot.pauseReason}` : ""}
        {projection.error ? <span className="ml-2 text-bear">{projection.error}</span> : null}
      </div>
    </div>
  );
}
