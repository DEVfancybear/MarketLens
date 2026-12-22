package pineruntime

// Pine display.* constants are flags that scripts combine with + and -
// ("display.all - display.status_line"). Both engines evaluate them as numbers
// through pineDisplayFlag so a plot's status-line visibility comes from one rule.
const (
	pineDisplayPane       = 1
	pineDisplayDataWindow = 2
	pineDisplayPriceScale = 4
	pineDisplayStatusLine = 8
	pineDisplayScreener   = 16
	pineDisplayAll        = pineDisplayPane | pineDisplayDataWindow | pineDisplayPriceScale | pineDisplayStatusLine | pineDisplayScreener
)

func pineDisplayFlag(name string) (float64, bool) {
	switch name {
	case "display.none":
		return 0, true
	case "display.pane":
		return pineDisplayPane, true
	case "display.data_window":
		return pineDisplayDataWindow, true
	case "display.price_scale":
		return pineDisplayPriceScale, true
	case "display.status_line":
		return pineDisplayStatusLine, true
	case "display.pine_screener":
		return pineDisplayScreener, true
	case "display.all":
		return pineDisplayAll, true
	}
	return 0, false
}

// applyPlotDisplay sets what a plot()'s display argument controls, as
// tradingview.com does (measured 2026-12-11): without display.pane the plot is
// not drawn, without display.price_scale it has no price-scale label, and with
// neither it does not count in the pane autoscale (a display.pane plot or a
// price_scale-only one still does). fill() still paints between hidden plots.
// NaN flags mean the argument is absent (display.all).
func applyPlotDisplay(series *IndicatorSeries, flags float64) {
	if flags != flags {
		return
	}
	display := int(flags)
	if display&pineDisplayStatusLine == 0 {
		series.StatusLineVisible = boolPtr(false)
	}
	pane := display&pineDisplayPane != 0
	priceScale := display&pineDisplayPriceScale != 0
	if !pane {
		// Nothing is painted, so a columns plot is sent as a (hidden) line:
		// its price label then keeps the plot colour.
		series.PaneVisible = boolPtr(false)
		if series.Type == "histogram" {
			series.Type, series.PlotStyle = "line", ""
		}
	}
	if !priceScale {
		series.LastValueVisible = boolPtr(false)
	}
	if !pane && !priceScale {
		series.Autoscale = boolPtr(false)
	}
}
