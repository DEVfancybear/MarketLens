export const DEFAULT_PANELS = { right: 302, bottom: 240, left: 52 } as const;

export const DEFAULT_UI_SETTINGS = {
  theme: "dark",
  panels: DEFAULT_PANELS,
  bottomTab: "replay",
  rightOpen: true,
  rightPanelTab: "watchlist",
  bottomOpen: false,
  fullscreen: false,
  alertCenterOpen: false,
  gridVisible: true,
  sessionBreaksVisible: false,
} as const;
