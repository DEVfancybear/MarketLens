"use client";

import { useAtomValue, useSetAtom } from "jotai";
import { AlarmClock, Layers, List } from "lucide-react";
import {
  alertCenterOpenAtom,
  rightOpenAtom,
  rightPanelTabAtom,
  showRightPanelTabAtom,
  toggleAlertCenterAtom,
  toggleRightAtom,
  type RightPanelTab,
} from "@/store/uiStore";
import { useAlertStore } from "@/store/alertStore";
import { Watchlist } from "@/components/watchlist/Watchlist";
import { ObjectTreePanel } from "@/components/chart/drawing/objectTree/ObjectTreePanel";
import { useI18n } from "@/hooks/useI18n";
import { cn } from "@/utils/cn";

/** Widget page shown left of the icon rail (TradingView `widgetbar-pages`). */
export function RightSidebar() {
  const tab = useAtomValue(rightPanelTabAtom);
  return (
    <section className="h-full min-h-0 bg-terminal-panel">
      {tab === "watchlist" ? <Watchlist /> : <ObjectTreePanel />}
    </section>
  );
}

/**
 * 45px vertical icon rail pinned to the right edge (TradingView
 * `widgetbar-tabs`). Clicking the active page collapses the widget pages;
 * clicking another page opens it.
 */
export function RightWidgetRail() {
  const { t } = useI18n();
  const tab = useAtomValue(rightPanelTabAtom);
  const rightOpen = useAtomValue(rightOpenAtom);
  const alertCenterOpen = useAtomValue(alertCenterOpenAtom);
  const alertCount = useAlertStore((s) => s.alerts.length);
  const showTab = useSetAtom(showRightPanelTabAtom);
  const toggleRight = useSetAtom(toggleRightAtom);
  const toggleAlertCenter = useSetAtom(toggleAlertCenterAtom);

  const openPage = (page: RightPanelTab) => {
    if (rightOpen && tab === page) toggleRight();
    else showTab(page);
  };

  return (
    <nav
      aria-label="Widget bar"
      className="flex h-full w-[45px] shrink-0 flex-col items-center gap-0.5 bg-terminal-panel py-1"
    >
      <RailButton
        label={t("panel.watchlist")}
        active={rightOpen && tab === "watchlist"}
        onClick={() => openPage("watchlist")}
      >
        <List size={22} strokeWidth={1.5} />
      </RailButton>
      <RailButton
        label={t("toolbar.alerts")}
        active={alertCenterOpen}
        onClick={toggleAlertCenter}
        badge={alertCount}
      >
        <AlarmClock size={22} strokeWidth={1.5} />
      </RailButton>
      <RailButton
        label={t("panel.objectTree")}
        active={rightOpen && tab === "objects"}
        onClick={() => openPage("objects")}
      >
        <Layers size={22} strokeWidth={1.5} />
      </RailButton>
    </nav>
  );
}

function RailButton({
  label,
  active,
  badge,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  badge?: number;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "relative flex h-[38px] w-[38px] items-center justify-center rounded-[4px] text-ink-muted transition-colors focus-ring",
        active
          ? "bg-terminal-hover text-ink"
          : "hover:bg-terminal-hover hover:text-ink",
      )}
    >
      {children}
      {badge !== undefined && badge > 0 && (
        <span className="absolute right-1 top-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-brand px-0.5 text-[9px] font-semibold leading-none text-(--accent-contrast)">
          {badge > 99 ? "99+" : badge}
        </span>
      )}
    </button>
  );
}
