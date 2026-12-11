/**
 * How alert lines are painted on every chart, set from the alert line's
 * right-click menu like tradingview.com (measured 2026-12-11): "Alert lines"
 * (checkbox) shows or hides the dashed line across the pane, keeping only the
 * axis mark; "Change alerts color…" recolours every alert line. `color: null`
 * keeps the theme colour (#dbdbdb dark, #000000 light).
 *
 * Stored in the chart settings document (`alertLineDisplay`), synced with the
 * account like the other chart preferences.
 */
export interface AlertLineDisplay {
  lines: boolean;
  color: string | null;
}

export const DEFAULT_ALERT_LINE_DISPLAY: AlertLineDisplay = Object.freeze({
  lines: true,
  color: null,
});

const CSS_COLOR = /^(#[0-9a-f]{3,8}|rgba?\(\s*[\d.\s,%]+\))$/i;

export function decodeAlertLineDisplay(raw: unknown): AlertLineDisplay {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_ALERT_LINE_DISPLAY };
  }
  const value = raw as Record<string, unknown>;
  const color =
    typeof value.color === "string" && CSS_COLOR.test(value.color.trim())
      ? value.color.trim()
      : null;
  return {
    lines: typeof value.lines === "boolean" ? value.lines : DEFAULT_ALERT_LINE_DISPLAY.lines,
    color,
  };
}
