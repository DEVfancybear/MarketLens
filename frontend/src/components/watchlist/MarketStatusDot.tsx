"use client";
import { useAtomValue } from "jotai";
import { MARKET_STATUS_LABELS, marketStatusAtom } from "@/store/marketStatusStore";

/** TradingView's dot after a listed symbol whose regular market is not open. */
export function MarketStatusDot({ symbol }: { symbol: string }) {
  const status = useAtomValue(marketStatusAtom(symbol));
  if (!status || status === "open") return null;
  const label = MARKET_STATUS_LABELS[status];
  return (
    <span
      key={status}
      className="wl-status-dot"
      data-status={status}
      role="img"
      aria-label={label}
      title={label}
    />
  );
}
