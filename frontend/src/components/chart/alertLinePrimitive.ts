import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";

import { DEFAULT_ALERT_LINE_DISPLAY, type AlertLineDisplay } from "./alertLineDisplay";

type RenderTarget = Parameters<IPrimitivePaneRenderer["draw"]>[0];

/**
 * Price-alert line as tradingview.com paints it (measured 2026-12-03 on a
 * live USDCHF alert, dark theme, DPR 1):
 *  - pane: 1px line across the whole pane, dash 5 on / 6 off starting with a
 *    dash at x = 0, colour #DBDBDB;
 *  - price axis: no price label, only a small "▶" pointing into the axis,
 *    6px wide and 10px tall, flush with the axis' left edge;
 *  - hover: a pill centred in the pane (see `alertPillLayout`).
 */
export const ALERT_LINE_DASH: readonly [number, number] = [5, 6];
export const ALERT_AXIS_MARKER = { width: 6, halfHeight: 5 } as const;

export type AlertLineTheme = "dark" | "light";

export const ALERT_LINE_COLORS: Record<
  AlertLineTheme,
  { line: string; pillBackground: string; pillText: string; pillDivider: string }
> = {
  // Measured on tradingview.com (dark theme).
  dark: { line: "#dbdbdb", pillBackground: "#000000", pillText: "#dbdbdb", pillDivider: "#222222" },
  // Measured on tradingview.com (light theme, 2026-12-03): black dashed line, axis triangle,
  // pill border, text and trash divider on a white pill.
  light: { line: "#000000", pillBackground: "#ffffff", pillText: "#000000", pillDivider: "#000000" },
};

/** Line / axis-mark colour: the user's "Change alerts color…" pick, else the theme's. */
export function alertLineColor(theme: AlertLineTheme, display: AlertLineDisplay): string {
  return display.color ?? ALERT_LINE_COLORS[theme].line;
}

/** Inactive alerts keep their line but fade it so they read as stopped. */
const INACTIVE_ALPHA = 0.4;

export interface AlertLineSpec {
  id: string;
  price: number;
  enabled: boolean;
}

/** TradingView's sentence for the hover pill ("USDCHF Crossing 0.84816"). */
export const ALERT_PILL_CONDITION: Record<"above" | "below" | "crossUp" | "crossDown", string> = {
  above: "Greater Than",
  below: "Less Than",
  crossUp: "Crossing Up",
  crossDown: "Crossing Down",
};

export const ALERT_PILL = {
  height: 20,
  radius: 4,
  paddingX: 8,
  /** Gap between the text and the divider in front of the delete icon. */
  textGap: 8,
  /** Delete-icon cell right of the divider. */
  deleteWidth: 26,
  fontSize: 12,
} as const;

export interface AlertPillLayout {
  x: number;
  y: number;
  width: number;
  height: number;
  textX: number;
  dividerX: number;
  deleteX: number;
}

/**
 * Pill geometry: TradingView centres the pill horizontally in the pane (not
 * at the cursor) and vertically on the line; text starts 8px inside, a 1px
 * divider sits 8px after the text and the delete icon fills the last 26px.
 */
export function alertPillLayout(textWidth: number, paneWidth: number, lineY: number): AlertPillLayout {
  const textEnd = Math.round(ALERT_PILL.paddingX + textWidth + ALERT_PILL.textGap);
  // +1 for the divider column.
  const width = textEnd + 1 + ALERT_PILL.deleteWidth;
  const x = Math.round((paneWidth - width) / 2);
  // Measured: line row 451 → pill rows 442..461.
  const y = Math.round(lineY) - (ALERT_PILL.height / 2 - 1);
  return {
    x,
    y,
    width,
    height: ALERT_PILL.height,
    textX: x + ALERT_PILL.paddingX,
    dividerX: x + textEnd,
    deleteX: x + textEnd + 1,
  };
}

function sameLines(a: readonly AlertLineSpec[], b: readonly AlertLineSpec[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].id !== b[i].id || a[i].price !== b[i].price || a[i].enabled !== b[i].enabled) return false;
  }
  return true;
}

