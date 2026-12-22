import type {
  IChartApi,
  IPanePrimitivePaneView,
  IPrimitivePaneRenderer,
  Logical,
  PaneAttachedParameter,
  Time,
} from "lightweight-charts";

import {
  DEFAULT_SESSION_BREAKS_STYLE,
  sessionBreakDash,
  type SessionBreaksStyle,
} from "@/services/market-data/sessionBreaks";
import { panePrimitiveSync, type UpdatablePanePrimitive } from "./panePrimitives";
import { plainDataEqual } from "./plainDataEqual";

type RenderTarget = Parameters<IPrimitivePaneRenderer["draw"]>[0];

/**
 * One instance per chart pane paints the session breaks across that pane,
 * behind the series like the grid. All instances of a chart share the same
 * break list (`syncSessionBreakPrimitives`).
 */
export class SessionBreaksPrimitive implements UpdatablePanePrimitive<SessionBreaksData> {
  private host: PaneAttachedParameter<Time> | null = null;
  private times: readonly number[] = [];
  private lineStyle: SessionBreaksStyle = DEFAULT_SESSION_BREAKS_STYLE;
  private readonly renderer: IPrimitivePaneRenderer = {
    draw: (target) => this.draw(target),
  };
  private readonly views: readonly IPanePrimitivePaneView[] = [
    { zOrder: () => "bottom", renderer: () => this.renderer },
  ];

  attached(param: PaneAttachedParameter<Time>): void {
    this.host = param;
  }

  detached(): void {
    this.host = null;
  }

  paneViews(): readonly IPanePrimitivePaneView[] {
    return this.views;
  }

  /** Repaints only when the list changes: a tick that starts no new day costs nothing. */
  update({ times, style }: SessionBreaksData): void {
    if (plainDataEqual(this.times, times) && plainDataEqual(this.lineStyle, style)) return;
    this.times = times;
    this.lineStyle = style;
    this.host?.requestUpdate();
  }

  private draw(target: RenderTarget): void {
    const host = this.host;
    if (!host || this.times.length === 0) return;
    const timeScale = host.chart.timeScale();
    const visible = timeScale.getVisibleLogicalRange();
    if (!visible) return;
    target.useBitmapCoordinateSpace(({ context, bitmapSize, horizontalPixelRatio, verticalPixelRatio }) => {
      const width = Math.max(1, Math.floor(this.lineStyle.width * horizontalPixelRatio));
      const dash = sessionBreakDash(this.lineStyle);
      // Solid: one dash as tall as the pane.
      const dashOn = dash.length ? Math.max(1, Math.round(dash[0] * verticalPixelRatio)) : bitmapSize.height;
      const period = dash.length ? dashOn + Math.max(1, Math.round(dash[1] * verticalPixelRatio)) : bitmapSize.height;
      context.save();
      context.fillStyle = this.lineStyle.color;
      for (const time of this.times) {
        const found = timeScale.timeToIndex(time as Time, false);
        const index = found == null ? null : (found as number);
        if (index == null || index < visible.from - 1 || index > visible.to + 1) continue;
        // Midway between the last bar of the old day and the first of the new
        // one. Whole indexes only: the pinned chart build answers 0 for a
        // fractional logical index.
        const current = timeScale.logicalToCoordinate(index as Logical);
        const previous = timeScale.logicalToCoordinate((index - 1) as Logical);
        if (current == null || previous == null) continue;
        const x = (current + previous) / 2;
        const left = Math.round(x * horizontalPixelRatio - width / 2);
        if (left + width < 0 || left > bitmapSize.width) continue;
        for (let y = 0; y < bitmapSize.height; y += period) {
          context.fillRect(left, y, width, Math.min(dashOn, bitmapSize.height - y));
        }
      }
      context.restore();
    });
  }
}

interface SessionBreaksData {
  times: readonly number[];
  style: SessionBreaksStyle;
}

const syncPanes = panePrimitiveSync<SessionBreaksData>(
  () => new SessionBreaksPrimitive(),
  ({ times }) => times.length > 0,
);

/** Show `times` in every pane of `chart` (an empty list hides them). */
export function syncSessionBreakPrimitives(
  chart: IChartApi,
  times: readonly number[],
  style: SessionBreaksStyle,
): void {
  syncPanes(chart, { times, style });
}
