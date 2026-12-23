/** Header (38) and gutter (4) above the chart (TerminalLayout). */
const CHART_TOP = 42;
const GUTTER = 4;
/**
 * What the bottom panel leaves to the chart with its tabs and time toolbar. With one
 * indicator pane that is 90 px for the pane: three price labels fit under its middle.
 */
const MIN_CHART_HEIGHT = 380;

export const MIN_BOTTOM_PANEL_HEIGHT = 140;
const MAX_BOTTOM_PANEL_HEIGHT = 560;

/** The tallest bottom panel a window has room for. */
export function maxBottomPanelHeight(windowHeight: number): number {
  const room = windowHeight - CHART_TOP - GUTTER - MIN_CHART_HEIGHT;
  return Math.min(MAX_BOTTOM_PANEL_HEIGHT, Math.max(MIN_BOTTOM_PANEL_HEIGHT, room));
}

/** The height shown. The chosen one is kept, so a taller window gives it back. */
export function shownBottomPanelHeight(chosen: number, windowHeight: number): number {
  return Math.min(maxBottomPanelHeight(windowHeight), Math.max(MIN_BOTTOM_PANEL_HEIGHT, chosen));
}

/** Lowest top edge at which a floating toolbar still stands above the bottom panel. */
export function lowestToolbarTop(panelHeight: number, windowHeight: number, toolbarHeight: number, margin: number): number {
  return windowHeight - panelHeight - GUTTER - toolbarHeight - margin;
}
