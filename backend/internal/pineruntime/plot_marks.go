package pineruntime

import "fmt"

// price is where a mark with a value of the script stands on a bar.
func (mark PlotMark) price(value float64, candle Candle) float64 {
	switch {
	case mark.Location == "absolute":
		return value
	case mark.Location == "belowbar", mark.Location == "bottom", mark.Kind == "arrow" && value > 0:
		return candle.Low
	default:
		return candle.High
	}
}

// lookSeries is the output of plotshape(), plotchar() or plotarrow(): a point on
// every bar with a mark. It has no value in the status line and no price label.
func (vm *statefulVM) lookSeries(plot *statefulPlot) []IndicatorSeries {
	if statefulUsable(plot.display) && int(plot.display)&pineDisplayPane == 0 {
		return nil
	}
	mark, last, step := *plot.look, len(vm.candles)-1, candleStepSeconds(vm.candles)
	data, ahead := []LinePoint{}, []LinePoint(nil)
	colors, textColors, first := map[string]*string{}, map[string]*float64{}, ""
	for bar := len(vm.candles) - min(len(vm.candles), max(0, plot.showLast)); bar < len(plot.values); bar++ {
		value, target := plot.values[bar], bar+plot.offset
		if target < 0 || !statefulUsable(value) {
			continue
		}
		// A bar to come has the prices of the last one.
		candle := vm.candles[min(target, last)]
		point := LinePoint{Time: candle.Time, Value: mark.price(value, candle)}
		color := plot.colors[bar]
		if len(colors) == 0 {
			first = color
		}
		if colors[color] == nil {
			colors[color] = &color
		}
		point.Color = colors[color]
		if mark.Kind == "arrow" {
			point.Base = &plot.values[bar]
		} else if mark.Text != "" && bar < len(plot.textColors) {
			textColor := plot.textColors[bar]
			if textColors[textColor] == nil {
				index := float64(len(mark.TextColors))
				textColors[textColor] = &index
				mark.TextColors = append(mark.TextColors, textColor)
			}
			point.Base = textColors[textColor]
		}
		if target > last {
			point.Time += int64(target-last) * step
			ahead = append(ahead, point)
		} else {
			data = append(data, point)
		}
	}
	// What all marks have in common stands once in the series.
	for _, points := range [][]LinePoint{data, ahead} {
		for index := range points {
			if len(colors) == 1 {
				points[index].Color = nil
			}
			if len(mark.TextColors) == 1 {
				points[index].Base = nil
			}
		}
	}
	mark.Offset, mark.Ahead = max(0, plot.offset), ahead
	if len(colors) == 0 || len(colors) == 1 && first == "transparent" && len(mark.TextColors) == 0 {
		return nil
	}
	// The series has the first mark's colour: that of the last one would make the
	// chart restyle it when only the forming bar changes.
	series := IndicatorSeries{
		Key: fmt.Sprintf("stateful:plot:%d:%s", plot.id, plot.name), Type: "marks", Color: first, Data: data, Mark: &mark,
		StatusLineVisible: boolPtr(false), LastValueVisible: boolPtr(false), ForceOverlay: plot.forceOverlay,
	}
	if mark.Location == "top" || mark.Location == "bottom" {
		// It stands at the edge of the pane, not at a price.
		series.Autoscale = boolPtr(false)
	}
	return []IndicatorSeries{series}
}
