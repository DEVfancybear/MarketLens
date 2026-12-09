import type { Timeframe } from "@/types";
import { replayClientStore } from "@/store/replayClientStore";
import {
  replaySessionOwnsSlot,
  type ChartLayoutPreset,
  type ChartPaneState,
  type ReplayLayoutMode,
} from "@/store/replayLayoutStore";
import { replaySessionInputAt } from "@/store/replayUiState";
import {
  moveActiveReplayTo,
  replaceReplaySession,
  startReplaySession,
} from "./replaySocket";

export interface ReplayActiveChart {
  symbol: string;
  timeframe: Timeframe;
  mode: ReplayLayoutMode;
  preset: ChartLayoutPreset;
  panes: readonly ChartPaneState[];
  activeSlot: number;
}

/**
 * Replay the selected chart from `time` (UTC seconds). A session that already
 * drives this chart moves to that time; otherwise Replay starts for this chart,
 * replacing a session that drives another chart of the layout. Moving that
 * other chart's session with a bar picked here mixed two charts' timelines.
 */
export function replayActiveChartAt(
  time: number,
  chart: ReplayActiveChart,
): Promise<void> {
  const snapshot = replayClientStore.getState().snapshot;
  if (snapshot && replaySessionOwnsSlot(snapshot.tracks, chart.activeSlot)) {
    return moveActiveReplayTo(new Date(time * 1000).toISOString());
  }
  const input = replaySessionInputAt(
    time,
    { symbol: chart.symbol, chartTimeframe: chart.timeframe },
    chart.mode,
    chart.preset,
    snapshot?.speed ?? 1,
    { panes: chart.panes, activeSlot: chart.activeSlot },
  );
  return snapshot ? replaceReplaySession(input) : startReplaySession(input);
}
