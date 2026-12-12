import assert from "node:assert/strict";
import { test } from "node:test";
import type { IndicatorConfig } from "../../src/types";
import { bindIndicatorToChart } from "../../src/components/chart/indicators/indicatorChartScope";
import {
  PRICE_PANE_ID as P,
  chartPaneGroups,
  chartPaneOrder,
  indicatorPriceScaleIds,
  moveChartPane,
  moveIndicatorToPane,
  paneMoveTargets,
  paneMoveTargetsForLayout,
  paneButtonState,
  restoreChartPanes,
  setChartPaneCollapsed,
} from "../../src/components/chart/indicators/indicatorPaneLayout";

const main = { layoutId: "layout-a", chartId: "main" };
const secondary = { layoutId: "layout-a", chartId: "chart-2" };

function pane(id: string, context = main, extra: Partial<IndicatorConfig> = {}): IndicatorConfig {
  return bindIndicatorToChart({ id, type: id, visible: true, separatePane: true, ...extra }, context);
}
function overlay(id: string): IndicatorConfig {
  return bindIndicatorToChart({ id, type: id, visible: true }, main);
}
const ids = (items: readonly IndicatorConfig[]) => items.map((item) => item.id);
const order = (registry: readonly IndicatorConfig[]) =>
  chartPaneOrder(registry.filter((item) => item.chartScope?.chartId === "main"));

const registry = [
  pane("vsa"),
  overlay("ema"),
  pane("other-chart", secondary),
  pane("rsi"),
  pane("macd"),
];

test("pane order: panes flagged above the price pane, the price pane, the rest", () => {
  assert.deepEqual(order(registry), [P, "vsa", "rsi", "macd"]);
  assert.deepEqual(
    chartPaneOrder([pane("a"), pane("b", main, { paneAbovePrice: true }), overlay("ema")]),
    ["b", P, "a"],
  );
});

test("Move pane up / down swaps neighbouring panes of the chart, the price pane included", () => {
  // RSI moves above VSA; the overlay and the other chart's pane keep their slots.
  const rsiUp = moveChartPane(registry, main, "rsi", "up");
  assert.deepEqual(ids(rsiUp), ["rsi", "ema", "other-chart", "vsa", "macd"]);
  assert.deepEqual(order(rsiUp), [P, "rsi", "vsa", "macd"]);

  // TradingView: "Move pane up" on the first indicator pane puts it above the price pane.
  const vsaUp = moveChartPane(registry, main, "vsa", "up");
  assert.deepEqual(order(vsaUp), ["vsa", P, "rsi", "macd"]);
  assert.equal(vsaUp.find((item) => item.id === "vsa")?.paneAbovePrice, true);

  // The price pane moves down and back up again.
  const priceDown = moveChartPane(registry, main, P, "down");
  assert.deepEqual(order(priceDown), ["vsa", P, "rsi", "macd"]);
  const priceBack = moveChartPane(priceDown, main, P, "up");
  assert.deepEqual(order(priceBack), [P, "vsa", "rsi", "macd"]);
  assert.equal(priceBack.find((item) => item.id === "vsa")?.paneAbovePrice, undefined);

  // No neighbour, an overlay, an unknown id or another chart: the same registry.
  assert.equal(moveChartPane(registry, main, P, "up"), registry);
  assert.equal(moveChartPane(registry, main, "macd", "down"), registry);
  assert.equal(moveChartPane(registry, main, "ema", "up"), registry);
  assert.equal(moveChartPane(registry, main, "missing", "down"), registry);
  assert.equal(moveChartPane(registry, main, "other-chart", "up"), registry);
  // Every chart has its own price pane: the other chart's only pane goes above it.
  const otherUp = moveChartPane(registry, secondary, "other-chart", "up");
  assert.equal(otherUp.find((item) => item.id === "other-chart")?.paneAbovePrice, true);
  assert.deepEqual(order(otherUp), [P, "vsa", "rsi", "macd"]);
});

test("collapse and restore an indicator pane", () => {
  const collapsed = setChartPaneCollapsed(registry, main, "rsi", true);
  assert.equal(collapsed.find((item) => item.id === "rsi")?.paneCollapsed, true);
  assert.equal(setChartPaneCollapsed(collapsed, main, "rsi", true), collapsed);
  const restored = setChartPaneCollapsed(collapsed, main, "rsi", false);
  assert.equal("paneCollapsed" in restored.find((item) => item.id === "rsi")!, false);
  // Overlays and other charts' panes are not panes of this chart.
  assert.equal(setChartPaneCollapsed(registry, main, "ema", true), registry);
  assert.equal(setChartPaneCollapsed(registry, main, "other-chart", true), registry);
});

