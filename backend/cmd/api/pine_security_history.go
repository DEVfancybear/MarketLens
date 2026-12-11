package main

import (
	"context"

	"github.com/marketlens/backend/internal/mt5stream"
	"github.com/marketlens/backend/internal/pineruntime"
)

// mt5SecurityHistory feeds Pine request.security with older MT5 bars of the
// requested timeframe (pineruntime.SecurityHistory).
type mt5SecurityHistory struct {
	service *mt5stream.Service
}

func (h mt5SecurityHistory) SecurityBars(
	ctx context.Context, symbol string, timeframe pineruntime.SecurityTimeframe, before int64, count int,
) []pineruntime.Candle {
	name := mt5HistoryTimeframe(timeframe)
	if h.service == nil || name == "" {
		return nil
	}
	snapshot := h.service.History(ctx, symbol, name, count, before, false)
	if snapshot.LastError != "" {
		return nil
	}
	out := make([]pineruntime.Candle, 0, len(snapshot.Candles))
	for _, candle := range snapshot.Candles {
		if candle.Time >= before {
			continue
		}
		out = append(out, pineruntime.Candle{
			Time: candle.Time, Open: candle.Open, High: candle.High,
			Low: candle.Low, Close: candle.Close, Volume: candle.Volume,
		})
	}
	return out
}

// mt5HistoryTimeframe names a Pine timeframe in the MT5 history API, or ""
// when MT5 has no such bars.
func mt5HistoryTimeframe(timeframe pineruntime.SecurityTimeframe) string {
	if timeframe.Unit != "" {
		if timeframe.Amount != 1 {
			return ""
		}
		switch timeframe.Unit {
		case "D":
			return "1D"
		case "W":
			return "1W"
		case "M":
			return "1M"
		}
		return ""
	}
	switch timeframe.Seconds {
	case 60:
		return "1m"
	case 180:
		return "3m"
	case 300:
		return "5m"
	case 900:
		return "15m"
	case 1800:
		return "30m"
	case 3600:
		return "1H"
	case 7200:
		return "2H"
	case 14400:
		return "4H"
	}
	return ""
}
