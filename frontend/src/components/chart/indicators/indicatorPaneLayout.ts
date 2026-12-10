import type { IndicatorConfig } from "@/types";
import {
  indicatorBelongsToChart,
  type IndicatorChartContext,
} from "./indicatorChartScope";

/**
 * Pane layout of one chart, TradingView style: the price pane and one pane per
 * separate-pane indicator, in any order. The order lives on the indicators
 * themselves so it is saved with them (local storage and server presets):
 * registry order among pane indicators, and `paneAbovePrice` for the panes
 * above the price pane. `paneCollapsed` keeps a pane as its legend row only.
 *
 * Measured on tradingview.com (2026-12-10, anonymous XAUUSD 4h, RSI + MACD):
 * - pane buttons: price pane: up / down / Maximize; indicator pane: up / down /
 *   Delete / Collapse (Restore when collapsed) / Maximize; a maximized pane:
 *   up / down / Restore. No "up" on the top pane, no "down" on the last.
 * - a move swaps the two panes with their heights; the price pane moves too.
 * - collapse leaves a 33 px pane (legend row), the others keep their shares;
 *   maximize shows that pane alone. Move, collapse and delete are undoable.
 */
export const PRICE_PANE_ID = "price";

export type PaneMoveDirection = "up" | "down";

export interface PaneButtonState {
  moveUp: boolean;
  moveDown: boolean;
  remove: boolean;
  collapse: boolean;
  restoreCollapsed: boolean;
  maximize: boolean;
  restoreMaximized: boolean;
}

/** Pane ids top to bottom: indicators above the price pane, the price pane, the rest. */
export function chartPaneOrder(chartIndicators: readonly IndicatorConfig[]): string[] {
  const panes = chartIndicators.filter((indicator) => indicator.separatePane);
  return [
    ...panes.filter((indicator) => indicator.paneAbovePrice).map((indicator) => indicator.id),
    PRICE_PANE_ID,
    ...panes.filter((indicator) => !indicator.paneAbovePrice).map((indicator) => indicator.id),
  ];
}

function chartPaneSlots(
  registry: readonly IndicatorConfig[],
  context: IndicatorChartContext,
): number[] {
  return registry.flatMap((indicator, index) =>
    indicator.separatePane && indicatorBelongsToChart(indicator, context) ? [index] : [],
  );
}

/**
 * Write a pane order back to the registry: the chart's pane indicators take
 * their registry slots in the new order (every other preset keeps its slot)
 * and `paneAbovePrice` marks the ones above the price pane.
 */
export function applyChartPaneOrder(
  registry: readonly IndicatorConfig[],
  context: IndicatorChartContext,
  order: readonly string[],
): IndicatorConfig[] {
  const slots = chartPaneSlots(registry, context);
  const byId = new Map(slots.map((slot) => [registry[slot].id, registry[slot]]));
  const priceIndex = order.indexOf(PRICE_PANE_ID);
  const ordered = order
    .filter((id) => id !== PRICE_PANE_ID && byId.has(id))
    .map((id) => {
      const indicator = byId.get(id)!;
      const above = priceIndex >= 0 && order.indexOf(id) < priceIndex;
      if (Boolean(indicator.paneAbovePrice) === above) return indicator;
      const next = { ...indicator };
      if (above) next.paneAbovePrice = true;
      else delete next.paneAbovePrice;
      return next;
    });
  const next = registry.slice();
  slots.forEach((slot, index) => {
    if (ordered[index]) next[slot] = ordered[index];
  });
  return next;
}

/**
 * "Move pane up" / "Move pane down" for any pane of the chart, the price pane
 * included. Returns the registry itself when the pane cannot move that way.
 */
export function moveChartPane(
  registry: readonly IndicatorConfig[],
  context: IndicatorChartContext,
  paneId: string,
  direction: PaneMoveDirection,
): readonly IndicatorConfig[] {
  const order = chartPaneOrder(
    registry.filter((indicator) => indicatorBelongsToChart(indicator, context)),
  );
  const position = order.indexOf(paneId);
  const target = position + (direction === "up" ? -1 : 1);
  if (position < 0 || target < 0 || target >= order.length) return registry;
  const next = order.slice();
  [next[position], next[target]] = [next[target], next[position]];
  return applyChartPaneOrder(registry, context, next);
}

/** Collapse / restore an indicator pane. Returns the registry itself when nothing changes. */
export function setChartPaneCollapsed(
  registry: readonly IndicatorConfig[],
  context: IndicatorChartContext,
  paneId: string,
  collapsed: boolean,
): readonly IndicatorConfig[] {
  const index = registry.findIndex(
    (indicator) =>
      indicator.id === paneId &&
      indicator.separatePane &&
      indicatorBelongsToChart(indicator, context),
  );
  if (index < 0 || Boolean(registry[index].paneCollapsed) === collapsed) return registry;
  const indicator = { ...registry[index] };
  if (collapsed) indicator.paneCollapsed = true;
  else delete indicator.paneCollapsed;
  const next = registry.slice();
  next[index] = indicator;
  return next;
}

/** Which pane buttons TradingView shows for a pane. */
export function paneButtonState(
  order: readonly string[],
  paneId: string,
  options: { collapsed?: boolean; maximizedPaneId?: string | null } = {},
): PaneButtonState {
  const position = order.indexOf(paneId);
  const isPrice = paneId === PRICE_PANE_ID;
  const maximized = options.maximizedPaneId === paneId;
  const collapsed = !isPrice && !maximized && Boolean(options.collapsed);
  return {
    moveUp: position > 0,
    moveDown: position >= 0 && position < order.length - 1,
    remove: !isPrice && !maximized,
    collapse: !isPrice && !maximized && !collapsed,
    restoreCollapsed: collapsed,
    maximize: !maximized,
    restoreMaximized: maximized,
  };
}

/**
 * Undo / redo of a pane action: bring the chart's indicators back to
 * `target` (order, `paneAbovePrice`, `paneCollapsed`, deleted indicators
 * re-added) and delete the ones only `other` had (redo of a delete).
 * Indicators the user changed meanwhile keep their other settings.
 */
export function restoreChartPanes(
  registry: readonly IndicatorConfig[],
  context: IndicatorChartContext,
  target: readonly IndicatorConfig[],
  other: readonly IndicatorConfig[],
): { registry: IndicatorConfig[]; deletedIds: string[] } {
  const targetIds = new Set(target.map((indicator) => indicator.id));
  const deletedIds = other
    .map((indicator) => indicator.id)
    .filter((id) => !targetIds.has(id))
    .filter((id) => registry.some((indicator) => indicator.id === id));
  const deleted = new Set(deletedIds);
  const current = new Map(registry.map((indicator) => [indicator.id, indicator]));
  const restored = target.map((indicator) => {
    const live = current.get(indicator.id);
    if (!live) return indicator;
    const next = { ...live };
    delete next.paneAbovePrice;
    delete next.paneCollapsed;
    if (indicator.paneAbovePrice) next.paneAbovePrice = true;
    if (indicator.paneCollapsed) next.paneCollapsed = true;
    return next;
  });
  // Indicators added to this chart after the action stay, after the restored ones.
  const added = registry.filter(
    (indicator) =>
      indicatorBelongsToChart(indicator, context) &&
      !targetIds.has(indicator.id) &&
      !deleted.has(indicator.id),
  );
  const others = registry.filter(
    (indicator) => !indicatorBelongsToChart(indicator, context) && !targetIds.has(indicator.id),
  );
  return { registry: [...others, ...restored, ...added], deletedIds };
}
