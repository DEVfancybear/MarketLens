export const APP_TITLE = "MarketLens";

export interface DocumentTitleInput {
  /** Symbol as shown in the UI (e.g. "AUDUSDm"). */
  symbol: string;
  last?: number;
  changePct?: number;
  precision: number;
  /** Layout name; TradingView appends it only for a signed-in user. */
  layoutName?: string;
}

/**
 * TradingView's browser tab title (measured 2026-12-09):
 * anonymous "USDCHF 0.85556 ▼ −0.04%", signed in
 * "AUDUSD 0.65912 ▲ +0.18% Unnamed". The sign is U+2212 for a fall; the
 * change is the daily change of the active chart's symbol.
 */
export function formatDocumentTitle(input: DocumentTitleInput): string {
  const parts: string[] = [];
  if (input.symbol) parts.push(input.symbol);
  if (input.last !== undefined && Number.isFinite(input.last) && input.last > 0) {
    parts.push(
      input.last.toLocaleString("en-US", {
        minimumFractionDigits: input.precision,
        maximumFractionDigits: input.precision,
      }),
    );
    const pct = input.changePct;
    if (pct !== undefined && Number.isFinite(pct)) {
      const rounded = Number(pct.toFixed(2));
      if (rounded > 0) parts.push(`▲ +${rounded.toFixed(2)}%`);
      else if (rounded < 0) parts.push(`▼ −${Math.abs(rounded).toFixed(2)}%`);
      else parts.push("0.00%");
    }
  }
  if (input.layoutName) parts.push(input.layoutName);
  return parts.length > 0 ? parts.join(" ") : APP_TITLE;
}
