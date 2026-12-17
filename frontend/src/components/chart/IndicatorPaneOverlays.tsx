"use client";
import { memo, useMemo, useSyncExternalStore } from "react";
import type { IndicatorDashboard } from "@/types";
import type { ChartValueStore } from "./chartValueStore";

/** A Pine `label.new` projected onto its pane. */
export type ProjectedIndicatorLabel = {
  /** Pane the label is drawn in (`indicatorPaneKey`); y is relative to its top. */
  pane: string;
  key: string;
  text: string;
  color: string;
  backgroundColor?: string;
  style?: string;
  tooltip?: string;
  x: number;
  y: number;
};

export type PaneDashboard = { pane: string; dashboard: IndicatorDashboard };

function labelBackground(color: string | undefined): string {
  return color || "rgba(8, 12, 18, 0.72)";
}

function labelBackgroundIsTransparent(color: string | undefined): boolean {
  if (!color) return false;
  if (color.trim().toLowerCase() === "transparent") return true;
  const transparentRgba = color.match(/rgba\([^,]+,[^,]+,[^,]+,\s*([0-9.]+)\s*\)/i);
  return transparentRgba != null && Number(transparentRgba[1]) < 0.08;
}

export const EMPTY_LABELS: ProjectedIndicatorLabel[] = [];
export const EMPTY_DASHBOARDS: PaneDashboard[] = [];

function groupByPane<T extends { pane: string }>(items: readonly T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(item.pane);
    if (group) group.push(item);
    else groups.set(item.pane, [item]);
  }
  return groups;
}

export function samePaneDashboards(a: readonly PaneDashboard[], b: readonly PaneDashboard[]): boolean {
  return a.length === b.length &&
    a.every((item, index) => item.pane === b[index].pane && item.dashboard === b[index].dashboard);
}

export function sameProjectedLabels(
  a: readonly ProjectedIndicatorLabel[],
  b: readonly ProjectedIndicatorLabel[],
): boolean {
  return a.length === b.length && a.every((label, index) => {
    const other = b[index];
    return label.pane === other.pane && label.key === other.key && label.x === other.x && label.y === other.y &&
      label.text === other.text && label.color === other.color &&
      label.backgroundColor === other.backgroundColor &&
      label.style === other.style && label.tooltip === other.tooltip;
  });
}

/** Pine labels and tables of every pane, clipped to their pane like TradingView. */
export const IndicatorPaneOverlays = memo(function IndicatorPaneOverlays({
  labelsStore,
  dashboardsStore,
  paneOrder,
  paneTops,
  paneHeights,
  leftInset,
  maximizedPaneId,
}: {
  labelsStore: ChartValueStore<ProjectedIndicatorLabel[]>;
  dashboardsStore: ChartValueStore<PaneDashboard[]>;
  paneOrder: readonly string[];
  /** null while the pane layout is being measured. */
  paneTops: Record<string, number> | null;
  paneHeights: Record<string, number>;
  leftInset: number;
  maximizedPaneId: string | null;
}) {
  const labels = useSyncExternalStore(labelsStore.subscribe, labelsStore.get, labelsStore.get);
  const dashboards = useSyncExternalStore(dashboardsStore.subscribe, dashboardsStore.get, dashboardsStore.get);
  const labelsByPane = useMemo(() => groupByPane(labels), [labels]);
  const dashboardsByPane = useMemo(() => groupByPane(dashboards), [dashboards]);
  if (!paneTops) return null;
  return (
    <>
      {paneOrder.map((paneKey) => {
        const paneLabels = labelsByPane.get(paneKey);
        const paneDashboards = dashboardsByPane.get(paneKey);
        const top = paneTops[paneKey];
        const height = paneHeights[paneKey];
        if (top == null || height == null || (!paneLabels && !paneDashboards)) return null;
        if (maximizedPaneId != null && paneKey !== maximizedPaneId) return null;
        return (
          <div
            key={paneKey}
            data-indicator-pane-overlay={paneKey}
            className="pointer-events-none absolute right-0 z-20 overflow-hidden"
            style={{ left: leftInset, top, height }}
          >
            <IndicatorOverlay
              labels={paneLabels ?? EMPTY_LABELS}
              dashboards={paneDashboards ?? EMPTY_DASHBOARDS}
            />
          </div>
        );
      })}
    </>
  );
});

const IndicatorOverlay = memo(function IndicatorOverlay({
  labels,
  dashboards: paneDashboards,
}: {
  labels: readonly ProjectedIndicatorLabel[];
  dashboards: readonly PaneDashboard[];
}) {
  const dashboards = paneDashboards.map((item) => item.dashboard);
  return (
    <>
      {labels.map((label) => (
        <div
          key={label.key}
          data-chart-snapshot
          className={`${label.tooltip ? "pointer-events-auto" : "pointer-events-none"} absolute z-20 whitespace-pre-wrap font-mono text-[12px] font-semibold leading-none`}
          title={label.tooltip || undefined}
          aria-label={label.tooltip || undefined}
          style={{
            color: label.color,
            backgroundColor: labelBackground(label.backgroundColor),
            border: labelBackgroundIsTransparent(label.backgroundColor)
              ? "none"
              : "1px solid rgba(255, 255, 255, 0.12)",
            borderRadius: 2,
            left: label.x,
            padding: "2px 4px",
            top: label.y,
            transform: "translateY(-50%)",
            textShadow: "0 1px 2px rgba(0, 0, 0, 0.9)",
            // Keep the metadata available for future style-specific layout
            // while preserving the current compact overlay presentation.
            // `label_up` sits below its anchor with an upward pointer;
            // `label_down` sits above its anchor with a downward pointer.
            ...(label.style === "label.style_label_up" ? { transform: "translateY(0%)" } : {}),
            ...(label.style === "label.style_label_down" ? { transform: "translateY(-100%)" } : {}),
          }}
        >
          {label.text}
        </div>
      ))}
      {dashboards.map((dashboard, index) => (
        <div
          key={dashboard.key}
          data-chart-snapshot
          className="pointer-events-none absolute z-20 w-[150px] overflow-hidden rounded-lg border border-terminal-border-strong bg-terminal-raised/85 font-mono leading-[15px] text-ink shadow-floating backdrop-blur-sm"
          style={{
            ...(dashboard.position === "Bottom Left"
              ? { bottom: 12 + index * 136, left: 12 }
              : dashboard.position === "Bottom Right"
                ? { bottom: 12 + index * 136, right: 64 }
                : { right: 64, top: 12 + index * 136 }),
            fontSize:
              dashboard.textSize === "Tiny"
                ? 9
                : dashboard.textSize === "Normal"
                  ? 12
                  : 10,
          }}
        >
          <div className="grid grid-cols-[1fr_auto] border-b border-gray-500/60">
            <div className="truncate px-1 text-cyan-300">{dashboard.title}</div>
            <div className="px-1 text-right text-gray-400">{dashboard.subtitle}</div>
          </div>
          {dashboard.rows.map((row, rowIndex) => (
            <div
              key={`${dashboard.key}:${row.label}:${rowIndex}`}
              className="grid grid-cols-[1fr_auto] border-b border-gray-500/40 last:border-b-0"
            >
              <div className="truncate px-1 text-gray-300">{row.label}</div>
              <div className="truncate px-1 text-right font-semibold" style={{ color: row.valueColor ?? "#ffffff" }}>
                {row.value}
              </div>
            </div>
          ))}
        </div>
      ))}
    </>
  );
});
