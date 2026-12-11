package pineruntime

import "fmt"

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
