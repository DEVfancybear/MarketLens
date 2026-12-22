import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";
import { paintTimeStrips } from "./timeStrips";

type RenderTarget = Parameters<IPrimitivePaneRenderer["draw"]>[0];

interface PineBackgroundPoint {
  time: Time;
  color?: string;
}

/**
 * Pine's bgcolor(): every bar with a colour paints its strip of the pane, under
 * the grid. The host line series is invisible and carries the points.
 */
export class PineBackgroundPrimitive implements ISeriesPrimitive<Time> {
  private host: SeriesAttachedParameter<Time> | null = null;
  private points: readonly PineBackgroundPoint[] = [];
  private color = "";
  private readonly renderer: IPrimitivePaneRenderer = {
    draw: (target) => this.draw(target),
  };
  private readonly views: readonly IPrimitivePaneView[] = [
    { zOrder: () => "bottom", renderer: () => this.renderer },
  ];

  attached(param: SeriesAttachedParameter<Time>): void {
    this.host = param;
  }

  detached(): void {
    this.host = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  /** The series write that carries new points repaints the pane; a new colour alone does not. */
  update(points: readonly PineBackgroundPoint[], color: string): void {
    const restyled = color !== this.color || (points.length === 0) !== (this.points.length === 0);
    this.points = points;
    this.color = color;
    if (restyled) this.host?.requestUpdate();
  }

  private draw(target: RenderTarget): void {
    if (!this.host) return;
    paintTimeStrips(target, this.host.chart.timeScale(), {
      items: this.points,
      from: (point) => Number(point.time),
      to: (point) => Number(point.time),
      color: (point) => point.color ?? this.color,
    });
  }
}
