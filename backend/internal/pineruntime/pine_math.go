package pineruntime

import "math"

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
	return math.Mod(a, b)
}
