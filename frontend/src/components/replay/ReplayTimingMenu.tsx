"use client";

import { useMemo, useState } from "react";
import {
  BarChart3,
  CalendarClock,
  ChevronDown,
  ChevronsLeft,
  Shuffle,
} from "@/components/ui/icons";
import { useAtomValue, useSetAtom } from "jotai";
import { backendSessionAtom } from "@/store/authStore";
import { resolvedChartTimeZoneAtom, symbolAtom, timeframeAtom } from "@/store/chartStore";
import { setBottomTabAtom } from "@/store/uiStore";
import {
  activeChartSlotAtom,
  chartLayoutPresetAtom,
  chartPanesAtom,
  replayLayoutModeAtom,
  replaySessionOwnsSlot,
} from "@/store/replayLayoutStore";
import { useReplayClientProjection } from "@/store/replayClientStore";
import { replayActiveChartAt } from "@/services/replay/replayActiveChart";
import { formatDateInput, parseDateInput } from "@/utils/time";
import { cn } from "@/utils/cn";
import { Dropdown } from "@/components/ui/Dropdown";
import {
  beginReplayReselectionAtom,
  beginReplaySelectionAtom,
  cancelReplaySelectionAtom,
  replaySelectionModeAtom,
} from "./replayUiState";

/** datetime-local value ("YYYY-MM-DDTHH:mm") in the chart time zone. */
function toInputDateTime(timeSec: number | undefined, timeZone: string): string {
  if (!timeSec) return "";
  return formatDateInput(timeSec, timeZone).replace(" ", "T");
}

export function ReplayTimingMenu({ compact = false }: { compact?: boolean }) {
  const projection = useReplayClientProjection();
  const backendSession = useAtomValue(backendSessionAtom);
  const selection = useAtomValue(replaySelectionModeAtom);
  const symbol = useAtomValue(symbolAtom);
  const timeframe = useAtomValue(timeframeAtom);
  const layoutPreset = useAtomValue(chartLayoutPresetAtom);
  const replayMode = useAtomValue(replayLayoutModeAtom);
  const panes = useAtomValue(chartPanesAtom);
  const activeSlot = useAtomValue(activeChartSlotAtom);
  const timeZone = useAtomValue(resolvedChartTimeZoneAtom);
  const beginSelect = useSetAtom(beginReplaySelectionAtom);
  const beginReselect = useSetAtom(beginReplayReselectionAtom);
  const cancelSelection = useSetAtom(cancelReplaySelectionAtom);
  const setBottomTab = useSetAtom(setBottomTabAtom);
  const [dateMode, setDateMode] = useState(false);
  const snapshot = projection.snapshot;
  // Replay actions here apply to the selected chart. A session that drives
  // another chart of the layout is not this chart's Replay.
  const ownsChart = replaySessionOwnsSlot(snapshot?.tracks, activeSlot);
  const ownTrack = ownsChart
    ? snapshot?.tracks.find((track) => track.slot === activeSlot)
    : undefined;
  // Read the clock when the date field opens: a value computed during render
  // would be cached by the React Compiler and prefill a stale time.
  const currentTime = () => snapshot && ownsChart
    ? Math.floor(Date.parse(snapshot.simulatedTime) / 1000)
    : Math.floor(Date.now() / 1000);
  const [dateInput, setDateInput] = useState(() => toInputDateTime(currentTime(), timeZone));
  const canReplay = backendSession;
  const label = useMemo(() => {
    if (selection !== "idle") return "Select bar";
    return ownsChart ? "Select time" : "Replay timing";
  }, [ownsChart, selection]);

  const moveTo = (time: number) => {
    if (!canReplay) return;
    // The menu also opens while a bar is being picked: a date or a random bar
    // answers that question.
    cancelSelection();
    setBottomTab("replay");
    void replayActiveChartAt(time, {
      symbol,
      timeframe,
      mode: replayMode,
      preset: layoutPreset,
      panes,
      activeSlot,
    }).catch(() => undefined);
  };

  const selectBar = () => {
    if (!canReplay) return;
    if (ownsChart) beginReselect();
    else beginSelect();
    setBottomTab("replay");
  };

  const selectDate = () => {
    const time = parseDateInput(dateInput, timeZone);
    if (time != null) moveTo(time);
  };

  return (
    <Dropdown
      align="left"
      width={compact ? 218 : 250}
      trigger={(open) => (
        <button
          type="button"
          className={cn(
            "flex h-[34px] items-center gap-1.5 rounded-[8px] px-2.5 text-left text-[14px] transition-colors",
            open ? "bg-terminal-hover text-ink" : "text-ink-muted hover:bg-terminal-hover hover:text-ink",
          )}
          title="Replay timing"
        >
          <BarChart3 size={18} />
          <span className="whitespace-nowrap">{label}</span>
          <ChevronDown size={14} className="opacity-75" />
        </button>
      )}
    >
      {(close) => (
        <div className="py-1">
          <div className="tv-menu-section">
            Backend Replay timing
          </div>
          {dateMode ? (
            <div className="space-y-2 px-3 pb-2 pt-1">
              <input
                type="datetime-local"
                value={dateInput}
                onChange={(event) => setDateInput(event.target.value)}
                className="tv-input w-full"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const first = ownTrack?.dataset.firstAvailableTime;
                    if (first) moveTo(Date.parse(first) / 1000);
                    close();
                    setDateMode(false);
                  }}
                  disabled={!canReplay}
                  className="tv-button"
                >
                  <ChevronsLeft size={16} /> First day
                </button>
                <button
                  type="button"
                  onClick={() => {
                    selectDate();
                    close();
                    setDateMode(false);
                  }}
                  disabled={!canReplay}
                  className="tv-button tv-button-primary"
                >
                  Jump
                </button>
              </div>
            </div>
          ) : (
            <>
              <TimingItem icon={<BarChart3 size={18} />} label="Select bar" onClick={() => { selectBar(); close(); }} disabled={!canReplay} />
              <TimingItem
                icon={<CalendarClock size={18} />}
                label="Select date..."
                onClick={() => {
                  setDateInput(toInputDateTime(currentTime(), timeZone));
                  setDateMode(true);
                }}
                disabled={!canReplay}
              />
              <TimingItem
                icon={<Shuffle size={18} />}
                label="Random bar"
                onClick={() => {
                  const first = ownTrack?.dataset.firstAvailableTime;
                  const last = ownTrack?.dataset.lastAvailableTime;
                  const from = first ? Date.parse(first) / 1000 : Date.now() / 1000 - 30 * 86400;
                  const to = last ? Date.parse(last) / 1000 : Date.now() / 1000;
                  moveTo(Math.floor(from + Math.random() * Math.max(1, to - from)));
                  close();
                }}
                disabled={!canReplay}
              />
            </>
          )}
        </div>
      )}
    </Dropdown>
  );
}

function TimingItem({
  icon,
  label,
  onClick,
  disabled,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="tv-menu-item"
    >
      <span className="tv-menu-icon">{icon}</span>
      <span>{label}</span>
    </button>
  );
}
