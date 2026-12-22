package pineruntime

import "math"

// Pine's ta.* functions for the per-bar VM. Each moves its own state by one bar
// per call, so a script costs the same per bar however long the chart is.

var taBuiltins = map[string]pineBuiltin{
	"ta.sma":    {params: []string{"source length"}, run: averageCall(simpleWindow)},
	"ta.wma":    {params: []string{"source length"}, run: averageCall(weightedWindow)},
	"ta.vwma":   {params: []string{"source length"}, run: averageCall(volumeWindow)},
	"ta.ema":    {params: []string{"source length"}, run: averageCall(exponentialAverageKind)},
	"ta.rma":    {params: []string{"source length"}, run: averageCall(runningAverageKind)},
	"math.sum":  {params: []string{"source length"}, run: averageCall(sumWindow)},
	"ta.hma":    {params: []string{"source length"}, run: hullAverage},
	"ta.swma":   {params: []string{"source"}, run: symmetricAverage},
	"ta.alma":   {params: []string{"series length offset sigma floor?"}, run: arnaudLegouxAverage},
	"ta.linreg": {params: []string{"source length offset"}, run: linearRegression},

	"ta.highest":     {params: []string{"length", "source length"}, run: extremeCall(false, false)},
	"ta.lowest":      {params: []string{"length", "source length"}, run: extremeCall(true, false)},
	"ta.highestbars": {params: []string{"length", "source length"}, run: extremeCall(false, true)},
	"ta.lowestbars":  {params: []string{"length", "source length"}, run: extremeCall(true, true)},
	"ta.max":         {params: []string{"source"}, run: allTimeExtreme(math.Max)},
	"ta.min":         {params: []string{"source"}, run: allTimeExtreme(math.Min)},

	"ta.range":                           windowStatistic(func(v []float64) float64 { return maxOf(v) - minOf(v) }),
	"ta.dev":                             windowStatistic(meanDeviationOf),
	"ta.cci":                             windowStatistic(commodityChannel),
	"ta.cog":                             windowStatistic(centerOfGravity),
	"ta.rci":                             windowStatistic(rankCorrelationIndex),
	"ta.stdev":                           {params: []string{"source length biased?"}, run: deviationCall(math.Sqrt)},
	"ta.variance":                        {params: []string{"source length biased?"}, run: deviationCall(func(v float64) float64 { return v })},
	"ta.bb":                              {params: []string{"series length mult"}, run: bollingerBands},
	"ta.bbw":                             {params: []string{"series length mult"}, run: bollingerWidth},
	"ta.median":                          {params: []string{"source length"}, run: sortedStatistic(medianOf)},
	"ta.mode":                            {params: []string{"source length"}, run: sortedStatistic(modeOf)},
	"ta.percentile_nearest_rank":         {params: []string{"source length percentage"}, run: percentileCall(percentileNearestRank, false)},
	"ta.percentile_linear_interpolation": {params: []string{"source length percentage"}, run: percentileCall(percentileLinear, true)},
	"ta.percentrank":                     {params: []string{"source length"}, run: percentRank},
	"ta.correlation":                     {params: []string{"source1 source2 length"}, run: correlationCall},

	"ta.change":     {params: []string{"source length?"}, run: changeCall},
	"ta.mom":        {params: []string{"source length"}, run: changeCall},
	"ta.roc":        {params: []string{"source length"}, run: rateOfChange},
	"ta.rising":     {params: []string{"source length"}, run: trendCall(func(now, before float64) bool { return now > before }), boolean: true},
	"ta.falling":    {params: []string{"source length"}, run: trendCall(func(now, before float64) bool { return now < before }), boolean: true},
	"ta.cross":      {params: []string{"source1 source2"}, run: crossCall(true, true), boolean: true},
	"ta.crossover":  {params: []string{"source1 source2"}, run: crossCall(true, false), boolean: true},
	"ta.crossunder": {params: []string{"source1 source2"}, run: crossCall(false, true), boolean: true},
	"ta.barssince":  {params: []string{"condition"}, run: barsSince},
	"ta.valuewhen":  {params: []string{"condition source occurrence"}, run: valueWhen},
	"ta.cum":        {params: []string{"source"}, run: cumulativeSum},

	"ta.tr":         {params: []string{"handle_na?"}, run: trueRangeCall},
	"ta.atr":        {params: []string{"length"}, run: averageTrueRange},
	"ta.rsi":        {params: []string{"source length"}, run: relativeStrength},
	"ta.cmo":        {params: []string{"series length"}, run: chandeMomentum},
	"ta.mfi":        {params: []string{"series length"}, run: moneyFlow},
	"ta.tsi":        {params: []string{"source short_length long_length"}, run: trueStrength},
	"ta.macd":       {params: []string{"source fastlen slowlen siglen"}, run: convergenceDivergence},
	"ta.stoch":      {params: []string{"source high low length"}, run: stochastic},
	"ta.wpr":        {params: []string{"length"}, run: williamsPercentRange},
	"ta.dmi":        {params: []string{"diLength adxSmoothing"}, run: directionalMovement},
	"ta.kc":         {params: []string{"series length mult useTrueRange?"}, run: keltnerChannels},
	"ta.kcw":        {params: []string{"series length mult useTrueRange?"}, run: keltnerWidth},
	"ta.supertrend": {params: []string{"factor atrPeriod"}, run: superTrend},
	"ta.sar":        {params: []string{"start inc max"}, run: parabolicSAR},
	"ta.vwap":       {params: []string{"source anchor? stdev_mult?"}, run: anchoredVWAP},

	"ta.pivothigh":          {params: []string{"leftbars rightbars", "source leftbars rightbars"}, run: pivotCall("high")},
	"ta.pivotlow":           {params: []string{"leftbars rightbars", "source leftbars rightbars"}, run: pivotCall("low")},
	"ta.pivot_point_levels": {params: []string{"type anchor developing?"}, run: pivotPointLevels},
}

