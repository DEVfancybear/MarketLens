package pineruntime

import (
	"fmt"
	"math"
	"slices"
	"sort"
	"strings"
)

// Pine's array.* and map.* functions. As methods (values.push(x)) they take the
// collection as their first argument.

var arrayBuiltins = map[string]pineBuiltin{
	"array.from": {params: []string{"arg..."}, run: arrayFrom},
	"array.size": {params: []string{"id"}, run: func(args pineArguments) statefulValue {
		return statefulNumber(float64(len(args.array(0).values)))
	}},
	"array.get": {params: []string{"id index"}, run: func(args pineArguments) statefulValue {
		value, err := args.array(0).at(args.number(1))
		if err != nil {
			args.vm.fail(err)
		}
		return value
	}},
	"array.set": {params: []string{"id index value"}, run: func(args pineArguments) statefulValue {
		array, value := args.array(0), args.value(2)
		if at, ok := args.position(array, 1, len(array.values)); ok {
			array.values[at] = value
		}
		return statefulNA()
	}},
	"array.first": {params: []string{"id"}, run: arrayEnd(func(a *statefulArray) statefulValue { return a.values[0] })},
	"array.last":  {params: []string{"id"}, run: arrayEnd(func(a *statefulArray) statefulValue { return a.values[len(a.values)-1] })},
	"array.pop": {params: []string{"id"}, run: arrayEnd(func(a *statefulArray) statefulValue {
		last := a.values[len(a.values)-1]
		a.splice(len(a.values)-1, 1)
		return last
	})},
	"array.shift": {params: []string{"id"}, run: arrayEnd(func(a *statefulArray) statefulValue {
		first := a.values[0]
		a.splice(0, 1)
		return first
	})},
	"array.remove": {params: []string{"id index"}, run: func(args pineArguments) statefulValue {
		array := args.array(0)
		at, ok := args.position(array, 1, len(array.values))
		if !ok {
			return statefulNA()
		}
		removed := array.values[at]
		array.splice(at, 1)
		return removed
	}},
	"array.push": {params: []string{"id value"}, run: func(args pineArguments) statefulValue {
		array := args.array(0)
		args.grow(array, len(array.values), args.value(1))
		return statefulNA()
	}},
	"array.unshift": {params: []string{"id value"}, run: func(args pineArguments) statefulValue {
		array := args.array(0)
		args.grow(array, 0, args.value(1))
		return statefulNA()
	}},
	"array.insert": {params: []string{"id index value"}, run: func(args pineArguments) statefulValue {
		array, value := args.array(0), args.value(2)
		if at, ok := args.position(array, 1, len(array.values)+1); ok {
			args.grow(array, at, value)
		}
		return statefulNA()
	}},
	"array.clear": {params: []string{"id"}, run: func(args pineArguments) statefulValue {
		array := args.array(0)
		array.splice(0, len(array.values))
		return statefulNA()
	}},
	"array.copy": {params: []string{"id"}, run: func(args pineArguments) statefulValue {
		array := args.array(0)
		if !args.room(len(array.values), len(array.values)) {
			return statefulNA()
		}
		return statefulArrayOf(array.elementType, slices.Clone(array.values))
	}},
	"array.concat": {params: []string{"id1 id2"}, run: func(args pineArguments) statefulValue {
		array, other := args.array(0), args.array(1)
		args.grow(array, len(array.values), other.values...)
		return statefulValue{kind: statefulValueArray, ref: array}
	}},
	"array.slice": {params: []string{"id index_from index_to"}, run: func(args pineArguments) statefulValue {
		array := args.array(0)
		from, okFrom := args.position(array, 1, len(array.values)+1)
		to, okTo := args.position(array, 2, len(array.values)+1)
		if !okFrom || !okTo || from > to {
			return args.fail("array.slice() range [%d,%d) is not in the array", from, to)
		}
		return statefulValue{kind: statefulValueArray, ref: array.slice(from, to)}
	}},
	"array.fill": {params: []string{"id value index_from? index_to?"}, run: func(args pineArguments) statefulValue {
		array, value := args.array(0), args.value(1)
		from, to := args.integer(2, 0), args.integer(3, len(array.values))
		for at := max(0, from); at < min(to, len(array.values)); at++ {
			array.values[at] = value
		}
		return statefulNA()
	}},
	"array.reverse": {params: []string{"id"}, run: func(args pineArguments) statefulValue {
		slices.Reverse(args.array(0).values)
		return statefulNA()
	}},
	"array.includes": {params: []string{"id value"}, boolean: true, run: func(args pineArguments) statefulValue {
		return statefulBool(args.indexOf(false) >= 0)
	}},
	"array.indexof": {params: []string{"id value"}, run: func(args pineArguments) statefulValue {
		return statefulNumber(float64(args.indexOf(false)))
	}},
	"array.lastindexof": {params: []string{"id value"}, run: func(args pineArguments) statefulValue {
		return statefulNumber(float64(args.indexOf(true)))
	}},
	"array.join": {params: []string{"id separator?"}, run: func(args pineArguments) statefulValue {
		array := args.array(0)
		texts := make([]string, len(array.values))
		for index, value := range array.values {
			texts[index] = args.vm.textOf(value, "")
		}
		return statefulString(joinTexts(texts, args.text(1, "")))
	}},
	"array.every": {params: []string{"id"}, boolean: true, run: func(args pineArguments) statefulValue {
		return statefulBool(!slices.ContainsFunc(args.array(0).values, func(v statefulValue) bool { return !statefulTruthy(v) }))
	}},
	"array.some": {params: []string{"id"}, boolean: true, run: func(args pineArguments) statefulValue {
		return statefulBool(slices.ContainsFunc(args.array(0).values, statefulTruthy))
	}},
	"array.sort": {params: []string{"id order? sort_field?"}, run: func(args pineArguments) statefulValue {
		array := args.array(0)
		if compare := args.comparer(array); compare != nil {
			slices.SortStableFunc(array.values, compare)
		}
		return statefulNA()
	}},
	"array.sort_indices": {params: []string{"id order? sort_field?"}, run: func(args pineArguments) statefulValue {
		array := args.array(0)
		order := make([]int, len(array.values))
		for index := range order {
			order[index] = index
		}
		if compare := args.comparer(array); compare != nil {
			slices.SortStableFunc(order, func(a, b int) int { return compare(array.values[a], array.values[b]) })
		}
		indices := make([]statefulValue, len(order))
		for index, at := range order {
			indices[index] = statefulNumber(float64(at))
		}
		return statefulArrayOf("int", indices)
	}},
	"array.binary_search":           {params: []string{"id val sort_field?"}, run: binarySearch(0)},
	"array.binary_search_leftmost":  {params: []string{"id val sort_field?"}, run: binarySearch(-1)},
	"array.binary_search_rightmost": {params: []string{"id val sort_field?"}, run: binarySearch(1)},

	"array.abs": {params: []string{"id"}, run: arrayMap(func([]float64) func(float64) float64 { return math.Abs })},
	"array.standardize": {params: []string{"id"}, run: arrayMap(func(values []float64) func(float64) float64 {
		mean, deviation := meanOf(values), math.Sqrt(varianceOf(values, true))
		return func(value float64) float64 {
			if deviation == 0 {
				return 1
			}
			return (value - mean) / deviation
		}
	})},
	"array.sum":      arrayStatistic(func(v []float64) float64 { return meanOf(v) * float64(len(v)) }),
	"array.avg":      arrayStatistic(meanOf),
	"array.range":    arrayStatistic(func(v []float64) float64 { return maxOf(v) - minOf(v) }),
	"array.median":   arrayStatistic(func(v []float64) float64 { return medianOf(sorted(v)) }),
	"array.mode":     arrayStatistic(func(v []float64) float64 { return modeOf(sorted(v)) }),
	"array.max":      {params: []string{"id nth?"}, run: arrayNth(func(count, nth int) int { return count - 1 - nth })},
	"array.min":      {params: []string{"id nth?"}, run: arrayNth(func(_, nth int) int { return nth })},
	"array.stdev":    {params: []string{"id biased?"}, run: arrayDeviation(math.Sqrt)},
	"array.variance": {params: []string{"id biased?"}, run: arrayDeviation(func(v float64) float64 { return v })},
	"array.covariance": {params: []string{"id1 id2 biased?"}, run: func(args pineArguments) statefulValue {
		first, second := args.array(0).numbers(), args.array(1).numbers()
		if len(first) == 0 || len(first) != len(second) {
			return statefulNA()
		}
		return statefulNumberOrNA(covarianceOf(first, second, args.flag(2, true)))
	}},
	"array.percentile_linear_interpolation": {params: []string{"id percentage"}, run: arrayPercentile(percentileLinear)},
	"array.percentile_nearest_rank":         {params: []string{"id percentage"}, run: arrayPercentile(percentileNearestRank)},
	"array.percentrank": {params: []string{"id index"}, run: func(args pineArguments) statefulValue {
		array := args.array(0)
		if len(array.values) == 0 {
			return statefulNA()
		}
		at, ok := args.position(array, 1, len(array.values))
		if !ok {
			return statefulNA()
		}
		reference, values, count := statefulNumeric(array.values[at]), array.numbers(), 0
		for _, value := range values {
			if value <= reference {
				count++
			}
		}
		return statefulNumberOrNA(100 * float64(count) / float64(len(values)))
	}},
}

