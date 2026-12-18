"use client";

import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Pause,
  Play,
  Power,
  RotateCcw,
  TriangleAlert,
  X,
} from "@/components/ui/icons";
import { useAtomValue, useSetAtom } from "jotai";
import { backendSessionAtom } from "@/store/authStore";
import { useReplayClientProjection } from "@/store/replayClientStore";
import {
  exitReplaySession,
  restartActiveReplay,
  setActiveReplayPlaying,
  setActiveReplaySpeed,
  stepActiveReplay,
} from "@/services/replay/replaySocket";
import { isReplayBackendV1Enabled } from "@/services/replay/backendReplayFlag";
import { cn } from "@/utils/cn";
import { IconButton } from "@/components/ui/IconButton";
import { ReplayTimingMenu } from "./ReplayTimingMenu";
import { useReplayAtEnd } from "./useReplayAtEnd";
import {
  beginReplayReselectionAtom,
  beginReplaySelectionAtom,
  cancelReplaySelectionAtom,
  replaySelectionModeAtom,
  REPLAY_SPEEDS,
  replaySpeedDescription,
  replaySpeedLabel,
  replayControlMessage,
} from "./replayUiState";

function fire(command: Promise<void>): void {
  void command.catch(() => undefined);
}

export function ReplayControls() {
  const projection = useReplayClientProjection();
  const backendSession = useAtomValue(backendSessionAtom);
  const selection = useAtomValue(replaySelectionModeAtom);
  const beginSelect = useSetAtom(beginReplaySelectionAtom);
  const beginReselect = useSetAtom(beginReplayReselectionAtom);
  const cancelSelection = useSetAtom(cancelReplaySelectionAtom);
  const snapshot = projection.snapshot;
  const active = Boolean(snapshot);
  const playing = snapshot?.status === "playing";
  const atEnd = useReplayAtEnd(snapshot);
  const atStart = Boolean(snapshot?.tracks.every((track) => track.cursorSeq <= 0));
  const busy = projection.connection === "connecting";
  const enabled = isReplayBackendV1Enabled();

  if (selection !== "idle") {
    return (
      <div className="flex items-center gap-3">
        <span className="flex h-[34px] items-center gap-2 rounded-[8px] bg-terminal-hover px-3 text-[14px] text-ink">
          <BarChart3 size={18} /> Click a bar on the chart to choose the Replay time
        </span>
        <button
          onClick={cancelSelection}
          className="tv-button"
        >
          <X size={16} /> Cancel (Esc)
        </button>
        <span className="text-[13px] text-ink-faint">
          The backend validates the requested UTC time and owns all revealed bars.
        </span>
      </div>
    );
  }

  if (!active) {
    const unavailable = replayControlMessage({
      enabled,
      authenticated: backendSession,
      connection: projection.connection,
      error: projection.error,
    });
    return (
      <div className="flex items-center gap-3">
        <ReplayTimingMenu />
        <button
          disabled={!enabled || !backendSession || projection.connection === "connecting"}
          onClick={beginSelect}
          className="tv-button tv-button-primary"
        >
          <Play size={16} /> Start Replay
        </button>
        <span className="text-[13px] text-ink-faint">
          {unavailable ?? "Select a bar, date, or random UTC time."}
        </span>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      <IconButton label="Restart (R)" disabled={busy} onClick={() => fire(restartActiveReplay())}>
        <RotateCcw size={18} />
      </IconButton>
      <IconButton label="Rewind 10 bars" disabled={busy || atStart} onClick={() => fire(stepActiveReplay(-10))}>
        <ChevronsLeft size={18} />
      </IconButton>
      <IconButton label="Previous bar" disabled={busy || atStart} onClick={() => fire(stepActiveReplay(-1))}>
        <ChevronLeft size={18} />
      </IconButton>
      <button
        onClick={() => fire(setActiveReplayPlaying(!playing))}
        disabled={atEnd || busy}
        className={cn(
          "mx-1 flex h-9 w-9 items-center justify-center rounded-full bg-(--text) text-(--panel) transition-opacity hover:opacity-90 disabled:opacity-40",
        )}
        title="Play / Pause (Space)"
      >
        {playing ? <Pause size={18} strokeWidth={2} /> : <Play size={18} className="ml-0.5" />}
      </button>
      <IconButton label="Next bar" disabled={busy || atEnd} onClick={() => fire(stepActiveReplay(1))}>
        <ChevronRight size={18} />
      </IconButton>
      <IconButton label="Forward 10 bars" disabled={busy || atEnd} onClick={() => fire(stepActiveReplay(10))}>
        <ChevronsRight size={18} />
      </IconButton>

      <div className="mx-2 h-5 w-px bg-(--menu-separator)" />
      <ReplayTimingMenu compact />
      <div className="mx-2 h-5 w-px bg-(--menu-separator)" />

      <div className="flex items-center gap-2 px-1">
        <span className="text-[14px] text-ink-muted">Speed</span>
        <input
          type="range"
          min={0}
          max={REPLAY_SPEEDS.length - 1}
          step={1}
          value={Math.max(0, REPLAY_SPEEDS.findIndex((speed) => speed === snapshot?.speed))}
          onChange={(event) => {
            const speed = REPLAY_SPEEDS[Number(event.target.value)] ?? 1;
            fire(setActiveReplaySpeed(speed));
          }}
          className="h-1 w-28 cursor-pointer appearance-none rounded-sm bg-terminal-border accent-brand"
          title={replaySpeedDescription(snapshot?.speed ?? 1)}
        />
        <span className="w-9 text-right text-[14px] text-ink">
          {replaySpeedLabel(snapshot?.speed ?? 1)}
        </span>
      </div>

      <div className="mx-2 h-5 w-px bg-(--menu-separator)" />
      <button
        onClick={() => {
          if (playing) fire(setActiveReplayPlaying(false));
          beginReselect();
        }}
        className="flex h-[34px] items-center gap-1.5 rounded-[8px] px-2.5 text-[14px] text-ink-muted transition-colors hover:bg-terminal-hover hover:text-ink"
        title="Choose another backend Replay time"
      >
        <BarChart3 size={18} /> Select bar
      </button>
      <div className="mx-2 h-5 w-px bg-(--menu-separator)" />
      <button
        onClick={() => {
          cancelSelection();
          fire(exitReplaySession());
        }}
        className="flex h-[34px] items-center gap-1.5 rounded-[8px] px-2.5 text-[14px] text-ink-muted transition-colors hover:bg-terminal-hover hover:text-ink"
      >
        <Power size={18} /> Exit Replay
      </button>
      {projection.unavailableTracks.length > 0 && (
        <span
          data-testid="replay-live-track-warning"
          role="status"
          aria-live="polite"
          className="ml-2 inline-flex items-center gap-1 rounded-sm border border-choch/35 bg-choch/10 px-2 py-1 text-2xs text-choch"
          title={projection.unavailableTracks
            .map((track) => `Chart ${track.slot + 1}: ${track.symbol} ${track.chartTimeframe}`)
            .join("\n")}
        >
          <TriangleAlert size={12} aria-hidden="true" />
          {projection.unavailableTracks.map((track) => track.symbol).join(", ")} remain live
        </span>
      )}
      {projection.error && <span className="ml-2 text-[13px] text-bear">{projection.error}</span>}
    </div>
  );
}
