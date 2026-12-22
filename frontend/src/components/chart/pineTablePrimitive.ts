import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";
import type { IndicatorTable } from "@/types/indicators";
import { incrementChartPerformanceCounter } from "../../services/chartPerformanceProbe";
import { plainDataEqual } from "./plainDataEqual";
import { repaintPane } from "./pineProjection";
import {
  followsPaneSize,
  layoutPineTable,
  placePineTable,
  tableTextPx,
  type TableCellBox,
  type TableLayout,
  type TableView,
} from "./pineTableLayout";
import type { PineTooltip } from "./pineTooltip";
import { measurePineText, pineFont, pineTextLines, type MeasurePineText } from "./pineText";

type RenderTarget = Parameters<IPrimitivePaneRenderer["draw"]>[0];
type Ratios = Pick<TableView, "horizontalPixelRatio" | "verticalPixelRatio">;

/** Paints a table with the top left corner of its cells at the origin, in device px. */
export function paintPineTable(
  context: CanvasRenderingContext2D,
  table: IndicatorTable,
  layout: TableLayout,
  ratios: Ratios,
  measure: MeasurePineText = measurePineText,
): void {
  const { width, height, frame, cells, borders } = layout;
  if (table.backgroundColor) {
    context.fillStyle = table.backgroundColor;
    context.fillRect(0, 0, width, height);
  }
  for (const { cell, x, y, width: cellWidth, height: cellHeight } of cells) {
    if (!cell.backgroundColor) continue;
    context.fillStyle = cell.backgroundColor;
    context.fillRect(x, y, cellWidth, cellHeight);
  }
  for (const box of cells) if (box.cell.text && box.cell.color) paintCellText(context, box, ratios, measure);
  if (table.borderColor) {
    context.fillStyle = table.borderColor;
    for (const line of borders) context.fillRect(line.x, line.y, line.width, line.height);
  }
  if (table.frameColor && frame.x > 0) {
    context.fillStyle = table.frameColor;
    context.fillRect(-frame.x, -frame.y, width + 2 * frame.x, frame.y);
    context.fillRect(-frame.x, height, width + 2 * frame.x, frame.y);
    context.fillRect(-frame.x, 0, frame.x, height);
    context.fillRect(width, 0, frame.x, height);
  }
}

/** The text of a cell, a third of its size away from the edges, cut at the cell's edges. */
function paintCellText(
  context: CanvasRenderingContext2D,
  box: TableCellBox,
  { horizontalPixelRatio, verticalPixelRatio }: Ratios,
  measure: MeasurePineText,
): void {
  const { cell } = box;
  const px = tableTextPx(cell);
  const lines = pineTextLines(cell.text!);
  const padding = px / 3;
  const x = box.x / horizontalPixelRatio;
  const y = box.y / verticalPixelRatio;
  const width = box.width / horizontalPixelRatio;
  const height = box.height / verticalPixelRatio;
  const wide = Math.round(Math.max(...lines.map((line) => measure(line, cell, px))) + 2 * padding);
  const textWidth = wide + (wide % 2);
  const textHeight = px * lines.length + 2 * padding;
  let left = x + width / 2 - textWidth / 2;
  let start = textWidth / 2;
  if (cell.align === "left") {
    left = x;
    start = padding;
  } else if (cell.align === "right") {
    left = x + width - 1 - textWidth;
    start = textWidth - padding;
  }
  let top = y + height / 2 - textHeight / 2;
  if (cell.valign === "top") top = y;
  else if (cell.valign === "bottom") top = y + height - 1 - textHeight;

  context.save();
  context.beginPath();
  context.rect(box.x, box.y, box.width, box.height);
  context.clip();
  context.scale(horizontalPixelRatio, verticalPixelRatio);
  context.font = pineFont(cell, px);
  context.fillStyle = cell.color!;
  context.textBaseline = "middle";
  context.textAlign = cell.align ?? "center";
  const textX = (Math.round(left * horizontalPixelRatio) + Math.round(start * horizontalPixelRatio)) / horizontalPixelRatio;
  // Middle of the first line; the font's middle lies a little above that of its box.
  const textY = (Math.round(top * verticalPixelRatio) +
    Math.round((padding + 0.55 * px) * verticalPixelRatio)) / verticalPixelRatio;
  lines.forEach((line, index) => context.fillText(line, textX, textY + index * px));
  context.restore();
}

/** A table as a picture, kept until the table or its pane changes. */
interface PaintedTable {
  view: TableView;
  layout: TableLayout;
  /** null for a table that takes no room. */
  image: HTMLCanvasElement | null;
}

/** The widest side a browser canvas has everywhere. */
const MAX_IMAGE_SIDE = 8192;

