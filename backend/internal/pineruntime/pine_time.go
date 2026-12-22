package pineruntime

import (
	"fmt"
	"math"
	"slices"
	"strconv"
	"strings"
	"time"
)

// Pine's times are UNIX milliseconds; candles carry seconds.

func pineMillis(seconds int64) float64 { return float64(seconds) * 1000 }

func pineSeconds(millis float64) int64 { return int64(math.Floor(millis / 1000)) }

// pineTime is a Pine time in a time zone.
func pineTime(millis float64, location *time.Location) time.Time {
	return time.UnixMilli(int64(millis)).In(location)
}

// pineLocation reads a time zone as Pine writes it: an IANA name, or an offset
// from UTC such as "GMT-5" or "UTC+05:30".
func pineLocation(name string) (*time.Location, bool) {
	name = strings.TrimSpace(name)
	upper := strings.ToUpper(name)
	for _, prefix := range []string{"GMT", "UTC"} {
		offset, ok := strings.CutPrefix(upper, prefix)
		if !ok {
			continue
		}
		if offset == "" || offset == "0" {
			return time.UTC, true
		}
		if minutes, ok := parseTimezoneOffset(offset); ok {
			return time.FixedZone(name, minutes*60), true
		}
	}
	if name == "" {
		return nil, false
	}
	location, err := time.LoadLocation(name)
	return location, err == nil
}

// parseTimezoneOffset reads "+7", "-05", "+0530" or "+05:30" as minutes.
func parseTimezoneOffset(text string) (int, bool) {
	if len(text) < 2 || text[0] != '+' && text[0] != '-' {
		return 0, false
	}
	hoursText, minutesText, split := strings.Cut(text[1:], ":")
	if !split && len(hoursText) > 2 {
		at := len(hoursText) - 2
		hoursText, minutesText = hoursText[:at], hoursText[at:]
	}
	hours, err := strconv.Atoi(hoursText)
	if err != nil || hours > 14 {
		return 0, false
	}
	minutes := 0
	if minutesText != "" {
		if minutes, err = strconv.Atoi(minutesText); err != nil || minutes > 59 {
			return 0, false
		}
	}
	total := hours*60 + minutes
	if text[0] == '-' {
		total = -total
	}
	return total, true
}

// pineWeekOfYear is the ISO week number.
func pineWeekOfYear(at time.Time) int {
	_, week := at.ISOWeek()
	return week
}

// pineCalendarFields are the functions that read one part of a time.
var pineCalendarFields = map[string]func(time.Time) int{
	"year":       time.Time.Year,
	"month":      func(t time.Time) int { return int(t.Month()) },
	"weekofyear": pineWeekOfYear,
	"dayofmonth": time.Time.Day,
	"dayofweek":  func(t time.Time) int { return int(t.Weekday()) + 1 },
	"hour":       time.Time.Hour,
	"minute":     time.Time.Minute,
	"second":     time.Time.Second,
}

// Layouts timestamp("…") reads.
var pineDateLayouts = []string{
	time.RFC3339, "2006-01-02T15:04:05", "2006-01-02T15:04Z07:00", "2006-01-02T15:04",
	"2006-01-02 15:04:05 -0700", "2006-01-02 15:04 -0700", "2006-01-02 15:04:05", "2006-01-02 15:04", "2006-01-02", "2006-01", "2006",
	"2 Jan 2006 15:04:05 -0700", "2 Jan 2006 15:04 -0700", "2 Jan 2006 15:04:05 MST", "2 Jan 2006 15:04 MST",
	"2 Jan 2006 15:04:05", "2 Jan 2006 15:04", "2 Jan 2006",
	"Jan 2 2006 15:04:05 -0700", "Jan 2 2006 15:04 -0700", "Jan 2 2006 15:04:05", "Jan 2 2006 15:04", "Jan 2 2006",
}

