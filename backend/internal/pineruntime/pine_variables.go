package pineruntime

import (
	"math"
	"strings"
	"time"
	"unicode"
)

// Pine's built-in variables and constants, by their full name. The VM looks a
// name up once and keeps what it found on the expression.

// pineVariable is the value of a built-in variable on a bar of the chart.
type pineVariable func(vm *statefulVM, bar int) statefulValue

// pineEnums are Pine's named constants that only select something: a plot
// style, a position, a session. Their value is the full name as text.
var pineEnums = map[string]string{
	"adjustment":               "dividends none splits",
	"aggressor":                "buy sell",
	"alert":                    "freq_all freq_once_per_bar freq_once_per_bar_close",
	"backadjustment":           "inherit off on",
	"barmerge":                 "gaps_off gaps_on lookahead_off lookahead_on",
	"dividends":                "gross net",
	"earnings":                 "actual estimate standardized",
	"extend":                   "both left none right",
	"font":                     "family_default family_monospace",
	"format":                   "inherit mintick percent price volume",
	"hline":                    "style_dashed style_dotted style_solid",
	"label":                    "style_arrowdown style_arrowup style_circle style_cross style_diamond style_flag style_label_center style_label_down style_label_left style_label_lower_left style_label_lower_right style_label_right style_label_up style_label_upper_left style_label_upper_right style_none style_square style_text_outline style_triangledown style_triangleup style_xcross",
	"line":                     "style_arrow_both style_arrow_left style_arrow_right style_dashed style_dotted style_solid",
	"location":                 "abovebar absolute belowbar bottom top",
	"order":                    "ascending descending",
	"plot":                     "linestyle_dashed linestyle_dotted linestyle_solid style_area style_areabr style_circles style_columns style_cross style_histogram style_line style_linebr style_stepline style_stepline_diamond style_steplinebr",
	"position":                 "bottom_center bottom_left bottom_right middle_center middle_left middle_right top_center top_left top_right",
	"runtime.calculation.mode": "alert chart",
	"scale":                    "left none right",
	"settlement_as_close":      "inherit off on",
	"shape":                    "arrowdown arrowup circle cross diamond flag labeldown labelup square triangledown triangleup xcross",
	"size":                     "auto huge large normal small tiny",
	"splits":                   "denominator numerator",
	"text":                     "align_bottom align_center align_left align_right align_top format_bold format_italic format_none wrap_auto wrap_none",
	"xloc":                     "bar_index bar_time",
	"yloc":                     "abovebar belowbar price",
}

// Constants whose value a script can compare with other text.
var pineTextConstants = map[string]string{
	"currency": "AED ARS AUD BDT BHD BRL BTC CAD CHF CLP CNY COP CZK DKK EGP ETH EUR GBP HKD HUF IDR ILS INR ISK JPY KES KRW KWD LKR MAD MXN MYR NGN NOK NONE NZD PEN PHP PKR PLN QAR RON RSD RUB SAR SEK SGD THB TND TRY TWD USD USDT VES VND ZAR",
	"session":  "extended regular",
}

var pineNumberConstants = map[string]float64{
	"math.e": math.E, "math.pi": math.Pi, "math.phi": math.Phi, "math.rphi": 1 / math.Phi,
	"dayofweek.sunday": 1, "dayofweek.monday": 2, "dayofweek.tuesday": 3, "dayofweek.wednesday": 4,
	"dayofweek.thursday": 5, "dayofweek.friday": 6, "dayofweek.saturday": 7,
}

// legacyPineConstants are the style and input type names from before Pine v4.
var legacyPineConstants = wordSet("integer float bool source string symbol resolution session " +
	"line linebr stepline area areabr columns histogram circles cross solid dashed dotted")

