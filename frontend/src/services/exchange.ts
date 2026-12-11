import type { MarketSymbol } from '@/types';

/**
 * Presentational mapping from a symbol to a TradingView-style contract tag.
 * Display-only — no effect on trading logic. (Exchange name now comes directly
 * from the registry's `MarketSymbol.exchange`.) Binance pairs come from the
 * spot market (TradingView tags BINANCE:BTCUSDT "spot"); broker crypto CFDs
 * keep "Perpetual".
 */
export function contractTagOf(symbol: Pick<MarketSymbol, 'assetClass' | 'provider'>): string {
  if (symbol.provider === 'binance') return 'Spot';
  if (symbol.provider === 'binance-futures') return 'Perpetual';
  switch (symbol.assetClass) {
    case 'crypto': return 'Perpetual';
    case 'forex': return 'Spot';
    case 'metal': return 'Spot';
    case 'commodity': return 'CFD';
    case 'index': return 'Index';
    case 'stock': return 'Equity';
    default: return '';
  }
}
