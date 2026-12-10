package pineruntime

import "sort"

// FutureExtension says how a Pine drawing continues right of the last chart
// bar. Series data stays on chart bars (future points would add time-scale
// slots and let the chart scroll into empty space), so a line or box whose
// right end lies in the future, or that uses extend.right, ends at the last
// bar and the renderer paints the rest: straight to Value at Bars bars after
// the last bar, and with ToEdge on to the pane edge along the same slope.
type FutureExtension struct {
	Bars   float64 `json:"bars"`
	Value  float64 `json:"value"`
	ToEdge bool    `json:"toEdge,omitempty"`
}

// clipObjectToChartBars keeps a drawing's points on or before the last chart
// bar and describes the part after it. toEdge is Pine extend.right.
func clipObjectToChartBars(points []LinePoint, candles []Candle, toEdge bool) ([]LinePoint, *FutureExtension) {
	if len(points) == 0 || len(candles) == 0 {
		return points, nil
	}
	sorted := append([]LinePoint(nil), points...)
	sort.SliceStable(sorted, func(i, j int) bool { return sorted[i].Time < sorted[j].Time })
	last := candles[len(candles)-1].Time
	step := float64(candleStepSeconds(candles))
	kept := make([]LinePoint, 0, len(sorted)+1)
	future := []LinePoint{}
	for _, point := range sorted {
		if point.Time <= last {
			kept = append(kept, point)
		} else {
			future = append(future, point)
		}
	}
	if len(future) > 0 {
		cross := future[0]
		if len(kept) == 0 {
			// The drawing starts after the last bar: it is drawn from the last bar.
			kept = append(kept, LinePoint{Time: last, Value: cross.Value, Color: cross.Color})
		} else if previous := kept[len(kept)-1]; previous.Time < last {
			ratio := float64(last-previous.Time) / float64(cross.Time-previous.Time)
			kept = append(kept, LinePoint{
				Time: last, Value: previous.Value + (cross.Value-previous.Value)*ratio, Color: previous.Color,
			})
		}
		end := future[len(future)-1]
		return kept, &FutureExtension{Bars: float64(end.Time-last) / step, Value: end.Value, ToEdge: toEdge}
	}
	if !toEdge {
		return kept, nil
	}
	// extend.right on a drawing that ends before the last bar: continue its
	// slope over the remaining bars, then to the pane edge.
	end := kept[len(kept)-1]
	slope := 0.0
	if len(kept) > 1 {
		if start := kept[len(kept)-2]; end.Time != start.Time {
			slope = (end.Value - start.Value) / float64(end.Time-start.Time)
		}
	}
	if end.Time < last {
		end = LinePoint{Time: last, Value: end.Value + slope*float64(last-end.Time), Color: end.Color}
		kept = append(kept, end)
	}
	return kept, &FutureExtension{Bars: 1, Value: end.Value + slope*step, ToEdge: true}
}
