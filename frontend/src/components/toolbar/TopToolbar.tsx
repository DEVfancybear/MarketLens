"use client";
import { useCallback, useEffect } from "react";
import {
  AlarmClockPlus,
  Camera,
  ChevronDown,
  Copy,
  Download,
  Maximize,
  Minimize,
  Moon,
  Sun,
  Rewind,
  LayoutGrid as LayoutIcon,
  Star,
  ChartCandlestick,
} from "lucide-react";
import { SymbolSearch } from "./SymbolSearch";
import { useAlertStore } from "@/store/alertStore";
import { IndicatorMenu } from "./IndicatorMenu";
import { ChartSettingsMenu } from "./ChartSettingsMenu";
import { ConnectionBadge } from "./ConnectionBadge";
import { TimeframeSelector } from "./TimeframeSelector";
import { AuthControl } from "@/components/auth/AuthControl";
import { IconButton } from "@/components/ui/IconButton";
import { Dropdown, MenuItem } from "@/components/ui/Dropdown";
import { useAtomValue, useSetAtom, getDefaultStore } from "jotai";
import {
  timeframeAtom,
  setTimeframeAtom,
  candlesAtom,
} from "@/store/chartStore";
import { useReplayClientProjection } from "@/store/replayClientStore";
import { backendSessionAtom } from "@/store/authStore";
import { exitReplaySession } from "@/services/replay/replaySocket";
import {
  beginReplaySelectionAtom,
  cancelReplaySelectionAtom,
  replaySelectionModeAtom,
} from "@/store/replayUiState";
import {
  themeAtom,
  fullscreenAtom,
  toggleThemeAtom,
  setFullscreenAtom,
  setBottomTabAtom,
  logAtom,
  toggleAlertCenterAtom,
  desktopWorkspaceAtom,
  setDesktopWorkspaceAtom,
} from "@/store/uiStore";
import { cn } from "@/utils/cn";
import { useChartSnapshotActions } from "@/hooks/useChartSnapshotActions";
import {
  chartLayoutPresetAtom,
  replayLayoutModeAtom,
  setChartLayoutPresetAtom,
  setReplayLayoutModeAtom,
  type ChartLayoutPreset,
} from "@/store/replayLayoutStore";
import {
  activeLayoutIdAtom,
  createCurrentLayoutAtom,
  deleteActiveLayoutAtom,
  layoutsAtom,
  loadLayoutAtom,
  makeActiveLayoutDefaultAtom,
  overwriteActiveLayoutAtom,
} from "@/store/layoutStore";
import { addNewChartTaskAtom, chartTaskTabsAtom } from "@/store/chartTaskTabsRuntimeStore";
import { MAX_CHART_TASKS } from "@/store/chartTaskTabsStore";
import { userFacingErrorMessage } from "@/services/feedback/errorReporter";
import { usePlatformDialog } from "@/components/ui/PlatformDialog";
import { LanguageMenu } from "@/components/settings/LanguageMenu";
import { useI18n } from "@/hooks/useI18n";

/** TradingView header metrics: 34px hover box inside the 38px bar. */
const TOOLBAR_TEXT_BUTTON =
  "flex h-[34px] shrink-0 items-center gap-1.5 rounded-[4px] px-2 text-[14px] text-ink transition-colors hover:bg-terminal-hover focus-ring";
const TOOLBAR_ICON_BUTTON = "h-[34px] w-[34px] text-ink";

/** 1×22px divider centred in a 9px slot, as in TradingView's header. */
function ToolbarSeparator() {
  return (
    <div className="flex h-full w-[9px] shrink-0 items-center justify-center" aria-hidden="true">
      <div className="h-[22px] w-px bg-terminal-border" />
    </div>
  );
}

