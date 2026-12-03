import type { PositionInfoBlock } from "../../../../types/drawing";

/**
 * Long/Short label text from TradingView's info blocks (charting library,
 * 2026-12-03, every block toggled on its own):
 *   level label  "Target: 7.10 (2.030%) 710, Amount: 1250"
 *     - no price offset: "2.030% 710, Amount: 1250" (no name, no brackets)
 *     - only amount: "Amount: 1250"; nothing selected: no label
 *   middle label "Closed PnL: -7.10, Qty: 35" / "Risk/reward ratio: 1"
 *   compact      "7.10 (2.030%) 710 1250", "-7.10 ~ 35", "1"
 */
export interface PositionLevelValues {
  offset: string;
  percent: string;
  ticks: string;
  amount: string;
}

export function positionLevelText(
  side: "tp" | "sl",
  values: PositionLevelValues,
  blocks: ReadonlySet<PositionInfoBlock>,
  compact: boolean,
): string | null {
  const has = (key: "PriceOffset" | "PercentOffset" | "TickOffset" | "Amount") =>
    blocks.has(`${side}${key}` as PositionInfoBlock);
  const name = side === "tp" ? "Target" : "Stop";
  const head: string[] = [];
  if (has("PriceOffset")) head.push(compact ? values.offset : `${name}: ${values.offset}`);
  if (has("PercentOffset")) head.push(has("PriceOffset") ? `(${values.percent}%)` : `${values.percent}%`);
  if (has("TickOffset")) head.push(values.ticks);
  const amount = has("Amount") ? (compact ? values.amount : `Amount: ${values.amount}`) : null;
  if (compact) {
    const parts = amount ? [...head, amount] : head;
    return parts.length ? parts.join(" ") : null;
  }
  const parts = [head.join(" "), amount].filter((part): part is string => !!part);
  return parts.length ? parts.join(", ") : null;
}

export function positionMiddleLines(
  values: { closed: boolean; pnl: string; qty: string; riskReward: string },
  blocks: ReadonlySet<PositionInfoBlock>,
  compact: boolean,
): string[] {
  const first: string[] = [];
  if (blocks.has("openClosePL")) {
    first.push(compact ? values.pnl : `${values.closed ? "Closed" : "Open"} PnL: ${values.pnl}`);
  }
  if (blocks.has("qty")) first.push(compact ? values.qty : `Qty: ${values.qty}`);
  const lines: string[] = [];
  if (first.length) lines.push(first.join(compact ? " ~ " : ", "));
  if (blocks.has("riskRewardRatio")) {
    lines.push(compact ? values.riskReward : `Risk/reward ratio: ${values.riskReward}`);
  }
  return lines;
}
