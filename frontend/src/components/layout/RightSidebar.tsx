"use client";

import { useAtomValue, useSetAtom } from "jotai";
import {
  Activity,
  AlarmClock,
  BookOpen,
  ChartNoAxesCombined,
  Code2,
  Layers,
  List,
  ScrollText,
  type IconComponent,
} from "@/components/ui/icons";
import {
  alertCenterOpenAtom,
  bottomOpenAtom,
  bottomTabAtom,
  rightOpenAtom,
  rightPanelTabAtom,
  setBottomTabAtom,
  showRightPanelTabAtom,
  toggleAlertCenterAtom,
  toggleBottomAtom,
  toggleRightAtom,
  type BottomTab,
  type RightPanelTab,
} from "@/store/uiStore";
import { authStatusAtom } from "@/store/authStore";
import { useAlertStore } from "@/store/alertStore";
import { visibleBottomPanelTabs } from "@/services/privateWorkspaceAccess";
import { SidebarSplit } from "@/components/layout/SidebarSplit";
import { SymbolDetails } from "@/components/symbolDetails/SymbolDetails";
import { Watchlist } from "@/components/watchlist/Watchlist";
import { ObjectTreePanel } from "@/components/chart/drawing/objectTree/ObjectTreePanel";
import { useI18n } from "@/hooks/useI18n";
import { cn } from "@/utils/cn";

/** Panels TradingView opens from the lower part of its widget bar. */
const PANEL_ICONS: Record<BottomTab, IconComponent> = {
  pine: Code2,
  replay: Activity,
  journal: BookOpen,
  analytics: ChartNoAxesCombined,
  logs: ScrollText,
};
const PANEL_ORDER: readonly BottomTab[] = ["pine", "replay", "journal", "analytics", "logs"];

/** Widget page shown left of the icon rail (TradingView `widgetbar-pages`). */
export function RightSidebar() {
  const tab = useAtomValue(rightPanelTabAtom);
  return (
    <section className="h-full min-h-0 bg-terminal-panel">
      {tab === "watchlist" ? (
        <SidebarSplit top={<Watchlist />} bottom={<SymbolDetails />} />
      ) : (
        <ObjectTreePanel />
      )}
    </section>
  );
}

/**
 * 45px vertical icon rail pinned to the right edge (TradingView
 * `widgetbar-tabs`): widget pages on top, workspace panels below. Clicking the
 * active entry closes it; clicking another opens it.
 */
export function RightWidgetRail() {
  const { t } = useI18n();
  const tab = useAtomValue(rightPanelTabAtom);
  const rightOpen = useAtomValue(rightOpenAtom);
  const alertCenterOpen = useAtomValue(alertCenterOpenAtom);
  const alertCount = useAlertStore((s) => s.alerts.length);
  const bottomOpen = useAtomValue(bottomOpenAtom);
  const bottomTab = useAtomValue(bottomTabAtom);
  const authStatus = useAtomValue(authStatusAtom);
  const showTab = useSetAtom(showRightPanelTabAtom);
  const toggleRight = useSetAtom(toggleRightAtom);
  const toggleAlertCenter = useSetAtom(toggleAlertCenterAtom);
  const openBottomTab = useSetAtom(setBottomTabAtom);
  const toggleBottom = useSetAtom(toggleBottomAtom);

  const openPage = (page: RightPanelTab) => {
    if (rightOpen && tab === page) toggleRight();
    else showTab(page);
  };
  const openPanel = (panel: BottomTab) => {
    if (bottomOpen && bottomTab === panel) toggleBottom();
    else openBottomTab(panel);
  };
  const panels = visibleBottomPanelTabs(
    PANEL_ORDER.map((key) => ({ key, label: t(`panel.${key}`) })),
    authStatus,
  );

  return (
    <nav
      aria-label="Widget bar"
      className="flex h-full w-[45px] shrink-0 flex-col items-center gap-0.5 bg-terminal-panel pt-0.5"
    >
      <RailButton
        label={t("panel.watchlist")}
        active={rightOpen && tab === "watchlist"}
        onClick={() => openPage("watchlist")}
      >
        <List size={24} strokeWidth={1.5} />
      </RailButton>
      <RailButton
        label={t("toolbar.alerts")}
        active={alertCenterOpen}
        onClick={toggleAlertCenter}
        badge={alertCount}
      >
        <AlarmClock size={24} strokeWidth={1.5} />
      </RailButton>
      <RailButton
        label={t("panel.objectTree")}
        active={rightOpen && tab === "objects"}
        onClick={() => openPage("objects")}
      >
        <Layers size={24} strokeWidth={1.5} />
      </RailButton>
      <div className="my-1.5 h-px w-7 bg-(--menu-separator)" role="separator" />
      {panels.map(({ key, label }) => {
        const Icon = PANEL_ICONS[key];
        return (
          <RailButton
            key={key}
            label={label}
            active={bottomOpen && bottomTab === key}
            onClick={() => openPanel(key)}
          >
            <Icon size={24} strokeWidth={1.5} />
          </RailButton>
        );
      })}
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
        // 44x44 slot; hover/active paint a 38x38 rounded box (TradingView).
        "tv-inset-button tv-inset-rail relative flex h-[44px] w-[44px] shrink-0 items-center justify-center focus-ring",
      )}
    >
      {children}
      {badge !== undefined && badge > 0 && (
        <span className="absolute right-1.5 top-1.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-brand px-0.5 text-[9px] font-semibold leading-none text-(--accent-contrast)">
          {badge > 99 ? "99+" : badge}
        </span>
      )}
    </button>
  );
}
