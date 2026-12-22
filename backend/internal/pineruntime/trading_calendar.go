package pineruntime

import (
	"strconv"
	"strings"
	"time"
)

// tradingCalendar says where trading days, weeks and months begin for the
// chart symbol. Every time bucket the runtime builds (request.security()
// aggregation, time("D"), ta.vwap's daily anchor) goes through it, so one
// symbol never mixes two definitions of "day".
//
// The zero configuration (UTC, session start 00:00, week starting Sunday) is
// the MT5 broker calendar our candles come from: D1 bars open at the data's
// midnight, W1 bars on Sunday, MN1 bars on the 1st. TradingView exchange
// sessions such as OANDA forex ("1700-1700" in America/New_York, weeks of
// Monday trading days) are expressed with the same three fields.
type tradingCalendar struct {
	location *time.Location
	// startMinute is the session start in minutes after local midnight.
	startMinute int
	// overnight marks a session that starts on the previous calendar day
	// (start >= end, e.g. "1700-1700"): its trading date is the next day.
	overnight bool
	weekStart time.Weekday
}

func defaultTradingCalendar() tradingCalendar {
	return tradingCalendar{location: time.UTC, weekStart: time.Sunday}
}

// newTradingCalendar reads the exchange time zone, a Pine session string
// ("HHMM-HHMM[:days]", the first range wins; "24x7" or empty = midnight) and
// the first weekday of a trading week ("sunday", "monday", ...).
func newTradingCalendar(timezone, session, weekStart string) tradingCalendar {
	calendar := defaultTradingCalendar()
	if name := strings.TrimSpace(timezone); name != "" && !strings.EqualFold(name, "exchange") {
		if location, err := time.LoadLocation(name); err == nil {
			calendar.location = location
		}
	}
	if start, end, ok := parseSessionRange(session); ok {
		calendar.startMinute = start
		calendar.overnight = start > 0 && end <= start
	}
	if day, ok := parseWeekday(weekStart); ok {
		calendar.weekStart = day
	}
	return calendar
}

func parseSessionRange(session string) (int, int, bool) {
	text := strings.TrimSpace(session)
	if text == "" || strings.EqualFold(text, "24x7") {
		return 0, 0, false
	}
	if comma := strings.Index(text, ","); comma >= 0 {
		text = text[:comma]
	}
	if colon := strings.Index(text, ":"); colon >= 0 {
		text = text[:colon]
	}
	parts := strings.Split(text, "-")
	if len(parts) != 2 {
		return 0, 0, false
	}
	start, okStart := parseSessionClock(parts[0])
	end, okEnd := parseSessionClock(parts[1])
	if !okStart || !okEnd {
		return 0, 0, false
	}
	return start, end, true
}

func parseSessionClock(text string) (int, bool) {
	text = strings.TrimSpace(text)
	if len(text) != 4 {
		return 0, false
	}
	value, err := strconv.Atoi(text)
	if err != nil {
		return 0, false
	}
	hours, minutes := value/100, value%100
	if hours > 24 || minutes > 59 {
		return 0, false
	}
	return (hours*60 + minutes) % (24 * 60), true
}

func parseWeekday(text string) (time.Weekday, bool) {
	switch strings.ToLower(strings.TrimSpace(text)) {
	case "sunday", "sun", "1":
		return time.Sunday, true
	case "monday", "mon", "2":
		return time.Monday, true
	case "tuesday", "tue", "3":
		return time.Tuesday, true
	case "wednesday", "wed", "4":
		return time.Wednesday, true
	case "thursday", "thu", "5":
		return time.Thursday, true
	case "friday", "fri", "6":
		return time.Friday, true
	case "saturday", "sat", "7":
		return time.Saturday, true
	}
	return time.Sunday, false
}

func (c tradingCalendar) loc() *time.Location {
	if c.location == nil {
		return time.UTC
	}
	return c.location
}

func (c tradingCalendar) sessionStartOn(year int, month time.Month, day int) time.Time {
	return time.Date(year, month, day, c.startMinute/60, c.startMinute%60, 0, 0, c.loc())
}

// dayStart is the start of the trading day containing t (Unix seconds).
func (c tradingCalendar) dayStart(t int64) int64 {
	local := time.Unix(t, 0).In(c.loc())
	start := c.sessionStartOn(local.Year(), local.Month(), local.Day())
	if start.Unix() > t {
		previous := local.AddDate(0, 0, -1)
		start = c.sessionStartOn(previous.Year(), previous.Month(), previous.Day())
	}
	return start.Unix()
}

