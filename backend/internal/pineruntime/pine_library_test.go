package pineruntime

import (
	"context"
	"fmt"
	"math"
	"strings"
	"testing"
)

// labelTexts runs statements and gives the text of each expression on the last bar.
func labelTexts(t *testing.T, statements string, expressions []string, request CompileRequest) []string {
	t.Helper()
	var source strings.Builder
	source.WriteString("//@version=6\nindicator(\"Library\", max_labels_count = 500)\n" + statements + "\n")
	for index, expression := range expressions {
		fmt.Fprintf(&source, "value%d = str.tostring(%s)\n", index, expression)
	}
	source.WriteString("if barstate.islast\n")
	for index := range expressions {
		fmt.Fprintf(&source, "    label.new(bar_index, close, \"=\" + value%d)\n", index)
	}
	request.SourceCode = source.String()
	if request.Candles == nil {
		request.Candles, request.Timeframe = sampleIntradayCandles(2), "15m"
	}
	response := Compile(context.Background(), request)
	if len(response.Errors) > 0 {
		t.Fatalf("errors: %v", response.Errors)
	}
	if len(response.Result.Labels) != len(expressions) {
		t.Fatalf("%d labels for %d expressions", len(response.Result.Labels), len(expressions))
	}
	texts := make([]string, len(expressions))
	for index, label := range response.Result.Labels {
		texts[index] = strings.TrimPrefix(label.Text, "=")
	}
	return texts
}

