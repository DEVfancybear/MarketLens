"use client";
import { useCallback, useEffect } from "react";
import {
  AlarmClockPlus,
  Camera,
  Check,
  ChevronDown,
  Copy,
  Download,
  Maximize,
  Minimize,
  Plus,
  Redo2,
  Rewind,
  Save,
  LayoutGrid as LayoutIcon,
  Star,
  Trash2,
  Undo2,
} from "@/components/ui/icons";
import { MainMenu } from "./MainMenu";
import { drawingCommandManager } from "@/components/chart/drawing/history/CommandManager";
import { useCommandHistoryState } from "@/components/chart/drawing/history/useCommandHistory";
import { SymbolSearch } from "./SymbolSearch";
import { IndicatorMenu } from "./IndicatorMenu";
import { ChartSettingsMenu } from "./ChartSettingsMenu";
import { TimeframeSelector } from "./TimeframeSelector";
import { IconButton } from "@/components/ui/IconButton";
import { Dropdown, MenuItem } from "@/components/ui/Dropdown";
import { useAtomValue, useSetAtom, getDefaultStore } from "jotai";
import { candlesAtom } from "@/store/chartStore";
import { useChartTimeframeSwitch } from "@/hooks/useChartSymbolSwitch";
import { useReplayClientProjection } from "@/store/replayClientStore";
import { backendSessionAtom } from "@/store/authStore";
import { exitReplaySession } from "@/services/replay/replaySocket";
import {
  beginReplaySelectionAtom,
  cancelReplaySelectionAtom,
  replaySelectionModeAtom,
} from "@/store/replayUiState";
import {
  fullscreenAtom,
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
  activeChartSlotAtom,
  chartLayoutPresetAtom,
  replayLayoutModeAtom,
  replaySessionOwnsSlot,
  setChartLayoutPresetAtom,
  setReplayLayoutModeAtom,
  type ChartLayoutPreset,
} from "@/store/replayLayoutStore";
import {
  activeLayoutIdAtom,
  createCurrentLayoutAtom,
  layoutsAtom,
  makeActiveLayoutDefaultAtom,
  overwriteActiveLayoutAtom,
} from "@/store/layoutStore";
import { addNewChartTaskAtom, chartTaskTabsAtom, deleteLayoutAtom, openLayoutAtom } from "@/store/chartTaskTabsRuntimeStore";
import { MAX_CHART_TASKS } from "@/store/chartTaskTabsStore";
import { userFacingErrorMessage } from "@/services/feedback/errorReporter";
import { usePlatformDialog } from "@/components/ui/PlatformDialog";
import { useI18n } from "@/hooks/useI18n";

const CHART_ARRANGEMENTS: readonly (readonly [ChartLayoutPreset, string])[] = [
  ["single", "Single"],
  ["two_horizontal", "2 Horizontal"],
  ["two_vertical", "2 Vertical"],
  ["grid_2x2", "Grid 2×2"],
];

