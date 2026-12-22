import {
  activeChartTaskPane,
  hasPersistedChartTasks,
  normalizeChartTaskTabsDocument,
} from "./chartTaskTabsStore";
import {
  normalizePersistedChartWorkspaceLayout,
  type ActiveChartSelection,
} from "./replayLayoutStore";

/**
 * The symbol and interval the workspace bootstrap is about to put on the
 * active chart, in the order it applies them: the active chart tab, else the
 * saved workspace layout, else the account's symbol on the current interval.
 * Only used to read that chart's history ahead; a wrong guess costs one read.
 */
export function accountChartSelection(
  chartSettings: unknown,
  current: ActiveChartSelection,
): ActiveChartSelection {
  const settings = (
    chartSettings && typeof chartSettings === "object" ? chartSettings : {}
  ) as { symbol?: unknown; taskTabs?: unknown; workspaceLayout?: unknown };
  const symbol = typeof settings.symbol === "string" ? settings.symbol.trim() : "";
  const fallback = { symbol: symbol || current.symbol, timeframe: current.timeframe };

  let pane: ActiveChartSelection | undefined;
  if (hasPersistedChartTasks(settings.taskTabs)) {
    const document = normalizeChartTaskTabsDocument(settings.taskTabs, fallback);
    const task = document.tasks.find((item) => item.id === document.activeTaskId);
    if (task) pane = activeChartTaskPane(task);
  } else {
    const layout = normalizePersistedChartWorkspaceLayout(settings.workspaceLayout, fallback);
    pane = layout?.chartPanes.find((item) => item.slot === layout.activeChartSlot);
  }
  return {
    symbol: pane?.symbol || fallback.symbol,
    timeframe: pane?.timeframe ?? fallback.timeframe,
  };
}
