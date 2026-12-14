import type { IndicatorConfig } from "@/types";
import {
  indicatorBelongsToChart,
  type IndicatorChartContext,
} from "./indicatorChartScope";

/**
 * Pane layout of one chart, TradingView style: the price pane and the
 * indicator panes in any order, each pane holding one or more indicators.
 * Everything lives on the indicators themselves so it is saved with them
 * (local storage and server presets):
 * - `pane`: the pane an indicator was moved to ("Move to"); without it a
 *   separate-pane indicator has its own pane (key = its id) and an overlay
 *   sits on the price pane (`indicatorPaneKey`).
 * - registry order among the chart's pane indicators = pane order (and the
 *   order of the indicators inside a pane), `paneAbovePrice` for the panes
 *   above the price pane, `paneCollapsed` for a pane shown as its legend row.
 *   Both flags are kept on every indicator of the pane.
 *
 * Measured on tradingview.com (2026-12-10, anonymous XAUUSD 4h, RSI + MACD):
 * - pane buttons: price pane: up / down / Maximize; indicator pane: up / down /
 *   Delete / Collapse (Restore when collapsed) / Maximize; a maximized pane:
 *   up / down / Restore. No "up" on the top pane, no "down" on the last.
 * - a move swaps the two panes with their heights; the price pane moves too.
 * - collapse leaves a 33 px pane (legend row), the others keep their shares;
 *   maximize shows that pane alone. Move, collapse and delete are undoable.
 * - legend "More > Move to": "Existing pane above" / "New pane above" /
 *   "Existing pane below" / "New pane below". Existing = the neighbouring pane
 *   (the price pane included); New = only from a pane holding more than one
 *   source (the price pane always does). The moved indicator is listed last
 *   in its new pane. Merging RSI + MACD: 395/197/197 -> 527/263; a new pane
 *   gets the default share. Undoable.
 */
export const PRICE_PANE_ID = "price";

export type PaneMoveDirection = "up" | "down";

export type PaneMoveTarget = "existing-above" | "new-above" | "existing-below" | "new-below";

export const PANE_MOVE_TARGET_LABELS: Record<PaneMoveTarget, string> = {
  "existing-above": "Existing pane above",
  "new-above": "New pane above",
  "existing-below": "Existing pane below",
  "new-below": "New pane below",
};

export interface PaneButtonState {
  moveUp: boolean;
  moveDown: boolean;
  remove: boolean;
  collapse: boolean;
  restoreCollapsed: boolean;
  maximize: boolean;
  restoreMaximized: boolean;
}

/** The pane an indicator is drawn in: PRICE_PANE_ID or an indicator pane key. */
export function indicatorPaneKey(indicator: IndicatorConfig): string {
  if (indicator.pane) return indicator.pane;
  return indicator.separatePane ? indicator.id : PRICE_PANE_ID;
}

/** The indicators of each pane (registry order); the price pane is always listed. */
export function chartPaneGroups(
  chartIndicators: readonly IndicatorConfig[],
): Map<string, IndicatorConfig[]> {
  const groups = new Map<string, IndicatorConfig[]>([[PRICE_PANE_ID, []]]);
  for (const indicator of chartIndicators) {
    const key = indicatorPaneKey(indicator);
    const members = groups.get(key);
    if (members) members.push(indicator);
    else groups.set(key, [indicator]);
  }
  return groups;
}

/** Pane keys top to bottom: panes above the price pane, the price pane, the rest. */
export function chartPaneOrder(chartIndicators: readonly IndicatorConfig[]): string[] {
  const panes = [...chartPaneGroups(chartIndicators)].filter(([key]) => key !== PRICE_PANE_ID);
  return [
    ...panes.filter(([, members]) => members[0].paneAbovePrice).map(([key]) => key),
    PRICE_PANE_ID,
    ...panes.filter(([, members]) => !members[0].paneAbovePrice).map(([key]) => key),
  ];
}

function setFlag(indicator: IndicatorConfig, flag: "paneAbovePrice" | "paneCollapsed", on: boolean) {
  if (on) indicator[flag] = true;
  else delete indicator[flag];
}

function withPane(
  indicator: IndicatorConfig,
  key: string,
  flags: { above: boolean; collapsed: boolean },
): IndicatorConfig {
  const above = key !== PRICE_PANE_ID && flags.above;
  const collapsed = key !== PRICE_PANE_ID && flags.collapsed;
  if (
    indicatorPaneKey(indicator) === key &&
    Boolean(indicator.paneAbovePrice) === above &&
    Boolean(indicator.paneCollapsed) === collapsed
  ) {
    return indicator;
  }
  const next = { ...indicator };
  if (key === (indicator.separatePane ? indicator.id : PRICE_PANE_ID)) delete next.pane;
  else next.pane = key;
  setFlag(next, "paneAbovePrice", above);
  setFlag(next, "paneCollapsed", collapsed);
  return next;
}

interface PaneLayoutEntry {
  key: string;
  members: readonly IndicatorConfig[];
  collapsed?: boolean;
}