// pineConstant is the value of a name that is the same on every bar.
func pineConstant(name string) (statefulValue, bool) {
	switch name {
	case "true":
		return statefulBool(true), true
	case "false":
		return statefulBool(false), true
	case "na":
		return statefulNA(), true
	}
	if color, ok := namedColors[name]; ok {
		return statefulColor(color), true
	}
	if flags, ok := pineDisplayFlag(name); ok {
		return statefulNumber(flags), true
	}
	if number, ok := pineNumberConstants[name]; ok {
		return statefulNumber(number), true
	}
	if dot := strings.LastIndexByte(name, '.'); dot > 0 {
		if listed(pineEnums[name[:dot]], name[dot+1:]) {
			return statefulString(name), true
		}
		if listed(pineTextConstants[name[:dot]], name[dot+1:]) {
			return statefulString(name[dot+1:]), true
		}
	}
	if legacyPineConstants[name] {
		return statefulString(name), true
	}
	return statefulValue{}, false
}

func listed(words, word string) bool {
	for _, candidate := range strings.Fields(words) {
		if candidate == word {
			return true
		}
	}
	return false
}

func candleVariable(read func(*Candle) float64) pineVariable {
	return func(vm *statefulVM, bar int) statefulValue { return statefulNumber(read(&vm.candles[bar])) }
}

// chartVariable is a variable with one value for the whole chart.
func chartVariable(read func(vm *statefulVM) statefulValue) pineVariable {
	return func(vm *statefulVM, _ int) statefulValue { return read(vm) }
}

func fixedVariable(value statefulValue) pineVariable {
	return func(*statefulVM, int) statefulValue { return value }
}

func symbolText(read func(pineSymbol) string) pineVariable {
	return func(vm *statefulVM, _ int) statefulValue { return statefulString(read(vm.symbol())) }
}

func timeframeFlag(test func(timeframePeriod) bool) pineVariable {
	return func(vm *statefulVM, _ int) statefulValue { return statefulBool(test(vm.chartPeriod())) }
}

func calendarVariable(read func(time.Time) int) pineVariable {
	return func(vm *statefulVM, bar int) statefulValue {
		return statefulNumber(float64(read(pineTime(pineMillis(vm.candles[bar].Time), vm.tradingCalendar().loc()))))
	}
}

func objectsVariable(kind statefulObjectKind) pineVariable {
	return func(vm *statefulVM, _ int) statefulValue {
		values := []statefulValue{}
		for _, object := range vm.objects {
			if object.kind == kind && !object.deleted {
				values = append(values, statefulValue{kind: statefulValueObject, ref: object})
			}
		}
		return statefulArrayOf(string(kind), values)
	}
}

