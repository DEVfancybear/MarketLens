import type { IPanePrimitivePaneView, IPrimitivePaneRenderer, Logical, PaneAttachedParameter, Time } from "lightweight-charts";

import { EXTENDED_HOURS_FILL, type ExtendedHoursSpan } from "@/services/market-data/extendedHours";
import { panePrimitiveSync, type UpdatablePanePrimitive } from "./panePrimitives";
import { plainDataEqual } from "./plainDataEqual";

type RenderTarget = Parameters<IPrimitivePaneRenderer["draw"]>[0];

/** The pre-market, post-market and overnight background of one pane, under the grid. */
class ExtendedHoursPrimitive implements UpdatablePanePrimitive<readonly ExtendedHoursSpan[]> {
  private host: PaneAttachedParameter<Time> | null = null;
  private spans: readonly ExtendedHoursSpan[] = [];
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

  update(spans: readonly ExtendedHoursSpan[]): void {
    if (plainDataEqual(this.spans, spans)) return;
    this.spans = spans;
    this.host?.requestUpdate();
  }

  private draw(target: RenderTarget): void {
    const { host, spans } = this;
    if (!host || spans.length === 0) return;
    const timeScale = host.chart.timeScale();
    const visible = timeScale.getVisibleLogicalRange();
    if (!visible) return;
    const indexOf = (time: number) => timeScale.timeToIndex(time as Time, false) as number | null;
    // A 4h chart holds a thousand spans; start at the first one in view.
    let first = 0;
    for (let end = spans.length; first < end;) {
      const middle = (first + end) >> 1;
      const index = indexOf(spans[middle].to);
      if (index != null && index < visible.from - 1) first = middle + 1;
      else end = middle;
    }
    target.useBitmapCoordinateSpace(({ context, bitmapSize, horizontalPixelRatio }) => {
      const half = timeScale.options().barSpacing / 2;
      const edge = (index: number, offset: number) => {
        const x = timeScale.logicalToCoordinate(index as Logical);
        return x == null ? null : Math.round((x + offset) * horizontalPixelRatio);
      };
      context.save();
      for (let i = first; i < spans.length; i += 1) {
        const from = indexOf(spans[i].from);
        const to = indexOf(spans[i].to);
        if (from == null || to == null) continue;
        if (from > visible.to + 1) break;
        const left = edge(from, -half);
        const right = edge(to, half);
        if (left == null || right == null) continue;
        context.fillStyle = EXTENDED_HOURS_FILL[spans[i].phase];
        context.fillRect(left, 0, right - left, bitmapSize.height);
      }
      context.restore();
    });
  }
}

export const syncExtendedHoursPrimitives = panePrimitiveSync<readonly ExtendedHoursSpan[]>(
  () => new ExtendedHoursPrimitive(),
  (spans) => spans.length > 0,
);