func init() {
	arrayBuiltins["array.new"] = pineBuiltin{params: []string{"size? initial_value?"}, run: func(args pineArguments) statefulValue {
		return args.newArray(args.call.generic)
	}}
	for _, element := range strings.Fields("bool box color float int label line linefill polyline string table") {
		arrayBuiltins["array.new_"+element] = pineBuiltin{params: []string{"size? initial_value?"}, run: func(args pineArguments) statefulValue {
			return args.newArray(element)
		}}
	}
}

func (args pineArguments) newArray(elementType string) statefulValue {
	size := args.integer(0, 0)
	if size < 0 {
		return args.fail("%s() size must not be negative", args.call.name)
	}
	if !args.room(size, size) {
		return statefulNA()
	}
	initial := args.vm.missingOf(elementType)
	if args.has(1) {
		initial = args.value(1)
	}
	return statefulArrayOf(elementType, slices.Repeat([]statefulValue{initial}, size))
}

func arrayFrom(args pineArguments) statefulValue {
	values := make([]statefulValue, 0, len(args.exprs))
	for index := range args.exprs {
		if args.has(index) {
			values = append(values, args.value(index))
		}
	}
	return statefulArrayOf("", values)
}

// at is the element at a position; a negative one counts from the end.
func (array *statefulArray) at(position float64) (statefulValue, error) {
	if !statefulUsable(position) {
		return statefulNA(), fmt.Errorf("array index is na")
	}
	index := int(math.Round(position))
	if index < 0 {
		index += len(array.values)
	}
	if index < 0 || index >= len(array.values) {
		return statefulNA(), fmt.Errorf("array index %v out of bounds, array size is %d", math.Round(position), len(array.values))
	}
	return array.values[index], nil
}

