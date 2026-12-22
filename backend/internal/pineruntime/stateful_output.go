package pineruntime

import (
	"fmt"
	"math"
	"slices"
	"sort"
)

// What the VM's plots, fills and drawings become in the chart's contract.

func (vm *statefulVM) result(id string) IndicatorResult {
	result := IndicatorResult{ID: id, Series: []IndicatorSeries{}}
	for _, object := range vm.objects {
		if object.deleted {
			continue
		}
		switch object.kind {
		case statefulBoxObject:
			if series, ok := vm.boxSeries(object); ok {
				result.Series = append(result.Series, series)
			}
		case statefulLineObject:
			if series, ok := vm.lineSeries(object); ok {
				result.Series = append(result.Series, series)
			}
		case statefulLineFillObject:
			result.Series = append(result.Series, vm.lineFillSeries(object)...)
		case statefulPolylineObject:
			if series, ok := vm.polylineSeries(object); ok {
				result.Series = append(result.Series, series)
			}
		case statefulLabelObject:
			if label, ok := vm.labelResult(object); ok {
				result.Labels = append(result.Labels, label)
			}
		case statefulTableObject:
			result.addTable(object)
		}
	}
	vm.applyHlineLevelOverrides()
	// Series order is paint order, as on TradingView: fills, plots, hlines.
	for _, fill := range vm.fills {
		result.Series = append(result.Series, vm.fillSeries(fill)...)
	}
	for _, guides := range []bool{false, true} {
		for _, plot := range vm.plots {
			if plot.hline == guides {
				result.Series = append(result.Series, vm.plotSeries(plot)...)
			}
		}
	}
	return result
}

// lineEdge is a line's price at a bar, with the extensions of the line. ok is
// false on bars the line does not reach.
func (vm *statefulVM) lineEdge(line *statefulObject) (at func(bar int) (float64, bool), ok bool) {
	x1, x1OK := vm.objectTime(line.x1, line.xloc)
	x2, x2OK := vm.objectTime(line.x2, line.xloc)
	y1, y2 := line.y1, line.y2
	if !x1OK || !x2OK || !statefulUsable(y1) || !statefulUsable(y2) || x1 == x2 {
		return nil, false
	}
	if x1 > x2 {
		x1, x2, y1, y2 = x2, x1, y2, y1
	}
	left, right := drawingExtendLeft(line.extend), drawingExtendRight(line.extend)
	return func(bar int) (float64, bool) {
		t := vm.candles[bar].Time
		if t < x1 && !left || t > x2 && !right {
			return math.NaN(), false
		}
		return y1 + (y2-y1)*float64(t-x1)/float64(x2-x1), true
	}, true
}

// lineFillSeries is the space between the two lines of a linefill, on the bars
// both of them reach.
func (vm *statefulVM) lineFillSeries(fill *statefulObject) []IndicatorSeries {
	if fill.line1 == nil || fill.line2 == nil || fill.line1.deleted || fill.line2.deleted || fill.color == "transparent" {
		return nil
	}
	// TradingView draws no fill between a line on the price chart and one that
	// is not.
	if fill.line1.forceOverlay != fill.line2.forceOverlay {
		return nil
	}
	first, ok := vm.lineEdge(fill.line1)
	if !ok {
		return nil
	}
	second, ok := vm.lineEdge(fill.line2)
	if !ok {
		return nil
	}
	bars := sort.Search(len(vm.candles), func(bar int) bool {
		_, one := first(bar)
		_, two := second(bar)
		return one && two || !one && vm.afterLine(fill.line1, bar) || !two && vm.afterLine(fill.line2, bar)
	})
	tops, bottoms := []float64{}, []float64{}
	start := bars
	for ; bars < len(vm.candles); bars++ {
		top, one := first(bars)
		bottom, two := second(bars)
		if !one || !two {
			break
		}
		tops, bottoms = append(tops, top), append(bottoms, bottom)
	}
	bands := pineBandFillSeries(
		fmt.Sprintf("stateful:linefill:%d", fill.id), bandFill{first: tops, second: bottoms, color: fill.color}, vm.candles[start:bars],
	)
	return onPriceChart(bands, fill.line1.forceOverlay)
}

