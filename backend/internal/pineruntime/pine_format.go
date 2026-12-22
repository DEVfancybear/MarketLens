package pineruntime

import (
	"math"
	"strconv"
	"strings"
	"time"
)

// Number to text conversion shared by both engines (str.tostring and
// str.format). Every rule here was measured on TradingView with Pine v6; the
// cases live in pine_format_test.go:
//   - rounding is half up (away from zero) on the shortest decimal text of the
//     float, so 106.6585 with mintick 0.001 gives "106.659" and 2.5 with "#" "3";
//   - with no format, up to 10 decimals are shown, trailing zeros dropped, and
//     magnitudes from 1e21 use exponent text ("1.5e+21");
//   - format.percent keeps 2 decimals and appends "%" (no x100);
//   - format.volume rounds below 1000 to an integer, above it divides into
//     K/M/B/T with up to 3 decimals;
//   - format.mintick and format.price round to the symbol's mintick;
//   - any other string is a java.text.DecimalFormat pattern ("#.#", "0.00",
//     "#,##0.00", "#.#%", "$#.00 USD", "#.#;(#.#)"); a value that rounds to
//     zero never keeps its minus sign.
//
// str.format follows java.text.MessageFormat: "{0}" prints a number with
// "#,##0.###" (half up) and "{0,number,<style>}" with half-even rounding.
const (
	pineDefaultFractionDigits = 10
	pineVolumeFractionDigits  = 3
	pinePercentFractionDigits = 2
	pineExponentThreshold     = 1e21
	pineMessageNumberPattern  = "#,##0.###"
)

type pineRounding int

const (
	pineRoundHalfUp pineRounding = iota
	pineRoundHalfEven
)

// formatPineNumber renders value with a str.tostring format argument. mintick
// is the symbol tick size used by format.mintick; pass 0 when unknown.
func formatPineNumber(value float64, format string, mintick float64) string {
	return formatPineNumberRounded(value, format, mintick, pineRoundHalfUp)
}

func formatPineNumberRounded(value float64, format string, mintick float64, rounding pineRounding) string {
	if math.IsNaN(value) {
		return "NaN"
	}
	if math.IsInf(value, 0) {
		if value > 0 {
			return "Infinity"
		}
		return "-Infinity"
	}
	switch strings.TrimSpace(format) {
	case "", "format.inherit":
		if math.Abs(value) >= pineExponentThreshold {
			return strconv.FormatFloat(value, 'g', -1, 64)
		}
		return formatPineDecimal(value, fixedDecimalPattern(0, pineDefaultFractionDigits, ""))
	case "format.mintick", "format.price":
		digits := mintickPrecision(mintick)
		return formatPineDecimal(value, fixedDecimalPattern(digits, digits, ""))
	case "format.percent":
		return formatPineDecimal(value, fixedDecimalPattern(pinePercentFractionDigits, pinePercentFractionDigits, "%"))
	case "format.volume":
		return formatPineVolume(value)
	}
	pattern := parseDecimalPattern(format)
	pattern.rounding = rounding
	return formatPineDecimal(value, pattern)
}

var pineVolumeUnits = []struct {
	scale  float64
	suffix string
}{
	{1e12, "T"},
	{1e9, "B"},
	{1e6, "M"},
	{1e3, "K"},
}

func formatPineVolume(value float64) string {
	magnitude := math.Abs(value)
	for _, unit := range pineVolumeUnits {
		if magnitude >= unit.scale {
			return formatPineDecimal(value/unit.scale, fixedDecimalPattern(0, pineVolumeFractionDigits, unit.suffix))
		}
	}
	return formatPineDecimal(value, fixedDecimalPattern(0, 0, ""))
}

// decimalPattern is the java.text.DecimalFormat subset Pine exposes.
type decimalPattern struct {
	prefix         string
	suffix         string
	negativePrefix string
	negativeSuffix string
	minInteger     int
	minFraction    int
	maxFraction    int
	grouping       int
	multiplier     float64
	rounding       pineRounding
}

func fixedDecimalPattern(minFraction, maxFraction int, suffix string) decimalPattern {
	return decimalPattern{
		suffix: suffix, negativePrefix: "-", negativeSuffix: suffix,
		minInteger: 1, minFraction: minFraction, maxFraction: maxFraction, multiplier: 1,
	}
}

