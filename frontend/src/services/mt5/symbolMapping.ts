import type { Mt5SymbolInfo } from "@/types/mt5";
import type { MarketSymbol } from "@/types";
import { getMarketSymbol } from "@/services/market-data/symbols";

/** Fallback symbol info from the registry and the wall clock (not for render code). */
export function getDefaultMt5SymbolInfo(symbol: string): Mt5SymbolInfo {
  return defaultMt5SymbolInfo(symbol, getMarketSymbol(symbol), Date.now());
}

/**
 * Fallback MT5 symbol info for a chart symbol MT5 has not described yet, from
 * its catalog entry. Pure: render code passes `useMarketSymbol(symbol)`.
 */
export function defaultMt5SymbolInfo(
  symbol: string,
  market: MarketSymbol | undefined,
  updatedAt: number,
): Mt5SymbolInfo {
  const id = symbol.trim().toUpperCase();
  const digits = market?.pricePrecision ?? 2;
  const tickSize = market?.tickSize ?? 10 ** -Math.max(digits, 0);

  return {
    chartSymbol: id || symbol,
    brokerSymbol: market?.providerSymbol ?? (id || symbol),
    digits,
    point: tickSize,
    lotStep: 0.01,
    minLot: 0.01,
    maxLot: 100,
    tickSize,
    tickValue: 1,
    tradeMode: "full",
    updatedAt,
  };
}

export function isVolumeOnStep(volume: number, lotStep: number): boolean {
  if (!Number.isFinite(volume) || !Number.isFinite(lotStep) || lotStep <= 0) {
    return false;
  }
  const steps = volume / lotStep;
  return Math.abs(steps - Math.round(steps)) < 1e-8;
}
