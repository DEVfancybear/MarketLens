package pineruntime

import (
	"fmt"
	"math"
)

// transparentFillColor is a fill vertex whose colour is na: the segment that
// ends on it is not painted, the next segment still starts from it.
const transparentFillColor = "rgba(0, 0, 0, 0)"

// pineBandFillSeries is fill(plot1, plot2): the area between two plots, as
// tradingview.com paints it (measured 2026-12-11 with one colour per bar):
//   - straight edges from bar centre to bar centre, the segment from bar i-1
//     to bar i in the colour of bar i;
//   - no area across a bar where either plot is na;
//   - a bar followed by such a bar gets a stub a quarter bar wide right of its
//     centre, between its own two values, in the colour of the na bar.
//
// Each run of bars with both values is one series: Value is plot1, Base plot2
// and Color the bar's fill colour; BandEndColor is the stub's colour. The
// chart's band renderer paints it (Band).
func pineBandFillSeries(keyPrefix, fallback string, first, second []float64, colors []string, candles []Candle) []IndicatorSeries {
	out := []IndicatorSeries{}
	run := []LinePoint{}
	colorAt := func(index int) string {
		color := fallback
		if index < len(colors) {
			color = colors[index]
		} else if len(colors) > 0 {
			color = ""
		}
		if color == "" || color == "transparent" {
			return ""
		}
		return color
	}
	flush := func(endColor string) {
		if len(run) > 1 || len(run) == 1 && endColor != "" {
			lineVisible, lastValueVisible, statusLineVisible, band := false, false, false, true
			series := IndicatorSeries{
				Key:               fmt.Sprintf("%s:%d", keyPrefix, len(out)+1),
				Color:             fallback,
				Type:              "baselineFill",
				Band:              &band,
				LineVisible:       &lineVisible,
				LastValueVisible:  &lastValueVisible,
				StatusLineVisible: &statusLineVisible,
				Data:              run,
			}
			if endColor != "" {
				series.BandEndColor = &endColor
			}
			out = append(out, series)
		}
		run = []LinePoint{}
	}
	seen := map[int64]bool{}
	for index, candle := range candles {
		if seen[candle.Time] {
			continue
		}
		seen[candle.Time] = true
		if index >= len(first) || index >= len(second) || !usable(first[index]) || !usable(second[index]) {
			flush(colorAt(index))
			continue
		}
		color := colorAt(index)
		if color == "" {
			color = transparentFillColor
		}
		base := second[index]
		run = append(run, LinePoint{Time: candle.Time, Value: first[index], Base: &base, Color: &color})
	}
	flush("")
	return out
}

// gradientBands puts after each band of a fill with top and bottom colours a
// series of type "gradient" with the same bars. The band's colours are those at
// the top value. It has the bottom colours, its Value is the price of the top
// colour and its Base that of the bottom colour. Outside of the two prices the
// colour nearest to it goes on (TradingView: a canvas gradient per bar).
func gradientBands(bands []IndicatorSeries, gradient *statefulGradient, candles []Candle) []IndicatorSeries {
	out := make([]IndicatorSeries, 0, 2*len(bands))
	bar := 0
	for _, band := range bands {
		data := make([]LinePoint, len(band.Data))
		var shared *string
		for index, point := range band.Data {
			for candles[bar].Time != point.Time {
				bar++
			}
			top, bottom, color := math.NaN(), math.NaN(), ""
			if bar < len(gradient.colors) {
				top, bottom, color = gradient.top[bar], gradient.bottom[bar], gradient.colors[bar]
			}
			if !usable(top) || !usable(bottom) {
				// Nothing is painted on this bar.
				top, bottom, color = point.Value, *point.Base, ""
			}
			if color == "" || color == "transparent" {
				color = transparentFillColor
			}
			if shared == nil || *shared != color {
				shared = &color
			}
			data[index] = LinePoint{Time: point.Time, Value: top, Base: &bottom, Color: shared}
		}
		out = append(out, band, IndicatorSeries{
			Key: band.Key + ":gradient", Type: "gradient", Color: *data[0].Color, Data: data,
			PaneVisible: boolPtr(false), Autoscale: boolPtr(false), LastValueVisible: boolPtr(false), StatusLineVisible: boolPtr(false),
		})
	}
	return out
}
