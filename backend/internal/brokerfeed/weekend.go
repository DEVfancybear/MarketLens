package brokerfeed

import (
	"time"

	"github.com/marketlens/backend/internal/marketfeed"
)

// FXCM quotes a little before its market opens: production 2026-12-22 held an
// EURUSD day of Saturday 12 December with 23 ticks and hours of Sunday 20:00 UTC.
// TradingView's FX:EURUSD has no such bars, on 1D and on 1H: the week starts at
// 17:00 New York on Sunday and ends there on Friday. The cache keeps what the
// feed sent, so its coverage stays exact; only what is served leaves them out.

// openMarketCandles drops the bars that open while the market is closed for the
// weekend. MT5 has none, and crypto trades through it. Weeks are built from the
// days that are left (sessionBarsOf).
func (s *Service) openMarketCandles(symbol, timeframe string, candles []Candle) []Candle {
	if s.cfg.Feed == "mt5" || len(candles) == 0 || marketfeed.TimeframeSeconds(timeframe) > 86400 {
		return candles
	}
	s.mu.RLock()
	item, found := catalogSymbolLocked(symbol, s.symbols)
	s.mu.RUnlock()
	if !found || !newYorkTradingDay(item) {
		return candles
	}
	out := make([]Candle, 0, len(candles))
	for _, bar := range candles {
		if !newYorkWeekend(bar.Time) {
			out = append(out, bar)
		}
	}
	return out
}

// newYorkWeekend reports whether `seconds` lies between Friday's and Sunday's
// 17:00 New York.
func newYorkWeekend(seconds int64) bool {
	// Friday 17:00 New York is 21:00 or 22:00 UTC, Sunday's the same.
	switch time.Unix(seconds, 0).UTC().Weekday() {
	case time.Friday, time.Saturday, time.Sunday:
	default:
		return false
	}
	local := time.Unix(seconds, 0).In(marketfeed.NewYorkLocation)
	switch local.Weekday() {
	case time.Friday:
		return local.Hour() >= 17
	case time.Saturday:
		return true
	case time.Sunday:
		return local.Hour() < 17
	default:
		return false
	}
}
