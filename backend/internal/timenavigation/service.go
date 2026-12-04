package timenavigation

import (
	"fmt"
	"time"
)

type Shortcut struct {
	ID        string `json:"id"`
	Timeframe string `json:"timeframe"`
	Tooltip   string `json:"tooltip"`
}

type Hotkey struct {
	Label  string `json:"label"`
	Key    string `json:"key"`
	AltKey bool   `json:"altKey"`
}

type GoToCapabilities struct {
	Hotkey                 Hotkey   `json:"hotkey"`
	SpecificTimeTimeframes []string `json:"specificTimeTimeframes"`
}

// TimeZoneCapabilities separates the immutable MT5 data clock from the chart's
// backend-owned Exchange display clock. Candle timestamps remain UTC; clients
// use Exchange as an IANA presentation/input timezone.
type TimeZoneCapabilities struct {
	Exchange string `json:"exchange"`
	Data     string `json:"data"`
}

type CatalogResponse struct {
	Shortcuts []Shortcut           `json:"shortcuts"`
	GoTo      GoToCapabilities     `json:"goTo"`
	TimeZone  TimeZoneCapabilities `json:"timeZone"`
}

type Resolution struct {
	Shortcut  string `json:"shortcut"`
	Timeframe string `json:"timeframe"`
	Tooltip   string `json:"tooltip"`
	Mode      string `json:"mode"`
	From      *int64 `json:"from,omitempty"`
	To        *int64 `json:"to,omitempty"`
}

// Shortcut catalog measured on tradingview.com (2026-12-04): interval and
// tooltip per button. The YTD tooltip copies TradingView's own wording.
var shortcuts = []Shortcut{
	{ID: "1D", Timeframe: "1m", Tooltip: "1 day in 1 minute intervals"},
	{ID: "5D", Timeframe: "5m", Tooltip: "5 days in 5 minutes intervals"},
	{ID: "1M", Timeframe: "30m", Tooltip: "1 month in 30 minutes intervals"},
	{ID: "3M", Timeframe: "1H", Tooltip: "3 months in 1 hour intervals"},
	{ID: "6M", Timeframe: "2H", Tooltip: "6 months in 2 hours intervals"},
	{ID: "YTD", Timeframe: "1D", Tooltip: "Year to day in 1 day intervals"},
	{ID: "1Y", Timeframe: "1D", Tooltip: "1 year in 1 day intervals"},
	{ID: "5Y", Timeframe: "1W", Tooltip: "5 years in 1 week intervals"},
	{ID: "All", Timeframe: "1M", Tooltip: "All data in 1 month intervals"},
}

func Shortcuts() []Shortcut {
	result := make([]Shortcut, len(shortcuts))
	copy(result, shortcuts)
	return result
}

const defaultExchangeTimeZone = "UTC"

func Catalog(exchangeTimeZones ...string) CatalogResponse {
	exchangeTimeZone := defaultExchangeTimeZone
	if len(exchangeTimeZones) > 0 && exchangeTimeZones[0] != "" {
		exchangeTimeZone = exchangeTimeZones[0]
	}
	return CatalogResponse{
		Shortcuts: Shortcuts(),
		GoTo: GoToCapabilities{
			Hotkey: Hotkey{Label: "Alt+G", Key: "g", AltKey: true},
			// Every intraday interval: TradingView enables the time field
			// below 1D and disables it from 1D up.
			SpecificTimeTimeframes: []string{
				"1m", "3m", "5m", "15m", "30m", "1H", "2H", "4H",
			},
		},
		TimeZone: TimeZoneCapabilities{
			Exchange: exchangeTimeZone,
			Data:     "UTC",
		},
	}
}

// Resolve resolves a shortcut with UTC trading-day boundaries.
func Resolve(id string, anchorUnix int64) (Resolution, error) {
	return ResolveIn(id, anchorUnix, time.UTC)
}

// ResolveIn maps a shortcut to the first time TradingView shows for it.
//
// Measured on tradingview.com (2026-12-04, BTCUSD 24/7 and XAUUSD): every
// range starts at the beginning of a trading day, never "anchor minus 24h".
// 1D shows the current day so far, 5D the current day plus the four before
// it, 1M/3M/6M/1Y/5Y the same calendar day that many months/years back, YTD
// January 1st. The client keeps the chart's right offset after the newest bar,
// so only From drives the viewport; To stays the anchor.
func ResolveIn(id string, anchorUnix int64, location *time.Location) (Resolution, error) {
	var selected *Shortcut
	for i := range shortcuts {
		if shortcuts[i].ID == id {
			selected = &shortcuts[i]
			break
		}
	}
	if selected == nil {
		return Resolution{}, fmt.Errorf("unsupported shortcut %q", id)
	}

	result := Resolution{
		Shortcut:  selected.ID,
		Timeframe: selected.Timeframe,
		Tooltip:   selected.Tooltip,
		Mode:      "range",
	}
	if id == "All" {
		result.Mode = "all"
		return result, nil
	}
	if anchorUnix <= 0 {
		return Resolution{}, fmt.Errorf("anchorTime must be a positive Unix timestamp")
	}
	if location == nil {
		location = time.UTC
	}

	anchor := time.Unix(anchorUnix, 0).In(location)
	dayStart := time.Date(anchor.Year(), anchor.Month(), anchor.Day(), 0, 0, 0, 0, location)
	var from time.Time
	switch id {
	case "1D":
		from = dayStart
	case "5D":
		from = dayStart.AddDate(0, 0, -4)
	case "1M":
		from = dayStart.AddDate(0, -1, 0)
	case "3M":
		from = dayStart.AddDate(0, -3, 0)
	case "6M":
		from = dayStart.AddDate(0, -6, 0)
	case "YTD":
		from = time.Date(anchor.Year(), time.January, 1, 0, 0, 0, 0, location)
	case "1Y":
		from = dayStart.AddDate(-1, 0, 0)
	case "5Y":
		from = dayStart.AddDate(-5, 0, 0)
	}

	fromUnix := from.Unix()
	toUnix := anchorUnix
	result.From = &fromUnix
	result.To = &toUnix
	return result, nil
}

// exchangeLocation resolves the configured Exchange clock; an unknown zone
// falls back to UTC.
func exchangeLocation(exchangeTimeZones ...string) *time.Location {
	if len(exchangeTimeZones) == 0 || exchangeTimeZones[0] == "" {
		return time.UTC
	}
	location, err := time.LoadLocation(exchangeTimeZones[0])
	if err != nil {
		return time.UTC
	}
	return location
}
