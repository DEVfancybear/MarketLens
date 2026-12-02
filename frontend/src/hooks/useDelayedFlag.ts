import { useEffect, useState } from "react";

/**
 * `true` only after `value` has stayed true for `delayMs`; drops to `false`
 * immediately. Keeps fast loads (cached or quick fetches) from flashing a
 * loading indicator, the way TradingView switches intervals.
 */
export function useDelayedFlag(value: boolean, delayMs: number): boolean {
  const [delayed, setDelayed] = useState(false);
  useEffect(() => {
    if (!value) {
      setDelayed(false);
      return;
    }
    const timer = window.setTimeout(() => setDelayed(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [delayMs, value]);
  return value && delayed;
}