func (a pineArguments) candle() *Candle { return &a.vm.candles[a.vm.bar] }

func averageCall(kind windowKind) func(pineArguments) statefulValue {
	return func(args pineArguments) statefulValue {
		source := args.number(0)
		length, ok := args.length(1)
		if !ok {
			return statefulNA()
		}
		return statefulNumberOrNA(callState[callAverage](args).next(args.vm.bar, kind, source, args.candle().Volume, length))
	}
}

func hullAverage(args pineArguments) statefulValue {
	source := args.number(0)
	length, ok := args.length(1)
	if !ok {
		return statefulNA()
	}
	state, bar := callState[struct{ half, full, smooth callAverage }](args), args.vm.bar
	half := state.half.next(bar, weightedWindow, source, 0, max(1, length/2))
	full := state.full.next(bar, weightedWindow, source, 0, length)
	root := max(1, int(math.Round(math.Sqrt(float64(length)))))
	return statefulNumberOrNA(state.smooth.next(bar, weightedWindow, 2*half-full, 0, root))
}

func symmetricAverage(args pineArguments) statefulValue {
	values := callState[callValues](args)
	values.add(args.vm.bar, args.number(0), true)
	return statefulNumberOrNA((values.back(3) + 2*values.back(2) + 2*values.back(1) + values.back(0)) / 6)
}

func arnaudLegouxAverage(args pineArguments) statefulValue {
	source := args.number(0)
	length, ok := args.length(1)
	offset, sigma := args.number(2), args.number(3)
	values := callState[callValues](args)
	values.add(args.vm.bar, source, true)
	window := values.last(length)
	if !ok || window == nil {
		return statefulNA()
	}
	middle := offset * float64(length-1)
	if args.flag(4, false) {
		middle = math.Floor(middle)
	}
	spread := float64(length) / sigma
	total, weights := 0.0, 0.0
	for index, value := range window {
		distance := float64(index) - middle
		weight := math.Exp(-distance * distance / (2 * spread * spread))
		total += value * weight
		weights += weight
	}
	return statefulNumberOrNA(total / weights)
}

// linearRegression is the end of the least-squares line through the window,
// offset bars back on it.
func linearRegression(args pineArguments) statefulValue {
	source := args.number(0)
	length, ok := args.length(1)
	offset := args.numberOr(2, 0)
	values := callState[callValues](args)
	values.add(args.vm.bar, source, true)
	window := values.last(length)
	if !ok || window == nil {
		return statefulNA()
	}
	if length == 1 {
		return statefulNumberOrNA(source)
	}
	center := float64(length-1) / 2
	mean, products, squares := meanOf(window), 0.0, 0.0
	for index, value := range window {
		x := float64(index) - center
		products += x * (value - mean)
		squares += x * x
	}
	return statefulNumberOrNA(mean + products/squares*(center-offset))
}

func extremeCall(lowest, bars bool) func(pineArguments) statefulValue {
	return func(args pineArguments) statefulValue {
		source, at := args.candle().High, 0
		if lowest {
			source = args.candle().Low
		}
		if args.overload == 1 {
			source, at = args.number(0), 1
		}
		length, ok := args.length(at)
		if !ok {
			return statefulNA()
		}
		best, back := callState[extremeWindow](args).next(args.vm.bar, source, length, lowest)
		if bars && usable(best) {
			return statefulNumber(float64(-back))
		}
		return statefulNumberOrNA(best)
	}
}

