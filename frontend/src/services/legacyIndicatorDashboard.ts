import type { IndicatorResult, IndicatorTable, IndicatorTableCell } from "@/types/indicators";

/**
 * Until 2026-12-22 the backend sent only the first table of a script, as rows
 * of a label and a value. A page can meet such a backend: it is deployed on its
 * own, later than the page.
 */
export interface LegacyIndicatorDashboard {
  key: string;
  title: string;
  subtitle?: string;
  /** "Top Right", "Bottom Left", ... */
  position?: string;
  /** "Tiny", "Small" or "Normal". */
  textSize?: string;
  rows: { label: string; value: string; valueColor?: string }[];
}

const BACKGROUND = "#1e222d";
const LINES = "#373a46";

function dashboardTable(dashboard: LegacyIndicatorDashboard): IndicatorTable {
  const textSize = dashboard.textSize?.toLowerCase() ?? "small";
  const size = textSize === "normal" ? {} : { size: textSize };
  const row = (index: number, label: string, value: string, labelColor: string, valueColor: string): IndicatorTableCell[] => [
    { column: 0, row: index, text: label, color: labelColor, align: "left", ...size },
    { column: 1, row: index, text: value, color: valueColor, align: "right", ...size },
  ];
  return {
    key: dashboard.key,
    position: dashboard.position?.toLowerCase().replace(" ", "_") ?? "top_right",
    columns: 2,
    rows: dashboard.rows.length + 1,
    backgroundColor: BACKGROUND,
    frameColor: LINES,
    frameWidth: 1,
    borderColor: LINES,
    borderWidth: 1,
    cells: [
      ...row(0, dashboard.title, dashboard.subtitle ?? "", "#67e8f9", "#9ca3af"),
      ...dashboard.rows.flatMap((item, index) =>
        row(index + 1, item.label, item.value, "#d1d5db", item.valueColor ?? "#ffffff")),
    ],
  };
}

/** `result` with its dashboard as a table; the same object when it has none. */
export function withoutLegacyDashboard(
  result: IndicatorResult & { dashboard?: LegacyIndicatorDashboard },
): IndicatorResult {
  if (!result.dashboard) return result;
  const { dashboard, ...rest } = result;
  return { ...rest, tables: [...(rest.tables ?? []), dashboardTable(dashboard)] };
}
