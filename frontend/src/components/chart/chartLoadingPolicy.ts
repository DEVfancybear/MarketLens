export interface ChartLoadingPolicyInput {
  benchmark: boolean;
  replayOwnsChart: boolean;
  replayConnecting: boolean;
  loading: boolean;
  candleCount: number;
}

/** Why the active chart has no candles: its history request failed. */
export interface ChartHistoryLoadError {
  /** `symbol:timeframe` the failure belongs to. */
  key: string;
  message: string;
  /** The loader keeps retrying (MT5 cold load, symbol catalog). */
  retrying: boolean;
}

export type ChartDataNotice =
  | { kind: "loading" }
  | { kind: "error"; message: string; retrying: boolean }
  | null;

/**
 * What the empty chart shows: an error once its history request failed (the
 * market data server is down or answered an error), otherwise the loading
 * indicator while the first window loads. Neither ever blocks input
 * (`ChartDataNoticeView`); a chart with candles shows nothing.
 */
export function chartDataNotice(
  input: ChartLoadingPolicyInput & {
    selectionKey: string;
    invalidSymbol: boolean;
    historyError: ChartHistoryLoadError | null;
  },
): ChartDataNotice {
  if (input.invalidSymbol || input.benchmark || input.candleCount > 0) return null;
  if (!input.replayOwnsChart && input.historyError?.key === input.selectionKey) {
    return {
      kind: "error",
      message: input.historyError.message,
      retrying: input.historyError.retrying,
    };
  }
  return shouldShowChartLoading(input) ? { kind: "loading" } : null;
}

/**
 * A warm cache is already interactive. Only cover an empty chart while its
 * first authoritative window is loading.
 */
export function shouldShowChartLoading({
  benchmark,
  replayOwnsChart,
  replayConnecting,
  loading,
  candleCount,
}: ChartLoadingPolicyInput): boolean {
  if (benchmark) return false;
  if (replayOwnsChart) return replayConnecting && candleCount === 0;
  return loading && candleCount === 0;
}