/**
 * Write a pane layout back to the registry. `panes` lists the chart's pane
 * keys top to bottom with their indicators (PRICE_PANE_ID included). The
 * indicators of the indicator panes take the registry slots of the chart's
 * pane indicators in that order (every other preset keeps its slot) and get
 * their pane key and flags.
 */
function writeChartPanes(
  registry: readonly IndicatorConfig[],
  context: IndicatorChartContext,
  panes: readonly PaneLayoutEntry[],
): IndicatorConfig[] {
  const priceIndex = panes.findIndex((pane) => pane.key === PRICE_PANE_ID);
  const nextKey = new Map<string, string>();
  for (const pane of panes) for (const member of pane.members) nextKey.set(member.id, pane.key);
  // Slots: the chart's indicators that are, or will be, in an indicator pane,
  // and those moved into the price pane (listed there in the order they came
  // in, like TradingView: a moved-in indicator is last).
  const slots = registry.flatMap((indicator, index) =>
    indicatorBelongsToChart(indicator, context) &&
    (indicatorPaneKey(indicator) !== PRICE_PANE_ID ||
      indicator.pane === PRICE_PANE_ID ||
      (nextKey.get(indicator.id) ?? PRICE_PANE_ID) !== PRICE_PANE_ID)
      ? [index]
      : [],
  );
  const slotIds = new Set(slots.map((slot) => registry[slot].id));
  const placed: IndicatorConfig[] = [];
  const priceMembers: IndicatorConfig[] = [];
  panes.forEach((pane, position) => {
    const flags = {
      above: priceIndex >= 0 && position < priceIndex,
      collapsed: Boolean(pane.collapsed ?? pane.members[0]?.paneCollapsed),
    };
    for (const member of pane.members) {
      const next = withPane(member, pane.key, flags);
      if (pane.key === PRICE_PANE_ID) priceMembers.push(next);
      else placed.push(next);
    }
  });
  // An indicator that left the indicator panes keeps one of their slots.
  const fill = [...placed, ...priceMembers.filter((member) => slotIds.has(member.id))];
  const next = registry.slice();
  slots.forEach((slot, index) => {
    if (fill[index]) next[slot] = fill[index];
  });
  // Price-pane indicators outside those slots only take their new fields.
  const priceById = new Map(priceMembers.map((member) => [member.id, member]));
  return next.map((indicator) =>
    slotIds.has(indicator.id) ? indicator : priceById.get(indicator.id) ?? indicator,
  );
}

function chartIndicators(registry: readonly IndicatorConfig[], context: IndicatorChartContext) {
  return registry.filter((indicator) => indicatorBelongsToChart(indicator, context));
}

function chartPanes(
  registry: readonly IndicatorConfig[],
  context: IndicatorChartContext,
): PaneLayoutEntry[] {
  const own = chartIndicators(registry, context);
  const groups = chartPaneGroups(own);
  return chartPaneOrder(own).map((key) => ({ key, members: groups.get(key) ?? [] }));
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
  const panes = chartPanes(registry, context);
  const position = panes.findIndex((pane) => pane.key === paneId);
  const target = position + (direction === "up" ? -1 : 1);
  if (position < 0 || target < 0 || target >= panes.length) return registry;
  const next = panes.slice();
  [next[position], next[target]] = [next[target], next[position]];
  return writeChartPanes(registry, context, next);
}

/** Which "Move to" items TradingView offers for an indicator, in menu order. */
export function paneMoveTargets(
  chartIndicatorList: readonly IndicatorConfig[],
  indicatorId: string,
): PaneMoveTarget[] {
  return paneMoveTargetsForLayout(chartPaneGroups(chartIndicatorList), chartPaneOrder(chartIndicatorList))
    .get(indicatorId) ?? [];
}

/** All indicators sharing a pane have the same neighbouring panes and split options. */
export function paneMoveTargetsForLayout(
  groups: ReadonlyMap<string, readonly IndicatorConfig[]>,
  order: readonly string[],
): Map<string, PaneMoveTarget[]> {
  const byId = new Map<string, PaneMoveTarget[]>();
  order.forEach((key, position) => {
    const members = groups.get(key);
    if (!members?.length) return;
    const shared = key === PRICE_PANE_ID || members.length > 1;
    const targets: PaneMoveTarget[] = [];
    if (position > 0) targets.push("existing-above");
    if (shared) targets.push("new-above");
    if (position < order.length - 1) targets.push("existing-below");
    if (shared) targets.push("new-below");
    for (const { id } of members) byId.set(id, targets);
  });
  return byId;
}

function newPaneKey(indicator: IndicatorConfig, used: ReadonlySet<string>): string {
  if (!used.has(indicator.id)) return indicator.id;
  for (let index = 2; ; index += 1) {
    const key = `${indicator.id}#${index}`;
    if (!used.has(key)) return key;
  }
}

/**
 * TradingView "Move to": put an indicator into the pane above / below its
 * pane, or into a new pane above / below it. Returns the registry itself when
 * the target is not offered (`paneMoveTargets`).
 */
