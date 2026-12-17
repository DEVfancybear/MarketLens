"use client";

import { useMemo, useState } from "react";
import { useAtomValue } from "jotai";
import { symbolAtom, timeframeAtom } from "@/store/chartStore";
import { useReplayClientProjection } from "@/store/replayClientStore";
import { useCandles } from "@/hooks/useCandles";
import {
  createReplayCandleProjector,
  replayCandleSeries,
  type ReplayCandleProjector,
} from "@/components/chart/replayCandlePresentation";
import type { Candle } from "@/types";

/**
 * Live candles, or the authoritative server-revealed Replay projection for a
 * concrete chart slot. A chart without a Replay track deliberately remains on
 * live data (the TradingView "Current chart" behavior).
 */
export function useChartSeries(
  slot = 0,
  liveCandlesOverride?: Candle[],
): Candle[] {
  const symbol = useAtomValue(symbolAtom);
  const timeframe = useAtomValue(timeframeAtom);
  const keyedLiveCandles = useCandles(symbol, timeframe) as Candle[];
  const liveCandles = liveCandlesOverride ?? keyedLiveCandles;
  const projection = useReplayClientProjection();
  // One projector (and its per-bar cache) for the lifetime of the chart slot.
  const [projector] = useState<ReplayCandleProjector>(() =>
    createReplayCandleProjector(),
  );
  const trackId = projection.snapshot?.tracks.find((track) => track.slot === slot)?.id;
  const replayBars = trackId ? projection.barsByTrack[trackId] : undefined;

  // Keyed on the bars only (the projector never changes), so a live tick
  // keeps the same Replay array.
  const replayCandles = useMemo(
    () => replayCandleSeries(replayBars, projector),
    [projector, replayBars],
  );
  return useMemo(
    () => (trackId ? replayCandles ?? liveCandles : liveCandles),
    [liveCandles, replayCandles, trackId],
  );
}