var pineVariables = map[string]pineVariable{
	"open":   candleVariable(func(c *Candle) float64 { return c.Open }),
	"high":   candleVariable(func(c *Candle) float64 { return c.High }),
	"low":    candleVariable(func(c *Candle) float64 { return c.Low }),
	"close":  candleVariable(func(c *Candle) float64 { return c.Close }),
	"volume": candleVariable(func(c *Candle) float64 { return c.Volume }),
	"hl2":    candleVariable(func(c *Candle) float64 { return (c.High + c.Low) / 2 }),
	"hlc3":   candleVariable(func(c *Candle) float64 { return (c.High + c.Low + c.Close) / 3 }),
	"ohlc4":  candleVariable(func(c *Candle) float64 { return (c.Open + c.High + c.Low + c.Close) / 4 }),
	"hlcc4":  candleVariable(func(c *Candle) float64 { return (c.High + c.Low + c.Close*2) / 4 }),
	// Nobody sends the best bid and ask of past bars.
	"bid": fixedVariable(statefulNA()),
	"ask": fixedVariable(statefulNA()),

	"bar_index": func(_ *statefulVM, bar int) statefulValue { return statefulNumber(float64(bar)) },
	"last_bar_index": chartVariable(func(vm *statefulVM) statefulValue {
		return statefulNumber(float64(len(vm.candles) - 1))
	}),
	"last_bar_time": chartVariable(func(vm *statefulVM) statefulValue {
		return statefulNumber(pineMillis(vm.candles[len(vm.candles)-1].Time))
	}),
	"time": candleVariable(func(c *Candle) float64 { return pineMillis(c.Time) }),
	"time_close": func(vm *statefulVM, bar int) statefulValue {
		return statefulNumber(pineMillis(vm.tradingCalendar().periodEnd(vm.candles[bar].Time, vm.chartPeriod())))
	},
	"time_tradingday": func(vm *statefulVM, bar int) statefulValue {
		return statefulNumber(pineMillis(vm.tradingCalendar().tradingDate(vm.candles[bar].Time).Unix()))
	},
	"timenow": chartVariable(func(vm *statefulVM) statefulValue { return statefulNumber(vm.now()) }),

	"barstate.isfirst": func(_ *statefulVM, bar int) statefulValue { return statefulBool(bar == 0) },
	"barstate.islast":  func(vm *statefulVM, bar int) statefulValue { return statefulBool(bar == len(vm.candles)-1) },
	// Every bar is calculated once, from its candle as it is now.
	"barstate.islastconfirmedhistory": func(vm *statefulVM, bar int) statefulValue { return statefulBool(bar == len(vm.candles)-1) },
	"barstate.isconfirmed":            fixedVariable(statefulBool(true)),
	"barstate.ishistory":              fixedVariable(statefulBool(true)),
	"barstate.isnew":                  fixedVariable(statefulBool(true)),
	"barstate.isrealtime":             fixedVariable(statefulBool(false)),

	// The candles come from one trading session per day, without extended hours.
	"session.ismarket":           fixedVariable(statefulBool(true)),
	"session.ispremarket":        fixedVariable(statefulBool(false)),
	"session.ispostmarket":       fixedVariable(statefulBool(false)),
	"session.isfirstbar":         firstBarOfDay,
	"session.isfirstbar_regular": firstBarOfDay,
	"session.islastbar":          lastBarOfDay,
	"session.islastbar_regular":  lastBarOfDay,

	"syminfo.tickerid":        symbolText(func(s pineSymbol) string { return s.id }),
	"syminfo.main_tickerid":   symbolText(func(s pineSymbol) string { return s.id }),
	"syminfo.ticker":          symbolText(func(s pineSymbol) string { return s.ticker }),
	"syminfo.root":            symbolText(func(s pineSymbol) string { return s.ticker }),
	"syminfo.description":     symbolText(func(s pineSymbol) string { return s.ticker }),
	"syminfo.prefix":          symbolText(func(s pineSymbol) string { return s.prefix }),
	"syminfo.basecurrency":    symbolText(func(s pineSymbol) string { return s.base }),
	"syminfo.currency":        symbolText(func(s pineSymbol) string { return s.quote }),
	"syminfo.type":            symbolText(func(s pineSymbol) string { return s.kind }),
	"syminfo.volumetype":      symbolText(pineSymbol.volumeType),
	"syminfo.session":         fixedVariable(statefulString("regular")),
	"syminfo.timezone":        chartVariable(func(vm *statefulVM) statefulValue { return statefulString(vm.timezone()) }),
	"syminfo.mintick":         chartVariable(func(vm *statefulVM) statefulValue { return statefulNumber(vm.mintick()) }),
	"syminfo.pricescale":      chartVariable(func(vm *statefulVM) statefulValue { return statefulNumber(vm.priceScale()) }),
	"syminfo.minmove":         chartVariable(func(vm *statefulVM) statefulValue { return statefulNumber(math.Round(vm.mintick() * vm.priceScale())) }),
	"syminfo.pointvalue":      fixedVariable(statefulNumber(1)),
	"syminfo.mincontract":     fixedVariable(statefulNA()),
	"syminfo.expiration_date": fixedVariable(statefulNA()),

	"timeframe.period": chartVariable(func(vm *statefulVM) statefulValue { return statefulString(vm.timeframePeriod()) }),
	"timeframe.main_period": chartVariable(func(vm *statefulVM) statefulValue {
		return statefulString(vm.main().timeframePeriod())
	}),
	"timeframe.multiplier": chartVariable(func(vm *statefulVM) statefulValue {
		return statefulNumber(float64(vm.chartPeriod().multiplier()))
	}),
	"timeframe.isdwm":      timeframeFlag(func(p timeframePeriod) bool { return p.unit != 0 }),
	"timeframe.isdaily":    timeframeFlag(func(p timeframePeriod) bool { return p.unit == 'D' }),
	"timeframe.isweekly":   timeframeFlag(func(p timeframePeriod) bool { return p.unit == 'W' }),
	"timeframe.ismonthly":  timeframeFlag(func(p timeframePeriod) bool { return p.unit == 'M' }),
	"timeframe.isintraday": timeframeFlag(func(p timeframePeriod) bool { return p.unit == 0 }),
	"timeframe.isminutes":  timeframeFlag(func(p timeframePeriod) bool { return p.unit == 0 && p.seconds%60 == 0 }),
	"timeframe.isseconds":  timeframeFlag(func(p timeframePeriod) bool { return p.unit == 0 && p.seconds%60 != 0 }),
	"timeframe.isticks":    timeframeFlag(func(timeframePeriod) bool { return false }),

	// The chart's own colours are a setting of the page, which draws dark by default.
	"chart.bg_color":      fixedVariable(statefulColor("#0f0f0f")),
	"chart.fg_color":      fixedVariable(statefulColor("#dbdbdb")),
	"chart.is_standard":   fixedVariable(statefulBool(true)),
	"chart.is_heikinashi": fixedVariable(statefulBool(false)),
	"chart.is_kagi":       fixedVariable(statefulBool(false)),
	"chart.is_linebreak":  fixedVariable(statefulBool(false)),
	"chart.is_pnf":        fixedVariable(statefulBool(false)),
	"chart.is_range":      fixedVariable(statefulBool(false)),
	"chart.is_renko":      fixedVariable(statefulBool(false)),
	"chart.left_visible_bar_time": chartVariable(func(vm *statefulVM) statefulValue {
		return statefulNumber(pineMillis(vm.candles[0].Time))
	}),
	"chart.right_visible_bar_time": chartVariable(func(vm *statefulVM) statefulValue {
		return statefulNumber(pineMillis(vm.candles[len(vm.candles)-1].Time))
	}),
	"runtime.calculation.mode": fixedVariable(statefulString("runtime.calculation.mode.chart")),

	"box.all":      objectsVariable(statefulBoxObject),
	"line.all":     objectsVariable(statefulLineObject),
	"label.all":    objectsVariable(statefulLabelObject),
	"linefill.all": objectsVariable(statefulLineFillObject),
	"polyline.all": objectsVariable(statefulPolylineObject),
	"table.all":    objectsVariable(statefulTableObject),

	"ta.tr": func(vm *statefulVM, bar int) statefulValue {
		return statefulNumberOrNA(trueRange(vm.candles, bar, false))
	},
	"ta.obv":     cumulativeVariable(onBalanceVolume),
	"ta.accdist": cumulativeVariable(accumulationDistribution),
	"ta.nvi":     cumulativeVariable(volumeIndex(func(volume, previous float64) bool { return volume < previous })),
	"ta.pvi":     cumulativeVariable(volumeIndex(func(volume, previous float64) bool { return volume > previous })),
	"ta.pvt":     cumulativeVariable(priceVolumeTrend),
	"ta.wad":     cumulativeVariable(williamsAccumulation),
	"ta.vwap":    cumulativeVariable(dailyVWAP),
	"ta.iii": func(vm *statefulVM, bar int) statefulValue {
		c := vm.candles[bar]
		return statefulNumberOrNA((2*c.Close - c.High - c.Low) / (c.High - c.Low) * c.Volume)
	},
	"ta.wvad": func(vm *statefulVM, bar int) statefulValue {
		c := vm.candles[bar]
		return statefulNumberOrNA((c.Close - c.Open) / (c.High - c.Low) * c.Volume)
	},
}

