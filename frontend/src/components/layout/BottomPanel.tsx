"use client";
import { useEffect } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import {
  bottomTabAtom,
  bottomOpenAtom,
  setBottomTabAtom,
  toggleBottomAtom,
  logsAtom,
  type BottomTab,
} from "@/store/uiStore";
import { authStatusAtom } from "@/store/authStore";
import {
  fallbackBottomTabForAuth,
  visibleBottomPanelTabs,
} from "@/services/privateWorkspaceAccess";
import { cn } from "@/utils/cn";
import { fmtDateTime } from "@/utils/time";
import { ReplayPanel } from "@/components/replay/ReplayPanel";
import { JournalPanel } from "@/components/journal/JournalPanel";
import { AnalyticsPanel } from "@/components/analytics/AnalyticsPanel";
import { PineEditor } from "@/components/pine/PineEditor";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useI18n } from "@/hooks/useI18n";

const TABS: { key: BottomTab }[] = [
  { key: "replay" },
  { key: "journal" },
  { key: "analytics" },
  { key: "pine" },
  { key: "logs" },
];

/**
 * TradingView bottom widget panel: a 38px text-tab bar that stays visible when
 * the panel is minimised. Clicking a tab opens the panel on that page;
 * clicking the active tab (or the chevron) minimises it again.
 */
export function BottomPanel() {
  const { t } = useI18n();
  const bottomTab = useAtomValue(bottomTabAtom);
  const authStatus = useAtomValue(authStatusAtom);
  const setRawBottomTab = useSetAtom(bottomTabAtom);
  const setBottomTab = useSetAtom(setBottomTabAtom);
  const bottomOpen = useAtomValue(bottomOpenAtom);
  const toggleBottom = useSetAtom(toggleBottomAtom);
  const localizedTabs = TABS.map((tab) => ({
    ...tab,
    label: t(`panel.${tab.key}`),
  }));
  const visibleTabs = visibleBottomPanelTabs(localizedTabs, authStatus);
  const effectiveTab = fallbackBottomTabForAuth(bottomTab, authStatus);

  useEffect(() => {
    if (effectiveTab !== bottomTab) {
      setRawBottomTab(effectiveTab);
    }
  }, [bottomTab, effectiveTab, setRawBottomTab]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-[38px] shrink-0 items-center gap-0.5 px-1.5">
        {visibleTabs.map((tab) => {
          const active = bottomOpen && effectiveTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => (active ? toggleBottom() : setBottomTab(tab.key))}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-[30px] items-center rounded-[4px] px-2.5 text-[14px] transition-colors focus-ring",
                active
                  ? "bg-terminal-hover text-ink"
                  : "text-ink-muted hover:bg-terminal-hover hover:text-ink",
              )}
            >
              {tab.label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={toggleBottom}
          aria-label={bottomOpen ? "Collapse bottom panel" : "Show bottom panel"}
          title={bottomOpen ? "Collapse bottom panel" : "Show bottom panel"}
          className="ml-auto flex h-[30px] w-[30px] items-center justify-center rounded-[4px] text-ink-muted transition-colors hover:bg-terminal-hover hover:text-ink focus-ring"
        >
          {bottomOpen ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
        </button>
      </div>

      {bottomOpen && <div className="min-h-0 flex-1 overflow-hidden border-t border-terminal-border">
        {effectiveTab === "replay" && <ReplayPanel />}
        {effectiveTab === "journal" && <JournalPanel />}
        {effectiveTab === "analytics" && <AnalyticsPanel />}
        {effectiveTab === "pine" && <PineEditor />}
        {effectiveTab === "logs" && <LogsView />}
      </div>}
    </div>
  );
}

function LogsView() {
  const { t } = useI18n();
  const logs = useAtomValue(logsAtom);
  return (
    <div className="h-full overflow-auto p-2 font-mono text-2xs">
      {logs.length === 0 && (
        <div className="p-3 text-ink-faint">{t("panel.noEvents")}</div>
      )}
      {logs.map((l) => (
        <div key={l.id} className="flex gap-2 py-0.5">
          <span className="text-ink-faint">{fmtDateTime(l.time)}</span>
          <span
            className={cn(
              "uppercase",
              l.level === "error" && "text-bear",
              l.level === "warn" && "text-choch",
              l.level === "info" && "text-ink-muted",
            )}
          >
            {l.level}
          </span>
          <span className="text-ink">{l.msg}</span>
        </div>
      ))}
    </div>
  );
}
