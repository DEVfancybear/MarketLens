import assert from "node:assert/strict";
import { test } from "node:test";
import type { IndicatorConfig } from "../../src/types";
import { bindIndicatorToChart } from "../../src/components/chart/indicators/indicatorChartScope";
import {
  PRICE_PANE_ID as P,
  chartPaneOrder,
  moveChartPane,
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
