/**
 * Lower-timeframe bars of the volume profiles on a chart. TradingView builds a
 * profile from the finest timeframe that covers it in fewer than 5000 bars; the
 * bars live in memory only, the drawing stores nothing of them.
 */
import { useEffect, useMemo, useState } from "react";
import type { Drawing } from "../../../../types/drawing";
import { getDrawingToolManifestEntry } from "../../../../types/drawingToolManifest";
import { TF_SECONDS, type Candle, type Timeframe } from "../../../../types/market";
import { drawingBarRange } from "./drawingBars";

const MAX_DETAIL_BARS = 5_000;
/** Timeframes TradingView tries, finest first; 3 minutes for the anchored profile only. */
const DETAIL_TIMEFRAMES: Readonly<Record<"fixed-profile" | "anchored-profile", readonly Timeframe[]>> = {
  "fixed-profile": ["1m", "5m", "15m", "30m", "1H", "4H", "1D"],
  "anchored-profile": ["1m", "3m", "5m", "15m", "30m", "1H", "4H", "1D"],
};

export interface ProfileDetailRequest {
  drawingId: string;
  symbol: string;
  timeframe: Timeframe;
  /** Bars from `start` up to, not including, `end`. */
  start: number;
  end: number;
}

export type ProfileDetail = ReadonlyMap<string, readonly Candle[]>;

export interface ProfileDetailMarket {
  symbol: string;
  timeframe: Timeframe;
  candles: readonly { time: number }[];
  barIntervalSeconds: number;
}

const NO_REQUESTS: readonly ProfileDetailRequest[] = [];

/** The bars each profile among `drawings` needs; none where the chart's own are the finest. */
export function profileDetailRequests(
  drawings: readonly Drawing[],
  { symbol, timeframe, candles, barIntervalSeconds }: ProfileDetailMarket,
): readonly ProfileDetailRequest[] {
  const requests = drawings.flatMap((drawing): ProfileDetailRequest[] => {
    const { study } = getDrawingToolManifestEntry(drawing.tool);
    if (study !== "fixed-profile" && study !== "anchored-profile") return [];
    const { from, to } = drawingBarRange(drawing, candles, barIntervalSeconds);
    // The chart's last bar is still forming: its own volume is the newest.
    const closed = Math.min(to, candles.length - 1);
    if (closed <= from) return [];
    const detail = DETAIL_TIMEFRAMES[study].find((candidate) =>
      TF_SECONDS[candidate] < TF_SECONDS[timeframe] &&
      (closed - from) * Math.ceil(TF_SECONDS[timeframe] / TF_SECONDS[candidate]) < MAX_DETAIL_BARS);
    if (!detail) return [];
    const end = candles[closed - 1].time + barIntervalSeconds;
    return [{ drawingId: drawing.id, symbol, timeframe: detail, start: candles[from].time, end }];
  });
  return requests.length ? requests : NO_REQUESTS;
}

export type ProfileHistoryLoader = (request: {
  symbol: string;
  timeframe: Timeframe;
  limit: number;
  before: number;
}) => Promise<readonly Candle[]>;

interface DetailEntry {
  request: ProfileDetailRequest;
  bars: readonly Candle[];
}

/** Loads the requested bars once, then only the ones that new chart bars add. */
export class ProfileDetailLoader {
  private readonly entries = new Map<string, DetailEntry>();
  private readonly load: ProfileHistoryLoader;
  private readonly publish: (detail: ProfileDetail) => void;

  constructor(load: ProfileHistoryLoader, publish: (detail: ProfileDetail) => void) {
    this.load = load;
    this.publish = publish;
  }

  sync(requests: readonly ProfileDetailRequest[]): void {
    const wanted = new Set(requests.map((request) => request.drawingId));
    let dropped = false;
    for (const [id, entry] of this.entries) {
      if (wanted.has(id)) continue;
      this.entries.delete(id);
      dropped ||= entry.bars.length > 0;
    }
    if (dropped) this.emit();
    for (const request of requests) this.request(request);
  }

  private request(request: ProfileDetailRequest): void {
    const held = this.entries.get(request.drawingId);
    const extendsHeld = held !== undefined && held.request.symbol === request.symbol &&
      held.request.timeframe === request.timeframe && held.request.start <= request.start;
    if (extendsHeld && request.end <= held.request.end) return;
    const from = extendsHeld ? held.request.end : request.start;
    const entry: DetailEntry = {
      request: extendsHeld ? { ...request, start: held.request.start } : request,
      bars: extendsHeld ? held.bars : [],
    };
    this.entries.set(request.drawingId, entry);
    const limit = Math.min(MAX_DETAIL_BARS, Math.ceil((request.end - from) / TF_SECONDS[request.timeframe]));
    this.load({ symbol: request.symbol, timeframe: request.timeframe, limit, before: request.end }).then((loaded) => {
      const bars = loaded.filter((bar) => bar.time >= from && bar.time < request.end);
      // A newer request may have replaced this one; it starts where this one ends.
      const current = this.entries.get(request.drawingId);
      if (!bars.length || !current || current.request.timeframe !== request.timeframe ||
        current.request.symbol !== request.symbol || current.request.start !== entry.request.start) return;
      current.bars = [...current.bars, ...bars].sort((a, b) => a.time - b.time);
      this.emit();
    }, () => {
      // The feed has no such history: these bars keep the chart's own volume.
    });
  }

  private emit(): void {
    this.publish(new Map([...this.entries].filter(([, { bars }]) => bars.length).map(([id, { bars }]) => [id, bars])));
  }
}

const loadChartHistory: ProfileHistoryLoader = async (request) => {
  const { getHistoricalDataService } = await import("../../../../services/market-data/HistoricalDataService");
  return getHistoricalDataService().loadHistory(request);
};

const NO_DETAIL: ProfileDetail = new Map();

export function useProfileDetail(
  drawings: readonly Drawing[],
  { symbol, timeframe, candles, barIntervalSeconds }: ProfileDetailMarket,
): ProfileDetail {
  const [detail, setDetail] = useState(NO_DETAIL);
  const [loader] = useState(() => new ProfileDetailLoader(loadChartHistory, setDetail));
  const requests = useMemo(
    () => profileDetailRequests(drawings, { symbol, timeframe, candles, barIntervalSeconds }),
    [barIntervalSeconds, candles, drawings, symbol, timeframe],
  );
  useEffect(() => loader.sync(requests), [loader, requests]);
  return detail;
}