func allTimeExtreme(pick func(a, b float64) float64) func(pineArguments) statefulValue {
	return func(args pineArguments) statefulValue {
		source := args.number(0)
		state := callState[barState[struct {
			value float64
			seen  bool
		}]](args).at(args.vm.bar)
		if usable(source) {
			if state.seen {
				source = pick(state.value, source)
			}
			state.value, state.seen = source, true
		}
		if !state.seen {
			return statefulNA()
		}
		return statefulNumber(state.value)
	}
}

// windowStatistic is a function of the last length values that are not na.
func windowStatistic(statistic func(window []float64) float64) pineBuiltin {
	return pineBuiltin{params: []string{"source length"}, run: func(args pineArguments) statefulValue {
		window := args.window()
		if window == nil {
			return statefulNA()
		}
		return statefulNumberOrNA(statistic(window))
	}}
}

// window is the last length values of source, for functions whose first two
// arguments are these. It is nil until there are enough.
func (args pineArguments) window() []float64 {
	source := args.number(0)
	length, ok := args.length(1)
	values := callState[callValues](args)
	values.add(args.vm.bar, source, false)
	if !ok {
		return nil
	}
	return values.last(length)
}

func maxOf(values []float64) float64 {
	best := values[0]
	for _, value := range values[1:] {
		best = max(best, value)
	}
	return best
}

func minOf(values []float64) float64 {
	best := values[0]
	for _, value := range values[1:] {
		best = min(best, value)
	}
	return best
}

func meanDeviationOf(window []float64) float64 {
	mean, total := meanOf(window), 0.0
	for _, value := range window {
		total += math.Abs(value - mean)
	}
	return total / float64(len(window))
}

func commodityChannel(window []float64) float64 {
	return (window[len(window)-1] - meanOf(window)) / (0.015 * meanDeviationOf(window))
}

func centerOfGravity(window []float64) float64 {
	weighted, total := 0.0, 0.0
	for index, value := range window {
		weighted += value * float64(len(window)-index)
		total += value
	}
	return -weighted / total
}

func rankCorrelationIndex(window []float64) float64 {
	bars := make([]float64, len(window))
	for index := range bars {
		bars[index] = float64(index + 1)
	}
	return 100 * correlationOf(ranksOf(window), bars)
}

func deviationCall(of func(variance float64) float64) func(pineArguments) statefulValue {
	return func(args pineArguments) statefulValue {
		window := args.window()
		biased := args.flag(2, true)
		if window == nil {
			return statefulNA()
		}
		return statefulNumberOrNA(of(varianceOf(window, biased)))
	}
}

// bands is the average of the window and mult standard deviations around it.
func (args pineArguments) bands() (basis, distance float64) {
	window := args.window()
	mult := args.number(2)
	if window == nil {
		return math.NaN(), math.NaN()
	}
	return meanOf(window), mult * math.Sqrt(varianceOf(window, true))
}

func bollingerBands(args pineArguments) statefulValue {
	basis, distance := args.bands()
	return statefulNumbers(basis, basis+distance, basis-distance)
}

func bollingerWidth(args pineArguments) statefulValue {
	basis, distance := args.bands()
	return statefulNumberOrNA(2 * distance / basis * 100)
}

func sortedStatistic(statistic func(sorted []float64) float64) func(pineArguments) statefulValue {
	return func(args pineArguments) statefulValue {
		source := args.number(0)
		length, ok := args.length(1)
		sorted := callState[sortedWindow](args).next(args.vm.bar, source, length)
		if !ok || sorted == nil {
			return statefulNA()
		}
		return statefulNumberOrNA(statistic(sorted))
	}
}

// percentileCall takes a percentile of the window. strict functions are na as
// long as a na is among the last length values.
func percentileCall(percentile func(sorted []float64, percentage float64) float64, strict bool) func(pineArguments) statefulValue {
	return func(args pineArguments) statefulValue {
		source := args.number(0)
		length, ok := args.length(1)
		percentage := args.number(2)
		state, bar := callState[struct {
			window sortedWindow
			clean  barState[int] // calls since the last na
		}](args), args.vm.bar
		sorted := state.window.next(bar, source, length)
		clean := state.clean.at(bar)
		if *clean++; !usable(source) {
			*clean = 0
		}
		if !ok || sorted == nil || !usable(percentage) || strict && *clean < length {
			return statefulNA()
		}
		return statefulNumber(percentile(sorted, percentage))
	}
}

func percentRank(args pineArguments) statefulValue {
	source := args.number(0)
	length, ok := args.length(1)
	values := callState[callValues](args)
	values.add(args.vm.bar, source, true)
	window := values.last(length + 1)
	if !ok || window == nil || hasNaN(window) {
		return statefulNA()
	}
	count := 0
	for _, value := range window[:length] {
		if value <= source {
			count++
		}
	}
	return statefulNumber(100 * float64(count) / float64(length))
}

