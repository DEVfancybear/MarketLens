import type { IndicatorConfig, IndicatorResult } from "@/types";
import { PRICE_PANE_ID, indicatorPaneKey } from "./indicators/indicatorPaneLayout";

/** What an indicator draws in one pane. */
export interface IndicatorPart {
  /** The indicator's id, with a mark for its part on the price chart. */
  key: string;
  pane: string;
  /** undefined: the chart's own price scale. */
  scaleId: string | undefined;
  cfg: IndicatorConfig;
  result: IndicatorResult;
}

interface Split {
  own: IndicatorResult;
  price: IndicatorResult;
}

const splits = new WeakMap<IndicatorResult, Split | null>();

function pick(result: IndicatorResult, forceOverlay: boolean): IndicatorResult {
  const belongs = (output: { forceOverlay?: boolean }) => (output.forceOverlay === true) === forceOverlay;
  return {
    ...result,
    series: result.series.filter(belongs),
    labels: result.labels?.filter(belongs),
    tables: result.tables?.filter(belongs),
  };
}

/** The outputs with force_overlay = true apart from the others; null without any. */
function splitResult(result: IndicatorResult): Split | null {
  const known = splits.get(result);
  if (known !== undefined) return known;
  const forced = [result.series, result.labels, result.tables]
    .some((outputs) => outputs?.some((output) => output.forceOverlay));
  const split = forced ? { own: pick(result, false), price: pick(result, true) } : null;
  splits.set(result, split);
  return split;
}

/**
 * The indicators by the pane they are drawn in. An indicator is one part, unless
 * outputs of it have force_overlay = true: those are drawn on the price chart at
 * its price scale, also while the indicator's own pane is collapsed. Its legend
 * keeps all values (TradingView, measured 2026-12-22).
 */
export function indicatorDrawnParts(
  results: readonly { cfg: IndicatorConfig; result: IndicatorResult }[],
  priceScaleIds: ReadonlyMap<string, string | undefined>,
): IndicatorPart[] {
  return results.flatMap(({ cfg, result }) => {
    const pane = indicatorPaneKey(cfg);
    const scaleId = priceScaleIds.get(cfg.id);
    const part = { key: cfg.id, pane, scaleId, cfg, result };
    const split = pane === PRICE_PANE_ID && scaleId === undefined ? null : splitResult(result);
    return split
      ? [
          { ...part, result: split.own },
          { key: `${cfg.id}#price`, pane: PRICE_PANE_ID, scaleId: undefined, cfg, result: split.price },
        ]
      : [part];
  });
}
