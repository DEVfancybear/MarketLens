package marketfeed

import "time"

// BarClock names the rule that puts a price into a bar of a feed's charts. The
// history of a feed and a Replay built from its shorter bars both follow it, so
// they show the same bars. The value is stored in Replay sessions.
type BarClock string

const (
	// BarClockUTC: everything is counted from 00:00 UTC, weeks open on Monday
	// (Binance, and Replay sessions from before clocks were stored).
	BarClockUTC BarClock = ""
	// BarClockBroker: MT5's own bars. Days open at 00:00 UTC, weeks on Sunday.
	BarClockBroker BarClock = "broker"
	// BarClockBrokerNewYork: MT5 forex, metals, indices and commodities. Like
	// BarClockBroker, but 2H and 4H are counted from 17:00 New York.
	BarClockBrokerNewYork BarClock = "broker_new_york"
	// BarClockUSStock: US stocks on MT5. 2H and 4H are counted from 20:00 New
	// York; days, weeks and months hold the regular session only.
	BarClockUSStock BarClock = "us_stock"
	// BarClockNewYork: FXCM and OANDA. A day opens at 17:00 New York on the
	// evening before its date, a week with the day of Sunday.
	BarClockNewYork BarClock = "new_york"
	// BarClockNewYorkWeekdays: their markets that close for the weekend. Like
	// BarClockNewYork, but the week opens with them, Sunday 17:00 New York.
	BarClockNewYorkWeekdays BarClock = "new_york_weekdays"
)

// NewYorkLocation is America/New_York.
var NewYorkLocation = func() *time.Location {
	location, err := time.LoadLocation("America/New_York")
	if err != nil {
		return time.FixedZone("EST", -5*3600)
	}
	return location
}()

const (
	newYorkDayOpenHour = 17
	stockDayOpenHour   = 20
)

// dayOpenHour is the New York hour that 2H and 4H bars are counted from; false
// when they are counted from 00:00 UTC.
func (clock BarClock) dayOpenHour() (int, bool) {
	switch clock {
	case BarClockBrokerNewYork, BarClockNewYork, BarClockNewYorkWeekdays:
		return newYorkDayOpenHour, true
	case BarClockUSStock:
		return stockDayOpenHour, true
	default:
		return 0, false
	}
}

// Bar is the bar [open, end) of `timeframe` that prices of [from, until)
// belong to. ok is false when none does: a US stock's price outside the regular
// session is in no daily bar.
func (clock BarClock) Bar(timeframe string, from, until int64) (open, end int64, ok bool) {
	switch timeframe {
	case "1D", "1W", "1M":
		return clock.calendarBar(timeframe, from, until)
	}
	step := TimeframeSeconds(timeframe)
	if step <= 0 {
		return 0, 0, false
	}
	origin := from - from%86400
	if hour, counted := clock.dayOpenHour(); counted && step > 3600 {
		origin = latestNewYorkHour(from, hour)
	}
	open = origin + (from-origin)/step*step
	return open, open + step, true
}

// OfDays is the clock for source bars of a day: they already hold what belongs
// to their day.
func (clock BarClock) OfDays() BarClock {
	if clock == BarClockUSStock {
		return BarClockBroker
	}
	return clock
}

func (clock BarClock) calendarBar(timeframe string, from, until int64) (open, end int64, ok bool) {
	date := time.Unix(from, 0).UTC()
	sessionClose := int64(0)
	switch clock {
	case BarClockNewYork, BarClockNewYorkWeekdays:
		date = time.Unix(from, 0).In(NewYorkLocation)
		if date.Hour() >= newYorkDayOpenHour {
			date = date.AddDate(0, 0, 1)
		}
	case BarClockUSStock:
		date = time.Unix(from, 0).In(NewYorkLocation)
		session, trading := RegularSessionOn(date.Year(), date.Month(), date.Day())
		if !trading || from >= session.Close || until <= session.Open {
			return 0, 0, false
		}
		sessionClose = session.Close
	}
	first := time.Date(date.Year(), date.Month(), date.Day(), 0, 0, 0, 0, time.UTC)
	next := first.AddDate(0, 0, 1)
	switch timeframe {
	case "1W":
		sinceOpen := int(first.Weekday())
		if clock == BarClockUTC || clock == BarClockNewYorkWeekdays {
			sinceOpen = (sinceOpen + 6) % 7
		}
		first = first.AddDate(0, 0, -sinceOpen)
		next = first.AddDate(0, 0, 7)
	case "1M":
		first = first.AddDate(0, 0, 1-first.Day())
		next = first.AddDate(0, 1, 0)
	default:
		if sessionClose > 0 {
			return first.Unix(), sessionClose, true
		}
	}
	return clock.dayOpen(first), clock.dayOpen(next), true
}

// dayOpen is when the day of `date` (00:00 UTC) opens.
func (clock BarClock) dayOpen(date time.Time) int64 {
	if clock == BarClockNewYork || clock == BarClockNewYorkWeekdays {
		return time.Date(date.Year(), date.Month(), date.Day()-1, newYorkDayOpenHour, 0, 0, 0, NewYorkLocation).Unix()
	}
	return date.Unix()
}

// latestNewYorkHour is the newest `hour`:00 New York at or before `seconds`.
func latestNewYorkHour(seconds int64, hour int) int64 {
	local := time.Unix(seconds, 0).In(NewYorkLocation)
	at := time.Date(local.Year(), local.Month(), local.Day(), hour, 0, 0, 0, NewYorkLocation).Unix()
	if at > seconds {
		at = time.Date(local.Year(), local.Month(), local.Day()-1, hour, 0, 0, 0, NewYorkLocation).Unix()
	}
	return at
}