func correlationCall(args pineArguments) statefulValue {
	first, second := args.number(0), args.number(1)
	length, ok := args.length(2)
	state, bar := callState[struct{ first, second callValues }](args), args.vm.bar
	if !usable(first) || !usable(second) {
		first, second = math.NaN(), math.NaN()
	}
	state.first.add(bar, first, false)
	state.second.add(bar, second, false)
	a, b := state.first.last(length), state.second.last(length)
	if !ok || a == nil {
		return statefulNA()
	}
	return statefulNumberOrNA(correlationOf(a, b))
}

// changeCall is ta.change and ta.mom. The change of a bool is whether it changed.
func changeCall(args pineArguments) statefulValue {
	source := args.value(0)
	length, ok := 1, true
	if args.has(1) {
		length, ok = args.length(1)
	}
	values := callState[callValues](args)
	if source.kind == statefulValueBool {
		now := 0.0
		if source.boolean {
			now = 1
		}
		values.add(args.vm.bar, now, true)
		before := values.back(length)
		return statefulBool(usable(before) && before != now)
	}
	now := statefulNumeric(source)
	values.add(args.vm.bar, now, true)
	if !ok {
		return statefulNA()
	}
	return statefulNumberOrNA(now - values.back(length))
}

func rateOfChange(args pineArguments) statefulValue {
	source := args.number(0)
	length, ok := args.length(1)
	values := callState[callValues](args)
	values.add(args.vm.bar, source, true)
	if !ok {
		return statefulNA()
	}
	before := values.back(length)
	return statefulNumberOrNA(100 * (source - before) / before)
}

// trendCall tests the source against each of the length values before it.
func trendCall(holds func(now, before float64) bool) func(pineArguments) statefulValue {
	return func(args pineArguments) statefulValue {
		source := args.number(0)
		length, ok := args.length(1)
		values := callState[callValues](args)
		added := values.add(args.vm.bar, source, false)
		if !ok || !added || len(values.values) < 2 {
			return statefulBool(false)
		}
		for back := 1; back <= length && back < len(values.values); back++ {
			if !holds(source, values.back(back)) {
				return statefulBool(false)
			}
		}
		return statefulBool(true)
	}
}

func crossCall(over, under bool) func(pineArguments) statefulValue {
	return func(args pineArguments) statefulValue {
		a, b := args.number(0), args.number(1)
		state := callState[barState[struct {
			a, b float64
			seen bool
		}]](args).at(args.vm.bar)
		crossed := false
		if state.seen && usable(a) && usable(b) && usable(state.a) && usable(state.b) {
			crossed = over && a > b && state.a <= state.b || under && a < b && state.a >= state.b
		}
		state.a, state.b, state.seen = a, b, true
		return statefulBool(crossed)
	}
}

func barsSince(args pineArguments) statefulValue {
	truthy := args.condition(0)
	state := callState[barState[struct {
		count int
		seen  bool
	}]](args).at(args.vm.bar)
	if state.count++; truthy {
		state.count, state.seen = 0, true
	}
	if !state.seen {
		return statefulNA()
	}
	return statefulNumber(float64(state.count))
}

func valueWhen(args pineArguments) statefulValue {
	truthy, source, occurrence := args.condition(0), args.value(1), args.integer(2, 0)
	state := callState[struct {
		bar    int
		added  bool
		values []statefulValue
	}](args)
	if state.bar == args.vm.bar+1 && state.added {
		state.values = state.values[:len(state.values)-1]
	}
	if state.bar, state.added = args.vm.bar+1, truthy; truthy {
		state.values = append(state.values, source)
	}
	if at := len(state.values) - 1 - occurrence; at >= 0 && at < len(state.values) {
		return state.values[at]
	}
	return args.vm.valueBack(statefulNA(), source)
}

func cumulativeSum(args pineArguments) statefulValue {
	source := args.number(0)
	total := callState[barState[float64]](args).at(args.vm.bar)
	if usable(source) {
		*total += source
	}
	return statefulNumber(*total)
}

// trueRange of a bar is na when there is no close before it, unless handleNA
// takes the bar's own range instead.
func trueRange(candles []Candle, bar int, handleNA bool) float64 {
	c := &candles[bar]
	if bar == 0 {
		if handleNA {
			return c.High - c.Low
		}
		return math.NaN()
	}
	before := candles[bar-1].Close
	return max(c.High-c.Low, math.Abs(c.High-before), math.Abs(c.Low-before))
}

func trueRangeCall(args pineArguments) statefulValue {
	return statefulNumberOrNA(trueRange(args.vm.candles, args.vm.bar, args.flag(0, false)))
}

