"use client";
import { useId } from "react";
import { Settings, Grid3x3, Maximize, Sun, Moon, Check, Plug, SessionBreaks } from "@/components/ui/icons";
import { useAtomValue, useSetAtom } from "jotai";
import { Dropdown } from "@/components/ui/Dropdown";
import {
  themeAtom,
  gridVisibleAtom,
  sessionBreaksVisibleAtom,
  toggleGridAtom,
  toggleSessionBreaksAtom,
  toggleThemeAtom,
} from "@/store/uiStore";
import { resetChartView } from "@/components/chart/chartRegistry";
import { cn } from "@/utils/cn";
import { integrationSettingsOpenAtom } from "@/store/integrationSettingsStore";

/** TradingView-style chart settings: grid, session breaks, theme, reset view. */
export function ChartSettingsMenu() {
  const gridVisible = useAtomValue(gridVisibleAtom);
  const toggleGrid = useSetAtom(toggleGridAtom);
  const sessionBreaksVisible = useAtomValue(sessionBreaksVisibleAtom);
  const toggleSessionBreaks = useSetAtom(toggleSessionBreaksAtom);
  const theme = useAtomValue(themeAtom);
  const toggleTheme = useSetAtom(toggleThemeAtom);
  const setIntegrationSettingsOpen = useSetAtom(integrationSettingsOpenAtom);
  const menuId = useId();

  return (
    <Dropdown
      align="right"
      width={210}
      trigger={(open) => (
        <button
          type="button"
          aria-label="Chart settings"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={menuId}
          className={cn(
            "flex h-[34px] w-[34px] items-center justify-center rounded-[4px] text-ink transition-colors hover:bg-terminal-hover",
            open && "bg-terminal-hover",
          )}
          title="Chart settings"
        >
          <Settings size={20} />
        </button>
      )}
    >
      {(close) => (
        <div
          id={menuId}
          role="menu"
          aria-label="Chart settings"
          className="py-0.5"
        >
          <div className="px-3 py-1 text-2xs font-semibold uppercase tracking-wide text-ink-faint">
            Chart settings
          </div>
          <Row
            icon={<Plug size={14} />}
            label="Connections & notifications"
            onClick={() => { setIntegrationSettingsOpen(true); close(); }}
          />
          <Row
            icon={<Grid3x3 size={14} />}
            label="Grid lines"
            onClick={toggleGrid}
            checked={gridVisible}
          />
          <Row
            icon={<SessionBreaks size={14} />}
            label="Session breaks"
            onClick={toggleSessionBreaks}
            checked={sessionBreaksVisible}
          />
          <Row
            icon={theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
            label={theme === "dark" ? "Light theme" : "Dark theme"}
            onClick={toggleTheme}
          />
          <Row
            icon={<Maximize size={14} />}
            label="Reset chart view"
            onClick={() => {
              resetChartView();
              close();
            }}
          />
        </div>
      )}
    </Dropdown>
  );
}

function Row({
  icon,
  label,
  onClick,
  checked,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  checked?: boolean;
}) {
  return (
    <button
      type="button"
      role={checked === undefined ? "menuitem" : "menuitemcheckbox"}
      aria-checked={checked === undefined ? undefined : checked}
      onClick={onClick}
      className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs text-ink hover:bg-terminal-hover"
    >
      <span className="text-ink-muted">{icon}</span>
      <span className="flex-1">{label}</span>
      {checked !== undefined && checked && (
        <Check size={13} className="text-bull" />
      )}
    </button>
  );
}