// parseDecimalPattern reads a pattern the way DecimalFormat.applyPattern does,
// including its rule that a pattern without any '0' but with a decimal point
// ("#.##", ".##") gets one required digit next to the point.
func parseDecimalPattern(text string) decimalPattern {
	positive, negative, hasNegative := cutUnquoted(text, ';')
	prefix, body, suffix := splitPatternAffixes(positive)

	digitLeft, zeros, digitRight, decimalPos, groupingCount := 0, 0, 0, -1, -1
	for _, char := range body {
		switch char {
		case '#':
			if zeros == 0 {
				digitLeft++
			} else {
				digitRight++
			}
			if groupingCount >= 0 && decimalPos < 0 {
				groupingCount++
			}
		case '0':
			zeros++
			if groupingCount >= 0 && decimalPos < 0 {
				groupingCount++
			}
		case ',':
			groupingCount = 0
		case '.':
			if decimalPos < 0 {
				decimalPos = digitLeft + zeros + digitRight
			}
		}
	}
	if zeros == 0 && digitLeft > 0 && decimalPos >= 0 {
		required := decimalPos
		if required == 0 {
			required = 1
		}
		digitRight = digitLeft - required
		digitLeft = required - 1
		zeros = 1
	}
	total := digitLeft + zeros + digitRight
	effectiveDecimalPos := total
	if decimalPos >= 0 {
		effectiveDecimalPos = decimalPos
	}
	pattern := decimalPattern{
		prefix:     unquotePatternText(prefix),
		suffix:     unquotePatternText(suffix),
		minInteger: effectiveDecimalPos - digitLeft,
		multiplier: patternMultiplier(prefix + suffix),
	}
	if decimalPos >= 0 {
		pattern.maxFraction = total - decimalPos
		pattern.minFraction = digitLeft + zeros - decimalPos
	}
	if groupingCount > 0 {
		pattern.grouping = groupingCount
	}
	pattern.negativePrefix = "-" + pattern.prefix
	pattern.negativeSuffix = pattern.suffix
	if hasNegative {
		negativePrefix, _, negativeSuffix := splitPatternAffixes(negative)
		pattern.negativePrefix = unquotePatternText(negativePrefix)
		pattern.negativeSuffix = unquotePatternText(negativeSuffix)
	}
	return pattern
}

// splitPatternAffixes splits a sub-pattern into prefix, numeric body and
// suffix; quoted text is always part of an affix.
func splitPatternAffixes(pattern string) (string, string, string) {
	start, end := -1, -1
	quoted := false
	for index, char := range pattern {
		if char == '\'' {
			quoted = !quoted
			continue
		}
		if quoted || !strings.ContainsRune("#0,.", char) {
			if start >= 0 && end < 0 {
				end = index
			}
			continue
		}
		if start < 0 {
			start = index
		}
	}
	if start < 0 {
		return pattern, "", ""
	}
	if end < 0 {
		end = len(pattern)
	}
	return pattern[:start], pattern[start:end], pattern[end:]
}

func patternMultiplier(affixes string) float64 {
	text := stripQuoted(affixes)
	switch {
	case strings.ContainsRune(text, '%'):
		return 100
	case strings.ContainsRune(text, '‰'):
		return 1000
	default:
		return 1
	}
}

func formatPineDecimal(value float64, pattern decimalPattern) string {
	if pattern.multiplier != 0 && pattern.multiplier != 1 {
		value *= pattern.multiplier
	}
	integer, fraction := roundDecimalText(math.Abs(value), pattern.maxFraction, pattern.rounding)
	for len(fraction) > pattern.minFraction && strings.HasSuffix(fraction, "0") {
		fraction = fraction[:len(fraction)-1]
	}
	isZero := strings.Trim(integer+fraction, "0") == ""
	integer = strings.TrimLeft(integer, "0")
	for len(integer) < pattern.minInteger {
		integer = "0" + integer
	}
	if integer == "" && fraction == "" {
		integer = "0"
	}
	if pattern.grouping > 0 {
		integer = groupDigits(integer, pattern.grouping)
	}
	digits := integer
	if fraction != "" {
		digits += "." + fraction
	}
	if value < 0 && !isZero {
		return pattern.negativePrefix + digits + pattern.negativeSuffix
	}
	return pattern.prefix + digits + pattern.suffix
}

// roundDecimalText rounds a non-negative float to fractionDigits decimals on
// its shortest decimal text, so values such as 106.6585 round the way they read.
func roundDecimalText(value float64, fractionDigits int, rounding pineRounding) (string, string) {
	text := strconv.FormatFloat(value, 'f', -1, 64)
	integer, fraction, _ := strings.Cut(text, ".")
	if len(fraction) <= fractionDigits {
		return integer, fraction + strings.Repeat("0", fractionDigits-len(fraction))
	}
	digits := []byte(integer + fraction[:fractionDigits])
	if roundsUp(digits, fraction[fractionDigits:], rounding) {
		index := len(digits) - 1
		for ; index >= 0; index-- {
			if digits[index] == '9' {
				digits[index] = '0'
				continue
			}
			digits[index]++
			break
		}
		if index < 0 {
			digits = append([]byte{'1'}, digits...)
		}
	}
	split := len(digits) - fractionDigits
	return string(digits[:split]), string(digits[split:])
}

