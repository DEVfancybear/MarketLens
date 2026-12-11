package binancestream

import (
	"math"
	"sort"
	"strconv"

	"github.com/marketlens/backend/internal/marketfeed"
)

// trade is one Binance (aggregated) trade.
type trade struct {
	price    float64
	quantity float64
	timeMS   int64
}

func parseTrade(price, quantity string, timeMS int64) (trade, bool) {
	p, err := strconv.ParseFloat(price, 64)
	if err != nil || !(p > 0) || math.IsInf(p, 0) {
		return trade{}, false
	}
	q, err := strconv.ParseFloat(quantity, 64)
	if err != nil || q < 0 || math.IsInf(q, 0) {
		q = 0
	}
	if timeMS <= 0 {
		return trade{}, false
	}
	return trade{price: p, quantity: q, timeMS: timeMS}, true
}

// coalesceWindowMS is how long trades of one symbol are gathered into ticks.
// BTCUSDT prints tens of trades a second; one browser message per trade would
// flood every open tab and the alert history. A window keeps its low, its
// high and its last trade, in time order, so a wick that crossed an alert
// line or the forming bar's high/low is never lost: at most 3 ticks per
// window (30 a second).
const coalesceWindowMS = 100

// coalesceTrades turns time-ordered trades into ticks: per window the trades
// at the low, the high and the last price, in time order. The window's whole
// traded quantity rides on its last tick, so the forming bar's volume adds up.
func coalesceTrades(source, symbol string, trades []trade) []marketfeed.Tick {
	if len(trades) == 0 {
		return nil
	}
	sorted := append([]trade(nil), trades...)
	sort.SliceStable(sorted, func(i, j int) bool { return sorted[i].timeMS < sorted[j].timeMS })

	ticks := make([]marketfeed.Tick, 0, 3)
	start := 0
	for start < len(sorted) {
		window := sorted[start].timeMS / coalesceWindowMS
		end := start
		for end < len(sorted) && sorted[end].timeMS/coalesceWindowMS == window {
			end++
		}
		ticks = append(ticks, windowTicks(source, symbol, sorted[start:end])...)
		start = end
	}
	return ticks
}

func windowTicks(source, symbol string, trades []trade) []marketfeed.Tick {
	low, high, last := 0, 0, len(trades)-1
	volume := 0.0
	for i, item := range trades {
		if item.price < trades[low].price {
			low = i
		}
		if item.price > trades[high].price {
			high = i
		}
		volume += item.quantity
	}
	picks := []int{low, high, last}
	sort.Ints(picks)
	ticks := make([]marketfeed.Tick, 0, 3)
	previous := -1
	for _, index := range picks {
		if index == previous {
			continue
		}
		previous = index
		item := trades[index]
		tick := marketfeed.Tick{
			Source:    source,
			Symbol:    symbol,
			Bid:       item.price,
			Ask:       item.price,
			Timestamp: item.timeMS / 1000,
			TimeMSC:   item.timeMS,
		}
		if index == last {
			tick.Volume = volume
		}
		ticks = append(ticks, tick)
	}
	return ticks
}
