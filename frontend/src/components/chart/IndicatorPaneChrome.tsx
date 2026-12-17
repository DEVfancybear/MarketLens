"use client";
import { memo, type ComponentProps } from "react";
import type { IndicatorConfig } from "@/types";
import { IndicatorLegend, PaneButtons, type HoveredPaneStore } from "./IndicatorLegend";
import { paneButtonState, type PaneMoveTarget } from "./indicators/indicatorPaneLayout";

type LegendProps = ComponentProps<typeof IndicatorLegend>;
type ButtonProps = ComponentProps<typeof PaneButtons>;

/**
 * Legends and pane buttons of the indicator panes. Its own memo component:
 * a candle tick re-renders PriceChart, not this (every prop is stable until
 * the pane layout, the indicators or the pane state change).
 */
export const IndicatorPaneChrome = memo(function IndicatorPaneChrome({
  tops,
  leftInset,
  rightInset,
  paneOrder,
  indicatorPaneKeys,
  paneGroups,
  paneIndexById,
  collapsedPaneIds,
  drawnCollapsedPaneIds,
  maximizedPaneId,
  interactive,
  hoveredPane,
  paneMoveTargetsById,
  onToggleVisibility,
  onSettings,
  onSource,
  onRemove,
  onMoveTo,
  onMovePane,
  onRemovePane,
  onCollapsePane,
  onMaximizePane,
}: {
  /** Measured legend top per pane; null while the layout is being measured. */
  tops: Record<string, number> | null;
  leftInset: number;
  rightInset: number;
  paneOrder: readonly string[];
  indicatorPaneKeys: readonly string[];
  paneGroups: ReadonlyMap<string, IndicatorConfig[]>;
  paneIndexById: ReadonlyMap<string, number>;
  collapsedPaneIds: ReadonlySet<string>;
  drawnCollapsedPaneIds: ReadonlySet<string>;
  maximizedPaneId: string | null;
  interactive: boolean;
  hoveredPane: HoveredPaneStore;
  paneMoveTargetsById: ReadonlyMap<string, readonly PaneMoveTarget[]>;
  onToggleVisibility: LegendProps["onToggleVisibility"];
  onSettings: LegendProps["onSettings"];
  onSource: LegendProps["onSource"];
  onRemove: LegendProps["onRemove"];
  onMoveTo: NonNullable<LegendProps["onMoveTo"]>;
  onMovePane: ButtonProps["onMove"];
  onRemovePane: ButtonProps["onRemove"];
  onCollapsePane: ButtonProps["onCollapse"];
  onMaximizePane: ButtonProps["onMaximize"];
}) {
  // A maximized pane hides every other pane's legend and buttons (TradingView).
  // Decided from the state, not only from the measured tops, so a measurement
  // taken before the panes resized cannot leave a hidden pane's legend over the
  // maximized one (user report 2026-12-12: the oscillator pane legend over a
  // full-height AUDJPYm 1M price pane).
  const hiddenByMaximize = (paneId: string) =>
    maximizedPaneId != null && paneId !== maximizedPaneId;
  return (
    <>
      {indicatorPaneKeys.map((paneKey) => {
        const top = tops?.[paneKey];
        const members = paneGroups.get(paneKey);
        if (top == null || !members || hiddenByMaximize(paneKey)) return null;
        return (
          <div
            key={paneKey}
            data-indicator-pane-legend={paneKey}
            data-pane-index={paneIndexById.get(paneKey)}
            data-pane-collapsed={drawnCollapsedPaneIds.has(paneKey) || undefined}
            className="absolute z-30"
            style={{
              top,
              left: 4 + leftInset,
              maxWidth: `calc(100% - ${96 + leftInset}px)`,
            }}
          >
            <IndicatorLegend
              indicators={members}
              onToggleVisibility={onToggleVisibility}
              onSettings={onSettings}
              onSource={onSource}
              onRemove={onRemove}
              moveTargets={interactive ? paneMoveTargetsById : undefined}
              onMoveTo={interactive ? onMoveTo : undefined}
            />
          </div>
        );
      })}
      {interactive && paneOrder.length > 1 && paneOrder.map((paneId) => {
        const top = tops?.[paneId];
        if (top == null || hiddenByMaximize(paneId)) return null;
        const collapsed = collapsedPaneIds.has(paneId);
        return (
          <div
            key={paneId}
            className="pointer-events-none absolute z-30"
            style={{ top, right: rightInset + 4 }}
          >
            <PaneButtons
              paneId={paneId}
              hovered={hoveredPane}
              state={paneButtonState(paneOrder, paneId, { collapsed, maximizedPaneId })}
              onMove={onMovePane}
              onRemove={onRemovePane}
              onCollapse={onCollapsePane}
              onMaximize={onMaximizePane}
            />
          </div>
        );
      })}
    </>
  );
});
