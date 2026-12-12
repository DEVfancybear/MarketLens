package pineruntime

import "math"

// The vector evaluator and the per-bar VM use the same recurrences. EMA and
// RMA skip missing observations and seed from the first length valid values.
type recursiveAverage struct {
	seen  int
	value float64
}

func (a *recursiveAverage) next(source float64, length int, exponential bool) float64 {
	if !usable(source) {
		return math.NaN()
	}
	if a.seen < length {
		a.value += source
		a.seen++
		if a.seen < length {
			return math.NaN()
		}
		a.value /= float64(length)
	} else if exponential {
		k := 2 / (float64(length) + 1)
		a.value = source*k + a.value*(1-k)
	} else {
		a.value = (a.value*float64(length-1) + source) / float64(length)
	}
	return a.value
}

func seededAverage(values []float64, length int, exponential bool) []float64 {
	var state recursiveAverage
	out := make([]float64, len(values))
	for i, value := range values {
		out[i] = state.next(value, max(1, length), exponential)
	}
	return out
}

type windowKind uint8

const (
	simpleWindow windowKind = iota
	weightedWindow
	volumeWindow
)

// Klein's compensated sum. The second correction preserves very small
// fractional volumes as much larger observations leave the window.
type rollingSum struct {
	sum, correction, residual float64
}

func sumWithError(a, b float64) (float64, float64) {
	next := a + b
	if math.Abs(a) >= math.Abs(b) {
		return next, (a - next) + b
	}
	return next, (b - next) + a
}

func (s *rollingSum) add(x float64) {
	s.sum, x = sumWithError(s.sum, x)
	s.correction, x = sumWithError(s.correction, x)
	s.residual += x
}

func (s rollingSum) value() float64 { return s.sum + s.correction + s.residual }

type averageWindow struct {
	count, nonzeroVolumes int
	total, weighted       rollingSum
}

// These three windows require contiguous valid observations. Restart on a
// gap, so no invalid observation is ever added to or subtracted from a sum.
func (w *averageWindow) next(kind windowKind, values, volumes []float64, i, length int) float64 {
	x := values[i]
	if !usable(x) || kind == volumeWindow && (i >= len(volumes) || !usable(volumes[i])) {
		*w = averageWindow{}
		return math.NaN()
	}
	if length == 1 {
		if kind == volumeWindow && volumes[i] == 0 {
			return math.NaN()
		}
		return x
	}
	if w.count == length {
		old := values[i-length]
		if kind == weightedWindow {
			// Every prior weight falls by one, including the outgoing 1.
			w.weighted.add(-w.total.sum)
			w.weighted.add(-w.total.correction)
			w.weighted.add(-w.total.residual)
		}
		if kind == volumeWindow {
			v := volumes[i-length]
			if v != 0 {
				w.nonzeroVolumes--
			}
			w.weighted.add(-old * v)
			w.total.add(-v)
		} else {
			w.total.add(-old)
		}
	} else {
		w.count++
	}
	if kind == volumeWindow {
		if volumes[i] != 0 {
			w.nonzeroVolumes++
		}
		if w.nonzeroVolumes == 0 {
			// Fractional volumes can leave a rounding residue in an empty window.
			w.total, w.weighted = rollingSum{}, rollingSum{}
			return math.NaN()
		}
		w.total.add(volumes[i])
		w.weighted.add(x * volumes[i])
	} else {
		w.total.add(x)
		if kind == weightedWindow {
			w.weighted.add(x * float64(w.count))
		}
	}
	if w.count < length {
		return math.NaN()
	}
	n := float64(length)
	switch kind {
	case weightedWindow:
		return w.weighted.value() / (n * (n + 1) / 2)
	case volumeWindow:
		if w.total.value() == 0 {
			return math.NaN()
		}
		return w.weighted.value() / w.total.value()
	default:
		return w.total.value() / n
	}
}

func windowAverages(values, volumes []float64, length int, kind windowKind) []float64 {
	var window averageWindow
	out := make([]float64, len(values))
	for i := range values {
		out[i] = window.next(kind, values, volumes, i, max(1, length))
	}
	return out
}