func averageTrueRange(args pineArguments) statefulValue {
	length, ok := args.length(0)
	state := callState[barState[recursiveAverage]](args).at(args.vm.bar)
	if !ok {
		return statefulNA()
	}
	return statefulNumberOrNA(state.next(trueRange(args.vm.candles, args.vm.bar, true), length, false))
}

// momentum gives the change since the previous value and remembers this one.
type momentum struct {
	previous float64
	seen     bool
}

func (m *momentum) next(value float64) float64 {
	if !usable(value) {
		return math.NaN()
	}
	change := math.NaN()
	if m.seen {
		change = value - m.previous
	}
	m.previous, m.seen = value, true
	return change
}

func relativeStrength(args pineArguments) statefulValue {
	source := args.number(0)
	length, ok := args.length(1)
	state := callState[barState[strengthIndex]](args).at(args.vm.bar)
	if !ok {
		return statefulNA()
	}
	return statefulNumberOrNA(state.next(source, length))
}

// chandeMomentum compares the sums of the rises and of the falls in the window.
func chandeMomentum(args pineArguments) statefulValue {
	source := args.number(0)
	length, ok := args.length(1)
	state, bar := callState[struct {
		change   barState[momentum]
		up, down callAverage
	}](args), args.vm.bar
	change := state.change.at(bar).next(source)
	up := state.up.next(bar, sumWindow, math.Max(change, 0), 0, length)
	down := state.down.next(bar, sumWindow, math.Max(-change, 0), 0, length)
	if !ok {
		return statefulNA()
	}
	return statefulNumberOrNA(100 * (up - down) / (up + down))
}

func moneyFlow(args pineArguments) statefulValue {
	source, volume := args.number(0), args.candle().Volume
	length, ok := args.length(1)
	state, bar := callState[struct {
		change   barState[momentum]
		up, down callAverage
	}](args), args.vm.bar
	change := state.change.at(bar).next(source)
	flow := func(counts bool) float64 {
		switch {
		case !usable(source):
			return math.NaN()
		case counts:
			return source * volume
		}
		return 0
	}
	// Without a previous value neither comparison is true, so both count.
	up := state.up.next(bar, sumWindow, flow(!(change <= 0)), 0, length)
	down := state.down.next(bar, sumWindow, flow(!(change >= 0)), 0, length)
	if !ok || !usable(up) {
		return statefulNA()
	}
	return statefulNumberOrNA(100 * up / (up + down))
}

func trueStrength(args pineArguments) statefulValue {
	source := args.number(0)
	short, okShort := args.length(1)
	long, okLong := args.length(2)
	state := callState[barState[struct {
		momentum
		slow, fast, slowSize, fastSize recursiveAverage
	}]](args).at(args.vm.bar)
	if !okShort || !okLong {
		return statefulNA()
	}
	change := state.momentum.next(source)
	smooth := state.fast.next(state.slow.next(change, long, true), short, true)
	size := state.fastSize.next(state.slowSize.next(math.Abs(change), long, true), short, true)
	return statefulNumberOrNA(smooth / size)
}

func convergenceDivergence(args pineArguments) statefulValue {
	source := args.number(0)
	fast, okFast := args.length(1)
	slow, okSlow := args.length(2)
	signal, okSignal := args.length(3)
	state := callState[barState[struct{ fast, slow, signal recursiveAverage }]](args).at(args.vm.bar)
	if !okFast || !okSlow || !okSignal {
		return statefulNumbers(math.NaN(), math.NaN(), math.NaN())
	}
	line := state.fast.next(source, fast, true) - state.slow.next(source, slow, true)
	average := state.signal.next(line, signal, true)
	return statefulNumbers(line, average, line-average)
}

func stochastic(args pineArguments) statefulValue {
	source, high, low := args.number(0), args.number(1), args.number(2)
	length, ok := args.length(3)
	return statefulNumberOrNA(args.stochasticOf(source, high, low, length, ok))
}

func williamsPercentRange(args pineArguments) statefulValue {
	length, ok := args.length(0)
	c := args.candle()
	return statefulNumberOrNA(args.stochasticOf(c.Close, c.High, c.Low, length, ok) - 100)
}

// stochasticOf is where source lies between the lowest low and the highest high
// of the window, in percent.
func (args pineArguments) stochasticOf(source, high, low float64, length int, ok bool) float64 {
	state, bar := callState[struct{ highest, lowest extremeWindow }](args), args.vm.bar
	top, _ := state.highest.next(bar, high, length, false)
	bottom, _ := state.lowest.next(bar, low, length, true)
	if !ok || len(state.highest.values.values) < length {
		return math.NaN()
	}
	return 100 * (source - bottom) / (top - bottom)
}