// onPriceChart passes force_overlay on to the series of one output.
func onPriceChart(series []IndicatorSeries, forceOverlay bool) []IndicatorSeries {
	for index := range series {
		series[index].ForceOverlay = forceOverlay
	}
	return series
}

// afterLine reports a bar right of a line.
func (vm *statefulVM) afterLine(line *statefulObject, bar int) bool {
	x1, _ := vm.objectTime(line.x1, line.xloc)
	x2, _ := vm.objectTime(line.x2, line.xloc)
	return vm.candles[bar].Time > max(x1, x2)
}

// polylineSeries is a polyline: its points stay in the order of the script, with
// their bars counted from the bar furthest to the right that it reaches.
func (vm *statefulVM) polylineSeries(object *statefulObject) (IndicatorSeries, bool) {
	path := DrawingPath{Curved: object.curved, Closed: object.closed}
	if object.background != "transparent" {
		path.Fill = object.background
	}
	end := 0
	for _, point := range object.points {
		bar, ok := vm.objectBar(pointX(point, object.xloc), object.xloc)
		price := statefulNumeric(point.values[2])
		if !ok || !statefulUsable(price) {
			continue
		}
		path.Bars, path.Prices = append(path.Bars, bar), append(path.Prices, price)
		if bar > path.Bars[end] {
			end = len(path.Bars) - 1
		}
	}
	if len(path.Bars) < 2 || path.Bars[end] < 0 || object.color == "transparent" && path.Fill == "" {
		return IndicatorSeries{}, false
	}
	anchor := min(path.Bars[end], len(vm.candles)-1)
	for index := range path.Bars {
		path.Bars[index] -= anchor
	}
	width, style := max(1, object.width), lineStyle(object.style)
	return IndicatorSeries{
		Key: fmt.Sprintf("stateful:polyline:%d", object.id), Type: "line", Drawing: "polyline", Path: &path, Arrow: drawingArrow(object.style),
		Color: object.color, LineWidth: &width, LineStyle: &style,
		Data:             []LinePoint{{Time: vm.candles[anchor].Time, Value: path.Prices[end]}},
		LastValueVisible: boolPtr(false), StatusLineVisible: boolPtr(false), ForceOverlay: object.forceOverlay,
	}, true
}

func (vm *statefulVM) boxSeries(object *statefulObject) (IndicatorSeries, bool) {
	left, leftOK := vm.objectTime(object.x1, object.xloc)
	right, rightOK := vm.objectTime(object.x2, object.xloc)
	if !leftOK || !rightOK || !statefulUsable(object.y1) || !statefulUsable(object.y2) {
		return IndicatorSeries{}, false
	}
	base := object.y2
	lineVisible, lastVisible, statusVisible := false, false, false
	data, future := clipObjectToChartBars(
		[]LinePoint{{Time: left, Value: object.y1}, {Time: right, Value: object.y1}},
		vm.candles, drawingExtendRight(object.extend),
	)
	text := boxDrawingText(
		object.text, object.textColor, object.textSize, object.textHalign, object.textValign,
		object.textWrap, object.textFont, object.textFormatting,
	)
	return IndicatorSeries{
		Key:               fmt.Sprintf("stateful:box:%d", object.id),
		Type:              "baselineFill",
		Color:             object.background,
		BaseValue:         &base,
		Drawing:           "box",
		Border:            boxBorder(object.color, float64(object.width), lineStyle(object.style)),
		ExtendLeft:        drawingExtendLeft(object.extend),
		BoxText:           text,
		Data:              data,
		FutureExtension:   future,
		LineVisible:       &lineVisible,
		LastValueVisible:  &lastVisible,
		StatusLineVisible: &statusVisible,
		ForceOverlay:      object.forceOverlay,
	}, true
}

func (vm *statefulVM) lineSeries(object *statefulObject) (IndicatorSeries, bool) {
	x1, x1OK := vm.objectTime(object.x1, object.xloc)
	x2, x2OK := vm.objectTime(object.x2, object.xloc)
	if !x1OK || !x2OK || !statefulUsable(object.y1) || !statefulUsable(object.y2) {
		return IndicatorSeries{}, false
	}
	path := []LinePoint{{Time: x1, Value: object.y1}, {Time: x2, Value: object.y2}}
	series := vm.pathSeries(fmt.Sprintf("stateful:line:%d", object.id), object, path)
	series.Arrow = orientedArrow(drawingArrow(object.style), path)
	return series, true
}