// parsePineDate reads the text of a time as UNIX milliseconds. zone is the time
// zone of a text that names none.
func parsePineDate(text string, zone *time.Location) (float64, bool) {
	text = strings.TrimSpace(text)
	if comma := strings.Index(text, ","); comma > 0 {
		if day := text[:comma]; !strings.ContainsAny(day, "0123456789") {
			text = strings.TrimSpace(text[comma+1:]) // the weekday of RFC 2822
		} else {
			text = strings.Replace(text, ",", "", 1)
		}
	}
	text = strings.Join(strings.Fields(text), " ")
	// Months may be written in full.
	words := strings.Split(text, " ")
	for index, word := range words {
		if len(word) > 3 && strings.IndexFunc(word, func(r rune) bool { return r < 'A' || r > 'z' }) < 0 {
			words[index] = word[:3]
		}
	}
	short := strings.Join(words, " ")
	for _, layout := range pineDateLayouts {
		if at, err := time.ParseInLocation(layout, text, zone); err == nil {
			return float64(at.UnixMilli()), true
		}
		if at, err := time.ParseInLocation(layout, short, zone); err == nil {
			return float64(at.UnixMilli()), true
		}
	}
	return math.NaN(), false
}

// formatPineTime writes a Pine time by a pattern of Java's SimpleDateFormat, as
// str.format_time and {0,date,…} do.
func formatPineTime(millis float64, pattern string, location *time.Location) string {
	if !usable(millis) {
		return "NaN"
	}
	at := pineTime(millis, location)
	var buffer [48]byte
	out := buffer[:0]
	for index := 0; index < len(pattern); {
		char := pattern[index]
		if char == '\'' {
			end := strings.IndexByte(pattern[index+1:], '\'')
			if end == 0 {
				out = append(out, '\'')
				index += 2
				continue
			}
			if end < 0 {
				end = len(pattern) - index - 1
			}
			out = append(out, pattern[index+1:index+1+end]...)
			index += end + 2
			continue
		}
		count := 1
		for index+count < len(pattern) && pattern[index+count] == char {
			count++
		}
		out = appendTimeField(out, at, pattern[index:index+count])
		index += count
	}
	return string(out)
}

func appendPadded(out []byte, value, width int) []byte {
	start := len(out)
	out = strconv.AppendInt(out, int64(value), 10)
	for len(out)-start < width {
		out = slices.Insert(out, start, '0')
	}
	return out
}

// appendTimeField writes a run of one letter of a time format: "yyyy", "HH"….
func appendTimeField(out []byte, at time.Time, field string) []byte {
	letter, count := field[0], len(field)
	number := func(value int) []byte { return appendPadded(out, value, count) }
	hour12 := at.Hour() % 12
	switch letter {
	case 'y', 'Y':
		if count == 2 {
			return appendPadded(out, at.Year()%100, 2)
		}
		return number(at.Year())
	case 'M', 'L':
		switch {
		case count == 3:
			return at.AppendFormat(out, "Jan")
		case count > 3:
			return at.AppendFormat(out, "January")
		}
		return number(int(at.Month()))
	case 'd':
		return number(at.Day())
	case 'D':
		return number(at.YearDay())
	case 'E':
		if count > 3 {
			return at.AppendFormat(out, "Monday")
		}
		return at.AppendFormat(out, "Mon")
	case 'u':
		return number((int(at.Weekday())+6)%7 + 1)
	case 'w':
		return number(pineWeekOfYear(at))
	case 'a':
		return at.AppendFormat(out, "PM")
	case 'H':
		return number(at.Hour())
	case 'k':
		return number((at.Hour()+23)%24 + 1)
	case 'K':
		return number(hour12)
	case 'h':
		return number((hour12+11)%12 + 1)
	case 'm':
		return number(at.Minute())
	case 's':
		return number(at.Second())
	case 'S':
		return number(at.Nanosecond() / 1e6)
	case 'Z':
		return at.AppendFormat(out, "-0700")
	case 'X':
		return at.AppendFormat(out, "Z07:00")
	case 'z':
		return at.AppendFormat(out, "MST")
	}
	return append(out, field...)
}

