package pineruntime

import (
	"context"
	"fmt"
	"strings"
	"testing"
)

// TestPineStatements runs small scripts on five bars with closes 1, 3, 2, 5, 4
// and opens one below or above them, and compares the plot on every bar.
func TestPineStatements(t *testing.T) {
	closes := []float64{1, 3, 2, 5, 4}
	opens := []float64{2, 2, 3, 4, 5}
	candles := make([]Candle, len(closes))
	for index := range candles {
		candles[index] = Candle{Time: 1783420800 + int64(index*900), Open: opens[index], High: 6, Low: 0, Close: closes[index], Volume: 10}
	}
	for name, script := range map[string]struct{ body, want string }{
		"reassigned in if":            {"x = 0.0\nif close > open\n    x := close\nplot(x)", "0 3 0 5 0"},
		"if and else":                 {"x = 0\nif close > open\n    x := 1\nelse if close == 4\n    x := 3\nelse\n    x := 2\nplot(x)", "2 1 2 1 3"},
		"var counts bars":             {"var n = 0\nif close > open\n    n += 1\nplot(n)", "0 1 1 2 2"},
		"var keeps the last price":    {"var last = 0.0\nif close > close[1]\n    last := close\nplot(last)", "0 3 3 5 5"},
		"varip on closed bars":        {"varip n = 0\nn += 1\nplot(n)", "1 2 3 4 5"},
		"own history":                 {"e = 0.0\ne := nz(e[1]) + close\nplot(e)", "1 4 6 11 15"},
		"own history with ta":         {"e = 0.0\ne := nz(e[1]) + ta.sma(close, 2)\nplot(nz(e))", "0 2 4.5 8 12.5"},
		"history before reassignment": {"x = close\ny = x[1]\nx := x * 2\nplot(nz(y))", "0 2 6 4 10"},
		"condition on the bar before": {"s = 0\ns := if close > close[1]\n    1\nelse\n    nz(s[1]) + 10\nplot(s)", "10 1 11 1 11"},
		"if as a value":               {"x = if close > open\n    y = close * 2\n    y + 1\nplot(nz(x, -1))", "-1 7 -1 11 -1"},
		"switch as a value":           {"x = switch\n    close > 4 => 10\n    close > 2 => 5\n    => 1\nplot(x)", "1 5 1 10 5"},
		"switch on a value":           {"x = switch close\n    1 => 10\n    3 => 30\n    => 0\nplot(x)", "10 30 0 0 0"},
		"switch statement":            {"x = 0\nswitch close\n    5 => x := 7\n    1 =>\n        x := 1\n        x += 1\nplot(x)", "2 0 0 7 0"},
		"for":                         {"sum = 0.0\nfor i = 0 to 2\n    if i == 1\n        continue\n    sum += nz(close[i])\nplot(sum)", "1 3 3 8 6"},
		"for with a step":             {"sum = 0\nfor i = 4 to 0 by 2\n    sum += i\nplot(sum)", "6 6 6 6 6"},
		"for in":                      {"sum = 0\nfor value in array.from(1, 2, 3)\n    sum += value\nplot(sum)", "6 6 6 6 6"},
		"for index and value":         {"sum = 0\nfor [i, value] in array.from(5, 6, 7)\n    sum += i * value\nplot(sum)", "20 20 20 20 20"},
		"for as a value":              {"x = for i = 1 to 3\n    i * 2\nplot(x)", "6 6 6 6 6"},
		"while":                       {"i = 0\nwhile true\n    i += 1\n    if i > 3\n        break\nplot(i)", "4 4 4 4 4"},
		"function with a block":       {"f(x) =>\n    y = x * 2\n    y + 1\nplot(f(close))", "3 7 5 11 9"},
		"var in a function":           {"f(x) =>\n    var s = 0.0\n    s += x\n    s\nplot(f(1) + f(close))", "2 6 9 15 20"},
		"default parameter":           {"f(x, k = 2) => x * k\nplot(f(close) + f(close, 3))", "5 15 10 25 20"},
		"named arguments":             {"f(x, k) => x - k\nplot(f(k = 1, x = close))", "0 2 1 4 3"},
		"typed parameters":            {"f(series float x, simple int k) => x * k\nplot(f(close, 2))", "2 6 4 10 8"},
		"overloaded functions":        {"f(float x) => x * 2\nf(string x) => 100\nplot(f(close) + f(\"a\"))", "102 106 104 110 108"},
		"tuples":                      {"f(x) =>\n    [x, x * 2]\n[a, b] = f(close)\nplot(a + b)", "3 9 6 15 12"},
		"tuple with a blank":          {"[_, b] = ta.macd(close, 1, 1, 1)\nplot(b)", "error"},
		"several on a line":           {"a = 1, b = 2\nplot(a + b)", "3 3 3 3 3"},
		"typed declarations":          {"float a = 1\nint b = 2\nconst int c = 3\nplot(a + b + c)", "6 6 6 6 6"},
		"exponents":                   {"plot(1e2 + 1.5e-1 + .5)", "100.65 100.65 100.65 100.65 100.65"},
		"wrapped line":                {"x = close +\n     1\nplot(x)", "2 4 3 6 5"},
		"dynamic length":              {"n = close > open ? 1 : 2\nplot(ta.sum(close, n))", "error"},
		"changing length":             {"n = close > open ? 1 : 2\nplot(nz(math.sum(close, n)))", "0 3 5 5 9"},
		"changing distance":           {"n = close > open ? 0 : 1\nplot(nz(close[n]))", "0 3 3 5 5"},
		"own history and a window":    {"x = 0.0\nx := nz(x[1]) + nz(ta.sma(close, 2))\nplot(x)", "0 2 4.5 8 12.5"},
		"bool history":                {"up = close > open\nplot(up[1] == false ? 1 : 0)", "1 1 0 1 0"},
		"na is never equal":           {"x = close[1]\nplot((x == x ? 1 : 0) + (x != x ? 1 : 0) + (x != 3 ? 10 : 0))", "0 11 1 11 11"},
		"lazy or":                     {"f() =>\n    var n = 0\n    n += 1\n    n\nx = close > open or f() > 0\nplot(f())", "1 2 3 4 5"},
		"record": {"type point\n    float x = 1\n    float y\np = point.new(y = close)\np.x += 1\nq = p.copy()\nq.y := 0\nplot(p.x + p.y + q.y)",
			"3 5 4 7 6"},
		"record in var":        {"type counter\n    int n = 0\nvar c = counter.new()\nc.n += 1\nplot(c.n)", "1 2 3 4 5"},
		"record history":       {"type box2\n    float v\nb = box2.new(close)\nplot(nz((b[1]).v))", "error"},
		"method":               {"type point\n    float x\nmethod twice(point this, float k = 1) => this.x * 2 + k\np = point.new(close)\nplot(p.twice() + p.twice(0))", "5 13 9 21 17"},
		"method of a number":   {"method half(float x) => x / 2\nplot(close.half())", "0.5 1.5 1 2.5 2"},
		"enum":                 {"enum way\n    up = \"Up\"\n    down\nw = close > open ? way.up : way.down\nplot(w == way.up ? 1 : str.length(str.tostring(w)))", "4 1 4 1 4"},
		"array of records":     {"type point\n    float x\nvar points = array.new<point>()\npoints.push(point.new(close))\nplot(points.last().x + points.first().x)", "2 4 3 6 5"},
		"map":                  {"var m = map.new<string, float>()\nm.put(close > open ? \"up\" : \"down\", close)\nplot(nz(m.get(\"up\")) + m.size())", "1 5 5 7 7"},
		"for over a map":       {"m = map.new<int, int>()\nm.put(1, 10)\nm.put(2, 20)\nsum = 0\nfor [key, value] in m\n    sum += key * value\nplot(sum)", "50 50 50 50 50"},
		"ternary chain":        {"x = close > 4 ? 3 : close > 2 ? 2 : 1\nplot(x)", "1 2 1 3 2"},
		"modulo":               {"plot(-close % 3)", "-1 0 -2 -2 -1"},
		"unknown name":         {"plot(foo)", "error"},
		"unknown function":     {"plot(ta.foo(close, 3))", "error"},
		"unknown member":       {"plot(syminfo.foo == \"a\" ? 1 : 0)", "error"},
		"missing argument":     {"plot(ta.sma(close))", "error"},
		"unknown argument":     {"plot(ta.sma(close, len = 3))", "error"},
		"raised by the script": {"if close == 5\n    runtime.error(\"stop\")\nplot(close)", "error"},
		"division by zero":     {"plot(nz(close / 0, 7))", "7 7 7 7 7"},
		"endless loop":         {"i = 0\nwhile true\n    i += 1\nplot(i)", "error"},
	} {
		t.Run(name, func(t *testing.T) {
			response := Compile(context.Background(), CompileRequest{
				SourceCode: "//@version=6\nindicator(\"Statements\")\n" + script.body + "\n", Candles: candles, Timeframe: "15m", Mintick: 0.01,
			})
			if len(response.Errors) > 0 {
				if script.want != "error" {
					t.Fatalf("errors: %v", response.Errors)
				}
				t.Logf("%v", response.Errors[0].Message)
				return
			}
			values := map[int64]float64{}
			for _, series := range response.Result.Series {
				for _, point := range series.Data {
					values[point.Time] = point.Value
				}
			}
			texts := []string{}
			for _, candle := range candles {
				text := "na"
				if value, ok := values[candle.Time]; ok {
					text = fmt.Sprintf("%.6g", value)
				}
				texts = append(texts, text)
			}
			if got := strings.Join(texts, " "); got != script.want {
				t.Fatalf("plot = %s, want %s", got, script.want)
			}
		})
	}
}
