package pineruntime

import (
	"math"
	"math/big"
	"strconv"
)

// pineUnaryMath holds Pine's one-argument math.* functions (and their v4
// aliases), shared by the vector engine and the stateful VM so a script
// gives the same values whichever engine runs it.
var pineUnaryMath = map[string]func(float64) float64{
	"math.exp":   math.Exp,
	"exp":        math.Exp,
	"math.sin":   math.Sin,
	"sin":        math.Sin,
	"math.cos":   math.Cos,
	"cos":        math.Cos,
	"math.tan":   math.Tan,
	"tan":        math.Tan,
	"math.asin":  math.Asin,
	"math.acos":  math.Acos,
	"math.atan":  math.Atan,
	"math.sqrt":  math.Sqrt,
	"sqrt":       math.Sqrt,
	"math.log":   math.Log,
	"math.log10": math.Log10,
	"math.round": math.Round,
	"round":      math.Round,
	"math.floor": math.Floor,
	"floor":      math.Floor,
	"math.ceil":  math.Ceil,
	"math.sign":  pineSign,
}

// pineEqual compares numbers the way Pine's == does: to nine decimals.
func pineEqual(a, b float64) bool {
	return a == b || math.Abs(a-b) < 1e-9 && math.Round(a*1e9) == math.Round(b*1e9)
}

func pineSign(value float64) float64 {
	switch {
	case value > 0:
		return 1
	case value < 0:
		return -1
	default:
		return 0
	}
}

// pineModulo is Pine's % operator: the remainder with the dividend's sign
// (-7 % 3 = -1), na when dividing by zero.
func pineModulo(a, b float64) float64 {
	if b == 0 {
		return math.NaN()
	}
	return math.Mod(a, b) + 0 // not -0
}

// pineRound is math.round(number, precision): number rounded half away from
// zero to precision decimal places of its shortest decimal text, as
// TradingView does (math.round(1.005, 2) = 1.01, not binary 1.00;
// math.round(-1.25, 1) = -1.3). Pine only accepts precision 0..100; na
// precision gives na.
func pineRound(value, precision float64) float64 {
	if math.IsNaN(precision) || math.IsInf(precision, 0) || math.IsNaN(value) || math.IsInf(value, 0) {
		return math.NaN()
	}
	places := int(math.Max(0, math.Min(100, math.Trunc(precision))))
	exact, ok := new(big.Rat).SetString(strconv.FormatFloat(value, 'g', -1, 64))
	if !ok {
		return math.NaN()
	}
	scale := new(big.Rat).SetInt(new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(places)), nil))
	scaled := new(big.Rat).Mul(exact, scale)
	// Half away from zero: truncate |scaled| + 1/2.
	half := big.NewRat(1, 2)
	magnitude := new(big.Rat).Add(new(big.Rat).Abs(scaled), half)
	rounded := new(big.Int).Quo(magnitude.Num(), magnitude.Denom())
	if scaled.Sign() < 0 {
		rounded.Neg(rounded)
	}
	result, _ := new(big.Rat).SetFrac(rounded, scale.Num()).Float64()
	return result
}

// isPineRound reports whether name is math.round (or its v4 alias round).
func isPineRound(name string) bool {
	return name == "math.round" || name == "round"
}
