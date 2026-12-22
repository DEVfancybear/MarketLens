package pineruntime

import (
	"math"
	"slices"
)

// What the VM's ta.* functions remember between bars. The history of a function
// is that of its own successive calls. A loop may call it several times on one
// bar: every call then replaces what the one before it added.

// callValues are the values a call was given, one per bar it ran on.
type callValues struct {
	bar    int // of the last call, counted from 1
	kept   bool
	values []float64
}

// add records this bar's value. A na is left out unless keepNA says otherwise.
func (v *callValues) add(bar int, value float64, keepNA bool) (added bool) {
	if v.bar == bar+1 && v.kept {
		v.values = v.values[:len(v.values)-1]
	}
	v.bar, v.kept = bar+1, keepNA || usable(value)
	if v.kept {
		v.values = append(v.values, value)
	}
	return v.kept
}

// back is the value given offset calls ago, NaN before the first.
func (v *callValues) back(offset int) float64 {
	if at := len(v.values) - 1 - offset; at >= 0 && offset >= 0 {
		return v.values[at]
	}
	return math.NaN()
}

// last are the latest length values, nil while there are fewer.
func (v *callValues) last(length int) []float64 {
	if len(v.values) < length {
		return nil
	}
	return v.values[len(v.values)-length:]
}

func hasNaN(values []float64) bool { return slices.ContainsFunc(values, math.IsNaN) }

// callAverage is an average, or a sum, of the values a call was given.
type callAverage struct {
	values, volumes callValues
	progress        barState[averageProgress]
}

type averageProgress struct {
	length    int
	window    averageWindow
	recursive recursiveAverage
	last      float64
}

func (a *callAverage) next(bar int, kind windowKind, value, volume float64, length int) float64 {
	if kind == volumeWindow {
		if !usable(volume) {
			value = math.NaN()
		} else if !usable(value) {
			volume = math.NaN()
		}
		a.volumes.add(bar, volume, false)
	}
	before := len(a.values.values)
	if a.values.bar == bar+1 && a.values.kept {
		before--
	}
	added := a.values.add(bar, value, false)
	state := a.progress.at(bar)
	if state.length != length {
		*state = averageProgress{length: length, last: math.NaN()}
		from := 0
		if kind <= sumWindow {
			from = max(0, before-length)
		}
		for i := from; i < before; i++ {
			a.advance(state, kind, i, length)
		}
	}
	if added {
		a.advance(state, kind, before, length)
	}
	return state.last
}

func (a *callAverage) advance(state *averageProgress, kind windowKind, i, length int) {
	if kind > sumWindow {
		state.last = state.recursive.next(a.values.values[i], length, kind == exponentialAverageKind)
		return
	}
	state.last = state.window.next(kind, a.values.values, a.volumes.values, i, length)
}

// extremeWindow finds the highest or lowest of the last length values. It keeps
// where the extreme is and only looks at the window again once that value has
// left it.
type extremeWindow struct {
	values   callValues
	progress barState[extremeProgress]
}

type extremeProgress struct {
	length int
	best   int // position of the extreme, counted from 1
}

// next returns the extreme and how many calls ago it was, the latest of equals.
func (w *extremeWindow) next(bar int, value float64, length int, lowest bool) (float64, int) {
	w.values.add(bar, value, true)
	values := w.values.values
	state := w.progress.at(bar)
	better := func(at int) bool {
		x := values[at]
		return usable(x) && (state.best == 0 || (x >= values[state.best-1]) != lowest || x == values[state.best-1])
	}
	first := max(0, len(values)-length)
	if state.length != length || state.best <= first {
		state.length, state.best = length, 0
		for at := first; at < len(values); at++ {
			if better(at) {
				state.best = at + 1
			}
		}
	} else if better(len(values) - 1) {
		state.best = len(values)
	}
	if state.best == 0 {
		return math.NaN(), 0
	}
	return values[state.best-1], len(values) - state.best
}

// sortedWindow keeps the last length values in ascending order. Moving on by a
// value takes one insertion and one removal.
type sortedWindow struct {
	values               callValues
	length               int
	sorted               []float64
	added, dropped       float64
	hasAdded, hasDropped bool
}