// slice is a view of the elements in [from, to): changing it changes the array.
func (array *statefulArray) slice(from, to int) *statefulArray {
	view := &statefulArray{elementType: array.elementType, parent: array, offset: from, size: to - from}
	array.views = append(array.views, view)
	view.refresh()
	return view
}

func (array *statefulArray) refresh() {
	from := min(array.offset, len(array.parent.values))
	to := min(array.offset+array.size, len(array.parent.values))
	array.values = array.parent.values[from:to:to]
	for _, view := range array.views {
		view.refresh()
	}
}

// splice replaces remove elements at a position with others. An element that a
// slice gains or loses is gained or lost by the array it is a view of.
func (array *statefulArray) splice(at, remove int, insert ...statefulValue) {
	if array.parent != nil {
		array.size += len(insert) - remove
		array.parent.splice(array.offset+at, remove, insert...)
		return
	}
	switch {
	case remove == 0 && at == len(array.values):
		array.values = append(array.values, insert...)
	case len(insert) == 0 && at == 0:
		array.values = array.values[remove:]
	default:
		array.values = slices.Replace(array.values, at, at+remove, insert...)
	}
	for _, view := range array.views {
		view.refresh()
	}
}

// position is an index argument below limit; a negative one counts from the end.
func (args pineArguments) position(array *statefulArray, index, limit int) (int, bool) {
	value := args.number(index)
	if !statefulUsable(value) {
		args.fail("array index is na")
		return 0, false
	}
	at := int(math.Round(value))
	if at < 0 {
		at += len(array.values)
	}
	if at < 0 || at >= limit {
		args.fail("array index %v out of bounds, array size is %d", math.Round(value), len(array.values))
		return 0, false
	}
	return at, true
}

