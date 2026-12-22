package pineruntime

import (
	"math"
	"slices"
)

// The vector evaluator and the per-bar VM use the same recurrences. Pine
// ignores na in the source of an average: it is taken over the last length
// observations, whenever they were, and stays as it is on a bar without one.

// recursiveAverage is an EMA or RMA, seeded from the first length observations.
type recursiveAverage struct {
	seen  int
	value float64
}

func (a *recursiveAverage) next(source float64, length int, exponential bool) float64 {
	if !usable(source) {
		if a.seen == 0 || a.seen < length {
			return math.NaN()
		}
		return a.value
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

// strengthIndex is ta.rsi: the average rise against the average fall.
type strengthIndex struct {
	momentum
	up, down recursiveAverage
}

func (s *strengthIndex) next(source float64, length int) float64 {
	change := s.momentum.next(source)
	gain := s.up.next(math.Max(change, 0), length, false)
	loss := s.down.next(math.Max(-change, 0), length, false)
	if !usable(gain) {
		return math.NaN()
	}
	if loss == 0 {
		return 100
	}
	return 100 - 100/(1+gain/loss)
}

type windowKind uint8

const (
	simpleWindow windowKind = iota
	weightedWindow
	volumeWindow
	sumWindow
	// The recursive averages are not windows; callAverage runs them too.
	exponentialAverageKind
	runningAverageKind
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

// next moves the window to observation i. values and volumes hold observations
// only, so no na is ever added to or subtracted from a sum.
func (w *averageWindow) next(kind windowKind, values, volumes []float64, i, length int) float64 {
	x := values[i]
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
	case sumWindow:
		return w.total.value()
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
	last := math.NaN()
	// The observations are values[first:first+count] until one is missing
	// between them; from there on they are copied together.
	var kept, keptVolumes []float64
	first, count, copied := 0, 0, false
	for i, value := range values {
		if usable(value) && (kind != volumeWindow || i < len(volumes) && usable(volumes[i])) {
			switch {
			case count == 0:
				first, kept = i, values[i:]
				if kind == volumeWindow {
					keptVolumes = volumes[i:]
				}
			case copied || i != first+count:
				if !copied {
					kept, copied = slices.Clone(kept[:count]), true
					if kind == volumeWindow {
						keptVolumes = slices.Clone(keptVolumes[:count])
					}
				}
				kept = append(kept, value)
				if kind == volumeWindow {
					keptVolumes = append(keptVolumes, volumes[i])
				}
			}
			last = window.next(kind, kept, keptVolumes, count, max(1, length))
			count++
		}
		out[i] = last
	}
	return out
}
