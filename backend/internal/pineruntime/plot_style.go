package pineruntime

import "strings"

// Plot types of tradingview.com's indicator Style tab (the menu next to a plot
// colour), named after Pine's plot.style_* constants. The style value
// "<plot key>.plotType" holds one of them.
var pinePlotStyleIDs = map[string]bool{
	"line":             true,
	"linebr":           true,
	"stepline":         true,
	"steplinebr":       true,
	"stepline_diamond": true,
	"histogram":        true,
	"cross":            true,
	"area":             true,
	"areabr":           true,
	"columns":          true,
	"circles":          true,
}

// pinePlotStyleID reads a plot style argument (plot.style_area, style_area,
// area) as a Style tab plot type; anything else is "line".
func pinePlotStyleID(expression string) string {
	key := strings.ToLower(strings.TrimSpace(expression))
	key = strings.TrimPrefix(key, "plot.")
	key = strings.TrimPrefix(key, "style_")
	if pinePlotStyleIDs[key] {
		return key
	}
	return "line"
}

// stylePlotTypeValue is the plot type picked in the Style tab, else fallback.
func stylePlotTypeValue(values map[string]InputValue, key string, fallback string) string {
	value, ok := styleValue(values, styleFieldKey(key, "plotType")).(string)
	if ok && pinePlotStyleIDs[value] {
		return value
	}
	return fallback
}

// stylePriceLineValue is the Style tab plot-type menu's "Price line" switch
// (off by default, like tradingview.com).
func stylePriceLineValue(values map[string]InputValue, key string) bool {
	switch typed := styleValue(values, styleFieldKey(key, "priceLine")).(type) {
	case bool:
		return typed
	case string:
		return typed == "true"
	default:
		return false
	}
}

// plotRendering maps a plot type onto the chart contract: columns are the
// chart's histogram series; every other type is a line series painted by the
// frontend plot renderer in PlotStyle ("" = a plain line). Break types split
// the output at na values.
func plotRendering(id string) (seriesType, plotStyle string, lineBreak bool) {
	switch id {
	case "columns":
		return "histogram", "", false
	case "linebr":
		return "line", "", true
	case "stepline":
		return "line", "stepline", false
	case "steplinebr":
		return "line", "stepline", true
	case "areabr":
		return "line", "area", true
	case "stepline_diamond", "histogram", "cross", "area", "circles":
		return "line", id, false
	default:
		return "line", "", false
	}
}

// styleHlinePriceValue is the hline level typed in the Style tab, else fallback.
func styleHlinePriceValue(values map[string]InputValue, key string, fallback float64) float64 {
	switch value := styleValue(values, styleFieldKey(key, "price")).(type) {
	case float64:
		if usable(value) {
			return value
		}
	case int:
		return float64(value)
	case string:
		if price, ok := parseNumberLiteral(strings.TrimSpace(value)); ok && usable(price) {
			return price
		}
	}
	return fallback
}
