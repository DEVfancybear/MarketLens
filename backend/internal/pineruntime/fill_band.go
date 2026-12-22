package pineruntime

import (
	"fmt"
	"math"
)

// transparentFillColor is a fill vertex whose colour is na: the segment that
// ends on it is not painted, the next segment still starts from it.
const transparentFillColor = "rgba(0, 0, 0, 0)"

// bandFill is a fill(plot1, plot2) or linefill, with a value per bar.
type bandFill struct {
	first, second []float64
	// color is that of every bar without colors.
	color  string
	colors []string
	// gradient has the prices and the second colours of a gradient fill.
	gradient *statefulGradient
	// gaps is fillgaps = true: the area goes on where a plot is na.
	gaps bool
	// alone is the colour of an area that has the last bar only. TradingView
	// paints one if the fill has the same colour on every bar.
	alone string
}

func (fill bandFill) colorAt(bar int) string {
	color := fill.color
	if bar < len(fill.colors) {
		color = fill.colors[bar]
	} else if len(fill.colors) > 0 {
		color = ""
	}
	if color == "transparent" {
		return ""
	}
	return color
}

// endColor is the colour of the bar after a run, "" when nothing is painted there.
func (fill bandFill) endColor(bar int) string {
	color := fill.colorAt(bar)
	if color == "" && fill.gradient != nil && *fill.gradient.at(bar, 0, 0).Color != transparentFillColor {
		return transparentFillColor
	}
	return color
}

// oneColor is the colour that all bars have, "" when there is none.
func oneColor(colors []string) string {
	for _, color := range colors {
		if color != colors[0] {
			return ""
		}
	}
	if len(colors) == 0 || colors[0] == "transparent" {
		return ""
	}
	return colors[0]
}

func valueAt(values []float64, bar int) float64 {
	if bar < len(values) && usable(values[bar]) {
		return values[bar]
	}
	return math.NaN()
}

// pineBandFillSeries is fill(plot1, plot2): the area between two plots, as
// tradingview.com paints it (measured 2026-12-11 and 2026-12-22):
//   - straight edges from bar centre to bar centre, the segment from bar i-1
//     to bar i in the colour of bar i;
//   - no area across a bar where either plot is na;
//   - with fillgaps the area goes on across such bars. Each edge joins the values
//     of its own plot, and what follows a value has the colour of the next bar,
//     with a value or not.
//
// Each run of bars is one series: Value is plot1, Base plot2 (see
// IndicatorSeries.SecondEdge) and Color the colour of the segment that ends
// there; BandEndColor is the colour of the bar after the run. The chart's band
// renderer paints it (Band). A gradient fill has a series of type "gradient" with
// the same bars after each band: the band's colours are those at the top value,
// it has the bottom colours, its Value is the price of the top colour and its
// Base that of the bottom colour. Outside of the two prices the colour nearest to
// it goes on (a canvas gradient per bar).
func pineBandFillSeries(keyPrefix string, fill bandFill, candles []Candle) []IndicatorSeries {
	out := []IndicatorSeries{}
	run, gradient, secondEdge := []LinePoint{}, []LinePoint(nil), []int64(nil)
	flush := func(endColor string, end int) {
		if len(run) > 1 || len(run) == 1 && endColor != "" {
			lineVisible, lastValueVisible, statusLineVisible, band := false, false, false, true
			series := IndicatorSeries{
				Key:               fmt.Sprintf("%s:%d", keyPrefix, len(out)+1),
				Color:             fill.color,
				Type:              "baselineFill",
				Band:              &band,
				LineVisible:       &lineVisible,
				LastValueVisible:  &lastValueVisible,
				StatusLineVisible: &statusLineVisible,
				Data:              run,
				SecondEdge:        secondEdge,
			}
			if endColor != "" {
				series.BandEndColor = &endColor
			}
			if fill.gradient != nil {
				series.Key = fmt.Sprintf("%s:%d", keyPrefix, len(out)/2+1)
			}
			out = append(out, series)
			if fill.gradient != nil {
				other := IndicatorSeries{
					Key: series.Key + ":gradient", Type: "gradient", Color: *gradient[0].Color, Data: gradient,
					PaneVisible: boolPtr(false), Autoscale: boolPtr(false), LastValueVisible: boolPtr(false), StatusLineVisible: boolPtr(false),
				}
				if endColor != "" {
					point := fill.gradient.at(end, candles[end].Time, run[len(run)-1].Value)
					other.BandEnd = &point
				}
				out = append(out, other)
			}
		}
		run, gradient, secondEdge = []LinePoint{}, nil, nil
	}
	seen := map[int64]bool{}
	previous := -1
	// The points of one colour share it, and a bar without a point allocates nothing.
	var shared *string
	for index, candle := range candles {
		if seen[candle.Time] {
			continue
		}
		seen[candle.Time] = true
		first, second := valueAt(fill.first, index), valueAt(fill.second, index)
		if !fill.gaps && (first != first || second != second) {
			if len(run) > 0 {
				flush(fill.endColor(index), index)
			}
			continue
		}
		if first != first && second != second {
			continue
		}
		colored := index
		if fill.gaps && len(run) > 0 {
			colored = previous + 1
		}
		previous = index
		color := fill.colorAt(colored)
		if color == "" {
			color = transparentFillColor
		}
		if shared == nil || *shared != color {
			own := color
			shared = &own
		}
		point := LinePoint{Time: candle.Time, Value: first, Color: shared}
		if first != first {
			point.Value = second
			secondEdge = append(secondEdge, candle.Time)
		} else if second == second {
			base := second
			point.Base = &base
		}
		run = append(run, point)
		if fill.gradient != nil {
			gradient = append(gradient, fill.gradient.at(colored, candle.Time, point.Value))
		}
	}
	if end := previous + 1; fill.gaps && previous >= 0 && end < len(candles) {
		flush(fill.endColor(end), end)
	} else if len(run) == 1 {
		flush(fill.alone, len(candles)-1)
	} else {
		flush("", 0)
	}
	return out
}

// at is the gradient of a bar, on the bar of a time. Nothing is painted where it
// has no prices: the point stands at price.
func (gradient *statefulGradient) at(bar int, time int64, price float64) LinePoint {
	top, bottom, color := math.NaN(), math.NaN(), ""
	if bar < len(gradient.colors) {
		top, bottom, color = gradient.top[bar], gradient.bottom[bar], gradient.colors[bar]
	}
	if !usable(top) || !usable(bottom) {
		top, bottom, color = price, price, ""
	}
	if color == "" || color == "transparent" {
		color = transparentFillColor
	}
	return LinePoint{Time: time, Value: top, Base: &bottom, Color: &color}
}
