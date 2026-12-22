package pineruntime

import (
	"context"
	"math"
	"strings"
	"testing"
)

// dailyHistory serves complete daily bars like the MT5 history API.
type dailyHistory struct{ bars []Candle }

func (h dailyHistory) SecurityBars(_ context.Context, _ string, timeframe SecurityTimeframe, before int64, count int) ([]Candle, bool) {
	if timeframe.Unit != "D" || timeframe.Amount != 1 {
		return nil, false
	}
	out := []Candle{}
	for _, bar := range h.bars {
		if bar.Time < before {
			out = append(out, bar)
		}
	}
	if len(out) > count {
		out = out[len(out)-count:]
	}
	return out, true
}

func TestRequestSecurityWarmsUpOnOlderTimeframeBars(t *testing.T) {
	const day = int64(86400)
	start := 20 * day
	// Daily ranges 1..5 before the chart, then the complete first chart day
	// (range 10) of which the chart only holds the afternoon.
	history := dailyHistory{}
	for index, span := range []float64{1, 2, 3, 4, 5, 10} {
		open := start + int64(index-5)*day
		history.bars = append(history.bars, Candle{Time: open, Open: 100, High: 100 + span, Low: 100, Close: 100})
	}
	candles := []Candle{}
	for hour := int64(12); hour < 72; hour++ {
		candles = append(candles, Candle{Time: start + hour*3600, Open: 100, High: 101, Low: 100, Close: 100.5})
	}
	lastOfFirstDay := 11 // 12:00..23:00

	for _, engine := range []struct{ name, extra string }{
		{"vector", ""},
		{"stateful", "\nvar keep = array.new_float(0)"},
	} {
		source := "//@version=6\nindicator(\"warm\")" + engine.extra +
			"\nadr = request.security(syminfo.tickerid, \"D\", ta.sma(high - low, 3)[1], lookahead = barmerge.lookahead_off)" +
			"\nplot(adr, \"ADR\")"
		request := CompileRequest{SourceCode: source, Symbol: "AUDJPY", Timeframe: "60", Candles: candles}

		withHistory := Compile(WithSecurityHistory(context.Background(), history), request)
		values := plotValuesByTime(t, engine.name, withHistory, "ADR")
		// Intraday bars of the first chart day see the previous completed day:
		// sma(2, 3, 4) = 3; its final bar sees the complete day: sma(3, 4, 5) = 4.
		if got := values[candles[0].Time]; got != 3 {
			t.Errorf("%s: first chart bar ADR = %v, want 3 (warmed up on older daily bars)", engine.name, got)
		}
		if got := values[candles[lastOfFirstDay].Time]; got != 4 {
			t.Errorf("%s: last bar of the first day ADR = %v, want 4", engine.name, got)
		}

		// Without history the first chart day has no completed day (the stateful
		// VM omits an all-na plot).
		without := Compile(context.Background(), request)
		for _, series := range without.Result.Series {
			for _, point := range series.Data {
				if point.Time == candles[0].Time && !math.IsNaN(point.Value) {
					t.Errorf("%s: without history %s = %v on the first chart bar", engine.name, series.Key, point.Value)
				}
			}
		}
	}
}

func plotValuesByTime(t *testing.T, engine string, response CompileResponse, key string) map[int64]float64 {
	t.Helper()
	if len(response.Errors) != 0 {
		t.Fatalf("%s: errors %+v", engine, response.Errors)
	}
	for _, series := range response.Result.Series {
		if series.Key == key || strings.HasSuffix(series.Key, ":"+key) {
			values := make(map[int64]float64, len(series.Data))
			for _, point := range series.Data {
				values[point.Time] = point.Value
			}
			return values
		}
	}
	t.Fatalf("%s: no %q series in %+v", engine, key, response.Result.Series)
	return nil
}