function paintTableImage(table: IndicatorTable, view: TableView): PaintedTable {
  const layout = layoutPineTable(table, view, measurePineText);
  const { frame } = layout;
  const width = Math.min(MAX_IMAGE_SIDE, layout.width + 2 * frame.x);
  const height = Math.min(MAX_IMAGE_SIDE, layout.height + 2 * frame.y);
  if (layout.width <= 0 || layout.height <= 0) return { view, layout, image: null };
  const image = document.createElement("canvas");
  image.width = width;
  image.height = height;
  const context = image.getContext("2d");
  if (!context) return { view, layout, image: null };
  incrementChartPerformanceCounter("pine.table.painted");
  context.translate(frame.x, frame.y);
  paintPineTable(context, table, layout, view);
  return { view, layout, image };
}

function sameView(table: IndicatorTable, a: TableView, b: TableView): boolean {
  return a.horizontalPixelRatio === b.horizontalPixelRatio && a.verticalPixelRatio === b.verticalPixelRatio &&
    ((a.width === b.width && a.height === b.height) || !followsPaneSize(table));
}

/**
 * The tables of a Pine script, over its plots, labels and boxes. A table is
 * painted once into a picture; a frame of the chart only copies it, and a tick
 * paints anew the tables whose cells changed.
 */
export class PineTablePrimitive implements ISeriesPrimitive<Time> {
  private host: SeriesAttachedParameter<Time> | null = null;
  private tables: readonly IndicatorTable[] = [];
  private pictures = new Map<IndicatorTable, PaintedTable>();
  private drawnView: TableView | null = null;
  hasTooltips = false;
  private readonly renderer: IPrimitivePaneRenderer = { draw: (target) => this.draw(target) };
  private readonly views: readonly IPrimitivePaneView[] = [{ renderer: () => this.renderer }];

  attached(param: SeriesAttachedParameter<Time>): void {
    this.host = param;
  }

  detached(): void {
    this.host = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  update(tables: readonly IndicatorTable[]): void {
    const previous = this.tables;
    if (tables === previous) return;
    const next = tables.map((table) => previous.find((old) => old.key === table.key && plainDataEqual(old, table)) ?? table);
    if (next.length === previous.length && next.every((table, index) => table === previous[index])) return;
    this.tables = next;
    this.hasTooltips = next.some((table) => table.cells.some((cell) => cell.tooltip));
    this.pictures = new Map([...this.pictures].filter(([table]) => next.includes(table)));
    if (this.host) repaintPane(this.host);
  }

  drawn(): readonly IndicatorTable[] {
    return this.tables;
  }

  /** The tooltip of the cell at a point of the pane. */
  tooltipAt(x: number, y: number): PineTooltip | null {
    const view = this.drawnView;
    if (!view) return null;
    const { horizontalPixelRatio, verticalPixelRatio } = view;
    for (let index = this.tables.length - 1; index >= 0; index -= 1) {
      const table = this.tables[index];
      const layout = this.pictures.get(table)?.layout;
      if (!layout) continue;
      const origin = placePineTable(table.position, layout, view);
      const at = { x: x * horizontalPixelRatio - origin.x, y: y * verticalPixelRatio - origin.y };
      if (at.x < 0 || at.y < 0 || at.x > layout.width || at.y > layout.height) continue;
      const box = layout.cells.find((cell) =>
        at.x >= cell.x && at.x <= cell.x + cell.width && at.y >= cell.y && at.y <= cell.y + cell.height);
      return box?.cell.tooltip ? {
        text: box.cell.tooltip,
        x: (origin.x + box.x) / horizontalPixelRatio,
        y: (origin.y + box.y) / verticalPixelRatio,
        width: box.width / horizontalPixelRatio,
        height: box.height / verticalPixelRatio,
      } : null;
    }
    return null;
  }


  private draw(target: RenderTarget): void {
    if (this.tables.length === 0) return;
    target.useBitmapCoordinateSpace(({ context, mediaSize, horizontalPixelRatio, verticalPixelRatio }) => {
      const view = { width: mediaSize.width, height: mediaSize.height, horizontalPixelRatio, verticalPixelRatio };
      this.drawnView = view;
      for (const table of this.tables) {
        let picture = this.pictures.get(table);
        if (!picture || !sameView(table, picture.view, view)) {
          picture = paintTableImage(table, view);
          this.pictures.set(table, picture);
        }
        if (!picture.image) continue;
        const { x, y } = placePineTable(table.position, picture.layout, view);
        context.drawImage(picture.image, x - picture.layout.frame.x, y - picture.layout.frame.y);
      }
    });
  }
}