// pathSeries is a drawn line through points, in the style of its object.
func (vm *statefulVM) pathSeries(key string, object *statefulObject, points []LinePoint) IndicatorSeries {
	width, style := max(1, object.width), lineStyle(object.style)
	data, future := clipObjectToChartBars(points, vm.candles, drawingExtendRight(object.extend))
	// line.new has neither a price-scale label nor a status-line value on
	// TradingView, even when it reaches past the last bar (measured 2026-12-10).
	lastVisible, statusVisible := false, false
	return IndicatorSeries{
		Key:               key,
		Type:              "line",
		Drawing:           "line",
		ExtendLeft:        drawingExtendLeft(object.extend),
		Color:             object.color,
		Data:              data,
		FutureExtension:   future,
		LineWidth:         &width,
		LineStyle:         &style,
		LastValueVisible:  &lastVisible,
		StatusLineVisible: &statusVisible,
		ForceOverlay:      object.forceOverlay,
	}
}

func (vm *statefulVM) labelResult(object *statefulObject) (IndicatorOverlayLabel, bool) {
	timeValue, ok := vm.objectTime(object.x1, object.xloc)
	price, yloc := object.y1, ""
	if object.yloc == "yloc.abovebar" || object.yloc == "yloc.belowbar" {
		// The label stands on its bar, whatever its price.
		if bar := candleIndexAt(vm.candles, timeValue); ok && bar >= 0 {
			price, yloc = vm.candles[bar].High, "abovebar"
			if object.yloc == "yloc.belowbar" {
				price, yloc = vm.candles[bar].Low, "belowbar"
			}
		}
	}
	var timePointer *int64
	if ok {
		timePointer = &timeValue
	}
	label := IndicatorOverlayLabel{
		Key:             fmt.Sprintf("stateful:label:%d", object.id),
		Price:           price,
		Text:            object.text,
		Color:           object.color,
		BackgroundColor: object.background,
		Style:           object.style,
		Tooltip:         object.tooltip,
		Time:            timePointer,
		Yloc:            yloc,
		TextLook:        newTextLook(object.textSize, object.textHalign, object.textFont, object.textFormatting),
		ForceOverlay:    object.forceOverlay,
	}
	return label, statefulUsable(price) && label.isShown()
}

// objectBar is the bar of a drawing's x, before the first bar or after the last
// one too. A time between two bars belongs to the bar before it.
func (vm *statefulVM) objectBar(value float64, xloc string) (int, bool) {
	if !statefulUsable(value) || len(vm.candles) == 0 {
		return 0, false
	}
	if xloc != "xloc.bar_time" {
		return int(math.Round(value)), true
	}
	at, step := pineSeconds(value), candleStepSeconds(vm.candles)
	first, last := vm.candles[0].Time, vm.candles[len(vm.candles)-1].Time
	switch {
	case at < first:
		return -int((first - at + step - 1) / step), true
	case at > last:
		return len(vm.candles) - 1 + int((at-last)/step), true
	}
	return candleIndexAt(vm.candles, at), true
}

func (vm *statefulVM) objectTime(value float64, xloc string) (int64, bool) {
	if !statefulUsable(value) || len(vm.candles) == 0 {
		return 0, false
	}
	if xloc == "xloc.bar_time" {
		return pineSeconds(value), true
	}
	index := int(math.Round(value))
	step := candleStepSeconds(vm.candles)
	if index < 0 {
		return vm.candles[0].Time + int64(index)*step, true
	}
	if index >= len(vm.candles) {
		return vm.candles[len(vm.candles)-1].Time + int64(index-len(vm.candles)+1)*step, true
	}
	return vm.candles[index].Time, true
}

