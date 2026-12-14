import assert from "node:assert/strict";
import test from "node:test";
import type { IChartApi } from "lightweight-charts";
import {
  maximizedPaneExtraHeight,
  showMaximizedPaneRows,
} from "../../src/components/chart/chartMaximizedPane";
import { drawnCollapsedPanes } from "../../src/components/chart/indicators/indicatorPaneLayout";

test("a maximized pane gets back the height of the hidden panes and separators", () => {
  assert.equal(maximizedPaneExtraHeight(2, null), 0);
  assert.equal(maximizedPaneExtraHeight(1, 0), 0);
  assert.equal(maximizedPaneExtraHeight(2, 5), 0);
  // Not the last pane: it already has all the pane height, the others' 2 px
  // overflow below and only the separators are taken from it.
  assert.equal(maximizedPaneExtraHeight(2, 0), 1);
  assert.equal(maximizedPaneExtraHeight(3, 1), 2);
  // Last pane: the others take their 2 px and a separator each out of it.
  assert.equal(maximizedPaneExtraHeight(2, 1), 3);
  assert.equal(maximizedPaneExtraHeight(3, 2), 6);
});

type FakeRow = { style: { display: string }; parentElement: FakeTable | null };
type FakeTable = { children: FakeRow[]; style: { height: string } };

function fakeChart(paneCount: number) {
  const table: FakeTable = { children: [], style: { height: "782px" } };
  const row = (): FakeRow => ({ style: { display: "" }, parentElement: table });
  const paneRows: FakeRow[] = [];
  for (let index = 0; index < paneCount; index += 1) {
    if (index > 0) table.children.push(row());
    const paneRow = row();
    paneRows.push(paneRow);
    table.children.push(paneRow);
  }
  const timeAxis = row();
  table.children.push(timeAxis);
  const chart = {
    panes: () => paneRows.map((paneRow) => ({ getHTMLElement: () => paneRow })),
    chartElement: () => ({ style: { height: "782px" } }),
  } as unknown as IChartApi;
  return { chart, table, paneRows, timeAxis };
}

test("only the maximized pane row and the time axis stay shown", () => {
  const { chart, table, paneRows, timeAxis } = fakeChart(3);
  showMaximizedPaneRows(chart, 1);
  const shown = table.children.filter((row) => row.style.display !== "none");
  assert.deepEqual(shown, [paneRows[1], timeAxis]);
  // Sized by its rows, or the hidden rows' height spreads over the shown ones.
  assert.equal(table.style.height, "auto");

  showMaximizedPaneRows(chart, null);
  assert.ok(table.children.every((row) => row.style.display === ""));
  assert.equal(table.style.height, "782px");
});

test("a collapsed pane is drawn while it is maximized", () => {
  const collapsed = new Set(["rsi", "macd"]);
  assert.equal(drawnCollapsedPanes(collapsed, null), collapsed);
  assert.equal(drawnCollapsedPanes(collapsed, "price"), collapsed);
  assert.deepEqual([...drawnCollapsedPanes(collapsed, "rsi")], ["macd"]);
  // Restore: the pane is collapsed again (the saved flag never changed).
  assert.ok(drawnCollapsedPanes(collapsed, null).has("rsi"));
});
