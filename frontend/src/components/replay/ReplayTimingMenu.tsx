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
import { symbolAtom, timeframeAtom } from "@/store/chartStore";
import { setBottomTabAtom } from "@/store/uiStore";
import {
  activeChartSlotAtom,
  chartLayoutPresetAtom,
  chartPanesAtom,
  replayLayoutModeAtom,
} from "@/store/replayLayoutStore";
import { useReplayClientProjection } from "@/store/replayClientStore";
import {
  moveActiveReplayTo,
  startReplaySession,
} from "@/services/replay/replaySocket";
import { parseDateInput } from "@/utils/time";
import { cn } from "@/utils/cn";
import { Dropdown } from "@/components/ui/Dropdown";
import {
  beginReplayReselectionAtom,
  beginReplaySelectionAtom,
  replaySelectionModeAtom,
  replaySessionInputAt,
} from "./replayUiState";

function toInputDateTime(timeSec?: number): string {
  if (!timeSec) return "";
  return new Date(timeSec * 1000).toISOString().slice(0, 16);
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
  const beginSelect = useSetAtom(beginReplaySelectionAtom);
  const beginReselect = useSetAtom(beginReplayReselectionAtom);
  const setBottomTab = useSetAtom(setBottomTabAtom);
  const [dateMode, setDateMode] = useState(false);
  const snapshot = projection.snapshot;
  const currentTime = snapshot
    ? Math.floor(Date.parse(snapshot.simulatedTime) / 1000)
    : Math.floor(Date.now() / 1000);
  const [dateInput, setDateInput] = useState(() => toInputDateTime(currentTime));
  const canReplay = backendSession;
  const label = useMemo(() => {
    if (selection !== "idle") return "Select bar";
    return snapshot ? "Select time" : "Replay timing";
  }, [selection, snapshot]);

  const startAt = (time: number) => {
    if (!canReplay) return;
    setBottomTab("replay");
    void startReplaySession(
      replaySessionInputAt(
        time,
        { symbol, chartTimeframe: timeframe },
        replayMode,
        layoutPreset,
        1,
        { panes, activeSlot },
      ),
    ).catch(() => undefined);
  };

  const moveTo = (time: number) => {
    if (!snapshot) {
      startAt(time);
      return;
    }
    const iso = new Date(time * 1000).toISOString();
    void moveActiveReplayTo(iso).catch(() => undefined);
  };

  const selectBar = () => {
    if (!canReplay) return;
    if (snapshot) beginReselect();
    else beginSelect();
    setBottomTab("replay");
  };

  const selectDate = () => {
    const time = parseDateInput(dateInput);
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
                    const first = snapshot?.tracks[0]?.dataset.firstAvailableTime;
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
                  setDateInput(toInputDateTime(currentTime));
                  setDateMode(true);
                }}
                disabled={!canReplay}
              />
              <TimingItem
                icon={<Shuffle size={18} />}
                label="Random bar"
                onClick={() => {
                  const first = snapshot?.tracks[0]?.dataset.firstAvailableTime;
                  const last = snapshot?.tracks[0]?.dataset.lastAvailableTime;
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
