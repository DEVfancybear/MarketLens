package pineruntime

import (
	"math"
	"testing"
)

// Every expected string was read from TradingView output (Pine v6,
// OANDA:AUDJPY, mintick 0.001) on 2026-12-10. Change a case only after
// measuring TradingView again.
func TestFormatPineNumberMatchesTradingView(t *testing.T) {
	const mintick = 0.001
	cases := []struct {
		value  float64
		format string
		want   string
	}{
		// Rounding is half up on the decimal text.
		{0.5, "#", "1"},
		{1.5, "#", "2"},
		{2.5, "#", "3"},
		{-2.5, "#", "-3"},
		{0.4, "#", "0"},
		{-0.4, "#", "0"},
		{0.125, "#.##", "0.13"},
		{1.25, "0.0", "1.3"},
		{-1.25, "0.0", "-1.3"},
		{2.675, "0.00", "2.68"},
		// No format: up to 10 decimals, exponent from 1e21.
		{1.0 / 3, "", "0.3333333333"},
		{1e-9, "", "0.000000001"},
		{1e-12, "", "0"},
		{0.12345678905, "", "0.1234567891"},
		{123.456789123, "", "123.456789123"},
		{12345678901.5, "", "12345678901.5"},
		{0.000012345, "", "0.000012345"},
		{48, "", "48"},
		{math.Copysign(0, -1), "", "0"},
		{1e21, "", "1e+21"},
		{1.5e21, "", "1.5e+21"},
		{math.NaN(), "", "NaN"},
		{math.NaN(), "#.#", "NaN"},
		// Built-in formats.
		{5183, "format.volume", "5.183K"},
		{5183456, "format.volume", "5.183M"},
		{999, "format.volume", "999"},
		{999.5, "format.volume", "1000"},
		{12.34, "format.volume", "12"},
		{0.5, "format.volume", "1"},
		{5000, "format.volume", "5K"},
		{1234.5, "format.volume", "1.235K"},
		{-1234.5678, "format.volume", "-1.235K"},
		{1.5e12, "format.volume", "1.5T"},
		{2.5e15, "format.volume", "2500T"},
		{12.3456, "format.percent", "12.35%"},
		{12, "format.percent", "12.00%"},
		{106.6581, "format.mintick", "106.658"},
		{106.6585, "format.mintick", "106.659"},
		{3, "format.mintick", "3.000"},
		// DecimalFormat patterns.
		{1234.5, "0000.000", "1234.500"},
		{0.25, "#.#%", "25%"},
		{0.333, "0.0%", "33.3%"},
		{48.0, "#.#", "48"},
		{70, "#.#", "70"},
		{0.4, "#.#", "0.4"},
		{0.04, "#.#", "0"},
		{-0.04, "#.#", "0"},
		{0.5, "#.0", ".5"},
		{0.5, "0.##", "0.5"},
		{0.5, "#.##", "0.5"},
		{0.5, "##.##", "0.5"},
		{0, "#.00", ".00"},
		{1.5, "#.00", "1.50"},
		{-0.5, "#.00", "-.50"},
		{0.75, ".##", ".75"},
		{1.0, ".##", "1.0"},
		{1234.5, "#,##0.00", "1,234.50"},
		{1234567.891, "#,###.##", "1,234,567.89"},
		{1234567, "#,##", "1,23,45,67"},
		{0.5, "$#.00 USD", "$.50 USD"},
		{0.5, "#.#;(#.#)", "0.5"},
		{-0.5, "#.#;(#.#)", "(0.5)"},
		{0.5, "'#'0", "#1"},
		{0.5, "abc", "abc1"},
		{0.4, "abc", "abc0"},
	}
	for _, tc := range cases {
		if got := formatPineNumber(tc.value, tc.format, mintick); got != tc.want {
			t.Errorf("formatPineNumber(%v, %q) = %q, want %q", tc.value, tc.format, got, tc.want)
		}
	}
}

func TestFormatPineMessageMatchesTradingView(t *testing.T) {
	number := func(value float64) pineFormatArgument { return pineFormatArgument{isNumber: true, number: value} }
	text := func(value string) pineFormatArgument { return pineFormatArgument{text: value} }
	cases := []struct {
		template string
		args     []pineFormatArgument
		want     string
	}{
		// Measured on TradingView.
		{"{0}", []pineFormatArgument{number(1234.5678)}, "1,234.568"},
		{"{0}", []pineFormatArgument{number(0.0001234)}, "0"},
		{"{0}", []pineFormatArgument{number(2.0005)}, "2.001"},
		{"{0}|{1}", []pineFormatArgument{number(math.NaN()), number(2.5)}, "NaN|2.5"},
		{"{0,number,#.#}", []pineFormatArgument{number(1.34)}, "1.3"},
		{"{0,number,#.##}", []pineFormatArgument{number(0.125)}, "0.12"},
		{"{0,number,#.##}", []pineFormatArgument{number(0.135)}, "0.14"},
		{"{0,number,#}", []pineFormatArgument{number(2.5)}, "2"},
		{"{0,number,integer}", []pineFormatArgument{number(1234.6)}, "1,235"},
		{"{0,number,percent}", []pineFormatArgument{number(0.256)}, "26%"},
		{"it''s {0}", []pineFormatArgument{text("ok")}, "it's ok"},
		// MessageFormat quoting and missing arguments.
		{"'{0}' {1}", []pineFormatArgument{number(1), number(2)}, "{0} 2"},
		{"{3}", []pineFormatArgument{number(1)}, "{3}"},
	}
	for _, tc := range cases {
		if got := formatPineMessage(tc.template, tc.args); got != tc.want {
			t.Errorf("formatPineMessage(%q) = %q, want %q", tc.template, got, tc.want)
		}
	}
}