/**
 * One primitive per chart draws every visible alert line. Being a series
 * primitive, the lines follow pan/zoom/price-scale changes inside the chart's
 * own render pass; the owner only pushes the alert list (and drag prices).
 */
export class AlertLinePrimitive implements ISeriesPrimitive<Time> {
  private host: SeriesAttachedParameter<Time> | null = null;
  private lines: readonly AlertLineSpec[] = [];
  private theme: AlertLineTheme = "dark";
  private display: AlertLineDisplay = DEFAULT_ALERT_LINE_DISPLAY;
  private readonly paneRenderer: IPrimitivePaneRenderer = {
    draw: (target) => this.drawPane(target),
  };
  private readonly axisRenderer: IPrimitivePaneRenderer = {
    draw: (target) => this.drawAxis(target),
  };
  private readonly views: readonly IPrimitivePaneView[] = [
    { renderer: () => this.paneRenderer },
  ];
  private readonly axisViews: readonly IPrimitivePaneView[] = [
    { renderer: () => this.axisRenderer },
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

  priceAxisPaneViews(): readonly IPrimitivePaneView[] {
    return this.axisViews;
  }

  setLines(
    lines: readonly AlertLineSpec[],
    theme: AlertLineTheme,
    display: AlertLineDisplay = DEFAULT_ALERT_LINE_DISPLAY,
  ): void {
    if (
      theme === this.theme &&
      display.lines === this.display.lines &&
      display.color === this.display.color &&
      sameLines(lines, this.lines)
    ) return;
    this.lines = lines.slice();
    this.theme = theme;
    this.display = display;
    this.host?.requestUpdate();
  }

  private rows(verticalPixelRatio: number): Array<{ row: number; enabled: boolean }> {
    const series = this.host?.series;
    if (!series) return [];
    const out: Array<{ row: number; enabled: boolean }> = [];
    for (const line of this.lines) {
      const y = series.priceToCoordinate(line.price);
      if (y == null) continue;
      out.push({ row: Math.round(y * verticalPixelRatio), enabled: line.enabled });
    }
    return out;
  }

  private drawPane(target: RenderTarget): void {
    // "Alert lines" off: TradingView keeps only the mark on the price axis.
    if (this.lines.length === 0 || !this.display.lines) return;
    target.useBitmapCoordinateSpace(({ context, bitmapSize, horizontalPixelRatio, verticalPixelRatio }) => {
      const rows = this.rows(verticalPixelRatio);
      if (rows.length === 0) return;
      const width = Math.max(1, Math.floor(verticalPixelRatio));
      context.save();
      context.strokeStyle = alertLineColor(this.theme, this.display);
      context.lineWidth = width;
      context.setLineDash(ALERT_LINE_DASH.map((v) => Math.round(v * horizontalPixelRatio)));
      for (const { row, enabled } of rows) {
        const y = row + (width % 2 ? 0.5 : 0);
        context.globalAlpha = enabled ? 1 : INACTIVE_ALPHA;
        context.beginPath();
        context.moveTo(0, y);
        context.lineTo(bitmapSize.width, y);
        context.stroke();
      }
      context.restore();
    });
  }

  private drawAxis(target: RenderTarget): void {
    if (this.lines.length === 0) return;
    target.useBitmapCoordinateSpace(({ context, horizontalPixelRatio, verticalPixelRatio }) => {
      const rows = this.rows(verticalPixelRatio);
      if (rows.length === 0) return;
      // Measured: line on row 451 → marker covers rows 447..456 and columns
      // 1..6 of the axis, widest on rows 451/452 (centre at row + 1px).
      const left = horizontalPixelRatio;
      const w = ALERT_AXIS_MARKER.width * horizontalPixelRatio;
      const h = ALERT_AXIS_MARKER.halfHeight * verticalPixelRatio;
      context.save();
      context.fillStyle = alertLineColor(this.theme, this.display);
      for (const { row, enabled } of rows) {
        const yc = row + verticalPixelRatio;
        context.globalAlpha = enabled ? 1 : INACTIVE_ALPHA;
        context.beginPath();
        context.moveTo(left, yc - h);
        context.lineTo(left + w, yc);
        context.lineTo(left, yc + h);
        context.closePath();
        context.fill();
      }
      context.restore();
    });
  }
}