func roundsUp(kept []byte, dropped string, rounding pineRounding) bool {
	switch {
	case dropped[0] > '5':
		return true
	case dropped[0] < '5':
		return false
	case rounding == pineRoundHalfUp:
		return true
	case strings.Trim(dropped[1:], "0") != "":
		return true
	default:
		return len(kept) > 0 && (kept[len(kept)-1]-'0')%2 == 1
	}
}

func groupDigits(integer string, size int) string {
	if len(integer) <= size {
		return integer
	}
	var builder strings.Builder
	head := len(integer) % size
	if head > 0 {
		builder.WriteString(integer[:head])
	}
	for index := head; index < len(integer); index += size {
		if builder.Len() > 0 {
			builder.WriteByte(',')
		}
		builder.WriteString(integer[index : index+size])
	}
	return builder.String()
}

func cutUnquoted(text string, separator rune) (string, string, bool) {
	quoted := false
	for index, char := range text {
		if char == '\'' {
			quoted = !quoted
		} else if char == separator && !quoted {
			return text[:index], text[index+1:], true
		}
	}
	return text, "", false
}

// unquotePatternText drops DecimalFormat quoting; a doubled quote is literal.
func unquotePatternText(text string) string {
	var builder strings.Builder
	runes := []rune(text)
	for index := 0; index < len(runes); index++ {
		if runes[index] != '\'' {
			builder.WriteRune(runes[index])
			continue
		}
		if index+1 < len(runes) && runes[index+1] == '\'' {
			builder.WriteRune('\'')
			index++
		}
	}
	return builder.String()
}

func stripQuoted(text string) string {
	var builder strings.Builder
	quoted := false
	for _, char := range text {
		if char == '\'' {
			quoted = !quoted
			continue
		}
		if !quoted {
			builder.WriteRune(char)
		}
	}
	return builder.String()
}

// pineFormatArgument is one str.format argument: a number (isNumber) or the
// already rendered text of a string, bool or color value.
type pineFormatArgument struct {
	isNumber bool
	number   float64
	text     string
}

// pineMessageTimes are the named styles of {n,date} and {n,time}, which show a
// UNIX time in milliseconds in GMT+0.
var pineMessageTimes = map[string]map[string]string{
	"date": {"": "MMM d, yyyy", "short": "M/d/yy", "medium": "MMM d, yyyy", "long": "MMMM d, yyyy", "full": "EEEE, MMMM d, yyyy"},
	"time": {"": "h:mm:ss a", "short": "h:mm a", "medium": "h:mm:ss a", "long": "h:mm:ss a z", "full": "h:mm:ss a z"},
}

// formatPineMessage implements str.format: {n}, {n,number},
// {n,number,integer|percent|<pattern>}, {n,date,<pattern>}, {n,time,<pattern>}
// and quoting with single quotes.
func formatPineMessage(template string, args []pineFormatArgument) string {
	var builder strings.Builder
	runes := []rune(template)
	for index := 0; index < len(runes) && builder.Len() <= maxPineText; index++ {
		char := runes[index]
		if char == '\'' {
			end := index + 1
			if end < len(runes) && runes[end] == '\'' {
				builder.WriteRune('\'')
				index = end
				continue
			}
			for end < len(runes) && runes[end] != '\'' {
				end++
			}
			builder.WriteString(string(runes[index+1 : min(end, len(runes))]))
			index = end
			continue
		}
		if char != '{' {
			builder.WriteRune(char)
			continue
		}
		end := index + 1
		for end < len(runes) && runes[end] != '}' {
			end++
		}
		if end >= len(runes) {
			builder.WriteString(string(runes[index:]))
			break
		}
		builder.WriteString(formatPineMessageArgument(string(runes[index+1:end]), args))
		index = end
	}
	return builder.String()
}

func formatPineMessageArgument(spec string, args []pineFormatArgument) string {
	parts := strings.SplitN(spec, ",", 3)
	position, err := strconv.Atoi(strings.TrimSpace(parts[0]))
	if err != nil || position < 0 || position >= len(args) {
		return "{" + spec + "}"
	}
	argument := args[position]
	if !argument.isNumber {
		return argument.text
	}
	style := ""
	if len(parts) == 3 {
		style = strings.TrimSpace(parts[2])
	}
	if len(parts) > 1 {
		if layouts := pineMessageTimes[strings.TrimSpace(parts[1])]; layouts != nil {
			if named, ok := layouts[style]; ok {
				style = named
			}
			return formatPineTime(argument.number, style, time.UTC)
		}
	}
	switch style {
	case "":
		return formatPineNumberRounded(argument.number, pineMessageNumberPattern, 0, pineRoundHalfUp)
	case "integer":
		return formatPineNumberRounded(argument.number, "#,##0", 0, pineRoundHalfEven)
	case "percent":
		return formatPineNumberRounded(argument.number, "#,##0%", 0, pineRoundHalfEven)
	default:
		return formatPineNumberRounded(argument.number, style, 0, pineRoundHalfEven)
	}
}