// next is the window in ascending order, nil until length values are there.
func (w *sortedWindow) next(bar int, value float64, length int) []float64 {
	if w.values.bar == bar+1 {
		if w.hasAdded {
			w.remove(w.added)
		}
		if w.hasDropped {
			w.insert(w.dropped)
		}
	}
	w.hasAdded, w.hasDropped = w.values.add(bar, value, false), false
	values := w.values.values
	if w.hasAdded {
		w.added = value
		if len(values) > length {
			w.dropped, w.hasDropped = values[len(values)-1-length], true
		}
	}
	if w.length != length {
		w.length = length
		w.sorted = append(w.sorted[:0], values[max(0, len(values)-length):]...)
		slices.Sort(w.sorted)
	} else if w.hasAdded {
		w.insert(value)
		if w.hasDropped {
			w.remove(w.dropped)
		}
	}
	if len(w.sorted) < length {
		return nil
	}
	return w.sorted
}

func (w *sortedWindow) insert(value float64) {
	at, _ := slices.BinarySearch(w.sorted, value)
	w.sorted = slices.Insert(w.sorted, at, value)
}

func (w *sortedWindow) remove(value float64) {
	if at, found := slices.BinarySearch(w.sorted, value); found {
		w.sorted = slices.Delete(w.sorted, at, at+1)
	}
}

// Statistics of a set of values, shared by ta.* and array.*. Sorted ones take
// their values in ascending order.

func meanOf(values []float64) float64 {
	total := 0.0
	for _, value := range values {
		total += value
	}
	return total / float64(len(values))
}

// varianceOf is the variance of the whole population when biased, else the
// estimate from a sample.
func varianceOf(values []float64, biased bool) float64 {
	mean, total := meanOf(values), 0.0
	for _, value := range values {
		if delta := value - mean; math.Abs(delta) > 1e-10 {
			total += delta * delta
		}
	}
	count := float64(len(values))
	if !biased {
		count--
	}
	return total / count
}

func medianOf(sorted []float64) float64 {
	middle := len(sorted) / 2
	if len(sorted)%2 == 1 {
		return sorted[middle]
	}
	return (sorted[middle-1] + sorted[middle]) / 2
}

// modeOf is the most frequent value, the smallest of equally frequent ones.
func modeOf(sorted []float64) float64 {
	mode, best, count := math.NaN(), 0, 0
	for index, value := range sorted {
		if index > 0 && value == sorted[index-1] {
			count++
		} else {
			count = 1
		}
		if count > best {
			mode, best = value, count
		}
	}
	return mode
}

func percentileLinear(sorted []float64, percentage float64) float64 {
	rank := percentage/100*float64(len(sorted)) - 0.5
	low := int(math.Floor(rank))
	if low < 0 {
		return sorted[0]
	}
	if low >= len(sorted)-1 {
		return sorted[len(sorted)-1]
	}
	return sorted[low] + (rank-float64(low))*(sorted[low+1]-sorted[low])
}

func percentileNearestRank(sorted []float64, percentage float64) float64 {
	rank := int(math.Ceil(percentage / 100 * float64(len(sorted))))
	return sorted[min(max(rank, 1), len(sorted))-1]
}

func covarianceOf(a, b []float64, biased bool) float64 {
	meanA, meanB, total := meanOf(a), meanOf(b), 0.0
	for index := range a {
		total += (a[index] - meanA) * (b[index] - meanB)
	}
	count := float64(len(a))
	if !biased {
		count--
	}
	return total / count
}

func correlationOf(a, b []float64) float64 {
	deviation := math.Sqrt(varianceOf(a, true) * varianceOf(b, true))
	if deviation == 0 {
		return math.NaN()
	}
	return covarianceOf(a, b, true) / deviation
}

// ranksOf gives every value its place in ascending order, from 1; equal values
// share the mean of their places.
func ranksOf(values []float64) []float64 {
	order := make([]int, len(values))
	for index := range order {
		order[index] = index
	}
	slices.SortStableFunc(order, func(a, b int) int {
		switch {
		case values[a] < values[b]:
			return -1
		case values[a] > values[b]:
			return 1
		}
		return 0
	})
	ranks := make([]float64, len(values))
	for from := 0; from < len(order); {
		to := from + 1
		for to < len(order) && values[order[to]] == values[order[from]] {
			to++
		}
		for _, index := range order[from:to] {
			ranks[index] = float64(from+1+to) / 2
		}
		from = to
	}
	return ranks
}