func (vm *statefulVM) plotSeries(plot *statefulPlot) []IndicatorSeries {
	if plot.styleKey != "" && !styleVisible(vm.styles(), plot.styleKey) {
		return nil
	}
	if plot.hline {
		if series, ok := vm.hlineSeries(plot); ok {
			return []IndicatorSeries{series}
		}
		return nil
	}
	if plot.look != nil {
		return vm.lookSeries(plot)
	}
	colors := plot.colors
	width := plot.width
	if width <= 0 {
		width = 1
	}
	lineStyleValue := plot.lineStyle
	styleID := pinePlotStyleID(plot.style)
	priceLine := false
	if plot.editable && plot.styleKey != "" {
		styles := vm.styles()
		if single, ok := uniformColor(colors); ok {
			if color := styleColorValue(styles, plot.styleKey, single); color != single {
				colors = overrideColors(colors, color)
			}
		}
		width = styleLineWidthValue(styles, plot.styleKey, width)
		lineStyleValue = styleLineStyleValue(styles, plot.styleKey, lineStyleValue)
		styleID = stylePlotTypeValue(styles, plot.styleKey, styleID)
		priceLine = stylePriceLineValue(styles, plot.styleKey)
	}
	firstShown := len(vm.candles) - min(len(vm.candles), max(0, plot.showLast))
	bars := make([]*LinePoint, len(vm.candles))
	data := make([]LinePoint, 0, len(plot.values)) // bars points into it
	color := ""
	for _, barColor := range colors {
		if barColor != "" && barColor != "transparent" {
			color = barColor
		}
	}
	if color == "" {
		if plot.part == "" {
			return nil
		}
		color = "transparent"
	}
	// The series carries the colour; the points only have one when it varies.
	varies := slices.ContainsFunc(colors, func(barColor string) bool { return barColor != "" && barColor != color })
	var shared *string
	for index, value := range plot.values {
		target := index + plot.offset
		if index < firstShown || target < 0 || target >= len(vm.candles) || !statefulUsable(value) {
			continue
		}
		point := LinePoint{Time: vm.candles[target].Time, Value: value}
		if varies && index < len(colors) && colors[index] != "" {
			if shared == nil || *shared != colors[index] {
				barColor := colors[index]
				shared = &barColor
			}
			point.Color = shared
		}
		data = append(data, point)
		bars[target] = &data[len(data)-1]
	}
	seriesType, plotStyle, lineBreak := plotRendering(styleID)
	series := IndicatorSeries{
		Key:       fmt.Sprintf("stateful:plot:%d:%s", plot.id, plot.name),
		Type:      seriesType,
		PlotStyle: plotStyle,
		Color:     color,
		Data:      data,
		LineWidth: &width,
		LineStyle: &lineStyleValue,
		Plot:      boolPtr(true),

		ForceOverlay: plot.forceOverlay,
	}
	if priceLine {
		series.PriceLineVisible = boolPtr(true)
	}
	applyPlotDisplay(&series, plot.display)
	if plot.mark != "" {
		return markSeries(series, plot)
	}
	if lineBreak {
		return lineBreakSegments(series, bars)
	}
	return []IndicatorSeries{series}
}

// markSeries makes a plot's points what bgcolor(), barcolor(), plotcandle() or
// plotbar() draws.
func markSeries(series IndicatorSeries, plot *statefulPlot) []IndicatorSeries {
	series.Type, series.PlotStyle, series.Part = plot.mark, "", plot.part
	series.Plot, series.LineWidth, series.LineStyle, series.PriceLineVisible = nil, nil, nil, nil
	if len(series.Data) == 0 {
		return nil
	}
	// Bars with colours of their own do not use the series': the last one's would
	// make the chart restyle the series when only the forming bar changes.
	if first := series.Data[0].Color; first != nil {
		series.Color = *first
	}
	if plot.part == "" {
		// Colours have no value to show.
		if series.PaneVisible != nil {
			return nil
		}
		series.StatusLineVisible, series.LastValueVisible, series.Autoscale = boolPtr(false), boolPtr(false), boolPtr(false)
	} else if plot.part != "close" {
		series.LastValueVisible = boolPtr(false)
	}
	return []IndicatorSeries{series}
}

