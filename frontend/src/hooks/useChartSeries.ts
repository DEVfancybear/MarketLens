"use client";

import { useMemo, useRef } from "react";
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
  const projectorRef = useRef<ReplayCandleProjector | null>(null);
  projectorRef.current ??= createReplayCandleProjector();
  const trackId = projection.snapshot?.tracks.find((track) => track.slot === slot)?.id;
  const replayBars = trackId ? projection.barsByTrack[trackId] : undefined;

  // Keyed on the bars only, so a live tick keeps the same Replay array.
  const replayCandles = useMemo(
    () => replayCandleSeries(replayBars, projectorRef.current!),
    [replayBars],
  );
  return useMemo(
    () => (trackId ? replayCandles ?? liveCandles : liveCandles),
    [liveCandles, replayCandles, trackId],
  );
}