func init() {
	for name, read := range pineCalendarFields {
		pineVariables[name] = calendarVariable(read)
	}
	// Company data, which this platform does not have.
	for _, name := range strings.Fields("country current_contract industry isin sector") {
		pineVariables["syminfo."+name] = fixedVariable(statefulString(""))
	}
	for _, name := range strings.Fields("aggressor_side syminfo.employees syminfo.shareholders syminfo.shares_outstanding_float syminfo.shares_outstanding_total " +
		"syminfo.recommendations_buy syminfo.recommendations_buy_strong syminfo.recommendations_date syminfo.recommendations_hold " +
		"syminfo.recommendations_sell syminfo.recommendations_sell_strong syminfo.recommendations_total " +
		"syminfo.target_price_average syminfo.target_price_date syminfo.target_price_estimates syminfo.target_price_high " +
		"syminfo.target_price_low syminfo.target_price_median " +
		"dividends.future_amount dividends.future_ex_date dividends.future_pay_date " +
		"earnings.future_eps earnings.future_period_end_time earnings.future_revenue earnings.future_time") {
		pineVariables[name] = fixedVariable(statefulNA())
	}
}

func firstBarOfDay(vm *statefulVM, bar int) statefulValue {
	starts := vm.periodStarts(timeframePeriod{unit: 'D', amount: 1})
	return statefulBool(bar == 0 || starts[bar] != starts[bar-1])
}

