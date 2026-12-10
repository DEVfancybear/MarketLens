import type { IndicatorConfig } from "@/types";

export interface IndicatorChartContext {
  layoutId: string;
  chartId: string;
}

export function bindIndicatorToChart(
  indicator: IndicatorConfig,
  context: IndicatorChartContext,
): IndicatorConfig {
  return {
    ...indicator,
    chartScope: {
      layoutId: context.layoutId,
      chartId: context.chartId,
    },
  };
}

export function indicatorBelongsToChart(
  indicator: Pick<IndicatorConfig, "chartScope">,
  context: IndicatorChartContext,
): boolean {
  const scope = indicator.chartScope;
  return (
    !scope ||
    (scope.layoutId === context.layoutId && scope.chartId === context.chartId)
  );
}

export function selectIndicatorsForChart(
  registry: readonly IndicatorConfig[],
  context: IndicatorChartContext,
): IndicatorConfig[] {
  return registry.filter((indicator) => indicatorBelongsToChart(indicator, context));
}

export function scopeLegacyIndicatorsToChart(
  indicators: readonly IndicatorConfig[],
  context: IndicatorChartContext,
): IndicatorConfig[] {
  return indicators.map((indicator) =>
    indicator.chartScope ? indicator : bindIndicatorToChart(indicator, context),
  );
}

export function selectIndicatorsForLayout(
  registry: readonly IndicatorConfig[],
  layoutId: string,
): IndicatorConfig[] {
  return registry.filter(
    (indicator) => !indicator.chartScope || indicator.chartScope.layoutId === layoutId,
  );
}

export function rebindIndicatorsToLayout(
  indicators: readonly IndicatorConfig[],
  context: IndicatorChartContext,
): IndicatorConfig[] {
  return indicators.map((indicator) =>
    bindIndicatorToChart(indicator, {
      layoutId: context.layoutId,
      chartId: indicator.chartScope?.chartId ?? context.chartId,
    }),
  );
}

/** Replace one layout's slice while preserving indicator presets owned elsewhere. */
export function mergeIndicatorLayoutRegistry(
  registry: readonly IndicatorConfig[],
  layoutIndicators: readonly IndicatorConfig[],
  layoutId: string,
): IndicatorConfig[] {
  const incomingIds = new Set(layoutIndicators.map((indicator) => indicator.id));
  const preserved = registry.filter(
    (indicator) =>
      !incomingIds.has(indicator.id) &&
      indicator.chartScope?.layoutId !== layoutId,
  );
  return [...preserved, ...layoutIndicators];
}

export type IndicatorPaneMoveDirection = "up" | "down";

/**
 * TradingView "Move pane up" / "Move pane down" for indicator panes: swap the
 * indicator with the neighbouring separate-pane indicator of the same chart.
 * Pane order is registry order (PriceChart appends a pane per indicator), so
 * the two presets trade registry slots and every other preset keeps its slot.
 * Returns the registry itself when there is no pane to swap with.
 */
export function moveIndicatorPane(
  registry: readonly IndicatorConfig[],
  context: IndicatorChartContext,
  id: string,
  direction: IndicatorPaneMoveDirection,
): readonly IndicatorConfig[] {
  const paneSlots = registry.flatMap((indicator, index) =>
    indicator.separatePane && indicatorBelongsToChart(indicator, context) ? [index] : [],
  );
  const position = paneSlots.findIndex((slot) => registry[slot].id === id);
  const target = position + (direction === "up" ? -1 : 1);
  if (position < 0 || target < 0 || target >= paneSlots.length) return registry;
  const next = registry.slice();
  const from = paneSlots[position];
  const to = paneSlots[target];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}
