"use client";
import { useAtomValue, useSetAtom } from "jotai";
import {
  panelsAtom,
  rightOpenAtom,
  setPanelAtom,
} from "@/store/uiStore";
import { Resizer } from "@/components/ui/Resizer";
import { useBottomPanelHeight } from "@/hooks/useBottomPanelHeight";
import { MIN_BOTTOM_PANEL_HEIGHT } from "./bottomPanelSize";

/** TradingView Supercharts frame metrics (measured at 1600×900). */
const HEADER_HEIGHT = 38;
const LEFT_TOOLBAR_WIDTH = 52;

/**
 * Full-screen trading terminal frame, laid out 1:1 with TradingView:
 *
 *   ┌────────────────────── Header (38px) ───────────────────────┐
 *   ├4px┬─────────────────────────────────────┬4px┬───────┬──────┤
 *   │ L │               Chart                 │   │Widget │ Icon │
 *   │52 │                                     │   │ pages │ rail │
 *   │px ├────────────── 4px ──────────────────┤   │       │ 45px │
 *   │   │  Bottom panel (only while open)     │   │       │      │
 *   └───┴─────────────────────────────────────┴───┴───────┴──────┘
 *
 * The 4px gutters show the platform background colour and double as the
 * resize handles, exactly like TradingView. Dock sizes persist in uiStore.
 */
export function TerminalLayout({
  toolbar,
  leftRail,
  chart,
  watchlist,
  rightRail,
  bottom,
}: {
  toolbar: React.ReactNode;
  leftRail: React.ReactNode;
  chart: React.ReactNode;
  watchlist: React.ReactNode;
  rightRail: React.ReactNode;
  bottom: React.ReactNode;
}) {
  const panels = useAtomValue(panelsAtom);
  const rightOpen = useAtomValue(rightOpenAtom);
  const bottomPanel = useBottomPanelHeight();
  const setPanel = useSetAtom(setPanelAtom);

  return (
    <div className="desktop-terminal flex h-dvh w-screen flex-col overflow-clip bg-terminal-bg">
      <div
        className="shrink-0 bg-terminal-panel"
        style={{ height: HEADER_HEIGHT }}
      >
        {toolbar}
      </div>

      <div className="flex min-h-0 flex-1 pt-1">
        <div
          className="shrink-0 overflow-hidden rounded-tr-[4px] bg-terminal-panel"
          style={{ width: LEFT_TOOLBAR_WIDTH }}
        >
          {leftRail}
        </div>

        <div className="relative ml-1 flex min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-hidden rounded-[4px] bg-(--chart-bg)">
            {chart}
          </div>
          {/* TradingView shows nothing below the chart until a panel is opened
              from the widget bar. */}
          {bottomPanel.open && (
            <>
              <Resizer
                axis="row"
                edge="bottom"
                min={MIN_BOTTOM_PANEL_HEIGHT}
                max={bottomPanel.max}
                value={bottomPanel.height}
                onChange={(v) => setPanel("bottom", v)}
              />
              <div
                className="shrink-0 overflow-hidden rounded-t-[4px] bg-terminal-panel"
                style={{ height: bottomPanel.height }}
              >
                {bottom}
              </div>
            </>
          )}
        </div>

        {rightOpen ? (
          <Resizer
            axis="col"
            edge="right"
            min={220}
            max={460}
            value={panels.right}
            onChange={(v) => setPanel("right", v)}
          />
        ) : (
          <div className="w-1 shrink-0" />
        )}
        <aside
          aria-label="Market sidebar"
          className="flex shrink-0 overflow-hidden rounded-tl-[4px] bg-terminal-panel"
        >
          {rightOpen && (
            <div
              className="min-w-0 overflow-hidden border-r border-terminal-bg"
              style={{ width: panels.right }}
            >
              {watchlist}
            </div>
          )}
          {rightRail}
        </aside>
      </div>
    </div>
  );
}