func directionalMovement(args pineArguments) statefulValue {
	length, okLength := args.length(0)
	smoothing, okSmoothing := args.length(1)
	state := callState[barState[struct {
		high, low                      momentum
		rangeAverage, plus, minus, adx recursiveAverage
		lastPlus, lastMinus            float64
	}]](args).at(args.vm.bar)
	if !okLength || !okSmoothing {
		return statefulNumbers(math.NaN(), math.NaN(), math.NaN())
	}
	c := args.candle()
	up, down := state.high.next(c.High), -state.low.next(c.Low)
	plusMove, minusMove := 0.0, 0.0
	switch {
	case math.IsNaN(up):
		plusMove, minusMove = math.NaN(), math.NaN()
	case up > down && up > 0:
		plusMove = up
	case down > up && down > 0:
		minusMove = down
	}
	size := state.rangeAverage.next(trueRange(args.vm.candles, args.vm.bar, false), length, false)
	plus := 100 * state.plus.next(plusMove, length, false) / size
	minus := 100 * state.minus.next(minusMove, length, false) / size
	// A window without any range keeps the last direction.
	if state.plus.seen >= length && !usable(plus) {
		plus, minus = state.lastPlus, state.lastMinus
	}
	state.lastPlus, state.lastMinus = plus, minus
	total := plus + minus
	if total == 0 {
		total = 1
	}
	adx := 100 * state.adx.next(math.Abs(plus-minus)/total, smoothing, false)
	return statefulNumbers(plus, minus, adx)
}

func (args pineArguments) keltner() (basis, distance float64) {
	source := args.number(0)
	length, ok := args.length(1)
	mult, useTrueRange := args.number(2), args.flag(3, true)
	state := callState[barState[struct{ basis, size recursiveAverage }]](args).at(args.vm.bar)
	if !ok {
		return math.NaN(), math.NaN()
	}
	size := args.candle().High - args.candle().Low
	if useTrueRange {
		size = trueRange(args.vm.candles, args.vm.bar, false)
	}
	return state.basis.next(source, length, true), mult * state.size.next(size, length, true)
}

func keltnerChannels(args pineArguments) statefulValue {
	basis, distance := args.keltner()
	return statefulNumbers(basis, basis+distance, basis-distance)
}

func keltnerWidth(args pineArguments) statefulValue {
	basis, distance := args.keltner()
	return statefulNumberOrNA(2 * distance / basis)
}

// superTrend follows the price with a band of factor average true ranges. The
// direction is 1 while the price is below the line and -1 while it is above.
func superTrend(args pineArguments) statefulValue {
	factor := args.number(0)
	length, ok := args.length(1)
	state := callState[barState[struct {
		size                recursiveAverage
		upper, lower, trend float64
		started             bool
	}]](args).at(args.vm.bar)
	if !ok {
		return statefulNumbers(math.NaN(), math.NaN())
	}
	size := state.size.next(trueRange(args.vm.candles, args.vm.bar, true), length, false)
	if !usable(size) {
		return statefulTuple(statefulNA(), statefulNumber(1))
	}
	c := args.candle()
	middle := (c.High + c.Low) / 2
	upper, lower := middle+factor*size, middle-factor*size
	direction := 1.0
	if state.started {
		before := args.vm.candles[args.vm.bar-1].Close
		if !(lower > state.lower || before < state.lower) {
			lower = state.lower
		}
		if !(upper < state.upper || before > state.upper) {
			upper = state.upper
		}
		if state.trend == state.upper {
			if c.Close > upper {
				direction = -1
			}
		} else if !(c.Close < lower) {
			direction = -1
		}
	}
	trend := upper
	if direction < 0 {
		trend = lower
	}
	state.upper, state.lower, state.trend, state.started = upper, lower, trend, true
	return statefulNumbers(trend, direction)
}

func parabolicSAR(args pineArguments) statefulValue {
	start, step, limit := args.number(0), args.number(1), args.number(2)
	state := callState[barState[struct {
		calls                 int
		result, extreme, pace float64
		below                 bool
	}]](args).at(args.vm.bar)
	state.calls++
	if state.calls < 2 || args.vm.bar == 0 {
		return statefulNA()
	}
	bar, candles := args.vm.bar, args.vm.candles
	c, previous := &candles[bar], &candles[bar-1]
	if state.calls == 2 {
		state.pace = start
		if c.Close > previous.Close {
			state.below, state.extreme, state.result = true, c.High, previous.Low
		} else {
			state.below, state.extreme, state.result = false, c.Low, previous.High
		}
	}
	first := state.calls == 2
	state.result += state.pace * (state.extreme - state.result)
	if state.below && state.result > c.Low {
		first, state.below = true, false
		state.result, state.extreme, state.pace = math.Max(c.High, state.extreme), c.Low, start
	} else if !state.below && state.result < c.High {
		first, state.below = true, true
		state.result, state.extreme, state.pace = math.Min(c.Low, state.extreme), c.High, start
	}
	if !first && (state.below && c.High > state.extreme || !state.below && c.Low < state.extreme) {
		if state.pace = math.Min(state.pace+step, limit); state.below {
			state.extreme = c.High
		} else {
			state.extreme = c.Low
		}
	}
	if state.below {
		state.result = math.Min(state.result, previous.Low)
		if bar > 1 {
			state.result = math.Min(state.result, candles[bar-2].Low)
		}
	} else {
		state.result = math.Max(state.result, previous.High)
		if bar > 1 {
			state.result = math.Max(state.result, candles[bar-2].High)
		}
	}
	return statefulNumberOrNA(state.result)
}