// TestPineLibraryValues checks functions whose result follows from the
// reference alone. A line is an expression and the text of its value.
func TestPineLibraryValues(t *testing.T) {
	const statements = `
a = array.from(3, 1, 4, 1, 5, 9, 2, 6)
s = array.from("b", "a", "c")
sorted() =>
    b = a.copy()
    b.sort(order.descending)
    b
flipped() =>
    b = a.copy()
    b.reverse()
    b
spliced() =>
    b = a.copy()
    b.insert(1, 7)
    b.remove(0)
    b.unshift(8)
    b.push(10)
    b.shift()
    b.pop()
    b
sliced() =>
    b = a.copy()
    part = b.slice(1, 4)
    part.set(0, 99)
    b
m() =>
    x = matrix.new<float>(2, 2, 0)
    x.set(0, 0, 1)
    x.set(0, 1, 2)
    x.set(1, 0, 3)
    x.set(1, 1, 4)
    x
prices() =>
    p = map.new<string, float>()
    p.put("x", 1)
    p.put("y", 2)
    p.put("x", 3)
    p
moment = timestamp("GMT+0", 2024, 2, 29, 13, 5, 7)
`
	table := `
array.sum(a) | 31
a.avg() | 3.875
a.min() | 1
a.max() | 9
a.max(1) | 6
a.range() | 8
a.median() | 3.5
a.mode() | 1
a.size() | 8
a.first() | 3
a.last() | 6
a.get(-1) | 6
a.indexof(1) | 1
a.lastindexof(1) | 3
a.includes(9) | true
a.includes(8) | false
a.variance() | 6.609375
a.variance(false) | 7.5535714286
a.stdev() | 2.5708704752
sorted() | [9, 6, 5, 4, 3, 2, 1, 1]
flipped() | [6, 2, 9, 5, 1, 4, 1, 3]
spliced() | [7, 1, 4, 1, 5, 9, 2, 6]
sliced() | [3, 99, 4, 1, 5, 9, 2, 6]
s.join("-") | b-a-c
a.sort_indices().get(0) | 1
array.binary_search(array.from(1, 3, 5), 3) | 1
array.binary_search(array.from(1, 3, 5), 4) | -1
array.binary_search_leftmost(array.from(1, 3, 5), 4) | 1
array.binary_search_rightmost(array.from(1, 3, 5), 4) | 2
array.percentile_nearest_rank(array.from(1, 2, 3, 4, 5), 50) | 3
array.percentile_linear_interpolation(array.from(1, 2, 3, 4), 50) | 2.5
array.covariance(array.from(1, 2, 3), array.from(2, 4, 6)) | 1.3333333333
array.every(array.from(true, false)) | false
array.some(array.from(true, false)) | true
array.abs(array.from(-1, 2)) | [1, 2]
array.concat(array.from(1), array.from(2)) | [1, 2]
array.new<int>(3, 5) | [5, 5, 5]
m().det() | -2
m().trace() | 5
m().sum(m()).get(1, 1) | 8
m().avg() | 2.5
m().max() | 4
m().transpose().get(0, 1) | 3
m().mult(m()).get(0, 0) | 7
m().mult(2).get(1, 1) | 8
m().inv().get(0, 0) | -2
m().pow(2).get(1, 1) | 22
m().rank() | 2
m().rows() | 2
m().elements_count() | 4
m().is_square() | true
m().is_symmetric() | false
m().kron(m()).columns() | 4
m().row(1) | [3, 4]
m().col(1) | [2, 4]
prices().get("x") | 3
prices().size() | 2
prices().contains("z") | false
prices().keys() | [x, y]
prices().values() | [3, 2]
str.length("hello") | 5
str.upper("abc") | ABC
str.lower("ABC") | abc
str.contains("hello", "ell") | true
str.startswith("hello", "he") | true
str.endswith("hello", "lo") | true
str.pos("hello", "l") | 2
str.substring("hello", 1, 3) | el
str.substring("hello", 3) | lo
str.replace("a-a-a", "a", "b", 1) | a-b-a
str.replace_all("a-a-a", "a", "b") | b-b-b
str.repeat("ab", 3, ",") | ab,ab,ab
str.trim("  x ") | x
str.split("a,b,c", ",").get(1) | b
str.match("XAUUSD 2024", "[0-9]+") | 2024
str.tonumber("1.5") + 1 | 2.5
str.format("{0} and {1,number,#.##}", "x", 1.239) | x and 1.24
str.format_time(moment, "yyyy-MM-dd HH:mm:ss", "GMT+0") | 2024-02-29 13:05:07
str.format_time(moment, "yyyy-MM-dd HH:mm", "UTC+7") | 2024-02-29 20:05
math.avg(1, 2, 6) | 3
math.sign(-3) | -1
math.round(2.345, 2) | 2.35
math.round(-2.5) | -3
math.pow(2, 10) | 1024
math.log10(1000) | 3
math.todegrees(math.pi) | 180
math.toradians(180) == math.pi | true
math.round_to_mintick(1.23456) | 1.23
math.cos(0) | 1
int(3.9) | 3
int(-3.9) | -3
year(moment) | 2024
month(moment, "GMT+0") | 2
dayofmonth(moment, "GMT+0") | 29
dayofweek(moment, "GMT+0") == dayofweek.thursday | true
hour(moment, "GMT+7") | 20
minute(moment) | 5
second(moment) | 7
weekofyear(moment) | 9
timestamp("2024-02-29T13:05:07Z") == moment | true
timestamp("29 Feb 2024 13:05:07 +0000") == moment | true
timestamp(2024, 2, 29) - timestamp(2024, 2, 28) | 86400000
timeframe.in_seconds("60") | 3600
timeframe.in_seconds("D") | 86400
timeframe.in_seconds() | 900
timeframe.from_seconds(3600) | 60
timeframe.from_seconds(86400) | 1D
timeframe.multiplier | 15
timeframe.isintraday | true
timeframe.main_period | 15
time_close - time | 900000
color.r(color.rgb(10, 20, 30, 40)) | 10
color.g(color.rgb(10, 20, 30, 40)) | 20
color.b(color.rgb(10, 20, 30, 40)) | 30
color.t(color.rgb(10, 20, 30, 40)) | 40
color.r(color.from_gradient(5, 0, 10, color.rgb(0, 0, 0), color.rgb(100, 0, 0))) | 50
na(na) | true
nz(na, 7) | 7
7 % 3 | 1
7 / 2 | 3.5
not (1 == 2) | true
syminfo.ticker | XAUUSDM
syminfo.mintick | 0.01
syminfo.pricescale | 100
syminfo.minmove | 1
last_bar_index - bar_index | 0
math.pi | 3.1415926536
`
	expressions, wants := []string{}, []string{}
	for _, line := range strings.Split(strings.TrimSpace(table), "\n") {
		expression, want, _ := strings.Cut(line, " | ")
		expressions, wants = append(expressions, expression), append(wants, want)
	}
	texts := labelTexts(t, statements, expressions, CompileRequest{
		Candles: sampleIntradayCandles(2), Timeframe: "15m", Symbol: "XAUUSDM", Mintick: 0.01, Timezone: "UTC",
	})
	for index, want := range wants {
		if texts[index] != want {
			t.Errorf("%s = %q, want %q", expressions[index], texts[index], want)
		}
	}
}