func arrayEnd(take func(array *statefulArray) statefulValue) func(pineArguments) statefulValue {
	return func(args pineArguments) statefulValue {
		array := args.array(0)
		if len(array.values) == 0 {
			return args.fail("%s(): the array is empty", args.call.name)
		}
		return take(array)
	}
}

func (args pineArguments) indexOf(fromEnd bool) int {
	array, target := args.array(0), args.value(1)
	found := -1
	for index, value := range array.values {
		if statefulEqual(value, target) {
			if found = index; !fromEnd {
				break
			}
		}
	}
	return found
}

// numbers are the array's elements without the na ones.
func (array *statefulArray) numbers() []float64 {
	numbers := make([]float64, 0, len(array.values))
	for _, value := range array.values {
		if number := statefulNumeric(value); statefulUsable(number) {
			numbers = append(numbers, number)
		}
	}
	return numbers
}

func sorted(values []float64) []float64 {
	slices.Sort(values)
	return values
}

// arrayStatistic is a function of an array's numbers, na without any.
func arrayStatistic(statistic func(numbers []float64) float64) pineBuiltin {
	return pineBuiltin{params: []string{"id"}, run: func(args pineArguments) statefulValue {
		numbers := args.array(0).numbers()
		if len(numbers) == 0 {
			return statefulNA()
		}
		return statefulNumberOrNA(statistic(numbers))
	}}
}

func arrayMap(operation func(numbers []float64) func(float64) float64) func(pineArguments) statefulValue {
	return func(args pineArguments) statefulValue {
		array := args.array(0)
		values := make([]statefulValue, len(array.values))
		if numbers := array.numbers(); len(numbers) > 0 {
			apply := operation(numbers)
			for index, value := range array.values {
				values[index] = statefulNumberOrNA(apply(statefulNumeric(value)))
			}
		} else {
			copy(values, array.values)
		}
		return statefulArrayOf(array.elementType, values)
	}
}

func arrayNth(place func(count, nth int) int) func(pineArguments) statefulValue {
	return func(args pineArguments) statefulValue {
		array, nth := args.array(0), args.integer(1, 0)
		numbers := sorted(array.numbers())
		if at := place(len(numbers), nth); at >= 0 && at < len(numbers) {
			return statefulNumber(numbers[at])
		}
		return statefulNA()
	}
}

func arrayDeviation(of func(variance float64) float64) func(pineArguments) statefulValue {
	return func(args pineArguments) statefulValue {
		numbers, biased := args.array(0).numbers(), args.flag(1, true)
		if len(numbers) == 0 {
			return statefulNA()
		}
		return statefulNumberOrNA(of(varianceOf(numbers, biased)))
	}
}

func arrayPercentile(percentile func(sorted []float64, percentage float64) float64) func(pineArguments) statefulValue {
	return func(args pineArguments) statefulValue {
		numbers, percentage := sorted(args.array(0).numbers()), args.number(1)
		if len(numbers) == 0 || !usable(percentage) {
			return statefulNA()
		}
		return statefulNumber(percentile(numbers, percentage))
	}
}

