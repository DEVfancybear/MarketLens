"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAtomValue } from "jotai";
import { hiddenChartLayersAtom } from "@/store/chartStore";
import { useMarketSymbol } from "@/store/marketSymbolStore";
import { useReplayClientProjection } from "@/store/replayClientStore";
import {
  createReplayCandleProjector,
  replayCandleSeries,
  type ReplayCandleProjector,
} from "@/components/chart/replayCandlePresentation";
import { createPreviousValueCell } from "@/components/chart/chartValueStore";
import { barIndexAt } from "@/services/barTimes";
import {
  ensureIndicatorRuntimeResult,
  indicatorRuntimeState,
  subscribeIndicatorRuntimeCache,
} from "@/services/indicatorRuntimeCache";
import {
  chartIndicatorRuntimeContext,
  replayCutoffFromVisibleThrough,
  type ChartReplayCursor,
} from "@/services/indicatorRuntimePolicy";
import { TF_SECONDS, type Candle, type IndicatorConfig, type Timeframe } from "@/types";

/** The Replay that a chart shows. */
export interface ChartReplay extends ChartReplayCursor {
  playing: boolean;
  completed: boolean;
}

/** What a chart shows at one time: its bars, and the Replay they belong to. */
export interface ChartFrame {
  /** Symbol and interval of the chart. */
  market: string;
  candles: Candle[];
  replay: ChartReplay | null;
}

/**
 * Longest time a chart stands still for the indicators of a Replay that starts or goes back.
 * They take ~300 ms on production; the chart then goes on without those that are late.
 */
const REPLAY_HOLD_MS = 700;

/** Whether the indicators of `shown` know bars that `next` does not have yet. */
function goesBack(shown: ChartFrame, next: ChartFrame): boolean {
  if (!next.replay || next.market !== shown.market || shown.candles.length === 0) return false;
  if (shown.replay?.sessionId !== next.replay.sessionId) return true;
  return next.replay.cutoff != null && shown.replay.cutoff != null && next.replay.cutoff < shown.replay.cutoff;
}

/**
 * Live candles, or the authoritative server-revealed Replay projection for a
 * concrete chart slot. A chart without a Replay track deliberately remains on
 * live data (the TradingView "Current chart" behavior).
 *
 * An indicator result may not be shown on a chart that ends before the bars it knows
 * (`canUseLatestIndicatorRuntimeResult`). A step back, or the start of a Replay, therefore
 * waits for the results of its own bars: bars and indicators change in one frame. The bars
 * alone left the chart without any indicator for ~0.4 s. After several quick steps back the
 * chart shows the last one whose results are there.
 */
export function useChartSeries(
  slot: number,
  liveCandles: Candle[],
  { symbol, timeframe, indicators }: { symbol: string; timeframe: Timeframe; indicators: readonly IndicatorConfig[] },
): ChartFrame {
  const { snapshot, barsByTrack, seekingTo } = useReplayClientProjection();
  const market = useMarketSymbol(symbol);
  const indicatorsHidden = useAtomValue(hiddenChartLayersAtom).indicators;
  // One projector (and its per-bar cache) for the lifetime of the chart slot.
  const [projector] = useState<ReplayCandleProjector>(() =>
    createReplayCandleProjector(),
  );
  const track = snapshot?.tracks.find((item) => item.slot === slot);
  const trackId = track?.id;
  const replayBars = trackId ? barsByTrack[trackId] : undefined;
  const sessionId = track ? snapshot!.id : undefined;
  const cutoff = replayCutoffFromVisibleThrough(track?.visibleThrough);
  const status = track ? snapshot!.status : undefined;

  // Keyed on the bars only (the projector never changes), so a live tick
  // keeps the same Replay array.
  const replayCandles = useMemo(
    () => replayCandleSeries(replayBars, projector),
    [projector, replayBars],
  );
  const candles = trackId ? replayCandles ?? liveCandles : liveCandles;
  const replay = useMemo<ChartReplay | null>(
    () => sessionId ? { sessionId, cutoff, playing: status === "playing", completed: status === "completed" } : null,
    [cutoff, sessionId, status],
  );
  const next = useMemo<ChartFrame>(
    () => ({ market: `${symbol}:${timeframe}`, candles, replay }),
    [candles, replay, symbol, timeframe],
  );

  const [frameCell] = useState(() => createPreviousValueCell(next));
  const [ready, setReady] = useState<ChartFrame | null>(null);
  const frame = useMemo(
    () => frameCell.update((shown) => {
      if (ready === next || !goesBack(shown, next)) return next;
      return ready && goesBack(shown, ready) && !goesBack(next, ready) ? ready : shown;
    }),
    [frameCell, next, ready],
  );

  const runtimeContext = (cursor: ChartReplayCursor | null) => chartIndicatorRuntimeContext(symbol, timeframe, market, cursor);
  const request = useEffectEvent((bars: Candle[], cursor: ChartReplayCursor) => {
    if (indicatorsHidden) return;
    for (const config of indicators) {
      if (config.visible !== false) ensureIndicatorRuntimeResult(config, bars, runtimeContext(cursor));
    }
  });
  const canShow = useEffectEvent((item: ChartFrame) => {
    const state = indicatorsHidden ? "drawn" : indicatorRuntimeState(indicators, item.candles, runtimeContext(item.replay));
    // A frame passed over by a later step has no request any more.
    return state === "drawn" || (state === "missing" && item === next);
  });
  const waiting = useRef<ChartFrame[]>([]);
  const held = useRef<{ frame: ChartFrame; since: number } | null>(null);
  useLayoutEffect(() => {
    if (frame === next || !next.replay) {
      waiting.current = [];
      held.current = null;
      setReady(null);
      return;
    }
    const frames = [...waiting.current.filter((item) => item !== next && goesBack(frame, item)), next];
    waiting.current = frames;
    const show = () => {
      const item = frames.findLast(canShow);
      if (item) setReady(item);
    };
    request(next.candles, next.replay);
    show();
    const unsubscribe = subscribeIndicatorRuntimeCache(show);
    // Counted from the last change on screen: step after step may not keep the chart standing still.
    if (held.current?.frame !== frame) held.current = { frame, since: performance.now() };
    const timer = window.setTimeout(() => setReady(next), held.current.since + REPLAY_HOLD_MS - performance.now());
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, [frame, next]);

  // The chart has the bars of a step back already: its indicators need not wait for the server's cursor.
  // Not when a bar of the chart takes several steps: the bar at the target is only partly formed there,
  // and the one at hand knows what came after it.
  const target = replayCutoffFromVisibleThrough(seekingTo);
  const stepIsBar = track?.dataset.baseIntervalSeconds === TF_SECONDS[timeframe];
  const requestStepBack = useEffectEvent((time: number) => {
    if (!stepIsBar || !next.replay?.cutoff || time >= next.replay.cutoff || next.candles.length === 0) return;
    const bars = next.candles.slice(0, barIndexAt(next.candles, time) + 1);
    request(bars, { sessionId: next.replay.sessionId, cutoff: bars[bars.length - 1].time });
  });
  useEffect(() => {
    if (target != null) requestStepBack(target);
  }, [target]);

  return frame;
}