// pineSession is a session as time() takes it: "0930-1600" or several ranges
// "0930-1200,1300-1600", each with optional days ":23456" (1 is Sunday).
type pineSession []struct {
	start, end int
	days       string
}

func parsePineSession(text string) (pineSession, bool) {
	text = strings.TrimSpace(text)
	if text == "" || strings.EqualFold(text, "24x7") || strings.EqualFold(text, "regular") || strings.EqualFold(text, "extended") {
		return nil, true
	}
	text, days, _ := strings.Cut(text, ":")
	var session pineSession
	for _, part := range strings.Split(text, ",") {
		start, end, ok := parseSessionRange(part)
		if !ok {
			return nil, false
		}
		session = append(session, struct {
			start, end int
			days       string
		}{start, end, days})
	}
	return session, true
}

// contains reports whether a moment is inside the session. A range that ends
// before it starts runs overnight and counts for the day it ends on.
func (s pineSession) contains(at time.Time) bool {
	if len(s) == 0 {
		return true
	}
	minute := at.Hour()*60 + at.Minute()
	for _, r := range s {
		day := int(at.Weekday())
		inside := minute >= r.start && minute < r.end
		if r.end <= r.start {
			inside = minute >= r.start || minute < r.end
			if minute >= r.start && r.start > 0 {
				day = (day + 1) % 7
			}
		}
		if inside && (r.days == "" || strings.Contains(r.days, strconv.Itoa(day+1))) {
			return true
		}
	}
	return false
}

// multiplier is timeframe.multiplier: 15 for "15", 3 for "3D".
func (p timeframePeriod) multiplier() int {
	switch {
	case p.unit != 0:
		return int(p.amount)
	case p.seconds%60 != 0:
		return int(p.seconds)
	}
	return int(p.seconds / 60)
}

// length is timeframe.in_seconds: a month counts as a twelfth of a year.
func (p timeframePeriod) length() int64 {
	if p.unit == 'M' {
		return p.amount * 2628003
	}
	return p.seconds
}

// timeframeFromSeconds is the shortest timeframe that lasts at least so long, in
// the largest unit that says it exactly.
func timeframeFromSeconds(seconds float64) string {
	const day, week, month = 86400, 7 * 86400, 2628003
	exact := func(unit, most int64) bool {
		return math.Mod(seconds, float64(unit)) == 0 && seconds <= float64(unit*most)
	}
	switch {
	case seconds <= 1:
		return "1S"
	case seconds <= 45:
		for _, step := range []int{5, 10, 15, 30, 45} {
			if seconds <= float64(step) {
				return fmt.Sprintf("%dS", step)
			}
		}
	case exact(month, 12):
		return fmt.Sprintf("%.0fM", seconds/month)
	case exact(week, 52):
		return fmt.Sprintf("%.0fW", seconds/week)
	case seconds < day:
		return fmt.Sprintf("%.0f", math.Ceil(seconds/60))
	case seconds <= 365*day:
		return fmt.Sprintf("%.0fD", math.Ceil(seconds/day))
	}
	return "12M"
}

// periodEnd is when the period that t belongs to closes.
func (c tradingCalendar) periodEnd(t int64, period timeframePeriod) int64 {
	start := c.periodStart(t, period)
	switch period.unit {
	case 'D', 'W', 'M':
		date := c.tradingDate(start)
		switch period.unit {
		case 'D':
			date = date.AddDate(0, 0, int(period.amount))
		case 'W':
			date = date.AddDate(0, 0, 7*int(period.amount))
		default:
			date = date.AddDate(0, int(period.amount), 0)
		}
		return c.dateStart(date)
	}
	// The last intraday bar of a day may be cut short by the next one.
	return min(start+period.seconds, c.nextDayStart(c.dayStart(t)))
}