test("pane buttons match the ones TradingView shows", () => {
  const panes = [P, "rsi", "macd"];
  const shown = (id: string, options = {}) =>
    Object.entries(paneButtonState(panes, id, options))
      .filter(([, on]) => on)
      .map(([name]) => name);
  // Measured 2026-12-10, anonymous XAUUSD 4h with RSI + MACD.
  assert.deepEqual(shown(P), ["moveDown", "maximize"]);
  assert.deepEqual(shown("rsi"), ["moveUp", "moveDown", "remove", "collapse", "maximize"]);
  assert.deepEqual(shown("macd"), ["moveUp", "remove", "collapse", "maximize"]);
  assert.deepEqual(shown("macd", { collapsed: true }), ["moveUp", "remove", "restoreCollapsed", "maximize"]);
  assert.deepEqual(shown("rsi", { maximizedPaneId: "rsi" }), ["moveUp", "moveDown", "restoreMaximized"]);
  assert.deepEqual(shown(P, { maximizedPaneId: P }), ["moveDown", "restoreMaximized"]);
  // Price pane in the middle (moved down below a collapsed RSI).
  assert.deepEqual(shown(P, {}), ["moveDown", "maximize"]);
  assert.deepEqual(
    Object.entries(paneButtonState(["rsi", P, "macd"], P)).filter(([, on]) => on).map(([n]) => n),
    ["moveUp", "moveDown", "maximize"],
  );
});

test("undo / redo restores order, flags and deleted panes without losing other edits", () => {
  const before = registry.filter((item) => item.chartScope?.chartId === "main");
  // Delete RSI, then edit MACD's settings meanwhile.
  const afterDelete = registry.filter((item) => item.id !== "rsi");
  const after = afterDelete.filter((item) => item.chartScope?.chartId === "main");
  const edited = afterDelete.map((item) =>
    item.id === "macd" ? { ...item, inputValues: { fast: 8 } } : item,
  );

  const undo = restoreChartPanes(edited, main, before, after);
  assert.deepEqual(undo.deletedIds, []);
  assert.deepEqual(order(undo.registry), [P, "vsa", "rsi", "macd"]);
  assert.deepEqual(undo.registry.find((item) => item.id === "macd")?.inputValues, { fast: 8 });
  assert.ok(undo.registry.some((item) => item.id === "other-chart"));

  const redo = restoreChartPanes(undo.registry, main, after, before);
  assert.deepEqual(redo.deletedIds, ["rsi"]);
  assert.deepEqual(order(redo.registry), [P, "vsa", "macd"]);

  // Undo of a price-pane move and of a collapse.
  const moved = setChartPaneCollapsed(moveChartPane(registry, main, P, "down"), main, "rsi", true);
  const back = restoreChartPanes(moved, main, before, moved.filter((item) => item.chartScope?.chartId === "main"));
  assert.deepEqual(order(back.registry), [P, "vsa", "rsi", "macd"]);
  assert.ok(back.registry.every((item) => !item.paneCollapsed && !item.paneAbovePrice));
});

const mainOnly = (items: readonly IndicatorConfig[]) =>
  items.filter((item) => item.chartScope?.chartId === "main");
const groups = (items: readonly IndicatorConfig[]) =>
  Object.fromEntries([...chartPaneGroups(mainOnly(items))].map(([key, members]) => [key, ids(members)]));

test("Move to offers the items TradingView shows", () => {
  // Measured 2026-12-10 with RSI + MACD: RSI (middle pane) above / below,
  // MACD (last) above only, an overlay on the price pane new above, existing
  // below, new below.
  const two = [overlay("vol"), pane("rsi"), pane("macd")];
  assert.deepEqual(paneMoveTargets(two, "rsi"), ["existing-above", "existing-below"]);
  assert.deepEqual(paneMoveTargets(two, "macd"), ["existing-above"]);
  assert.deepEqual(paneMoveTargets(two, "vol"), ["new-above", "existing-below", "new-below"]);
  assert.deepEqual(paneMoveTargets(two, "missing"), []);
  // MACD merged into the RSI pane (last pane, two sources).
  const merged = moveIndicatorToPane(two, main, "macd", "existing-above");
  const items = mainOnly(merged);
  const targets = paneMoveTargetsForLayout(chartPaneGroups(items), chartPaneOrder(items));
  assert.equal(targets.size, 3);
  assert.equal(targets.get("rsi"), targets.get("macd"));
  assert.deepEqual(targets.get("vol"), ["new-above", "existing-below", "new-below"]);
  assert.deepEqual(paneMoveTargets(mainOnly(merged), "rsi"), ["existing-above", "new-above", "new-below"]);
  assert.deepEqual(paneMoveTargets(mainOnly(merged), "macd"), ["existing-above", "new-above", "new-below"]);
});