const REPLAY_SCOPES = [
  ["single_chart", "Current chart"],
  ["all_charts", "All charts"],
] as const;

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
  // Interval picks hold the chart until the new window is ready (useChartSymbolSwitch).
  const { switchTimeframe, shownTimeframe } = useChartTimeframeSwitch();
  const replay = useReplayClientProjection();
  const backendSession = useAtomValue(backendSessionAtom);
  const replaySelection = useAtomValue(replaySelectionModeAtom);
  const beginReplaySelection = useSetAtom(beginReplaySelectionAtom);
  const cancelReplaySelection = useSetAtom(cancelReplaySelectionAtom);
  const desktopWorkspace = useAtomValue(desktopWorkspaceAtom);
  const fullscreen = useAtomValue(fullscreenAtom);
  const setDesktopWorkspace = useSetAtom(setDesktopWorkspaceAtom);
  const setFullscreen = useSetAtom(setFullscreenAtom);
  const setBottomTab = useSetAtom(setBottomTabAtom);
  const doLog = useSetAtom(logAtom);
  const toggleAlertCenter = useSetAtom(toggleAlertCenterAtom);
  const chartLayoutPreset = useAtomValue(chartLayoutPresetAtom);
  const replayLayoutMode = useAtomValue(replayLayoutModeAtom);
  const activeChartSlot = useAtomValue(activeChartSlotAtom);
  // Replay belongs to one chart with the "Current chart" scope; on another
  // chart of the layout the button starts Replay there instead of exiting it.
  const replayOwnsActiveChart = replaySessionOwnsSlot(replay.snapshot?.tracks, activeChartSlot);
  const setChartLayoutPreset = useSetAtom(setChartLayoutPresetAtom);
  const setReplayLayoutMode = useSetAtom(setReplayLayoutModeAtom);
  const layouts = useAtomValue(layoutsAtom);
  const activeLayoutId = useAtomValue(activeLayoutIdAtom);
  const loadLayout = useSetAtom(openLayoutAtom);
  const createCurrentLayout = useSetAtom(createCurrentLayoutAtom);
  const overwriteActiveLayout = useSetAtom(overwriteActiveLayoutAtom);
  const makeActiveLayoutDefault = useSetAtom(makeActiveLayoutDefaultAtom);
  const deleteLayout = useSetAtom(deleteLayoutAtom);
  const activeLayout = layouts.find((layout) => layout.id === activeLayoutId);
  const hasDefaultLayout = layouts.some((layout) => layout.isDefault);
  const snapshot = useChartSnapshotActions();
  const chartTaskCount = useAtomValue(chartTaskTabsAtom).tasks.length;
  const addChartTask = useSetAtom(addNewChartTaskAtom);
  const commandHistory = useCommandHistoryState();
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
    } else if (replayOwnsActiveChart) {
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
      {/* 52px corner slot above the drawing toolbar: TradingView main menu. */}
      <div className="flex h-full w-[52px] shrink-0 items-center justify-center">
        <MainMenu />
      </div>

      {desktopWorkspace === "chart" ? (
        <>
          <div className="flex h-full shrink-0 items-center px-1">
            <SymbolSearch />
          </div>
          <ToolbarSeparator />
          <TimeframeSelector timeframe={shownTimeframe} onChange={switchTimeframe} />
          <ToolbarSeparator />
          <IndicatorMenu />
          <ToolbarSeparator />
          <button
            type="button"
            onClick={toggleAlertCenter}
            title={t("toolbar.alert")}
            aria-label={t("toolbar.alert")}
            className={TOOLBAR_TEXT_BUTTON}
          >
            <AlarmClockPlus size={20} />
            <span className="hidden lg:inline">{t("toolbar.alert")}</span>
          </button>
          <button
            type="button"
            onClick={toggleReplay}
            aria-label={replaySelection !== "idle" ? t("toolbar.cancelSelect") : t("toolbar.replay")}
            className={cn(
              TOOLBAR_TEXT_BUTTON,
              (replayOwnsActiveChart || replaySelection !== "idle") && "text-brand",
            )}
          >
            <Rewind size={20} />
            <span className="hidden lg:inline">
              {replaySelection !== "idle" ? t("toolbar.cancelSelect") : t("toolbar.replay")}
            </span>
          </button>
          <ToolbarSeparator />
          <IconButton
            label="Undo"
            title="Undo (Ctrl + Z)"
            disabled={!commandHistory.canUndo}
            onClick={() => drawingCommandManager.undo()}
            className={TOOLBAR_ICON_BUTTON}
          >
            <Undo2 size={20} />
          </IconButton>
          <IconButton
            label="Redo"
            title="Redo (Ctrl + Y)"
            disabled={!commandHistory.canRedo}
            onClick={() => drawingCommandManager.redo()}
            className={TOOLBAR_ICON_BUTTON}
          >
            <Redo2 size={20} />
          </IconButton>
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
            {/* TradingView "Layout setup": chart tabs, arrangement, replay scope. */}
            <Dropdown
              align="right"
              width={240}
              trigger={(open) => (
                <IconButton
                  label={t("toolbar.layout")}
                  title="Layout setup"
                  active={open}
                  aria-haspopup="menu"
                  aria-expanded={open}
                  className={TOOLBAR_ICON_BUTTON}
                >
                  <LayoutIcon size={20} />
                </IconButton>
              )}
            >
              {(close) => (
                <div role="menu" aria-label="Layout setup">
                  <MenuItem
                    role="menuitem"
                    disabled={chartTaskCount >= MAX_CHART_TASKS}
                    onClick={chartTaskCount >= MAX_CHART_TASKS ? undefined : () => {
                      addChartTask();
                      close();
                    }}
                  >
                    <span className="tv-menu-icon"><Plus size={18} strokeWidth={1.5} /></span>
                    {t("chartTasks.newTab")}
                  </MenuItem>
                  <div className="tv-menu-separator" role="separator" />
                  <div className="tv-menu-section">Chart arrangement</div>
                  {CHART_ARRANGEMENTS.map(([preset, label]) => (
                    <MenuItem
                      key={preset}
                      active={chartLayoutPreset === preset}
                      role="menuitemradio"
                      aria-checked={chartLayoutPreset === preset}
                      onClick={() => {
                        setChartLayoutPreset(preset);
                        close();
                      }}
                    >
                      <span className="tv-menu-icon">{chartLayoutPreset === preset && <Check size={16} />}</span>
                      {label}
                    </MenuItem>
                  ))}
                  <div className="tv-menu-separator" role="separator" />
                  <div className="tv-menu-section">Replay scope</div>
                  {REPLAY_SCOPES.map(([mode, label]) => {
                    const disabled = mode === "all_charts" && chartLayoutPreset === "single";
                    return (
                      <MenuItem
                        key={mode}
                        active={replayLayoutMode === mode}
                        role="menuitemradio"
                        aria-checked={replayLayoutMode === mode}
                        disabled={disabled}
                        onClick={disabled ? undefined : () => {
                          setReplayLayoutMode(mode);
                          close();
                        }}
                      >
                        <span className="tv-menu-icon">{replayLayoutMode === mode && <Check size={16} />}</span>
                        {label}
                      </MenuItem>
                    );
                  })}
                </div>
              )}
            </Dropdown>
            {/* Layout name: click saves (TradingView "Unnamed / Save"). */}
            <button
              type="button"
              onClick={activeLayout
                ? () => void runLayoutAction(overwriteActiveLayout, `Layout updated: ${activeLayout.name}`)
                : saveCurrentLayout}
              title={backendSession ? "Save layout (Ctrl + S)" : "Sign in to save layouts"}
              aria-label={`Save layout: ${activeLayout?.name ?? "Unnamed"}`}
              className="flex h-[34px] max-w-36 shrink-0 flex-col items-start justify-center rounded-l-[4px] px-2 leading-none text-ink transition-colors hover:bg-terminal-hover focus-ring"
            >
              <span className="max-w-full truncate text-[14px]">{activeLayout?.name ?? "Unnamed"}</span>
              <span className="mt-0.5 text-[10px] text-ink-faint">Save</span>
            </button>
            <Dropdown
              align="right"
              width={240}
              trigger={(open) => (
                <button
                  type="button"
                  aria-label="Manage layouts"
                  title="Manage layouts"
                  aria-haspopup="menu"
                  aria-expanded={open}
                  className={cn(
                    "flex h-[34px] w-6 items-center justify-center rounded-r-[4px] text-ink-muted transition-colors hover:bg-terminal-hover hover:text-ink focus-ring",
                    open && "bg-terminal-hover",
                  )}
                >
                  <ChevronDown size={16} />
                </button>
              )}
            >
              {(close) => (
                <div role="menu" aria-label="Manage layouts">
                  {!backendSession ? (
                    <div className="tv-menu-section">Sign in to save layouts</div>
                  ) : (
                    <>
                      <MenuItem role="menuitem" onClick={() => { close(); saveCurrentLayout(); }}>
                        <span className="tv-menu-icon"><Save size={18} strokeWidth={1.5} /></span>
                        Save current as…
                      </MenuItem>
                      <MenuItem
                        role="menuitem"
                        disabled={!activeLayout || activeLayout.isDefault}
                        onClick={activeLayout && !activeLayout.isDefault ? () => {
                          void runLayoutAction(makeActiveLayoutDefault, `Default layout: ${activeLayout.name}`);
                          close();
                        } : undefined}
                      >
                        <span className="tv-menu-icon"><Star size={18} strokeWidth={1.5} /></span>
                        Make selected default
                      </MenuItem>
                      <div className="tv-menu-separator" role="separator" />
                      <div className="tv-menu-section">Recently used</div>
                      {layouts.length === 0 && <div className="tv-menu-section">No saved layouts</div>}
                      {layouts.map((layout) => (
                        <div key={layout.id} role="none" className="relative">
                          <MenuItem
                            role="menuitemradio"
                            className="pr-10"
                            aria-checked={layout.id === activeLayoutId}
                            active={layout.id === activeLayoutId}
                            onClick={() => {
                              close();
                              void runLayoutAction(() => loadLayout(layout), `Layout loaded: ${layout.name}`);
                            }}
                          >
                            <span className="tv-menu-icon">{layout.id === activeLayoutId && <Check size={16} />}</span>
                            <span className="min-w-0 flex-1 truncate">{layout.name}</span>
                            {layout.isDefault && <Star size={12} className="fill-current" />}
                          </MenuItem>
                          <button
                            type="button"
                            role="menuitem"
                            aria-label={`Delete layout ${layout.name}`}
                            title="Delete layout"
                            className="absolute right-1 top-1 flex size-6 items-center justify-center rounded-[4px] text-ink-muted transition-colors hover:bg-terminal-hover hover:text-ink focus-ring"
                            onClick={() => {
                              close();
                              void requestConfirm({
                                title: `Delete layout “${layout.name}”?`,
                                description: "This saved layout will be removed from your workspace.",
                                confirmLabel: "Delete layout",
                                tone: "danger",
                              }).then((accepted) => {
                                if (accepted) void runLayoutAction(() => deleteLayout(layout.id), `Layout deleted: ${layout.name}`);
                              });
                            }}
                          >
                            <Trash2 size={16} strokeWidth={1.5} />
                          </button>
                        </div>
                      ))}
                    </>
                  )}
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
              width={260}
              trigger={(open) => (
                <IconButton label={t("toolbar.snapshot")} active={open} className={TOOLBAR_ICON_BUTTON}>
                  <Camera size={20} />
                </IconButton>
              )}
            >
              {(close) => (
                <div role="menu" aria-label={t("toolbar.snapshot")}>
                  <MenuItem role="menuitem" onClick={() => { close(); void downloadSnapshot(); }}>
                    <span className="tv-menu-icon"><Download size={18} strokeWidth={1.5} /></span>
                    Download image
                    <span className="tv-menu-shortcut">Ctrl + Alt + S</span>
                  </MenuItem>
                  <MenuItem role="menuitem" onClick={() => { close(); void copySnapshot(); }}>
                    <span className="tv-menu-icon"><Copy size={18} strokeWidth={1.5} /></span>
                    Copy image
                    <span className="tv-menu-shortcut">Ctrl + Shift + S</span>
                  </MenuItem>
                </div>
              )}
            </Dropdown>
          </>
        )}
        <ToolbarSeparator />
        <button
          type="button"
          aria-label={desktopWorkspace === "chart" ? t("workspace.trade") : t("workspace.chart")}
          onClick={() => setDesktopWorkspace(desktopWorkspace === "chart" ? "trade" : "chart")}
          // TradingView: transparent pill with a 1px #303030 ring, #222 on hover.
          className="mx-1 flex h-7 items-center rounded-full border border-terminal-input bg-transparent px-3 text-[14px] text-ink transition-colors hover:bg-(--menu-hover) focus-ring"
        >
          {desktopWorkspace === "chart" ? t("workspace.trade") : t("workspace.chart")}
        </button>
      </div>
      {dialog}
    </div>
  );
}