// hlineSeries is the same level output as the vector engine's hline(): the
// latest price and color, flat from the first to the last bar and extended to
// the visible range by the renderer.
func (vm *statefulVM) hlineSeries(plot *statefulPlot) (IndicatorSeries, bool) {
	if plot.display == 0 {
		return IndicatorSeries{}, false
	}
	price, color := math.NaN(), ""
	for index := len(plot.values) - 1; index >= 0; index-- {
		if statefulUsable(plot.values[index]) {
			price, color = plot.values[index], plot.colors[index]
			break
		}
	}
	data := flatLinePoints(price, vm.candles)
	if len(data) == 0 || color == "" || color == "transparent" {
		return IndicatorSeries{}, false
	}
	width, style := plot.width, plot.lineStyle
	if plot.styleKey != "" {
		styles := vm.styles()
		color = styleColorValue(styles, plot.styleKey, color)
		width = styleLineWidthValue(styles, plot.styleKey, width)
		style = styleLineStyleValue(styles, plot.styleKey, style)
	}
	return IndicatorSeries{
		Key:                  plot.name,
		Type:                 "line",
		Color:                color,
		Data:                 data,
		LineWidth:            &width,
		LineStyle:            &style,
		ExtendToVisibleRange: boolPtr(true),
		StatusLineVisible:    boolPtr(false),
		LastValueVisible:     boolPtr(false),
	}, true
}

func (vm *statefulVM) fillSeries(fill *statefulFill) []IndicatorSeries {
	if fill.first == nil || fill.second == nil {
		return nil
	}
	fillColors := fill.colors
	if fill.styleKey != "" {
		if !styleVisible(vm.styles(), fill.styleKey) {
			return nil
		}
		// The Style colour replaces a one-colour fill only, as for plots.
		_, uniform := uniformColor(fill.colors)
		if override := styleValue(vm.styles(), styleFieldKey(fill.styleKey, "color")); override != nil && uniform && fill.gradient == nil {
			fillColors = overrideColors(fill.colors, styleColorValue(vm.styles(), fill.styleKey, ""))
		}
	}
	area := bandFill{first: fill.first.values, second: fill.second.values, gradient: fill.gradient, gaps: fill.gaps}
	if fill.gradient == nil {
		area.alone = oneColor(fillColors)
	}
	if hidden := len(vm.candles) - fill.showLast; hidden > 0 {
		fillColors = slices.Clone(fillColors)
		clear(fillColors[:min(hidden, len(fillColors))])
	}
	if fill.gradient != nil || !fill.first.hline || !fill.second.hline {
		area.colors = fillColors
		for _, color := range fillColors {
			if color != "" {
				area.color = color
				break
			}
		}
		bands := pineBandFillSeries(fmt.Sprintf("stateful:fill:%d", fill.id), area, vm.candles)
		return onPriceChart(bands, fill.first.forceOverlay)
	}
	length := len(vm.candles)
	if len(fill.first.values) < length {
		length = len(fill.first.values)
	}
	if len(fill.second.values) < length {
		length = len(fill.second.values)
	}
	result := []IndicatorSeries{}
	start := -1
	base := math.NaN()
	color := ""
	flush := func(end int) {
		if start < 0 || end < start || !statefulUsable(base) {
			start = -1
			return
		}
		data := make([]LinePoint, 0, end-start+1)
		fillBelow := false
		for index := start; index <= end; index++ {
			value := fill.first.values[index]
			if !statefulUsable(value) {
				continue
			}
			if value < base {
				fillBelow = true
			}
			data = append(data, LinePoint{Time: vm.candles[index].Time, Value: value})
		}
		if len(data) > 0 && color != "" {
			lineVisible, lastVisible, statusVisible := false, false, false
			baseCopy := base
			result = append(result, IndicatorSeries{
				Key:               fmt.Sprintf("stateful:fill:%d:%d", fill.id, len(result)+1),
				Type:              "baselineFill",
				Color:             color,
				BaseValue:         &baseCopy,
				FillBelowBase:     &fillBelow,
				Data:              data,
				LineVisible:       &lineVisible,
				LastValueVisible:  &lastVisible,
				StatusLineVisible: &statusVisible,
			})
		}
		start = -1
	}
	for index := 0; index < length; index++ {
		first, second := fill.first.values[index], fill.second.values[index]
		pointColor := color
		if index < len(fillColors) && fillColors[index] != "" {
			pointColor = fillColors[index]
		}
		valid := statefulUsable(first) && statefulUsable(second) && pointColor != ""
		if !valid {
			flush(index - 1)
			base = math.NaN()
			color = ""
			continue
		}
		if start < 0 {
			start, base, color = index, second, pointColor
			continue
		}
		if math.Abs(second-base) > 1e-12 || pointColor != color {
			flush(index - 1)
			start, base, color = index, second, pointColor
		}
	}
	flush(length - 1)
	return result
}
