import type { IndicatorTable, IndicatorTableCell } from "@/types/indicators";
import { pineTextLines, pineTextPx, type MeasurePineText } from "./pineText";

/** The pane a table stands in; the ratios turn its px into device px. */
export interface TableView {
  width: number;
  height: number;
  horizontalPixelRatio: number;
  verticalPixelRatio: number;
}

export interface TableRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TableCellBox extends TableRect {
  cell: IndicatorTableCell;
}

/** A table in device px, from the top left corner of its cells. The frame lies around it. */
export interface TableLayout {
  width: number;
  height: number;
  frame: { x: number; y: number };
  cells: TableCellBox[];
  borders: TableRect[];
}

/** Space between a table and the edges of its pane. */
const MARGIN = 10;
/** An undefined cell keeps this much of a column or row that has other cells. */
const UNDEFINED_WIDTH = 20;
const UNDEFINED_HEIGHT = 5;
const AUTO_TEXT_PX = 14;

export function tableTextPx(cell: IndicatorTableCell): number {
  return pineTextPx(cell.size) ?? AUTO_TEXT_PX;
}

function linePx(width: number, ratio: number): number {
  return width > 0 ? Math.max(1, Math.round(width * ratio)) : 0;
}

/** What a cell takes along one axis: columns or rows `start` to `end`. */
interface Slot {
  start: number;
  end: number;
  size: number;
  defined: boolean;
}

/**
 * Where the columns (or rows) start and end. A column is as wide as its widest
 * cell; a merged cell only widens the last column it covers. Borders lie
 * between the columns with cells, not around them.
 */
function placeTracks(slots: readonly Slot[], count: number, border: number): { starts: number[]; ends: number[] } {
  const closing: Slot[][] = Array.from({ length: count }, () => []);
  for (const slot of slots) closing[slot.end].push(slot);
  const starts = [0];
  const ends: number[] = [];
  let edge = 0;
  for (let track = 0; track < count; track += 1) {
    for (const slot of closing[track]) edge = Math.max(edge, starts[slot.start] + slot.size);
    ends.push(edge);
    starts.push(edge + (track < count - 1 && closing[track].some((slot) => slot.defined) ? border : 0));
  }
  return { starts, ends };
}