func lastBarOfDay(vm *statefulVM, bar int) statefulValue {
	calendar, day := vm.tradingCalendar(), timeframePeriod{unit: 'D', amount: 1}
	starts := vm.periodStarts(day)
	if bar+1 < len(starts) {
		return statefulBool(starts[bar] != starts[bar+1])
	}
	at := vm.candles[bar].Time
	return statefulBool(calendar.periodEnd(at, vm.chartPeriod()) >= calendar.periodEnd(at, day))
}

// cumulativeVariable is a variable that adds up from the first bar. All its
// values are calculated once, in one pass.
func cumulativeVariable(series func(vm *statefulVM) []float64) pineVariable {
	key := new(int)
	return func(vm *statefulVM, bar int) statefulValue {
		values, ok := vm.chart.cumulative[key]
		if !ok {
			values = series(vm)
			if vm.chart.cumulative == nil {
				vm.chart.cumulative = map[*int][]float64{}
			}
			vm.chart.cumulative[key] = values
		}
		return statefulNumberOrNA(values[bar])
	}
}

// pineSymbol is what the chart symbol's name says about it.
type pineSymbol struct {
	id, prefix, ticker string
	base, quote        string
	kind               string
}

func (s pineSymbol) volumeType() string {
	if s.kind == "crypto" {
		return "base"
	}
	return "tick"
}

// Quote currencies of crypto pairs, longest first where one ends another.
var cryptoQuotes = []string{"FDUSD", "USDT", "USDC", "TUSD", "BUSD", "USD", "EUR", "BTC", "ETH", "BNB", "TRY"}

func newPineSymbol(id, kind string) pineSymbol {
	symbol := pineSymbol{id: strings.TrimSpace(id), kind: strings.TrimSpace(kind)}
	if symbol.kind == "" {
		symbol.kind = "forex"
	}
	symbol.ticker = symbol.id
	if colon := strings.LastIndexByte(symbol.id, ':'); colon >= 0 {
		symbol.prefix, symbol.ticker = symbol.id[:colon], symbol.id[colon+1:]
	}
	// Brokers mark their account types after the pair: XAUUSDm, EURUSD.raw.
	pair := symbol.ticker
	if end := strings.IndexFunc(pair, func(r rune) bool { return !unicode.IsUpper(r) && !unicode.IsDigit(r) }); end > 0 {
		pair = pair[:end]
	}
	if symbol.kind == "crypto" {
		for _, quote := range cryptoQuotes {
			if base, ok := strings.CutSuffix(pair, quote); ok && base != "" {
				symbol.base, symbol.quote = base, quote
				return symbol
			}
		}
	}
	if len(pair) == 6 {
		symbol.base, symbol.quote = pair[:3], pair[3:]
	}
	return symbol
}
