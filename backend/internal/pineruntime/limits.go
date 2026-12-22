package pineruntime

import (
	"fmt"
	"strings"
)

// A script comes from a user, so nothing in it may take the server down. A run
// has a deadline (defaultCompileTimeout); these limits keep the work between
// two looks at the clock, the memory and the stack within bounds.
const (
	// maxPineText and maxCollectionSize are the limits of TradingView.
	maxPineText       = 40960
	maxCollectionSize = 100_000
	// maxCollectionElements is how many elements a script may put into
	// collections in all.
	maxCollectionElements = 20_000_000
	maxLoopIterations     = 100_000
	// maxCallDepth is how deep functions may call each other. Pine has no
	// recursion.
	maxCallDepth = 100
	// maxExpressionDepth is how deep an expression may be nested, and
	// maxExpressionTerms how many terms it may join on one level.
	maxExpressionDepth = 500
	maxExpressionTerms = 5000
)

var (
	errCallDepth       = fmt.Errorf("functions call each other too deeply: a Pine function cannot call itself")
	errExpressionDepth = fmt.Errorf("an expression is nested too deeply")
	errTextLength      = fmt.Errorf("a string is longer than %d characters", maxPineText)
	errMemory          = fmt.Errorf("the script uses too much memory")
)

// inTime reports the end of the run's deadline, now and then: asking is slow.
func (vm *statefulVM) inTime() error {
	if vm.steps++; vm.steps&15 == 0 {
		return vm.ctx.Err()
	}
	return nil
}

// late is inTime for the work inside of a function.
func (vm *statefulVM) late() bool {
	err := vm.ctx.Err()
	if err != nil {
		vm.fail(err)
	}
	return err != nil
}

// room reports whether a collection may have size elements, added of them new.
func (args pineArguments) room(size, added int) bool {
	if size > maxCollectionSize {
		args.fail("%s(): a collection holds at most %d elements", args.call.name, maxCollectionSize)
		return false
	}
	if args.vm.elements += added; args.vm.elements > maxCollectionElements {
		args.vm.fail(errMemory)
		return false
	}
	return true
}

// grow inserts values into an array.
func (args pineArguments) grow(array *statefulArray, at int, values ...statefulValue) {
	if args.room(len(array.values)+len(values), len(values)) {
		array.splice(at, 0, values...)
	}
}

// joinTexts is strings.Join that stops once the text is longer than a string may
// be, which is an error where the text ends up in a variable.
func joinTexts(texts []string, separator string) string {
	var out strings.Builder
	for index, text := range texts {
		if out.Len() > maxPineText {
			break
		}
		if index > 0 {
			out.WriteString(separator)
		}
		out.WriteString(text)
	}
	return out.String()
}