// volumeWeighted is a volume weighted average price since its anchor.
type volumeWeighted struct {
	priceVolume, squareVolume, volume float64
}

func (w *volumeWeighted) next(price, volume float64) (average, deviation float64) {
	if usable(price) && usable(volume) {
		w.priceVolume += price * volume
		w.squareVolume += price * price * volume
		w.volume += volume
	}
	if w.volume <= 0 {
		return math.NaN(), math.NaN()
	}
	average = w.priceVolume / w.volume
	return average, math.Sqrt(math.Max(0, w.squareVolume/w.volume-average*average))
}

func anchoredVWAP(args pineArguments) statefulValue {
	source := args.number(0)
	anchored := false
	if args.has(1) {
		anchored = args.condition(1)
	} else {
		anchored = args.vm.periodChanged(timeframePeriod{unit: 'D', amount: 1})
	}
	state := callState[barState[struct {
		volumeWeighted
		started bool
	}]](args).at(args.vm.bar)
	if anchored {
		state.volumeWeighted, state.started = volumeWeighted{}, true
	}
	average, deviation := math.NaN(), math.NaN()
	if state.started {
		average, deviation = state.next(source, args.candle().Volume)
	}
	if !args.has(2) {
		return statefulNumberOrNA(average)
	}
	distance := args.number(2) * deviation
	return statefulNumbers(average, average+distance, average-distance)
}

// dailyVWAP is the ta.vwap variable: the average of hlc3 in each trading day.
func dailyVWAP(vm *statefulVM) []float64 {
	typical := make([]float64, len(vm.candles))
	for index, c := range vm.candles {
		typical[index] = (c.High + c.Low + c.Close) / 3
	}
	return sessionVWAP(typical, vm.candles, vm.tradingCalendar())
}

// pivotCall finds the bar that is higher (or lower) than all leftbars before and
// all rightbars after it, on the bar that completes the right side.
func pivotCall(kind string) func(pineArguments) statefulValue {
	higher := kind == "high"
	return func(args pineArguments) statefulValue {
		source, at := args.candle().Low, 0
		if higher {
			source = args.candle().High
		}
		if args.overload == 1 {
			source, at = args.number(0), 1
		}
		left, right := max(0, args.integer(at, 1)), max(0, args.integer(at+1, 1))
		values := callState[callValues](args)
		values.add(args.vm.bar, source, true)
		window := values.last(left + right + 1)
		if window == nil {
			return statefulNA()
		}
		center := window[left]
		if !usable(center) {
			return statefulNA()
		}
		for index, value := range window {
			if index == left {
				continue
			}
			if higher && !(value < center) || !higher && !(value > center) {
				return statefulNA()
			}
		}
		return statefulNumber(center)
	}
}

// pivotPeriod is the price range since an anchor.
type pivotPeriod struct {
	open, high, low, close float64
	started                bool
}

func (p *pivotPeriod) add(c *Candle) {
	if !p.started {
		*p = pivotPeriod{open: c.Open, high: c.High, low: c.Low, started: true}
	}
	p.high, p.low, p.close = math.Max(p.high, c.High), math.Min(p.low, c.Low), c.Close
}

func pivotPointLevels(args pineArguments) statefulValue {
	kind, anchored, developing := args.text(0, "Traditional"), args.condition(1), args.flag(2, false)
	if developing && kind == "Woodie" {
		return args.fail(`ta.pivot_point_levels() cannot be developing with the "Woodie" type`)
	}
	state := callState[barState[struct {
		period pivotPeriod
		levels [11]float64
		ready  bool
	}]](args).at(args.vm.bar)
	c := args.candle()
	if anchored {
		if state.period.started {
			state.levels, state.ready = state.period.levels(kind, c.Open), true
		}
		state.period = pivotPeriod{}
	}
	state.period.add(c)
	levels, ready := state.levels, state.ready
	if developing {
		levels, ready = state.period.levels(kind, c.Open), true
	}
	values := make([]statefulValue, len(levels))
	for index := range values {
		if values[index] = statefulNA(); ready {
			values[index] = statefulNumberOrNA(levels[index])
		}
	}
	return statefulArrayOf("float", values)
}