// tradingDate is the calendar date (as UTC midnight) of the trading day
// containing t.
func (c tradingCalendar) tradingDate(t int64) time.Time {
	start := time.Unix(c.dayStart(t), 0).In(c.loc())
	date := time.Date(start.Year(), start.Month(), start.Day(), 0, 0, 0, 0, time.UTC)
	if c.overnight {
		date = date.AddDate(0, 0, 1)
	}
	return date
}

// dateStart is the first instant of the trading day dated `date`.
func (c tradingCalendar) dateStart(date time.Time) int64 {
	if c.overnight {
		date = date.AddDate(0, 0, -1)
	}
	return c.sessionStartOn(date.Year(), date.Month(), date.Day()).Unix()
}

// periodStart is the open time of the `timeframe` bar containing t. Intraday
// bars are counted from the trading day's start; days, weeks and months follow
// trading dates, so a weekend or a DST change never shifts a bucket.
func (c tradingCalendar) periodStart(t int64, period timeframePeriod) int64 {
	switch period.unit {
	case 'M':
		date := c.tradingDate(t)
		index := date.Year()*12 + int(date.Month()) - 1
		index -= index % int(period.amount)
		return c.dateStart(time.Date(index/12, time.Month(index%12+1), 1, 0, 0, 0, 0, time.UTC))
	case 'W':
		date := c.tradingDate(t)
		back := (7 + int(date.Weekday()) - int(c.weekStart)) % 7
		week := date.AddDate(0, 0, -back)
		if period.amount > 1 {
			weekNumber := week.Unix() / (7 * 86400)
			week = week.AddDate(0, 0, -7*int(weekNumber%period.amount))
		}
		return c.dateStart(week)
	case 'D':
		date := c.tradingDate(t)
		if period.amount > 1 {
			dayNumber := date.Unix() / 86400
			date = date.AddDate(0, 0, -int(dayNumber%period.amount))
		}
		return c.dateStart(date)
	}
	if period.seconds <= 0 {
		return t
	}
	start := c.dayStart(t)
	return start + ((t-start)/period.seconds)*period.seconds
}

// periodStarts is periodStart of every candle. Calendar arithmetic is by far
// the most expensive part of it, and all candles of one trading day share it.
func (c tradingCalendar) periodStarts(candles []Candle, period timeframePeriod) []int64 {
	out := make([]int64, len(candles))
	var from, until, start int64 // the last trading day and its period
	for index, candle := range candles {
		t := candle.Time
		if t < from || t >= until {
			from = c.dayStart(t)
			until = c.nextDayStart(from)
			start = c.periodStart(t, period)
		}
		switch {
		case period.unit != 0:
			out[index] = start
		case period.seconds > 0:
			out[index] = from + ((t-from)/period.seconds)*period.seconds
		default:
			out[index] = t
		}
	}
	return out
}

// nextDayStart is the start of the trading day after the one starting at start.
func (c tradingCalendar) nextDayStart(start int64) int64 {
	local := time.Unix(start, 0).In(c.loc())
	return c.sessionStartOn(local.Year(), local.Month(), local.Day()+1).Unix()
}

// timeframePeriod is a parsed Pine timeframe: calendar units (D, W, M) keep
// their unit so "1M" means a calendar month, not 30 days.
type timeframePeriod struct {
	seconds int64
	unit    byte
	amount  int64
}

func parseTimeframePeriod(value string) (timeframePeriod, bool) {
	seconds, ok := timeframeSeconds(value)
	if !ok || seconds <= 0 {
		return timeframePeriod{}, ok
	}
	raw := strings.TrimSpace(value)
	unit := raw[len(raw)-1]
	amount := int64(1)
	if digits := strings.TrimSpace(raw[:len(raw)-1]); digits != "" {
		if parsed, err := strconv.ParseInt(digits, 10, 64); err == nil {
			amount = parsed
		}
	}
	switch unit {
	case 'D', 'd':
		return timeframePeriod{seconds: seconds, unit: 'D', amount: amount}, true
	case 'W', 'w':
		return timeframePeriod{seconds: seconds, unit: 'W', amount: amount}, true
	case 'M':
		return timeframePeriod{seconds: seconds, unit: 'M', amount: amount}, true
	}
	return timeframePeriod{seconds: seconds}, true
}
