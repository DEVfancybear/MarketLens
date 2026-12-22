import type { IPanePrimitivePaneView, IPrimitivePaneRenderer, PaneAttachedParameter, Time } from "lightweight-charts";

import { EXTENDED_HOURS_FILL, type ExtendedHoursSpan } from "@/services/market-data/extendedHours";
import { panePrimitiveSync, type UpdatablePanePrimitive } from "./panePrimitives";
import { plainDataEqual } from "./plainDataEqual";
import { paintTimeStrips } from "./timeStrips";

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
    if (!this.host) return;
    paintTimeStrips(target, this.host.chart.timeScale(), {
      items: this.spans,
      from: (span) => span.from,
      to: (span) => span.to,
      color: (span) => EXTENDED_HOURS_FILL[span.phase],
    });
  }
}

export const syncExtendedHoursPrimitives = panePrimitiveSync<readonly ExtendedHoursSpan[]>(
  () => new ExtendedHoursPrimitive(),
  (spans) => spans.length > 0,
);