export function TopToolbar() {
  const { t } = useI18n();
  // Atomic selectors: `candles` is intentionally NOT subscribed here — it mutates
  // on every realtime tick and would re-render the whole toolbar. Its length is
  // read lazily in `toggleReplay` via getState(). `timeframe`/`setTimeframe` only
  // change on user action. Backend Replay updates arrive as server events.
  const timeframe = useAtomValue(timeframeAtom);
  const setTimeframe = useSetAtom(setTimeframeAtom);
  const replay = useReplayClientProjection();
  const backendSession = useAtomValue(backendSessionAtom);
  const replaySelection = useAtomValue(replaySelectionModeAtom);
  const beginReplaySelection = useSetAtom(beginReplaySelectionAtom);
  const cancelReplaySelection = useSetAtom(cancelReplaySelectionAtom);
  const theme = useAtomValue(themeAtom);
  const desktopWorkspace = useAtomValue(desktopWorkspaceAtom);
  const fullscreen = useAtomValue(fullscreenAtom);
  const toggleTheme = useSetAtom(toggleThemeAtom);
  const setDesktopWorkspace = useSetAtom(setDesktopWorkspaceAtom);
  const setFullscreen = useSetAtom(setFullscreenAtom);
  const setBottomTab = useSetAtom(setBottomTabAtom);
  const doLog = useSetAtom(logAtom);
  const toggleAlertCenter = useSetAtom(toggleAlertCenterAtom);
  const alertCount = useAlertStore((s) => s.alerts.length);
  const chartLayoutPreset = useAtomValue(chartLayoutPresetAtom);
  const replayLayoutMode = useAtomValue(replayLayoutModeAtom);
  const setChartLayoutPreset = useSetAtom(setChartLayoutPresetAtom);
  const setReplayLayoutMode = useSetAtom(setReplayLayoutModeAtom);
  const layouts = useAtomValue(layoutsAtom);
  const activeLayoutId = useAtomValue(activeLayoutIdAtom);
  const loadLayout = useSetAtom(loadLayoutAtom);
  const createCurrentLayout = useSetAtom(createCurrentLayoutAtom);
  const overwriteActiveLayout = useSetAtom(overwriteActiveLayoutAtom);
  const makeActiveLayoutDefault = useSetAtom(makeActiveLayoutDefaultAtom);
  const deleteActiveLayout = useSetAtom(deleteActiveLayoutAtom);
  const activeLayout = layouts.find((layout) => layout.id === activeLayoutId);
  const hasDefaultLayout = layouts.some((layout) => layout.isDefault);
  const snapshot = useChartSnapshotActions();
  const chartTaskCount = useAtomValue(chartTaskTabsAtom).tasks.length;
  const addChartTask = useSetAtom(addNewChartTaskAtom);
  const { requestPrompt, requestConfirm, dialog } = usePlatformDialog();

  const runLayoutAction = useCallback(
    async (action: () => Promise<unknown>, success: string) => {
      try {
        await action();
        doLog("info", success);
      } catch (error) {
        doLog("error", `Layout action failed: ${userFacingErrorMessage(error, "request failed")}`);
      }
    },
    [doLog],
  );

  const saveCurrentLayout = useCallback(() => {
    if (!backendSession) {
      doLog("warn", "Sign in to save layouts");
      return;
    }
    void requestPrompt({
      title: "Save layout",
      label: "Layout name",
      defaultValue: activeLayout?.name ?? "My layout",
    }).then((value) => {
      const name = value?.trim();
      if (!name) return;
      void runLayoutAction(
        () => createCurrentLayout({
          name,
          isDefault: !hasDefaultLayout,
        }),
        `Layout saved: ${name}`,
      );
    });
  }, [
    activeLayout?.name,
    backendSession,
    createCurrentLayout,
    doLog,
    hasDefaultLayout,
    requestPrompt,
    runLayoutAction,
  ]);

  const toggleReplay = () => {
    if (replaySelection !== "idle") {
      cancelReplaySelection();
    } else if (replay.snapshot) {
      void exitReplaySession();
    } else {
      if (!backendSession) {
        setBottomTab("replay");
        return;
      }
      if (getDefaultStore().get(candlesAtom).length < 50) return;
      beginReplaySelection();
      setBottomTab("replay");
    }
  };

  const downloadSnapshot = snapshot.download;
  const copySnapshot = snapshot.copy;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "s" || !event.ctrlKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable='true']")) return;
      if (event.altKey && !event.shiftKey) {
        event.preventDefault();
        void downloadSnapshot();
      } else if (event.shiftKey && !event.altKey) {
        event.preventDefault();
        void copySnapshot();
      } else if (!event.altKey && !event.shiftKey && activeLayout) {
        event.preventDefault();
        void runLayoutAction(
          overwriteActiveLayout,
          `Layout updated: ${activeLayout.name}`,
        );
      } else if (!event.altKey && !event.shiftKey) {
        event.preventDefault();
        saveCurrentLayout();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeLayout,
    copySnapshot,
    downloadSnapshot,
    overwriteActiveLayout,
    runLayoutAction,
    saveCurrentLayout,
  ]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.();
      setFullscreen(true);
    } else {
      document.exitFullscreen?.();
      setFullscreen(false);
    }
  };

  return (
    <div
      data-top-toolbar
      className="flex h-full min-w-0 items-center overflow-x-clip whitespace-nowrap pr-1"
    >
      {/* 52px corner slot above the drawing toolbar (TradingView menu slot). */}
      <div className="flex h-full w-[52px] shrink-0 items-center justify-center">
        <span
          className="flex h-[34px] w-[34px] items-center justify-center rounded-[4px] text-ink"
          title="MarketLens"
          aria-label="MarketLens"
        >
          <ChartCandlestick size={24} />
        </span>
      </div>

      {desktopWorkspace === "chart" ? (
        <>
          <div className="flex h-full shrink-0 items-center px-1">
            <SymbolSearch />
          </div>
          <ToolbarSeparator />
          <TimeframeSelector timeframe={timeframe} onChange={setTimeframe} />
          <ToolbarSeparator />
          <IndicatorMenu />
          <ToolbarSeparator />
          <button
            type="button"
            onClick={toggleAlertCenter}
            title={t("toolbar.alerts")}
            aria-label={t("toolbar.alerts")}
            className={cn(TOOLBAR_TEXT_BUTTON, "relative")}
          >
            <AlarmClockPlus size={20} />
            <span className="hidden lg:inline">{t("toolbar.alerts")}</span>
            {alertCount > 0 && (
              <span className="absolute right-0.5 top-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-brand px-0.5 text-[9px] font-semibold leading-none text-(--accent-contrast)">
                {alertCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={toggleReplay}
            aria-label={replaySelection !== "idle" ? t("toolbar.cancelSelect") : t("toolbar.replay")}
            className={cn(
              TOOLBAR_TEXT_BUTTON,
              (replay.snapshot || replaySelection !== "idle") && "text-brand",
            )}
          >
            <Rewind size={20} />
            <span className="hidden lg:inline">
              {replaySelection !== "idle" ? t("toolbar.cancelSelect") : t("toolbar.replay")}
            </span>
          </button>
        </>
      ) : (
        <div className="hidden min-w-0 items-center gap-2 pl-2 text-[13px] text-ink-faint lg:flex">
          <span className="h-1.5 w-1.5 rounded-full bg-bull" aria-hidden="true" />
          Common execution workspace · MT5 EA and native venue adapters
        </div>
      )}

      <div className="ml-auto flex h-full shrink-0 items-center">
        {desktopWorkspace === "chart" && (
          <>
            {/* Saved layouts + chart arrangement (TradingView "Save" / layout menu). */}
            <Dropdown
              align="right"
              width={230}
              trigger={(open) => (
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={open}
                  aria-label={activeLayout?.name ? `${t("toolbar.layout")}: ${activeLayout.name}` : t("toolbar.layout")}
                  className={cn(TOOLBAR_TEXT_BUTTON, open && "bg-terminal-hover")}
                >
                  <LayoutIcon size={20} />
                  <span className="hidden max-w-28 truncate lg:inline">
                    {activeLayout?.name ?? t("toolbar.layout")}
                  </span>
                  <ChevronDown size={14} className="text-ink-muted" />
                </button>
              )}
            >
              {(close) => (
                <div role="menu" aria-label="Layout">
                  {backendSession && (
                    <>
                      <div className="px-3 py-1 text-[11px] uppercase text-ink-faint">
                        Saved layouts
                      </div>
                      {layouts.length === 0 && (
                        <div className="px-3 py-1.5 text-[13px] text-ink-faint">No saved layouts</div>
                      )}
                      {layouts.map((layout) => (
                        <MenuItem
                          key={layout.id}
                          active={layout.id === activeLayoutId}
                          onClick={() => {
                            try {
                              loadLayout(layout);
                              doLog("info", `Layout loaded: ${layout.name}`);
                              close();
                            } catch (error) {
                              doLog("error", `Layout load failed: ${userFacingErrorMessage(error, "invalid snapshot")}`);
                            }
                          }}
                        >
                          <span className="min-w-0 flex-1 truncate">{layout.name}</span>
                          {layout.isDefault && <Star size={11} className="fill-current" />}
                        </MenuItem>
                      ))}
                      <div className="my-1 border-t border-terminal-border" />
                      <MenuItem
                        onClick={() => {
                          close();
                          saveCurrentLayout();
                        }}
                      >
                        Save current as…
                      </MenuItem>
                      <MenuItem
                        disabled={!activeLayout}
                        onClick={activeLayout ? () => {
                          void runLayoutAction(overwriteActiveLayout, `Layout updated: ${activeLayout.name}`);
                          close();
                        } : undefined}
                      >
                        Update selected
                      </MenuItem>
                      <MenuItem
                        disabled={!activeLayout || activeLayout.isDefault}
                        onClick={activeLayout && !activeLayout.isDefault ? () => {
                          void runLayoutAction(makeActiveLayoutDefault, `Default layout: ${activeLayout.name}`);
                          close();
                        } : undefined}
                      >
                        Make selected default
                      </MenuItem>
                      <MenuItem
                        disabled={!activeLayout}
                        className="text-bear"
                        onClick={activeLayout ? () => {
                          const name = activeLayout.name;
                          close();
                          void requestConfirm({
                            title: `Delete layout “${name}”?`,
                            description: "This saved layout will be removed from your workspace.",
                            confirmLabel: "Delete layout",
                            tone: "danger",
                          }).then((accepted) => {
                            if (accepted) void runLayoutAction(deleteActiveLayout, `Layout deleted: ${name}`);
                          });
                        } : undefined}
                      >
                        Delete selected
                      </MenuItem>
                      <div className="my-1 border-t border-terminal-border" />
                    </>
                  )}
                  {!backendSession && (
                    <div className="px-3 py-1.5 text-[13px] text-ink-faint">
                      Sign in to save layouts
                    </div>
                  )}
                  <MenuItem
                    disabled={chartTaskCount >= MAX_CHART_TASKS}
                    onClick={chartTaskCount >= MAX_CHART_TASKS ? undefined : () => {
                      addChartTask();
                      close();
                    }}
                  >
                    {t("chartTasks.newTab")}
                  </MenuItem>
                  <div className="my-1 border-t border-terminal-border" />
                  <div className="px-3 py-1 text-[11px] uppercase text-ink-faint">
                    Chart arrangement
                  </div>
                  {([
                    ["single", "Single"],
                    ["two_horizontal", "2 Horizontal"],
                    ["two_vertical", "2 Vertical"],
                    ["grid_2x2", "Grid 2×2"],
                  ] as const).map(([preset, label]) => (
                    <MenuItem
                      key={preset}
                      active={chartLayoutPreset === preset}
                      role="menuitemradio"
                      aria-checked={chartLayoutPreset === preset}
                      onClick={() => {
                        setChartLayoutPreset(preset as ChartLayoutPreset);
                        close();
                      }}
                    >
                      <span className="flex-1">{label}</span>
                      {chartLayoutPreset === preset && <span aria-hidden="true">✓</span>}
                    </MenuItem>
                  ))}
                  <div className="my-1 border-t border-terminal-border" />
                  <div className="px-3 py-1 text-[11px] uppercase text-ink-faint">
                    Replay scope
                  </div>
                  <MenuItem
                    active={replayLayoutMode === "single_chart"}
                    role="menuitemradio"
                    aria-checked={replayLayoutMode === "single_chart"}
                    onClick={() => {
                      setReplayLayoutMode("single_chart");
                      close();
                    }}
                  >
                    <span className="flex-1">Current chart</span>
                    {replayLayoutMode === "single_chart" && <span aria-hidden="true">✓</span>}
                  </MenuItem>
                  <MenuItem
                    active={replayLayoutMode === "all_charts"}
                    role="menuitemradio"
                    aria-checked={replayLayoutMode === "all_charts"}
                    disabled={chartLayoutPreset === "single"}
                    onClick={chartLayoutPreset === "single" ? undefined : () => {
                      setReplayLayoutMode("all_charts");
                      close();
                    }}
                  >
                    <span className="flex-1">All charts</span>
                    {replayLayoutMode === "all_charts" && <span aria-hidden="true">✓</span>}
                  </MenuItem>
                </div>
              )}
            </Dropdown>
            <ToolbarSeparator />
            <ChartSettingsMenu />
            <IconButton
              label={fullscreen ? t("toolbar.fullscreen.exit") : t("toolbar.fullscreen.enter")}
              onClick={toggleFullscreen}
              className={TOOLBAR_ICON_BUTTON}
            >
              {fullscreen ? <Minimize size={20} /> : <Maximize size={20} />}
            </IconButton>
            <Dropdown
              align="right"
              width={238}
              trigger={(open) => (
                <IconButton label={t("toolbar.snapshot")} active={open} className={TOOLBAR_ICON_BUTTON}>
                  <Camera size={20} />
                </IconButton>
              )}
            >
              {(close) => (
                <div className="py-1">
                  <div className="px-3 pb-1 pt-1 text-[11px] uppercase text-ink-faint">
                    {t("toolbar.snapshot")}
                  </div>
                  <MenuItem
                    onClick={() => {
                      close();
                      void downloadSnapshot();
                    }}
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <Download size={16} />
                      <span className="truncate">Download image</span>
                    </span>
                    <span className="ml-auto shrink-0 text-[11px] text-ink-faint">
                      Ctrl + Alt + S
                    </span>
                  </MenuItem>
                  <MenuItem
                    onClick={() => {
                      close();
                      void copySnapshot();
                    }}
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <Copy size={16} />
                      <span className="truncate">Copy image</span>
                    </span>
                    <span className="ml-auto shrink-0 text-[11px] text-ink-faint">
                      Ctrl + Shift + S
                    </span>
                  </MenuItem>
                </div>
              )}
            </Dropdown>
          </>
        )}
        <IconButton
          label={theme === "dark" ? t("toolbar.theme.light") : t("toolbar.theme.dark")}
          onClick={toggleTheme}
          className={TOOLBAR_ICON_BUTTON}
        >
          {theme === "dark" ? <Sun size={20} /> : <Moon size={20} />}
        </IconButton>
        <LanguageMenu compact />
        <ConnectionBadge />
        <ToolbarSeparator />
        <button
          type="button"
          aria-label={desktopWorkspace === "chart" ? t("workspace.trade") : t("workspace.chart")}
          onClick={() => setDesktopWorkspace(desktopWorkspace === "chart" ? "trade" : "chart")}
          className="mx-1 flex h-7 items-center rounded-full bg-terminal-input px-3 text-[14px] text-ink transition-colors hover:bg-terminal-pressed focus-ring"
        >
          {desktopWorkspace === "chart" ? t("workspace.trade") : t("workspace.chart")}
        </button>
        <AuthControl />
      </div>
      {dialog}
    </div>
  );
}
