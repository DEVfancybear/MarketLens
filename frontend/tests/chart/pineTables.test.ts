import assert from "node:assert/strict";
import test from "node:test";
import type { IndicatorTable } from "../../src/types/indicators";
import { followsPaneSize, layoutPineTable, placePineTable, type TableView } from "../../src/components/chart/pineTableLayout";
import { withoutLegacyDashboard, type LegacyIndicatorDashboard } from "../../src/services/legacyIndicatorDashboard";

// Expected values follow tradingview.com's own painter, run beside ours on 420
// random tables on 2026-12-22 (docs/ARCHITECTURE.md, "Indicator runtime").
const measure = (line: string, _look: unknown, px: number) => (line.length * px) / 2;
const view: TableView = { width: 820, height: 420, horizontalPixelRatio: 1, verticalPixelRatio: 1 };
const table = (rest: Partial<IndicatorTable>): IndicatorTable => ({ key: "t", position: "top_right", columns: 1, rows: 1, cells: [], ...rest });
const boxes = (result: ReturnType<typeof layoutPineTable>) => result.cells.map(({ x, y, width, height }) => [x, y, width, height]);

test("a cell is as large as its text, a column as wide as its widest cell", () => {
  const layout = layoutPineTable(table({
    columns: 2, rows: 2,
    cells: [
      { column: 0, row: 0, text: "abcd", size: "small" },
      { column: 1, row: 0, text: "ab\nabcdef", size: "18" },
      { column: 0, row: 1, text: "abcdefgh", size: "small" },
      { column: 1, row: 1, text: "a", size: "auto" },
    ],
  }), view, measure);
  // Text at half its size per letter and a third of its size on every side.
  assert.deepEqual(boxes(layout), [[0, 0, 47, 48], [47, 0, 66, 48], [0, 48, 47, 24], [47, 48, 66, 24]]);
  assert.deepEqual([layout.width, layout.height, layout.borders.length], [113, 72, 0]);
});

test("width and height are per cent of the pane without its margins", () => {
  const sized = table({ cells: [{ column: 0, row: 0, text: "a", width: 25, height: 10 }] });
  assert.deepEqual(boxes(layoutPineTable(sized, view, measure)), [[0, 0, 200, 40]]);
  assert.deepEqual(boxes(layoutPineTable(sized, { ...view, horizontalPixelRatio: 2, verticalPixelRatio: 2 }, measure)), [[0, 0, 400, 80]]);
  assert.equal(followsPaneSize(sized), true);
  assert.equal(followsPaneSize(table({ cells: [{ column: 0, row: 0, text: "a" }] })), false);
});

test("a merged cell covers its columns and rows, with borders between the cells only", () => {
  const layout = layoutPineTable(table({
    columns: 2, rows: 2, borderWidth: 2, frameWidth: 3,
    cells: [
      { column: 0, row: 0, columnSpan: 2, width: 50, height: 10 },
      { column: 0, row: 1, width: 10, height: 10 },
      { column: 1, row: 1, width: 10, height: 10 },
    ],
  }), view, measure);
  assert.deepEqual(boxes(layout), [[0, 0, 400, 40], [0, 42, 80, 40], [82, 42, 318, 40]]);
  assert.deepEqual(layout.borders, [
    { x: 0, y: 40, width: 400, height: 2 },
    { x: 80, y: 42, width: 2, height: 40 },
  ]);
  assert.deepEqual(layout.frame, { x: 3, y: 3 });
});

test("the nine positions keep a margin to the pane", () => {
  const layout = layoutPineTable(table({ cells: [{ column: 0, row: 0, width: 25, height: 10 }] }), view, measure);
  assert.deepEqual(["top_left", "middle_center", "bottom_right"].map((position) => {
    const { x, y } = placePineTable(position, layout, view);
    return [x, y];
  }), [[10, 10], [310, 190], [610, 370]]);
});

test("the dashboard of an older backend is shown as a table", () => {
  const series: never[] = [];
  const dashboard: LegacyIndicatorDashboard = {
    key: "d", title: "Stats", subtitle: "1H", position: "Bottom Left", textSize: "Normal",
    rows: [{ label: "Trend", value: "Up", valueColor: "#00ff00" }, { label: "Bars", value: "5" }],
  };
  const { tables, ...rest } = withoutLegacyDashboard({ id: "x", series, dashboard });
  assert.deepEqual(rest, { id: "x", series });
  assert.equal(tables?.length, 1);
  assert.deepEqual([tables![0].position, tables![0].columns, tables![0].rows], ["bottom_left", 2, 3]);
  assert.deepEqual(tables![0].cells.map(({ column, row, text }) => [column, row, text]), [
    [0, 0, "Stats"], [1, 0, "1H"], [0, 1, "Trend"], [1, 1, "Up"], [0, 2, "Bars"], [1, 2, "5"],
  ]);
  assert.equal(tables![0].cells[3].color, "#00ff00");
  const current = { id: "x", series, tables: [] };
  assert.equal(withoutLegacyDashboard(current), current);
});
