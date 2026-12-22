package pineruntime

import (
	"math"
	"strings"
	"time"
)

// statefulChart is what the VM knows about its symbol and bars, worked out when
// a script first asks for it.
type statefulChart struct {
	calendar   *tradingCalendar
	symbol     *pineSymbol
	period     string
	starts     map[timeframePeriod][]int64
	cumulative map[*int][]float64
	mintick    float64
	now        float64
}

// tradingCalendar is the request's symbol calendar, shared with the vector
// evaluator so request.security() buckets are the same in both engines.
func (vm *statefulVM) tradingCalendar() tradingCalendar {
	if vm.chart.calendar == nil {
		calendar := newTradingCalendar(vm.request.Timezone, vm.request.Session, vm.request.WeekStart)
		vm.chart.calendar = &calendar
	}
	return *vm.chart.calendar
}

func (vm *statefulVM) symbol() pineSymbol {
	if vm.chart.symbol == nil {
		symbol := newPineSymbol(vm.request.Symbol, vm.request.SymbolType)
		vm.chart.symbol = &symbol
	}
	return *vm.chart.symbol
}

func (vm *statefulVM) timezone() string {
	if timezone := strings.TrimSpace(vm.request.Timezone); timezone != "" {
		return timezone
	}
	return "UTC"
}

// mintick is syminfo.mintick: the request value, else inferred from the bars.
func (vm *statefulVM) mintick() float64 {
	if vm.request.Mintick > 0 {
		return vm.request.Mintick
	}
	if vm.chart.mintick == 0 {
		vm.chart.mintick = inferMintick(vm.main().candles)
	}
	return vm.chart.mintick
}

// priceScale is how many steps of the last shown decimal make 1.
func (vm *statefulVM) priceScale() float64 {
	return math.Pow10(mintickPrecision(vm.mintick()))
}

// timeframePeriod is timeframe.period of the bars this VM runs on.
func (vm *statefulVM) timeframePeriod() string {
	if vm.chart.period == "" {
		vm.chart.period = pineTimeframePeriod(vm.request.Timeframe, vm.candles, vm.version)
	}
	return vm.chart.period
}

func (vm *statefulVM) chartPeriod() timeframePeriod {
	period, _ := parseTimeframePeriod(vm.timeframePeriod())
	return period
}

// periodStarts is when the period each bar belongs to began.
func (vm *statefulVM) periodStarts(period timeframePeriod) []int64 {
	starts, ok := vm.chart.starts[period]
	if !ok {
		starts = vm.tradingCalendar().periodStarts(vm.candles, period)
		if vm.chart.starts == nil {
			vm.chart.starts = map[timeframePeriod][]int64{}
		}
		vm.chart.starts[period] = starts
	}
	return starts
}

// periodChanged reports the first bar of a new period.
func (vm *statefulVM) periodChanged(period timeframePeriod) bool {
	starts := vm.periodStarts(period)
	return vm.bar == 0 || starts[vm.bar] != starts[vm.bar-1]
}

// now is timenow: the moment of the calculation, or of the replayed bar.
func (vm *statefulVM) now() float64 {
	if vm.parent != nil {
		return vm.parent.now()
	}
	if vm.request.ReplayCutoff != nil {
		return pineMillis(*vm.request.ReplayCutoff)
	}
	if vm.chart.now == 0 {
		vm.chart.now = float64(time.Now().UnixMilli())
	}
	return vm.chart.now
}

// main is the chart's own VM, also from inside request.security().
func (vm *statefulVM) main() *statefulVM {
	for vm.parent != nil {
		vm = vm.parent
	}
	return vm
}
