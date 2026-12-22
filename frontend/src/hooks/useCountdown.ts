"use client";
import { useEffect, useState } from "react";
import { nextBarCloseTime } from "@/components/chart/countdownModel";
import { formatCountdown } from "@/components/chart/countdownPresentation";
import type { DailySession } from "@/services/market-data/dailyChange";
import { countdownClockNow } from "@/services/market-data/mt5SessionStatus";
import type { MarketSessionStatus, Timeframe } from "@/types";

/**
 * TradingView-style countdown anchored to the current candle's UTC open time.
 * The source anchor keeps broker-defined daily and weekly sessions aligned,
 * while the countdown model handles monthly bars as calendar months.
 */
export function useCountdown(
  tf: Timeframe,
  barOpenTime?: number | null,
  sessionStatus?: MarketSessionStatus | null,
  /** The symbol's trading day; bars of a day and longer end with its last close. */
  tradingSession?: DailySession | null,
): string | null {
  const [countdown, setCountdown] = useState<string | null>(null);

  useEffect(() => {
    const tick = () => {
      const now = countdownClockNow(sessionStatus, Date.now() / 1000);
      const boundary = nextBarCloseTime(tf, now, barOpenTime, tradingSession);
      setCountdown(boundary == null ? null : formatCountdown(Math.ceil(boundary - now)));
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [barOpenTime, sessionStatus, tf, tradingSession]);

  return countdown;
}