/** Pine's table as tradingview.com lays it out (measured 2026-12-22). */
export function layoutPineTable(table: IndicatorTable, view: TableView, measure: MeasurePineText): TableLayout {
  const { horizontalPixelRatio, verticalPixelRatio } = view;
  const borderWidth = table.borderWidth ?? 0;
  const border = { x: linePx(borderWidth, horizontalPixelRatio), y: linePx(borderWidth, verticalPixelRatio) };
  const spans = table.cells.map((cell) => ({
    cell,
    right: cell.column + (cell.columnSpan ?? 1) - 1,
    bottom: cell.row + (cell.rowSpan ?? 1) - 1,
  }));
  const columns = Math.max(0, ...spans.map((span) => span.right + 1));
  const rows = Math.max(0, ...spans.map((span) => span.bottom + 1));

  const defined = Array.from({ length: rows }, () => new Array<boolean>(columns).fill(false));
  for (const { cell, right, bottom } of spans) {
    for (let row = cell.row; row <= bottom; row += 1) defined[row].fill(true, cell.column, right + 1);
  }
  const undefinedSlots = (count: number, size: number, isDefined: (track: number) => { any: boolean; all: boolean }): Slot[] =>
    Array.from({ length: count }, (_, track) => {
      const { any, all } = isDefined(track);
      return all ? null : { start: track, end: track, size: any ? size : 0, defined: false };
    }).filter((slot) => slot !== null);

  const across = placeTracks([
    ...spans.map(({ cell, right }) => ({
      start: cell.column, end: right, defined: true,
      size: Math.ceil(cellWidth(cell, view.width, borderWidth, measure) * horizontalPixelRatio),
    })),
    ...undefinedSlots(columns, Math.max(1, Math.round(UNDEFINED_WIDTH * horizontalPixelRatio)), (column) => ({
      any: defined.some((row) => row[column]),
      all: rows >= (table.rows ?? rows) && defined.every((row) => row[column]),
    })),
  ], columns, border.x);
  const down = placeTracks([
    ...spans.map(({ cell, bottom }) => ({
      start: cell.row, end: bottom, defined: true,
      size: Math.ceil(cellHeight(cell, view.height, borderWidth) * verticalPixelRatio),
    })),
    ...undefinedSlots(rows, Math.max(1, Math.round(UNDEFINED_HEIGHT * verticalPixelRatio)), (row) => ({
      any: defined[row].some(Boolean),
      all: columns >= (table.columns ?? columns) && defined[row].every(Boolean),
    })),
  ], rows, border.y);

  const area = (column: number, row: number, right: number, bottom: number): TableRect => ({
    x: across.starts[column],
    y: down.starts[row],
    width: across.ends[right] - across.starts[column],
    height: down.ends[bottom] - down.starts[row],
  });
  const borders: TableRect[] = [];
  const addBorders = ({ x, y, width, height }: TableRect, right: number, bottom: number) => {
    if (height > 0 && bottom < rows - 1) {
      borders.push({ x, y: y + height, width: width + (right < columns - 1 ? border.x : 0), height: border.y });
    }
    if (width > 0 && height > 0 && right < columns - 1) borders.push({ x: x + width, y, width: border.x, height });
  };
  const cells = spans.map(({ cell, right, bottom }) => ({ cell, ...area(cell.column, cell.row, right, bottom) }));
  if (borderWidth > 0) {
    spans.forEach(({ right, bottom }, index) => addBorders(cells[index], right, bottom));
    defined.forEach((row, rowIndex) => row.forEach((isDefined, column) => {
      if (!isDefined) addBorders(area(column, rowIndex, column, rowIndex), column, rowIndex);
    }));
  }
  return {
    width: across.ends[columns - 1] ?? 0,
    height: down.ends[rows - 1] ?? 0,
    frame: { x: linePx(table.frameWidth ?? 0, horizontalPixelRatio), y: linePx(table.frameWidth ?? 0, verticalPixelRatio) },
    cells,
    borders,
  };
}

function cellWidth(cell: IndicatorTableCell, paneWidth: number, borderWidth: number, measure: MeasurePineText): number {
  if (cell.width) return ((paneWidth - 2 * MARGIN) * cell.width) / 100;
  if (!cell.text) return 0;
  const px = tableTextPx(cell);
  return Math.max(...pineTextLines(cell.text).map((line) => measure(line, cell, px))) + 2 * borderWidth + (2 * px) / 3;
}

function cellHeight(cell: IndicatorTableCell, paneHeight: number, borderWidth: number): number {
  if (cell.height) return ((paneHeight - 2 * MARGIN) * cell.height) / 100;
  if (!cell.text) return 0;
  return tableTextPx(cell) * (pineTextLines(cell.text).length + 2 / 3) + 2 * borderWidth;
}

/** Device px of the table's top left cell corner in its pane. */
export function placePineTable(position: string, layout: TableLayout, view: TableView): { x: number; y: number } {
  const [vertical, horizontal] = position.split("_");
  const place = (at: string, paneSize: number, size: number, ratio: number) => {
    const margin = Math.round(MARGIN * ratio);
    const pane = Math.round(paneSize * ratio);
    if (at === "top" || at === "left") return margin;
    if (at === "bottom" || at === "right") return pane - margin - size;
    return Math.round((pane - size) / 2);
  };
  return {
    x: place(horizontal, view.width, layout.width, view.horizontalPixelRatio),
    y: place(vertical, view.height, layout.height, view.verticalPixelRatio),
  };
}

/** Only a table with a cell sized in percent changes with its pane. */
export function followsPaneSize(table: IndicatorTable): boolean {
  return table.cells.some((cell) => cell.width || cell.height);
}
