package pineruntime

import (
	"math"
)

// plot, hline, fill and the marker functions. Each call keeps one output with a
// value per bar.

// barColumn is a value per bar; bars on which its call did not run hold empty.
func barColumn[T any](column []T, bar int, value, empty T) []T {
	for len(column) < bar {
		column = append(column, empty)
	}
	if len(column) == bar {
		return append(column, value)
	}
	column[bar] = value
	return column
}

const (
	plotParameters   = "series title? color? linewidth? style? trackprice? histbase? offset? join? editable? show_last? display? format? precision? force_overlay? linestyle? transp?"
	markerParameters = "color? offset? text? textcolor? editable? size? show_last? display? format? precision? force_overlay? transp?"
)

// The positions of the arguments the outputs read, in the lists above. transp is
// the transparency of the colour before Pine v5, given by name.
const (
	plotTitle, plotColor, plotWidth, plotStyle             = 1, 2, 3, 4
	plotOffset, plotEditable, plotShowLast                 = 7, 9, 10
	plotDisplay, plotLineStyle, plotTransp                 = 11, 15, 16
	markerShape, markerLocation, markerColor, markerOffset = 2, 3, 4, 5
	markerText, markerTextColor, markerSize                = 6, 7, 9
	markerShowLast, markerDisplay, markerTransp            = 10, 11, 15
	plotForceOverlay, markerForceOverlay                   = 14, 14
)

// paint is the colour of an output, with the old transp argument.
func (args pineArguments) paint(color, transp int, fallback string) string {
	value := args.color(color, fallback)
	if transparency := args.number(transp); statefulUsable(transparency) {
		return withTransparency(value, transparency)
	}
	return value
}

// newPlot is an output of a call to target. The title is one of the call's
// arguments, or fallback without one.
func (args pineArguments) newPlot(target string, title int, fallback string) *statefulPlot {
	vm := args.vm
	vm.nextPlotID++
	plot := &statefulPlot{
		id: vm.nextPlotID, name: args.text(title, fallback), target: target, width: 1,
		display: math.NaN(), styleKey: vm.styleKeyFor(args.call, target), showLast: math.MaxInt,
	}
	// Outputs without a colour take the next one of the palette, as in the
	// Style tab.
	drawn := 0
	for _, other := range vm.plots {
		if other.target == target {
			drawn++
		}
	}
	plot.fallback = defaultColors[drawn%len(defaultColors)]
	if !vm.outputSuppressed {
		vm.plots = append(vm.plots, plot)
	}
	return plot
}

func (plot *statefulPlot) record(bar int, value float64, color string) statefulValue {
	plot.values = barColumn(plot.values, bar, value, math.NaN())
	plot.colors = barColumn(plot.colors, bar, color, "")
	return statefulValue{kind: statefulValuePlot, ref: plot}
}

