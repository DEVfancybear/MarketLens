package brokerfeed

import (
	"time"

	"github.com/marketlens/backend/internal/marketfeed"
)

// The candle cache keeps a series' forming bar as MT5's last rates read left
// it, while the tick stream keeps moving. A latest window served from memory
// is current by bar (it holds the bar of the newest tick) but its close could
// trail the stream by minutes (BTCUSDm on production: 46,222 served, 46,437
// streamed), so a chart opened on it painted the old close and jumped on its
// first refresh. Ticks are the same broker clock as bar times, in seconds.

// withStreamedTick returns the window with the symbol's newest streamed tick
// folded into its forming bar. The cache itself is not modified.
func (s *Service) withStreamedTick(symbol, timeframe string, candles []Candle) []Candle {
	s.mu.RLock()
	tick, ok := s.ticks[symbol]
	s.mu.RUnlock()
	if !ok {
		return candles
	}
	return withLatestTick(candles, tick, timeframe)
}

// withLatestTick folds the tick's Bid (the chart price of MT5 bars) into the
// last bar when the tick falls inside it. Volume is left alone: MT5 counts
// ticks, and the bar's count already includes this one or the next refresh
// brings it.
func withLatestTick(candles []Candle, tick Tick, timeframe string) []Candle {
	if len(candles) == 0 || tick.Bid <= 0 || tick.Timestamp <= 0 {
		return candles
	}
	last := candles[len(candles)-1]
	if tick.Timestamp < last.Time || !tickInBar(timeframe, last.Time, tick.Timestamp) {
		return candles
	}
	out := append([]Candle(nil), candles...)
	bar := &out[len(out)-1]
	bar.Close = tick.Bid
	if tick.Bid > bar.High {
		bar.High = tick.Bid
	}
	if tick.Bid < bar.Low {
		bar.Low = tick.Bid
	}
	return out
}

// tickInBar reports whether a tick at tickTime belongs to the bar opened at
// open. Monthly bars follow the calendar; the others have a fixed length.
func tickInBar(timeframe string, open, tickTime int64) bool {
	if timeframe == "1M" {
		start := time.Unix(open, 0).UTC()
		next := time.Date(start.Year(), start.Month()+1, 1, 0, 0, 0, 0, time.UTC)
		return tickTime < next.Unix()
	}
	seconds := marketfeed.TimeframeSeconds(timeframe)
	return seconds > 0 && tickTime < open+seconds
}