// compareStateful orders text by its characters and anything else as numbers,
// na last.
func compareStateful(a, b statefulValue) int {
	if a.kind == statefulValueString && b.kind == statefulValueString {
		return strings.Compare(a.text, b.text)
	}
	x, y := statefulNumeric(a), statefulNumeric(b)
	switch {
	case math.IsNaN(x) && math.IsNaN(y):
		return 0
	case math.IsNaN(x):
		return 1
	case math.IsNaN(y), x < y:
		return -1
	case x > y:
		return 1
	}
	return 0
}

// sortKey reads the field objects are ordered by, given by name or by position;
// the first one without it. Other values are their own key.
func (args pineArguments) sortKey(array *statefulArray, index int) func(statefulValue) statefulValue {
	slot := 0
	for _, value := range array.values {
		record := value.record()
		if record == nil {
			continue
		}
		if field := args.value(index); field.kind == statefulValueString {
			slot = record.typeDef.slot(field.text)
		} else if statefulUsable(statefulNumeric(field)) {
			slot = int(statefulNumeric(field))
		}
		if slot < 0 || slot >= len(record.values) {
			args.fail("%s(): type %s has no such field to sort by", args.call.name, record.typeDef.name)
			slot = 0
		}
		break
	}
	return func(value statefulValue) statefulValue {
		if record := value.record(); record != nil && slot < len(record.values) {
			return record.values[slot]
		}
		return value
	}
}

func (args pineArguments) comparer(array *statefulArray) func(a, b statefulValue) int {
	descending := strings.HasSuffix(args.text(1, "order.ascending"), "descending")
	if len(array.values) < 2 {
		return nil
	}
	key := args.sortKey(array, 2)
	return func(a, b statefulValue) int {
		if descending {
			return compareStateful(key(b), key(a))
		}
		return compareStateful(key(a), key(b))
	}
}

// binarySearch looks in an array sorted in ascending order. When the value is
// not there, side -1 gives the index left of its place, 1 the one right of it
// and 0 gives -1.
func binarySearch(side int) func(pineArguments) statefulValue {
	return func(args pineArguments) statefulValue {
		array, target := args.array(0), args.value(1)
		key := args.sortKey(array, 2)
		count := len(array.values)
		first := sort.Search(count, func(i int) bool { return compareStateful(key(array.values[i]), target) >= 0 })
		found := first < count && compareStateful(key(array.values[first]), target) == 0
		at := first
		switch {
		case found && side > 0:
			at = sort.Search(count, func(i int) bool { return compareStateful(key(array.values[i]), target) > 0 }) - 1
		case !found && side == 0:
			at = -1
		case !found && side < 0:
			at = max(0, first-1)
		}
		return statefulNumber(float64(at))
	}
}

// statefulMapKey is a map key as Go compares it.
type statefulMapKey struct {
	kind   statefulValueKind
	number float64
	text   string
	ref    any
}

func mapKeyOf(value statefulValue) statefulMapKey {
	switch value.kind {
	case statefulValueNumber:
		return statefulMapKey{kind: value.kind, number: value.number}
	case statefulValueBool:
		if value.boolean {
			return statefulMapKey{kind: value.kind, number: 1}
		}
		return statefulMapKey{kind: value.kind}
	case statefulValueString, statefulValueColor:
		return statefulMapKey{kind: value.kind, text: value.text}
	case statefulValueTuple:
		return statefulMapKey{kind: value.kind}
	}
	return statefulMapKey{kind: value.kind, ref: value.ref}
}

// put sets a key's value and returns the one it had. A new key goes last.
func (data *statefulMap) put(key, value statefulValue) statefulValue {
	at, exists := data.index[mapKeyOf(key)]
	if exists {
		before := data.entries[at].value
		data.entries[at].value = value
		return before
	}
	if data.index == nil {
		data.index = map[statefulMapKey]int{}
	}
	data.index[mapKeyOf(key)] = len(data.entries)
	data.entries = append(data.entries, statefulMapEntry{key: key, value: value})
	return statefulNA()
}