// TestPineIndicatorDefinitions compares the ta.* functions with the Pine code
// the reference explains them by.
func TestPineIndicatorDefinitions(t *testing.T) {
	const definitions = `
own_swma(x) => x[3] * 1 / 6 + x[2] * 2 / 6 + x[1] * 2 / 6 + x[0] * 1 / 6
own_alma(series, windowsize, offset, sigma) =>
    m = offset * (windowsize - 1)
    s = windowsize / sigma
    norm = 0.0
    sum = 0.0
    for i = 0 to windowsize - 1
        weight = math.exp(-1 * math.pow(i - m, 2) / (2 * math.pow(s, 2)))
        norm := norm + weight
        sum := sum + series[windowsize - i - 1] * weight
    sum / norm
own_cmo(series, length) =>
    float mom = ta.change(series)
    float sm1 = math.sum(mom >= 0 ? mom : 0.0, length)
    float sm2 = math.sum(mom >= 0 ? 0.0 : -mom, length)
    100 * (sm1 - sm2) / (sm1 + sm2)
own_cog(source, length) =>
    sum = math.sum(source, length)
    num = 0.0
    for i = 0 to length - 1
        price = source[i]
        num := num + price * (i + 1)
    -num / sum
own_dev(source, length) =>
    mean = ta.sma(source, length)
    sum = 0.0
    for i = 0 to length - 1
        val = source[i]
        sum := sum + math.abs(val - mean)
    sum / length
own_stdev(src, length) =>
    avg = ta.sma(src, length)
    sumOfSquareDeviations = 0.0
    for i = 0 to length - 1
        sumOfSquareDeviations := sumOfSquareDeviations + math.pow(src[i] - avg, 2)
    math.sqrt(sumOfSquareDeviations / length)
own_tsi(source, short, long) =>
    pc = ta.change(source)
    smoothed = ta.ema(ta.ema(pc, long), short)
    absolute = ta.ema(ta.ema(math.abs(pc), long), short)
    smoothed / absolute
own_mfi(src, length) =>
    upper = math.sum(volume * (ta.change(src) <= 0.0 ? 0.0 : src), length)
    lower = math.sum(volume * (ta.change(src) >= 0.0 ? 0.0 : src), length)
    100.0 - (100.0 / (1.0 + upper / lower))
own_supertrend(factor, atrPeriod) =>
    src = hl2
    atr = ta.atr(atrPeriod)
    upperBand = src + factor * atr
    lowerBand = src - factor * atr
    prevLowerBand = nz(lowerBand[1])
    prevUpperBand = nz(upperBand[1])
    lowerBand := lowerBand > prevLowerBand or close[1] < prevLowerBand ? lowerBand : prevLowerBand
    upperBand := upperBand < prevUpperBand or close[1] > prevUpperBand ? upperBand : prevUpperBand
    int _direction = na
    float superTrend = na
    prevSuperTrend = superTrend[1]
    if na(atr[1])
        _direction := 1
    else if prevSuperTrend == prevUpperBand
        _direction := close > upperBand ? -1 : 1
    else
        _direction := close < lowerBand ? 1 : -1
    superTrend := _direction == -1 ? lowerBand : upperBand
    [superTrend, _direction]
own_obv() => ta.cum(math.sign(ta.change(close)) * volume)
own_pvt() => ta.cum(ta.change(close) / close[1] * volume)
own_nvi() =>
    float result = 1.0
    float previous = (nz(result[1], 0.0) == 0.0) ? 1.0 : result[1]
    if nz(close, 0.0) == 0.0 or nz(close[1], 0.0) == 0.0
        result := previous
    else
        result := (volume < nz(volume[1], 0.0)) ? previous + ((close - close[1]) / close[1]) * previous : previous
    result
own_wad() =>
    trueHigh = math.max(high, close[1])
    trueLow = math.min(low, close[1])
    mom = ta.change(close)
    gain = (mom > 0) ? close - trueLow : (mom < 0) ? close - trueHigh : 0
    ta.cum(gain)
own_barssince() =>
    var int n = na
    n := close > ta.highest(close, 12)[1] ? 0 : n + 1
    n
[superLine, superWay] = ta.supertrend(3, 10)
[ownLine, ownWay] = own_supertrend(3, 10)
[middle, upper, lower] = ta.bb(close, 5, 4)
[macdLine, signalLine, histogram] = ta.macd(close, 12, 26, 9)
[kcMiddle, kcUpper, kcLower] = ta.kc(close, 5, 4)
span = ta.atr(1)
jump = close > ta.highest(close, 12)[1]
`
	table := `
ta.swma(close) | own_swma(close)
ta.alma(close, 9, 0.85, 6) | own_alma(close, 9, 0.85, 6)
ta.cmo(close, 5) | own_cmo(close, 5)
ta.cog(close, 10) | own_cog(close, 10)
ta.dev(close, 10) | own_dev(close, 10)
ta.stdev(close, 5) | own_stdev(close, 5)
ta.variance(close, 5) | math.pow(own_stdev(close, 5), 2)
ta.cci(close, 10) | (close - ta.sma(close, 10)) / (0.015 * own_dev(close, 10))
ta.tsi(close, 13, 25) | own_tsi(close, 13, 25)
ta.mfi(hlc3, 14) | own_mfi(hlc3, 14)
ta.wpr(14) | 100 * (close - ta.highest(14)) / (ta.highest(14) - ta.lowest(14))
ta.stoch(close, high, low, 14) | 100 * (close - ta.lowest(low, 14)) / (ta.highest(high, 14) - ta.lowest(low, 14))
ta.roc(close, 9) | 100 * (close - close[9]) / close[9]
ta.mom(close, 9) | close - close[9]
ta.atr(14) | ta.rma(ta.tr(true), 14)
ta.tr(true) | na(high[1]) ? high - low : math.max(math.max(high - low, math.abs(high - close[1])), math.abs(low - close[1]))
superLine | ownLine
superWay | ownWay
middle | ta.sma(close, 5)
upper | ta.sma(close, 5) + 4 * ta.stdev(close, 5)
lower | ta.sma(close, 5) - 4 * ta.stdev(close, 5)
ta.bbw(close, 5, 4) | (upper - lower) / middle * 100
macdLine | ta.ema(close, 12) - ta.ema(close, 26)
signalLine | ta.ema(ta.ema(close, 12) - ta.ema(close, 26), 9)
histogram | macdLine - signalLine
kcMiddle | ta.ema(close, 5)
kcUpper | ta.ema(close, 5) + 4 * ta.ema(ta.tr, 5)
ta.kcw(close, 5, 4) | (kcUpper - kcLower) / kcMiddle
ta.hma(close, 9) | ta.wma(2 * ta.wma(close, 4) - ta.wma(close, 9), 3)
ta.cum(volume) | math.sum(volume, 1) + nz(ta.cum(volume)[1])
ta.obv | own_obv()
ta.pvt | own_pvt()
ta.nvi | own_nvi()
ta.wad | own_wad()
ta.wvad | (close - open) / (high - low) * volume
ta.iii | (2 * close - high - low) / (high - low) * volume
ta.barssince(jump) | own_barssince()
ta.valuewhen(jump, close, 1) | ta.valuewhen(jump, close, 0)[ta.barssince(jump) + 1]
ta.highestbars(high, 10) | high[-ta.highestbars(high, 10)] == ta.highest(high, 10) ? ta.highestbars(high, 10) : na
ta.rising(close, 3) ? 1 : 0 | close > close[1] and close > close[2] and close > close[3] ? 1 : 0
ta.falling(close, 3) ? 1 : 0 | close < close[1] and close < close[2] and close < close[3] ? 1 : 0
ta.linreg(close, 5, 0) | 3 * ta.wma(close, 5) - 2 * ta.sma(close, 5)
ta.correlation(close, close * 2 + 1, 10) | 1
ta.median(close, 5) | ta.percentile_linear_interpolation(close, 5, 50)
ta.range(close, 7) | ta.highest(close, 7) - ta.lowest(close, 7)
ta.max(close) | math.max(close, nz(ta.max(close)[1], close))
ta.rma(close, 7) | nz(ta.rma(close, 7)[1] + (close - ta.rma(close, 7)[1]) / 7, ta.sma(close, 7))
ta.vwap(hlc3, timeframe.change("D")) | ta.vwap(hlc3)
ta.cross(close, open) ? 1 : 0 | ta.crossover(close, open) or ta.crossunder(close, open) ? 1 : 0
fixnan(jump ? close : na) | ta.valuewhen(jump, close, 0)
math.sum(close, 6) | ta.sma(close, 6) * 6
`
	lines := strings.Split(strings.TrimSpace(table), "\n")
	var source strings.Builder
	source.WriteString("//@version=6\nindicator(\"Definitions\")\n" + definitions)
	for index, line := range lines {
		have, want, _ := strings.Cut(line, " | ")
		fmt.Fprintf(&source, "have%d = %s\nwant%d = %s\nplot(have%d, \"have%d\")\nplot(want%d, \"want%d\")\n", index, have, index, want, index, index, index, index)
	}
	candles := sampleIntradayCandles(2)
	values := valuesByTime(t, "definitions", source.String(), candles)
	for index, line := range lines {
		have, want := values[fmt.Sprintf("have%d", index)], values[fmt.Sprintf("want%d", index)]
		compared, missing := 0, 0
		for bar := 60; bar < len(candles); bar++ {
			a, okA := have[candles[bar].Time]
			b, okB := want[candles[bar].Time]
			if okA != okB {
				missing++
				continue
			}
			if !okA {
				continue
			}
			compared++
			if math.Abs(a-b) > 1e-7*math.Max(1, math.Abs(b)) {
				t.Errorf("%s: bar %d = %v, want %v", line, bar, a, b)
				break
			}
		}
		if compared < 50 || missing > 0 {
			t.Errorf("%s: %d bars compared, %d without a value on one side", line, compared, missing)
		}
	}
}
