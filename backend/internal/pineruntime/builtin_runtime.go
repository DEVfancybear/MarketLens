package pineruntime

import (
	"context"
	"sort"
	"strings"
)

// ComputeIndicatorRuntime is the common execution path for catalog entries,
// saved scripts, and public scripts. The only difference is whether source is
// resolved from the backend catalog or supplied in the request.
func ComputeIndicatorRuntime(ctx context.Context, req IndicatorRuntimeRequest) IndicatorRuntimeResponse {
	id := runtimeResultID(req.IndicatorID, "indicator")
	response := IndicatorRuntimeResponse{
		Result:   IndicatorResult{ID: id, Series: []IndicatorSeries{}},
		Errors:   []RuntimeError{},
		Warnings: []RuntimeError{},
	}
	normalizedRequest, err := normalizeIndicatorRuntimeRequest(req)
	if err != nil {
		response.Errors = append(response.Errors, RuntimeError{Message: err.Error()})
		return response
	}
	req = normalizedRequest
	compileRequest, err := indicatorCompileRequest(req)
	if err != nil {
		response.Errors = append(response.Errors, RuntimeError{Message: err.Error()})
		return response
	}
	compiled := Compile(ctx, compileRequest)
	response.Result = compiled.Result
	response.Result.ID = id
	response.Errors = compiled.Errors
	response.Warnings = compiled.Warnings
	if req.ReplayCutoff != nil {
		response.Result = clampIndicatorResultToReplay(response.Result, *req.ReplayCutoff)
	} else if len(compiled.Errors) == 0 && indicatorSourceCode(req) == "" {
		response.Result.Forming = formingBarPlan(req.IndicatorType, compileRequest, response.Result)
	}
	return response
}

func validRuntimeCandle(c Candle) bool {
	return c.Time > 0 && usable(c.Open) && usable(c.High) && usable(c.Low) && usable(c.Close) && usable(c.Volume)
}

// The runtime treats input windows as immutable. The server normally receives
// ascending unique bars, including after prepending history. Validate those
// in one pass instead of rebuilding and sorting a map at every boundary.
func normalizeRuntimeCandles(candles []Candle) []Candle {
	for i, candle := range candles {
		if !validRuntimeCandle(candle) || (i > 0 && candles[i-1].Time >= candle.Time) {
			return sortRuntimeCandles(candles)
		}
	}
	if candles == nil {
		return []Candle{}
	}
	return candles[:len(candles):len(candles)]
}

func sortRuntimeCandles(candles []Candle) []Candle {
	byTime := make(map[int64]Candle, len(candles))
	for _, candle := range candles {
		if !validRuntimeCandle(candle) {
			continue
		}
		byTime[candle.Time] = candle
	}
	times := make([]int64, 0, len(byTime))
	for timestamp := range byTime {
		times = append(times, timestamp)
	}
	sort.Slice(times, func(i, j int) bool { return times[i] < times[j] })
	out := make([]Candle, 0, len(times))
	for _, timestamp := range times {
		out = append(out, byTime[timestamp])
	}
	return out
}

func runtimeNumericValue(value any) (float64, bool) {
	var number float64
	switch typed := value.(type) {
	case float64:
		number = typed
	case float32:
		number = float64(typed)
	case int:
		number = float64(typed)
	case int8:
		number = float64(typed)
	case int16:
		number = float64(typed)
	case int32:
		number = float64(typed)
	case int64:
		number = float64(typed)
	case uint:
		number = float64(typed)
	case uint8:
		number = float64(typed)
	case uint16:
		number = float64(typed)
	case uint32:
		number = float64(typed)
	case uint64:
		number = float64(typed)
	case string:
		parsed, ok := parseNumberLiteral(strings.TrimSpace(typed))
		if !ok {
			return 0, false
		}
		number = parsed
	default:
		return 0, false
	}
	return number, usable(number)
}

func runtimeNestedValues(config map[string]any, key string) map[string]InputValue {
	out := map[string]InputValue{}
	raw, ok := config[key]
	if !ok || raw == nil {
		return out
	}
	switch values := raw.(type) {
	case map[string]any:
		for field, value := range values {
			out[field] = value
		}
	case map[string]InputValue:
		for field, value := range values {
			out[field] = value
		}
	}
	return out
}

func runtimeStyleBool(values map[string]InputValue, key string, fallback bool) bool {
	value, exists := values[key]
	if !exists || value == nil {
		return fallback
	}
	switch typed := value.(type) {
	case bool:
		return typed
	case string:
		return strings.EqualFold(typed, "true")
	default:
		return fallback
	}
}
