import assert from "node:assert/strict";
import { test } from "node:test";
import type { IndicatorConfig } from "../../src/types";
import {
  bindIndicatorToChart,
  mergeIndicatorLayoutRegistry,
  moveIndicatorPane,
  rebindIndicatorsToLayout,
  scopeLegacyIndicatorsToChart,
  selectIndicatorsForChart,
  selectIndicatorsForLayout,
} from "../../src/components/chart/indicators/indicatorChartScope";

const main = { layoutId: "layout-a", chartId: "main" };
const secondary = { layoutId: "layout-a", chartId: "chart-2" };

function indicator(id: string): IndicatorConfig {
  return { id, type: "EMA", visible: true };
}

test("indicator chart scopes isolate panes in the same layout", () => {
  const registry = [
    bindIndicatorToChart(indicator("main"), main),
    bindIndicatorToChart(indicator("secondary"), secondary),
  ];

  assert.deepEqual(
    selectIndicatorsForChart(registry, main).map((item) => item.id),
    ["main"],
  );
  assert.deepEqual(
    selectIndicatorsForChart(registry, secondary).map((item) => item.id),
    ["secondary"],
  );
});

test("legacy indicators bind to the chart that loads them", () => {
  const scoped = scopeLegacyIndicatorsToChart([indicator("legacy")], secondary);
  assert.deepEqual(scoped[0].chartScope, secondary);
});

test("layout replacement preserves indicators owned by other layouts", () => {
  const other = bindIndicatorToChart(indicator("other"), {
    layoutId: "layout-b",
    chartId: "main",
  });
  const next = mergeIndicatorLayoutRegistry(
    [bindIndicatorToChart(indicator("old"), main), other],
    [bindIndicatorToChart(indicator("new"), secondary)],
    "layout-a",
  );

  assert.deepEqual(new Set(next.map((item) => item.id)), new Set(["other", "new"]));
  assert.deepEqual(
    selectIndicatorsForLayout(next, "layout-a").map((item) => item.id),
    ["new"],
  );
});

test("save-as rebinds every pane indicator to the new layout identity", () => {
  const rebound = rebindIndicatorsToLayout(
    [
      bindIndicatorToChart(indicator("main"), main),
      bindIndicatorToChart(indicator("secondary"), secondary),
    ],
    { layoutId: "layout-copy", chartId: "main" },
  );
  assert.deepEqual(
    rebound.map((item) => item.chartScope),
    [
      { layoutId: "layout-copy", chartId: "main" },
      { layoutId: "layout-copy", chartId: "chart-2" },
    ],
  );
});

test("Move pane up / down swaps neighbouring indicator panes of the chart only", () => {
  const pane = (id: string, context = main): IndicatorConfig =>
    bindIndicatorToChart({ ...indicator(id), separatePane: true }, context);
  const registry = [
    pane("vsa"),
    bindIndicatorToChart(indicator("ema"), main), // overlay: no pane
    pane("other-chart", secondary),
    pane("rsi"),
    pane("macd"),
  ];
  const ids = (items: readonly IndicatorConfig[]) => items.map((item) => item.id);

  // RSI moves above VSA; the overlay and the other chart's pane keep their slots.
  assert.deepEqual(
    ids(moveIndicatorPane(registry, main, "rsi", "up")),
    ["rsi", "ema", "other-chart", "vsa", "macd"],
  );
  assert.deepEqual(
    ids(moveIndicatorPane(registry, main, "vsa", "down")),
    ["rsi", "ema", "other-chart", "vsa", "macd"],
  );
  assert.deepEqual(
    ids(moveIndicatorPane(registry, main, "rsi", "down")),
    ["vsa", "ema", "other-chart", "macd", "rsi"],
  );
  // No neighbour, overlay or unknown id: the same registry comes back.
  assert.equal(moveIndicatorPane(registry, main, "vsa", "up"), registry);
  assert.equal(moveIndicatorPane(registry, main, "macd", "down"), registry);
  assert.equal(moveIndicatorPane(registry, main, "ema", "up"), registry);
  assert.equal(moveIndicatorPane(registry, main, "missing", "down"), registry);
  assert.equal(moveIndicatorPane(registry, secondary, "other-chart", "up"), registry);
});
