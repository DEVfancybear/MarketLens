package pineruntime

import "strings"

// FormingBarPlan is a continuation of this exact live result. It expires on
// the next bar or a change to any closed candle. Weights refer to the last
// point of each plot and are relative to the immutable server result.
type FormingBarPlan struct {
	Time         int64          `json:"time"`
	Close        float64        `json:"close"`
	CloseWeights []float64      `json:"closeWeights,omitempty"`
	Session      *SessionTotals `json:"session,omitempty"`
}

type SessionTotals struct {
	Volume      float64 `json:"volume"`
	PriceVolume float64 `json:"priceVolume"`
}

func formingBarPlan(kind string, req CompileRequest, result IndicatorResult) *FormingBarPlan {
	n := len(req.Candles)
	if n == 0 || n > maxCompileCandles || result.Dashboard != nil || len(result.Labels) != 0 {
		return nil
	}
	last := req.Candles[n-1]
	for _, plot := range result.Series {
		if len(plot.Data) == 0 || plot.Data[len(plot.Data)-1].Time != last.Time {
			return nil
		}
	}
	plan := &FormingBarPlan{Time: last.Time, Close: last.Close}
	length := func(key string, fallback, maximum int) int {
		raw, exists := req.InputOverrides[key]
		if !exists {
			return fallback
		}
		v, ok := runtimeNumericValue(raw)
		if !ok || v < 1 || v > float64(maximum) || v != float64(int(v)) {
			return 0
		}
		return int(v)
	}
	alpha := func(period int) float64 { return 2 / float64(period+1) }
	switch strings.ToUpper(strings.TrimSpace(kind)) {
	case "SMA", "EMA":
		ema := strings.EqualFold(strings.TrimSpace(kind), "EMA")
		fallback := 50
		if ema {
			fallback = 21
		}
		p := length("length", fallback, 500)
		if p == 0 || n < p {
			return nil
		}
		weight := 1 / float64(p)
		if ema && n > p {
			weight = alpha(p)
		}
		plan.CloseWeights = []float64{weight}
	case "MACD":
		fast, slow, signal := length("fastLength", 12, 500), length("slowLength", 26, 500), length("signalLength", 9, 200)
		if fast == 0 || slow == 0 || signal == 0 || n < max(fast, slow)+signal {
			return nil
		}
		change := alpha(fast) - alpha(slow)
		for _, plot := range result.Series {
			switch plot.Key {
			case "macd":
				plan.CloseWeights = append(plan.CloseWeights, change)
			case "signal":
				plan.CloseWeights = append(plan.CloseWeights, change*alpha(signal))
			case "hist":
				plan.CloseWeights = append(plan.CloseWeights, change*(1-alpha(signal)))
			default:
				return nil
			}
		}
	case "VWAP":
		if len(result.Series) != 1 {
			return nil
		}
		cal := newTradingCalendar(req.Timezone, req.Session, req.WeekStart)
		session := cal.dayStart(last.Time)
		totals := &SessionTotals{}
		for _, c := range req.Candles[:n-1] {
			if cal.dayStart(c.Time) == session {
				totals.Volume += c.Volume
				totals.PriceVolume += (c.High + c.Low + c.Close) / 3 * c.Volume
			}
		}
		plan.Session = totals
		return plan
	default:
		return nil
	}
	if len(plan.CloseWeights) == 0 || len(plan.CloseWeights) != len(result.Series) {
		return nil
	}
	return plan
}