test("Move to merges panes, moves into the price pane and splits into new panes", () => {
  const start = [overlay("vol"), pane("rsi"), pane("macd")];
  // MACD -> existing pane above: one pane with RSI then MACD.
  const merged = moveIndicatorToPane(start, main, "macd", "existing-above");
  assert.deepEqual(chartPaneOrder(mainOnly(merged)), [P, "rsi"]);
  assert.deepEqual(groups(merged), { [P]: ["vol"], rsi: ["rsi", "macd"] });
  assert.equal(merged.find((item) => item.id === "macd")?.pane, "rsi");
  // Their scales: RSI on the right axis, MACD on the left axis (TradingView L1R1).
  const scales = indicatorPriceScaleIds(mainOnly(merged));
  assert.equal(scales.get("vol"), undefined);
  assert.equal(scales.get("rsi"), "right");
  assert.equal(scales.get("macd"), "left");

  // RSI -> existing pane above = the price pane; MACD keeps its pane.
  const inPrice = moveIndicatorToPane(merged, main, "rsi", "existing-above");
  assert.deepEqual(groups(inPrice), { [P]: ["vol", "rsi"], rsi: ["macd"] });
  assert.equal(indicatorPriceScaleIds(mainOnly(inPrice)).get("rsi"), "left");
  assert.equal(indicatorPriceScaleIds(mainOnly(inPrice)).get("macd"), "right");

  // RSI -> new pane above the price pane gets a fresh pane key.
  const above = moveIndicatorToPane(inPrice, main, "rsi", "new-above");
  assert.deepEqual(chartPaneOrder(mainOnly(above)), ["rsi#2", P, "rsi"]);
  assert.equal(above.find((item) => item.id === "rsi")?.paneAbovePrice, true);

  // MACD -> new pane below from the merged pane: back to RSI, MACD.
  const split = moveIndicatorToPane(merged, main, "macd", "new-below");
  assert.deepEqual(chartPaneOrder(mainOnly(split)), [P, "rsi", "macd"]);
  assert.equal("pane" in split.find((item) => item.id === "macd")!, false);

  // An overlay can get its own pane (TradingView "New pane below").
  const volPane = moveIndicatorToPane(start, main, "vol", "new-below");
  assert.deepEqual(chartPaneOrder(mainOnly(volPane)), [P, "vol", "rsi", "macd"]);
  assert.equal(volPane.find((item) => item.id === "vol")?.pane, "vol");
  assert.equal(indicatorPriceScaleIds(mainOnly(volPane)).get("vol"), "right");
  // MACD next to RSI in the price pane: the left axis is taken, own scale.
  const both = moveIndicatorToPane(inPrice, main, "macd", "existing-above");
  assert.equal(indicatorPriceScaleIds(mainOnly(both)).get("rsi"), "left");
  assert.equal(indicatorPriceScaleIds(mainOnly(both)).get("macd"), "indicator:macd");

  // Not offered: same registry.
  assert.equal(moveIndicatorToPane(start, main, "macd", "existing-below"), start);
  assert.equal(moveIndicatorToPane(start, main, "rsi", "new-below"), start);
});

test("a merged pane moves, collapses and is restored as one pane", () => {
  const separate = [pane("vsa"), pane("rsi"), pane("macd")];
  const merged = moveIndicatorToPane(separate, main, "macd", "existing-above");
  assert.deepEqual(chartPaneOrder(mainOnly(merged)), [P, "vsa", "rsi"]);
  const up = moveChartPane(merged, main, "rsi", "up");
  assert.deepEqual(chartPaneOrder(mainOnly(up)), [P, "rsi", "vsa"]);
  assert.deepEqual(groups(up), { [P]: [], rsi: ["rsi", "macd"], vsa: ["vsa"] });
  const collapsed = setChartPaneCollapsed(up, main, "rsi", true);
  assert.deepEqual(
    collapsed.filter((item) => item.paneCollapsed).map((item) => item.id),
    ["rsi", "macd"],
  );
  // A pane collapsed before the merge passes its state to the newcomer.
  const intoCollapsed = moveIndicatorToPane(
    setChartPaneCollapsed([pane("rsi"), pane("macd")], main, "rsi", true),
    main,
    "macd",
    "existing-above",
  );
  assert.equal(intoCollapsed.find((item) => item.id === "macd")?.paneCollapsed, true);
  // Undo of the merge gives MACD its own pane again.
  const back = restoreChartPanes(merged, main, separate, mainOnly(merged));
  assert.deepEqual(chartPaneOrder(mainOnly(back.registry)), [P, "vsa", "rsi", "macd"]);
});
