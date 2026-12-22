package pineruntime

import (
	"cmp"
	"fmt"
	"slices"
	"sync/atomic"
)

// statefulCallSequence numbers call expressions as the parser creates them.
// One program is parsed line by line on one goroutine, so within a program the
// numbers follow the source order of the calls (gaps from parallel parses do
// not change that order).
var statefulCallSequence atomic.Uint64

// statefulProgramPlan finds the names whose past values the script reads, also
// in branches and functions that may first run on a later bar, and gives each
// plot(), hline() and fill() call its 1-based source position among calls of
// the same name: the index ExtractStyles uses for the Style tab keys (plot:N,
// hline:N, fill:N), so a script run by the stateful VM takes the same Style
// values as one run by the vector compiler.
func statefulProgramPlan(program *statefulProgram) (map[*statefulCallExpr]int, map[string]bool) {
	history := map[string]bool{}
	calls := []*statefulCallExpr{}
	program.walk(func(node any) bool {
		switch value := node.(type) {
		case *statefulIndexExpr:
			if identifier, ok := value.receiver.(*statefulIdentifierExpr); ok {
				history[identifier.name] = true
			}
		case *statefulCallExpr:
			if statefulStyleCallName(value) != "" {
				calls = append(calls, value)
			}
		}
		return true
	})
	slices.SortFunc(calls, func(a, b *statefulCallExpr) int { return cmp.Compare(a.seq, b.seq) })
	ordinals := map[*statefulCallExpr]int{}
	counts := map[string]int{}
	for _, call := range calls {
		name := statefulStyleCallName(call)
		counts[name]++
		ordinals[call] = counts[name]
	}
	return ordinals, history
}

func statefulStyleCallName(call *statefulCallExpr) string {
	identifier, ok := call.callee.(*statefulIdentifierExpr)
	if !ok {
		return ""
	}
	switch identifier.name {
	case "plot", "hline", "fill", "bgcolor", "barcolor", "plotcandle", "plotbar":
		return identifier.name
	}
	return ""
}

// styleKeyFor is the Style tab key of a plot / hline / fill call. An hline
// assigned straight to a variable is keyed by that variable, as in
// ExtractStyles.
func (vm *statefulVM) styleKeyFor(call *statefulCallExpr, target string) string {
	if target == "hline" && vm.assigningName != "" && vm.assigningExpr == statefulExpr(call) {
		return styleKey("hline", statefulSourceName(vm.assigningName))
	}
	ordinal := vm.program.styleOrdinals[call]
	if ordinal == 0 {
		return ""
	}
	return styleKey(target, fmt.Sprint(ordinal))
}

func (vm *statefulVM) styles() map[string]InputValue { return vm.request.StyleOverrides }

// applyHlineLevelOverrides moves edited hline levels before any output is
// built, so fills between hlines follow the level like in the vector engine.
func (vm *statefulVM) applyHlineLevelOverrides() {
	for _, plot := range vm.plots {
		if !plot.hline || !plot.editable || plot.styleKey == "" {
			continue
		}
		if styleValue(vm.styles(), styleFieldKey(plot.styleKey, "price")) == nil {
			continue
		}
		for index, value := range plot.values {
			if statefulUsable(value) {
				plot.values[index] = styleHlinePriceValue(vm.styles(), plot.styleKey, value)
			}
		}
	}
}

// uniformColor is the single colour of a plot drawn in one colour; a plot
// coloured per bar by the script keeps its colours (the Style tab offers no
// colour for it), as in the vector engine.
func uniformColor(colors []string) (string, bool) {
	color := ""
	for _, item := range colors {
		if item == "" || item == "transparent" {
			continue
		}
		if color != "" && item != color {
			return "", false
		}
		color = item
	}
	return color, color != ""
}

func overrideColors(colors []string, color string) []string {
	out := make([]string, len(colors))
	for index, item := range colors {
		if item != "" && item != "transparent" {
			out[index] = color
		}
	}
	return out
}