export function moveIndicatorToPane(
  registry: readonly IndicatorConfig[],
  context: IndicatorChartContext,
  indicatorId: string,
  target: PaneMoveTarget,
): readonly IndicatorConfig[] {
  const own = chartIndicators(registry, context);
  if (!paneMoveTargets(own, indicatorId).includes(target)) return registry;
  const indicator = own.find((item) => item.id === indicatorId)!;
  const position = chartPaneOrder(own).indexOf(indicatorPaneKey(indicator));
  const panes: PaneLayoutEntry[] = chartPanes(registry, context).map((pane) => ({
    ...pane,
    members: pane.members.filter((member) => member.id !== indicatorId),
  }));
  const above = target.endsWith("above");
  if (target.startsWith("existing")) {
    const destination = panes[position + (above ? -1 : 1)];
    destination.members = [...destination.members, indicator];
  } else {
    const used = new Set(panes.map((pane) => pane.key));
    panes.splice(above ? position : position + 1, 0, {
      key: newPaneKey(indicator, used),
      members: [indicator],
      collapsed: false,
    });
  }
  return writeChartPanes(
    registry,
    context,
    panes.filter((pane) => pane.key === PRICE_PANE_ID || pane.members.length > 0),
  );
}

/** Collapse / restore an indicator pane. Returns the registry itself when nothing changes. */
export function setChartPaneCollapsed(
  registry: readonly IndicatorConfig[],
  context: IndicatorChartContext,
  paneId: string,
  collapsed: boolean,
): readonly IndicatorConfig[] {
  if (paneId === PRICE_PANE_ID) return registry;
  let changed = false;
  const next = registry.map((indicator) => {
    if (
      !indicatorBelongsToChart(indicator, context) ||
      indicatorPaneKey(indicator) !== paneId ||
      Boolean(indicator.paneCollapsed) === collapsed
    ) {
      return indicator;
    }
    changed = true;
    const updated = { ...indicator };
    setFlag(updated, "paneCollapsed", collapsed);
    return updated;
  });
  return changed ? next : registry;
}

/**
 * Panes drawn as their legend row only (no series). A collapsed pane that is
 * maximized is drawn in full, like TradingView, and is collapsed again after
 * Restore (user report 2026-12-14: maximizing a collapsed Better RSI showed
 * an empty pane). Returns `collapsed` itself when nothing changes.
 */
export function drawnCollapsedPanes(
  collapsed: ReadonlySet<string>,
  maximizedPaneId: string | null,
): ReadonlySet<string> {
  if (maximizedPaneId == null || !collapsed.has(maximizedPaneId)) return collapsed;
  return new Set([...collapsed].filter((id) => id !== maximizedPaneId));
}

/** Which pane buttons TradingView shows for a pane. */
/** Same buttons shown: PriceChart builds a new state object on every render. */
export function samePaneButtonState(a: PaneButtonState, b: PaneButtonState): boolean {
  return (
    a.moveUp === b.moveUp &&
    a.moveDown === b.moveDown &&
    a.remove === b.remove &&
    a.collapse === b.collapse &&
    a.restoreCollapsed === b.restoreCollapsed &&
    a.maximize === b.maximize &&
    a.restoreMaximized === b.restoreMaximized
  );
}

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
 * `target` (order, `pane`, `paneAbovePrice`, `paneCollapsed`, deleted
 * indicators re-added) and delete the ones only `other` had (redo of a
 * delete). Indicators the user changed meanwhile keep their other settings.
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
    delete next.pane;
    delete next.paneAbovePrice;
    delete next.paneCollapsed;
    if (indicator.pane) next.pane = indicator.pane;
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

/**
 * Price scale of each indicator, like TradingView: on the price pane an
 * overlay shares the price scale (undefined) and the first moved-in pane
 * indicator gets the left axis; in an indicator pane the first indicator uses
 * the right axis and the second the left axis. Further ones get a scale
 * without axis (`indicator:<id>`; TradingView adds more axes, Lightweight
 * Charts has one per side).
 */
export function indicatorPriceScaleIds(
  chartIndicatorList: readonly IndicatorConfig[],
): Map<string, string | undefined> {
  const scales = new Map<string, string | undefined>();
  for (const [key, members] of chartPaneGroups(chartIndicatorList)) {
    if (key === PRICE_PANE_ID) {
      // Overlays share the price scale; the first pane indicator moved in
      // gets the left axis (TradingView L1R1), further ones a scale without axis.
      let leftTaken = false;
      for (const member of members) {
        if (!member.separatePane) scales.set(member.id, undefined);
        else if (!leftTaken) {
          leftTaken = true;
          scales.set(member.id, "left");
        } else scales.set(member.id, `indicator:${member.id}`);
      }
      continue;
    }
    // First indicator on the right axis, the second on the left axis
    // (TradingView L1R1), further ones on a scale without axis.
    members.forEach((member, index) => {
      scales.set(member.id, index === 0 ? "right" : index === 1 ? "left" : `indicator:${member.id}`);
    });
  }
  return scales;
}