var plotBuiltins = map[string]pineBuiltin{
	"plot": {params: []string{plotParameters}, run: func(args pineArguments) statefulValue {
		held := callState[*statefulPlot](args)
		if *held == nil {
			plot := args.newPlot("plot", plotTitle, statefulSourceName(args.vm.assigningName))
			plot.style = args.text(plotStyle, "plot.style_line")
			plot.width = max(1, args.integer(plotWidth, 1))
			plot.lineStyle = lineStyle(args.text(plotLineStyle, "plot.linestyle_solid"))
			plot.offset = args.integer(plotOffset, 0)
			plot.display = args.numberOr(plotDisplay, math.NaN())
			plot.editable = args.flag(plotEditable, true)
			plot.showLast = args.integer(plotShowLast, math.MaxInt)
			plot.forceOverlay = args.flag(plotForceOverlay, false)
			*held = plot
		}
		return (*held).record(args.vm.bar, args.number(0), args.paint(plotColor, plotTransp, (*held).fallback))
	}},
	// hline is a constant plot so that fill() between levels works like between
	// plots; its output is a level across the chart (hlineSeries).
	"hline": {params: []string{"price title? color? linestyle? linewidth? editable? display?"}, run: func(args pineArguments) statefulValue {
		held := callState[*statefulPlot](args)
		if *held == nil {
			plot := args.newPlot("hline", 1, statefulSourceName(args.vm.assigningName))
			plot.hline = true
			plot.lineStyle = lineStyle(args.text(3, "hline.style_solid"))
			plot.width = max(1, args.integer(4, 1))
			plot.editable = args.flag(5, true)
			plot.display = args.numberOr(6, math.NaN())
			*held = plot
		}
		return (*held).record(args.vm.bar, args.number(0), args.color(2, (*held).fallback))
	}},
	"fill": {
		params: []string{
			"plot1 plot2 color? title? editable? show_last? fillgaps? display? transp?",
			"hline1 hline2 color? title? editable? fillgaps? display? transp?",
			"plot1 plot2 top_value bottom_value top_color bottom_color title? display? fillgaps? editable?",
		},
		decide: 2,
		choose: func(value statefulValue) int {
			if value.kind == statefulValueNumber {
				return 2
			}
			return 0
		},
		run: runFill,
	},
	"plotshape": {params: []string{"series title? style? location? " + markerParameters}, run: func(args pineArguments) statefulValue {
		value := args.value(0)
		marker := statefulShapeText(args.text(markerShape, "shape.xcross"))
		return args.marker(value, args.text(markerText, marker), args.text(markerLocation, "location.abovebar"))
	}},
	"plotchar": {params: []string{"series title? char? location? " + markerParameters}, run: func(args pineArguments) statefulValue {
		value := args.value(0)
		return args.marker(value, args.text(markerShape, "•"), args.text(markerLocation, "location.abovebar"))
	}},
	"plotarrow": {params: []string{"series title? colorup? colordown? offset? minheight? maxheight? editable? show_last? display? format? precision? force_overlay?"}, run: func(args pineArguments) statefulValue {
		value := args.number(0)
		if !statefulUsable(value) || value == 0 || args.hidden(9) || args.beforeLast(8) {
			return statefulNA()
		}
		marker, location, color := "▲", "location.belowbar", args.color(2, namedColors["green"])
		if value < 0 {
			marker, location, color = "▼", "location.abovebar", args.color(3, namedColors["red"])
		}
		return args.placeMarker(marker, location, value, color, args.integer(4, 0), "size.auto", args.flag(12, false))
	}},
	// Before Pine v5 the second argument of bgcolor() was the transparency.
	"bgcolor": {params: []string{colorParameters + " force_overlay? transp?"}, run: func(args pineArguments) statefulValue {
		transparency := 7
		if args.vm.version < 5 && len(args.call.arguments) > 1 && args.call.arguments[1].name == "" {
			transparency = 1
		}
		return args.colorBars("bgcolor", "background", transparency, 6)
	}},
	"barcolor": {params: []string{colorParameters}, run: func(args pineArguments) statefulValue {
		return args.colorBars("barcolor", "barcolor", 6, 6)
	}},
	"plotcandle": {params: []string{"open high low close title? color? wickcolor? editable? show_last? bordercolor? display? format? precision? force_overlay?"}, run: func(args pineArguments) statefulValue {
		return args.plotBars("plotcandle", "candles", barArguments{wick: 6, editable: 7, showLast: 8, border: 9, display: 10, forceOverlay: 13})
	}},
	"plotbar": {params: []string{"open high low close title? color? editable? show_last? display? format? precision? force_overlay?"}, run: func(args pineArguments) statefulValue {
		return args.plotBars("plotbar", "bars", barArguments{editable: 6, showLast: 7, display: 8, forceOverlay: 11})
	}},
	"indicator": ignoredCall("title? arg..."),
	"study":     ignoredCall("title? arg..."),
}

func (args pineArguments) hidden(index int) bool {
	return args.has(index) && args.numberOr(index, 1) == 0
}

// beforeLast reports a bar that show_last leaves out.
func (args pineArguments) beforeLast(index int) bool {
	return args.has(index) && args.vm.bar < len(args.vm.candles)-args.integer(index, math.MaxInt32)
}

// marker is plotshape() or plotchar() on the current bar.
func (args pineArguments) marker(series statefulValue, text, location string) statefulValue {
	visible := statefulTruthy(series)
	if location == "location.absolute" {
		visible = statefulUsable(statefulNumeric(series))
	}
	if !visible || args.hidden(markerDisplay) || args.beforeLast(markerShowLast) {
		return statefulNA()
	}
	color := args.color(markerTextColor, args.paint(markerColor, markerTransp, defaultColors[0]))
	return args.placeMarker(
		text, location, statefulNumeric(series), color, args.integer(markerOffset, 0), args.text(markerSize, "size.auto"), args.flag(markerForceOverlay, false),
	)
}

// markerKind is the output of the marker functions: a label without a box.
var markerKind = &drawingKind{name: statefulMarkerObject, limit: func(*statefulProgram) int { return maxPlotMarkers }}

// maxPlotMarkers is how many of the latest plotshape() marks a chart keeps, the
// most labels Pine allows. TradingView has no limit.
const maxPlotMarkers = 500

func (args pineArguments) placeMarker(text, location string, value float64, color string, offset int, size string, forceOverlay bool) statefulValue {
	candle := args.vm.candles[args.vm.bar]
	price := candle.High
	switch location {
	case "location.belowbar", "location.bottom":
		price = candle.Low
	case "location.absolute":
		price = value
	}
	return args.vm.addDrawing(markerKind, &statefulObject{
		x1: float64(args.vm.bar + offset), y1: price, xloc: "xloc.bar_index", text: text, style: "label.style_none",
		color: color, background: "transparent", position: location, textSize: size, forceOverlay: forceOverlay,
	})
}

