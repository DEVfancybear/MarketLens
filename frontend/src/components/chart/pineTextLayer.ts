import type { ISeriesApi, SeriesType } from "lightweight-charts";
import type { IndicatorTextLayer } from "./indicatorTextLayer";
import { PineLabelPrimitive } from "./pineLabelPrimitive";
import { PineTablePrimitive } from "./pineTablePrimitive";
import type { PineTooltip } from "./pineTooltip";

type Series = ISeriesApi<SeriesType>;

/** Paints the labels and, over them, the tables of an indicator on its last series. */
export class PineTextLayer {
  private readonly labels = new PineLabelPrimitive();
  private readonly tables = new PineTablePrimitive();

  constructor(private readonly series: Series) {
    series.attachPrimitive(this.labels);
    series.attachPrimitive(this.tables);
  }

  /** `scale`: see PineLabelPrimitive. */
  update({ labels, tables }: IndicatorTextLayer, scale: Series | null): void {
    this.labels.update(labels, scale);
    this.tables.update(tables);
  }

  clear(): void {
    this.update({ labels: [], tables: [] }, null);
  }

  hasTooltips(): boolean {
    return this.labels.hasTooltips || this.tables.hasTooltips;
  }

  /** The tooltip at a point of the window, with its place there. */
  tooltipAt(clientX: number, clientY: number): PineTooltip | null {
    const plot = this.series.getPane().getHTMLElement()?.children[1]?.getBoundingClientRect();
    if (!plot || clientX < plot.left || clientX >= plot.right || clientY < plot.top || clientY >= plot.bottom) return null;
    const x = clientX - plot.left;
    const y = clientY - plot.top;
    const tooltip = this.tables.tooltipAt(x, y) ?? this.labels.tooltipAt(x, y);
    return tooltip && { ...tooltip, x: tooltip.x + plot.left, y: tooltip.y + plot.top };
  }

  /** For the browser tests. */
  drawn(): IndicatorTextLayer {
    return { labels: this.labels.drawn(), tables: this.tables.drawn() };
  }
}
