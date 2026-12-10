package pineruntime

// Pine display.* constants are flags that scripts combine with + and -
// ("display.all - display.status_line"). Both engines evaluate them as numbers
// through pineDisplayFlag so a plot's status-line visibility comes from one rule.
const (
	pineDisplayPane       = 1
	pineDisplayDataWindow = 2
	pineDisplayPriceScale = 4
	pineDisplayStatusLine = 8
	pineDisplayAll        = pineDisplayPane | pineDisplayDataWindow | pineDisplayPriceScale | pineDisplayStatusLine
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
	case "display.all":
		return pineDisplayAll, true
	}
	return 0, false
}

// pineDisplayShowsStatusLine reports whether an evaluated display argument
// keeps the plot's value in the status line; NaN means the argument is absent.
func pineDisplayShowsStatusLine(flags float64) bool {
	if flags != flags {
		return true
	}
	return int(flags)&pineDisplayStatusLine != 0
}