func statefulShapeText(style string) string {
	switch style {
	case "shape.triangleup":
		return "▲"
	case "shape.triangledown":
		return "▼"
	case "shape.arrowup":
		return "↑"
	case "shape.arrowdown":
		return "↓"
	case "shape.circle":
		return "●"
	case "shape.square":
		return "■"
	case "shape.diamond":
		return "◆"
	case "shape.flag":
		return "⚑"
	case "shape.cross":
		return "+"
	case "shape.labelup", "shape.labeldown":
		return ""
	default:
		return "×"
	}
}

// runFill fills between two plots or levels, in one colour or one gradient per
// bar.
func runFill(args pineArguments) statefulValue {
	first, second := args.value(0).plot(), args.value(1).plot()
	if first == nil || second == nil {
		return args.fail("fill() expects plot handles")
	}
	held := callState[*statefulFill](args)
	if *held == nil {
		vm := args.vm
		vm.nextFillID++
		*held = &statefulFill{id: vm.nextFillID, first: first, second: second, showLast: math.MaxInt, styleKey: vm.styleKeyFor(args.call, "fill")}
		display := []int{7, 6, 7}[args.overload]
		if args.overload == 0 {
			(*held).showLast = args.integer(5, math.MaxInt)
		}
		if args.overload == 2 {
			(*held).gradient = &statefulGradient{}
		}
		if !vm.outputSuppressed && !args.hidden(display) {
			vm.fills = append(vm.fills, *held)
		}
	}
	color, bar := "", args.vm.bar
	if gradient := (*held).gradient; gradient == nil {
		color = args.paint(2, []int{8, 7}[args.overload], "")
	} else {
		top, bottom, other := args.number(2), args.number(3), ""
		if color, other = args.color(4, ""), args.color(5, ""); !statefulUsable(top) || !statefulUsable(bottom) {
			color, other = "", ""
		}
		gradient.top = barColumn(gradient.top, bar, top, math.NaN())
		gradient.bottom = barColumn(gradient.bottom, bar, bottom, math.NaN())
		gradient.colors = barColumn(gradient.colors, bar, other, "")
	}
	(*held).colors = barColumn((*held).colors, bar, color, "")
	return statefulNA()
}

const colorParameters = "color offset? editable? show_last? title? display?"

// colorBars is bgcolor() or barcolor(): an output with a colour per bar and no
// value.
func (args pineArguments) colorBars(target, mark string, transparency, forceOverlay int) statefulValue {
	held := callState[*statefulPlot](args)
	if *held == nil {
		plot := args.newPlot(target, 4, target)
		plot.mark = mark
		if transparency != 1 {
			plot.offset = args.integer(1, 0)
		}
		plot.editable = args.flag(2, true)
		plot.showLast = args.integer(3, math.MaxInt)
		plot.display = args.numberOr(5, math.NaN())
		plot.forceOverlay = args.flag(forceOverlay, false)
		*held = plot
	}
	color, value := args.paint(0, transparency, ""), 0.0
	if color == "transparent" {
		color, value = "", math.NaN()
	}
	(*held).record(args.vm.bar, value, color)
	return statefulNA()
}

// barArguments are the positions of the arguments in which plotcandle() and
// plotbar() differ, 0 for one that does not exist.
type barArguments struct{ wick, border, editable, showLast, display, forceOverlay int }

// barParts are the outputs of plotcandle() and plotbar(). As on TradingView each
// price of the bar is an output of its own. The colour of the high is the wick's
// and the colour of the open the border's.
var barParts = [4]string{"open", "high", "low", "close"}

func (args pineArguments) plotBars(target, mark string, at barArguments) statefulValue {
	held := callState[[]*statefulPlot](args)
	if *held == nil {
		for _, part := range barParts {
			plot := args.newPlot(target, 4, target)
			plot.mark, plot.part = mark, part
			plot.showLast = args.integer(at.showLast, math.MaxInt)
			plot.display = args.numberOr(at.display, math.NaN())
			plot.forceOverlay = args.flag(at.forceOverlay, false)
			// The Style colour is the body's, and that of what follows the body.
			plot.editable = args.flag(at.editable, true) &&
				!(part == "high" && at.wick > 0 && args.has(at.wick)) && !(part == "open" && at.border > 0 && args.has(at.border))
			*held = append(*held, plot)
		}
	}
	prices := [4]float64{args.number(0), args.number(1), args.number(2), args.number(3)}
	body := args.color(5, namedColors["blue"])
	colors := [4]string{body, body, body, body}
	if at.border > 0 {
		colors[0] = args.color(at.border, body)
	}
	if at.wick > 0 {
		colors[1] = args.color(at.wick, body)
	}
	if !statefulUsable(prices[0] + prices[1] + prices[2] + prices[3]) {
		prices = [4]float64{math.NaN(), math.NaN(), math.NaN(), math.NaN()}
	}
	// The highest value is the high, whatever the arguments are called.
	prices[1], prices[2] = max(prices[0], prices[1], prices[2], prices[3]), min(prices[0], prices[1], prices[2], prices[3])
	for index, plot := range *held {
		plot.record(args.vm.bar, prices[index], colors[index])
	}
	return statefulNA()
}
