import assert from "node:assert/strict";
import test from "node:test";
import { accountChartSelection } from "../../src/store/accountChartSelection";
import { createInitialChartTaskTabs } from "../../src/store/chartTaskTabsStore";

const current = { symbol: "AUDJPYm", timeframe: "15m" as const };
const tabs = (symbol: string, timeframe: "1H" | "4H") =>
  createInitialChartTaskTabs({ symbol, timeframe }, { taskId: "t", drawingContextId: "d" });

test("the active chart tab wins over the saved layout and symbol", () => {
  const taskTabs = tabs("XAUUSDm", "1H");
  const workspaceLayout = tabs("EURUSDm", "4H").tasks[0]!.workspace;
  assert.deepEqual(
    accountChartSelection({ symbol: "USDJPYm", taskTabs, workspaceLayout }, current),
    { symbol: "XAUUSDm", timeframe: "1H" },
  );
  assert.deepEqual(
    accountChartSelection({ symbol: "USDJPYm", workspaceLayout }, current),
    { symbol: "EURUSDm", timeframe: "4H" },
  );
});

test("falls back to the account symbol, then to the chart on screen", () => {
  assert.deepEqual(accountChartSelection({ symbol: "USDJPYm" }, current),
    { symbol: "USDJPYm", timeframe: "15m" });
  for (const empty of [null, undefined, {}, { taskTabs: { version: 1, tasks: [] } }]) {
    assert.deepEqual(accountChartSelection(empty, current), current);
  }
});
