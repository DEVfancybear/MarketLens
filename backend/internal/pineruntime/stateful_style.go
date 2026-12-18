package pineruntime

import (
	"fmt"
	"reflect"
	"sort"
	"sync/atomic"
)

// statefulCallSequence numbers call expressions as the parser creates them.
// One program is parsed line by line on one goroutine, so within a program the
// numbers follow the source order of the calls (gaps from parallel parses do
// not change that order).
var statefulCallSequence atomic.Uint64

var statefulCallExprType = reflect.TypeOf((*statefulCallExpr)(nil))

var statefulIndexExprType = reflect.TypeOf((*statefulIndexExpr)(nil))

// Inspect the entire AST, including conditional branches and functions that
// may first read history on a later bar. A nil set retains all cells for
// pivots, whose source is read with implicit offsets rather than brackets.
// The same traversal gives each plot(), hline() and fill() call of the
// program its 1-based source position among calls of the same name: the index
// ExtractStyles uses for the Style tab keys (plot:N, hline:N, fill:N), so a
// script run by the stateful VM takes the same Style values as one run by the
// vector compiler.
func statefulProgramPlan(program *statefulProgram) (map[*statefulCallExpr]int, map[string]bool) {
	history := make(map[string]bool)
	calls := []*statefulCallExpr{}
	seen := map[uintptr]bool{}
	var walk func(value reflect.Value)
	walk = func(value reflect.Value) {
		switch value.Kind() {
		case reflect.Pointer:
			if value.IsNil() {
				return
			}
			address := value.Pointer()
			if seen[address] {
				return
			}
			seen[address] = true
			// Fields are unexported, so read the pointer instead of Interface().
			if value.Type() == statefulIndexExprType && history != nil {
				index := (*statefulIndexExpr)(value.UnsafePointer())
				if id, ok := index.receiver.(*statefulIdentifierExpr); ok {
					history[id.name] = true
				}
			}
			if value.Type() == statefulCallExprType {
				call := (*statefulCallExpr)(value.UnsafePointer())
				switch call.name {
				case "ta.pivothigh", "ta.pivotlow", "pivothigh", "pivotlow":
					history = nil
				}
				if name := statefulStyleCallName(call); name != "" {
					calls = append(calls, call)
				}
			}
			walk(value.Elem())
		case reflect.Interface:
			if !value.IsNil() {
				walk(value.Elem())
			}
		case reflect.Struct:
			for index := 0; index < value.NumField(); index++ {
				walk(value.Field(index))
			}
		case reflect.Slice, reflect.Array:
			for index := 0; index < value.Len(); index++ {
				walk(value.Index(index))
			}
		case reflect.Map:
			iterator := value.MapRange()
			for iterator.Next() {
				walk(iterator.Value())
			}
		}
	}
	walk(reflect.ValueOf(program))
	sort.Slice(calls, func(i, j int) bool { return calls[i].seq < calls[j].seq })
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
	case "plot", "hline", "fill":
		return identifier.name
	}
	return ""
}

// styleKeyFor is the Style tab key of a plot / hline / fill call. An hline
// assigned straight to a variable is keyed by that variable, as in
// ExtractStyles.
func (vm *statefulVM) styleKeyFor(call *statefulCallExpr, target string) string {
	if target == "hline" && vm.assigningName != "" && vm.assigningExpr == statefulExpr(call) {
		return styleKey("hline", vm.assigningName)
	}
	ordinal := vm.styleOrdinals[call]
	if ordinal == 0 {
		return ""
	}
	return styleKey(target, fmt.Sprint(ordinal))
}

// callEditable is Pine's editable argument (true unless a literal false).
func (vm *statefulVM) callEditable(call *statefulCallExpr, scope *statefulScope) bool {
	expression := vm.rawArgument(call, "editable", -1)
	if expression == nil {
		return true
	}
	value, err := vm.evaluate(expression, scope)
	if err != nil || value.kind != statefulValueBool {
		return true
	}
	return value.boolean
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
