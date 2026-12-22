package brokerfeed

import "time"

// The regular sessions of NYSE and Nasdaq, computed from the exchanges'
// holiday rules. Keep in step with the browser's calendar
// (frontend services/market-data/usMarketCalendar.ts); both are tested against
// the published NYSE 2026-2028 calendar. Unscheduled closures cannot be derived
// from rules; the broker simply has no bars on them.

const (
	usRegularOpen  = 9*60 + 30
	usRegularClose = 16 * 60
	usEarlyClose   = 13 * 60
	// maxClosedDays is longer than any run of closed days (a weekend plus
	// holidays).
	maxClosedDays = 14
)

// regularSession is one trading day of US stocks, in UTC seconds.
type regularSession struct {
	// day is 00:00 UTC of the New York date: the time of the broker's own D1
	// bar, so a chart's drawings keep their dates.
	day   int64
	open  int64
	close int64
}

// regularSessionOn is the session of a New York date; false when the market is
// closed on it.
func regularSessionOn(year int, month time.Month, day int) (regularSession, bool) {
	date := time.Date(year, month, day, 0, 0, 0, 0, time.UTC)
	year, month, day = date.Date()
	if weekday := date.Weekday(); weekday == time.Saturday || weekday == time.Sunday || usHoliday(date) {
		return regularSession{}, false
	}
	at := func(minutes int) int64 {
		return time.Date(year, month, day, 0, minutes, 0, 0, newYorkLocation).Unix()
	}
	closing := usRegularClose
	if usClosesEarly(date) {
		closing = usEarlyClose
	}
	return regularSession{day: date.Unix(), open: at(usRegularOpen), close: at(closing)}, true
}

// lastRegularSession is the newest session that had opened by `seconds`.
func lastRegularSession(seconds int64) (regularSession, bool) {
	local := time.Unix(seconds, 0).In(newYorkLocation)
	for back := 0; back < maxClosedDays; back++ {
		session, ok := regularSessionOn(local.Year(), local.Month(), local.Day()-back)
		if ok && session.open <= seconds {
			return session, true
		}
	}
	return regularSession{}, false
}

func usClosesEarly(date time.Time) bool {
	weekday := date.Weekday()
	beforeFriday := weekday >= time.Monday && weekday <= time.Thursday
	switch date.Month() {
	case time.July:
		return date.Day() == 3 && beforeFriday
	case time.November:
		return date.Equal(nthWeekday(date.Year(), time.November, time.Thursday, 4).AddDate(0, 0, 1))
	case time.December:
		return date.Day() == 24 && beforeFriday
	default:
		return false
	}
}

func usHoliday(date time.Time) bool {
	year := date.Year()
	on := func(month time.Month, day int) time.Time {
		return time.Date(year, month, day, 0, 0, 0, 0, time.UTC)
	}
	holidays := []time.Time{
		nthWeekday(year, time.January, time.Monday, 3),    // Martin Luther King Jr. Day
		nthWeekday(year, time.February, time.Monday, 3),   // Washington's Birthday
		easterSunday(year).AddDate(0, 0, -2),              // Good Friday
		lastWeekday(year, time.May, time.Monday),          // Memorial Day
		observedHoliday(on(time.July, 4)),                 // Independence Day
		nthWeekday(year, time.September, time.Monday, 1),  // Labor Day
		nthWeekday(year, time.November, time.Thursday, 4), // Thanksgiving
		observedHoliday(on(time.December, 25)),            // Christmas
	}
	// A New Year's Day on a Saturday is not observed (NYSE Rule 7.2).
	if newYear := on(time.January, 1); newYear.Weekday() != time.Saturday {
		holidays = append(holidays, observedHoliday(newYear))
	}
	if year >= 2022 {
		holidays = append(holidays, observedHoliday(on(time.June, 19))) // Juneteenth
	}
	for _, holiday := range holidays {
		if date.Equal(holiday) {
			return true
		}
	}
	return false
}

// observedHoliday moves a Saturday holiday to Friday and a Sunday one to Monday.
func observedHoliday(date time.Time) time.Time {
	switch date.Weekday() {
	case time.Saturday:
		return date.AddDate(0, 0, -1)
	case time.Sunday:
		return date.AddDate(0, 0, 1)
	default:
		return date
	}
}

func nthWeekday(year int, month time.Month, weekday time.Weekday, n int) time.Time {
	first := time.Date(year, month, 1, 0, 0, 0, 0, time.UTC)
	return first.AddDate(0, 0, (int(weekday)-int(first.Weekday())+7)%7+(n-1)*7)
}

func lastWeekday(year int, month time.Month, weekday time.Weekday) time.Time {
	last := time.Date(year, month+1, 0, 0, 0, 0, 0, time.UTC)
	return last.AddDate(0, 0, -((int(last.Weekday()) - int(weekday) + 7) % 7))
}

// easterSunday is the Gregorian Easter (anonymous algorithm).
func easterSunday(year int) time.Time {
	a, b, c := year%19, year/100, year%100
	d, e := b/4, b%4
	g := (b - (b+8)/25 + 1) / 3
	h := (19*a + b - d - g + 15) % 30
	i, k := c/4, c%4
	l := (32 + 2*e + 2*i - h - k) % 7
	m := (a + 11*h + 22*l) / 451
	month := (h + l - 7*m + 114) / 31
	return time.Date(year, time.Month(month), (h+l-7*m+114)%31+1, 0, 0, 0, 0, time.UTC)
}