func (data *statefulMap) get(key statefulValue) (statefulValue, bool) {
	if at, ok := data.index[mapKeyOf(key)]; ok {
		return data.entries[at].value, true
	}
	return statefulNA(), false
}

func (data *statefulMap) remove(key statefulValue) statefulValue {
	at, ok := data.index[mapKeyOf(key)]
	if !ok {
		return statefulNA()
	}
	removed := data.entries[at].value
	delete(data.index, mapKeyOf(key))
	data.entries = slices.Delete(data.entries, at, at+1)
	for index := at; index < len(data.entries); index++ {
		data.index[mapKeyOf(data.entries[index].key)] = index
	}
	return removed
}

func (data *statefulMap) keys() []statefulValue {
	keys := make([]statefulValue, len(data.entries))
	for index, entry := range data.entries {
		keys[index] = entry.key
	}
	return keys
}

func (data *statefulMap) values() []statefulValue {
	values := make([]statefulValue, len(data.entries))
	for index, entry := range data.entries {
		values[index] = entry.value
	}
	return values
}

func (args pineArguments) mapData(index int) *statefulMap {
	data := args.value(index).mapData()
	if data == nil {
		args.fail("%s() expects a map, got na", args.call.name)
		return &statefulMap{}
	}
	return data
}

var mapBuiltins = map[string]pineBuiltin{
	"map.new": {params: []string{""}, run: func(args pineArguments) statefulValue {
		keyType, valueType, _ := strings.Cut(args.call.generic, ",")
		return statefulValue{kind: statefulValueMap, ref: &statefulMap{keyType: keyType, valueType: valueType}}
	}},
	"map.size": {params: []string{"id"}, run: func(args pineArguments) statefulValue {
		return statefulNumber(float64(len(args.mapData(0).entries)))
	}},
	"map.clear": {params: []string{"id"}, run: func(args pineArguments) statefulValue {
		data := args.mapData(0)
		data.entries, data.index = nil, nil
		return statefulNA()
	}},
	"map.copy": {params: []string{"id"}, run: func(args pineArguments) statefulValue {
		data := args.mapData(0)
		copied := &statefulMap{keyType: data.keyType, valueType: data.valueType}
		for _, entry := range data.entries {
			copied.put(entry.key, entry.value)
		}
		return statefulValue{kind: statefulValueMap, ref: copied}
	}},
	"map.keys": {params: []string{"id"}, run: func(args pineArguments) statefulValue {
		data := args.mapData(0)
		return statefulArrayOf(data.keyType, data.keys())
	}},
	"map.values": {params: []string{"id"}, run: func(args pineArguments) statefulValue {
		data := args.mapData(0)
		return statefulArrayOf(data.valueType, data.values())
	}},
	"map.contains": {params: []string{"id key"}, boolean: true, run: func(args pineArguments) statefulValue {
		_, ok := args.mapData(0).get(args.value(1))
		return statefulBool(ok)
	}},
	"map.get": {params: []string{"id key"}, run: func(args pineArguments) statefulValue {
		data := args.mapData(0)
		value, ok := data.get(args.value(1))
		if !ok {
			return args.vm.missingOf(data.valueType)
		}
		return value
	}},
	"map.remove": {params: []string{"id key"}, run: func(args pineArguments) statefulValue {
		return args.mapData(0).remove(args.value(1))
	}},
	"map.put": {params: []string{"id key value"}, run: func(args pineArguments) statefulValue {
		data := args.mapData(0)
		if !args.room(len(data.entries), 1) {
			return statefulNA()
		}
		return data.put(args.value(1), args.value(2))
	}},
	"map.put_all": {params: []string{"id id2"}, run: func(args pineArguments) statefulValue {
		data, other := args.mapData(0), args.mapData(1)
		if !args.room(max(len(data.entries), len(other.entries)), len(other.entries)) {
			return statefulNA()
		}
		for _, entry := range slices.Clone(other.entries) {
			data.put(entry.key, entry.value)
		}
		return statefulNA()
	}},
}