// levels are P, R1, S1, R2, S2, ... R5, S5 of a period, na where the type has none.
func (p pivotPeriod) levels(kind string, nextOpen float64) [11]float64 {
	levels := [11]float64{}
	for index := range levels {
		levels[index] = math.NaN()
	}
	high, low, size := p.high, p.low, p.high-p.low
	pivot := (high + low + p.close) / 3
	set := func(values ...float64) { copy(levels[1:], values) }
	switch kind {
	case "Fibonacci":
		set(pivot+0.382*size, pivot-0.382*size, pivot+0.618*size, pivot-0.618*size, pivot+size, pivot-size)
	case "Woodie":
		pivot = (high + low + 2*nextOpen) / 4
		r3, s3 := high+2*(pivot-low), low-2*(high-pivot)
		set(2*pivot-low, 2*pivot-high, pivot+size, pivot-size, r3, s3, r3+size, s3-size)
	case "Classic":
		set(2*pivot-low, 2*pivot-high, pivot+size, pivot-size, pivot+2*size, pivot-2*size, pivot+3*size, pivot-3*size)
	case "DM":
		sum := high + low + 2*p.close
		if p.close > p.open {
			sum = 2*high + low + p.close
		} else if p.close < p.open {
			sum = high + 2*low + p.close
		}
		pivot = sum / 4
		set(sum/2-low, sum/2-high)
	case "Camarilla":
		r5 := high / low * p.close
		set(p.close+1.1*size/12, p.close-1.1*size/12, p.close+1.1*size/6, p.close-1.1*size/6,
			p.close+1.1*size/4, p.close-1.1*size/4, p.close+1.1*size/2, p.close-1.1*size/2, r5, 2*p.close-r5)
	default:
		set(2*pivot-low, 2*pivot-high, pivot+size, pivot-size,
			2*pivot+high-2*low, 2*pivot-2*high+low, 3*pivot+high-3*low, 3*pivot-3*high+low,
			4*pivot+high-4*low, 4*pivot-4*high+low)
	}
	levels[0] = pivot
	return levels
}

// The volume variables of ta.* add up over the whole chart.

func cumulate(candles []Candle, step func(bar int) float64) []float64 {
	out, total := make([]float64, len(candles)), 0.0
	for bar := range candles {
		if change := step(bar); usable(change) {
			total += change
		}
		out[bar] = total
	}
	return out
}

func onBalanceVolume(vm *statefulVM) []float64 {
	return cumulate(vm.candles, func(bar int) float64 {
		if bar == 0 {
			return math.NaN()
		}
		return pineSign(vm.candles[bar].Close-vm.candles[bar-1].Close) * vm.candles[bar].Volume
	})
}

func accumulationDistribution(vm *statefulVM) []float64 {
	return cumulate(vm.candles, func(bar int) float64 {
		c := vm.candles[bar]
		if c.High == c.Low {
			return 0
		}
		return (2*c.Close - c.Low - c.High) / (c.High - c.Low) * c.Volume
	})
}

func priceVolumeTrend(vm *statefulVM) []float64 {
	return cumulate(vm.candles, func(bar int) float64 {
		if bar == 0 {
			return math.NaN()
		}
		before := vm.candles[bar-1].Close
		return (vm.candles[bar].Close - before) / before * vm.candles[bar].Volume
	})
}

func williamsAccumulation(vm *statefulVM) []float64 {
	return cumulate(vm.candles, func(bar int) float64 {
		if bar == 0 {
			return 0
		}
		c, before := vm.candles[bar], vm.candles[bar-1].Close
		switch {
		case c.Close > before:
			return c.Close - math.Min(c.Low, before)
		case c.Close < before:
			return c.Close - math.Max(c.High, before)
		}
		return 0
	})
}

// volumeIndex is ta.nvi or ta.pvi: an index that follows the price only on the
// bars whose volume counts against the bar before.
func volumeIndex(counts func(volume, previous float64) bool) func(vm *statefulVM) []float64 {
	return func(vm *statefulVM) []float64 {
		out, index := make([]float64, len(vm.candles)), 1.0
		for bar, c := range vm.candles {
			if bar > 0 {
				before := vm.candles[bar-1]
				if c.Close != 0 && before.Close != 0 && counts(c.Volume, before.Volume) {
					index += (c.Close - before.Close) / before.Close * index
				}
			}
			out[bar] = index
		}
		return out
	}
}
