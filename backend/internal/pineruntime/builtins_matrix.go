package pineruntime

import (
	"math"
	"slices"
	"strings"
)

// Pine's matrix.* functions. As methods (m.get(0, 1)) they take the matrix as
// their first argument.

func (args pineArguments) matrix(index int) *statefulMatrix {
	matrix := args.value(index).matrix()
	if matrix == nil {
		args.fail("%s() expects a matrix, got na", args.call.name)
		return &statefulMatrix{}
	}
	return matrix
}

func (matrix *statefulMatrix) size() (rows, columns int) {
	if len(matrix.rows) == 0 {
		return 0, 0
	}
	return len(matrix.rows), len(matrix.rows[0])
}

func (matrix *statefulMatrix) copy() *statefulMatrix {
	copied := &statefulMatrix{elementType: matrix.elementType, rows: make([][]statefulValue, len(matrix.rows))}
	for index, row := range matrix.rows {
		copied.rows[index] = slices.Clone(row)
	}
	return copied
}

func matrixValue(matrix *statefulMatrix) statefulValue {
	return statefulValue{kind: statefulValueMatrix, ref: matrix}
}

// numericMatrix holds a matrix as plain numbers, NaN for na.
type numericMatrix [][]float64

func newNumericMatrix(rows, columns int) numericMatrix {
	cells := make([]float64, rows*columns)
	out := make(numericMatrix, rows)
	for index := range out {
		out[index] = cells[index*columns : (index+1)*columns : (index+1)*columns]
	}
	return out
}

func (matrix *statefulMatrix) numbers() numericMatrix {
	rows, columns := matrix.size()
	out := newNumericMatrix(rows, columns)
	for r, row := range matrix.rows {
		for c, value := range row {
			out[r][c] = statefulNumeric(value)
		}
	}
	return out
}

func (m numericMatrix) columns() int {
	if len(m) == 0 {
		return 0
	}
	return len(m[0])
}

func (m numericMatrix) value() statefulValue {
	out := &statefulMatrix{elementType: "float", rows: make([][]statefulValue, len(m))}
	for r, row := range m {
		out.rows[r] = make([]statefulValue, len(row))
		for c, value := range row {
			out.rows[r][c] = statefulNumberOrNA(value)
		}
	}
	return matrixValue(out)
}

func (m numericMatrix) multiply(other numericMatrix) numericMatrix {
	out := newNumericMatrix(len(m), other.columns())
	for r := range out {
		for k, factor := range m[r] {
			for c := range out[r] {
				out[r][c] += factor * other[k][c]
			}
		}
	}
	return out
}

func (m numericMatrix) transpose() numericMatrix {
	out := newNumericMatrix(m.columns(), len(m))
	for r, row := range m {
		for c, value := range row {
			out[c][r] = value
		}
	}
	return out
}

func identityMatrix(size int) numericMatrix {
	out := newNumericMatrix(size, size)
	for index := range out {
		out[index][index] = 1
	}
	return out
}

func (m numericMatrix) clone() numericMatrix {
	out := newNumericMatrix(len(m), m.columns())
	for index, row := range m {
		copy(out[index], row)
	}
	return out
}

// eliminate brings m to reduced row echelon form, does the same to beside, and
// returns the determinant of a square m and its rank.
func (m numericMatrix) eliminate(beside numericMatrix) (determinant float64, rank int) {
	determinant = 1
	largest := 0.0
	for _, row := range m {
		for _, value := range row {
			largest = math.Max(largest, math.Abs(value))
		}
	}
	tolerance := largest * 1e-12
	for column := 0; column < m.columns() && rank < len(m); column++ {
		pivot := rank
		for r := rank + 1; r < len(m); r++ {
			if math.Abs(m[r][column]) > math.Abs(m[pivot][column]) {
				pivot = r
			}
		}
		if !(math.Abs(m[pivot][column]) > tolerance) {
			determinant = 0
			continue
		}
		if pivot != rank {
			m[pivot], m[rank] = m[rank], m[pivot]
			if beside != nil {
				beside[pivot], beside[rank] = beside[rank], beside[pivot]
			}
			determinant = -determinant
		}
		factor := m[rank][column]
		determinant *= factor
		scaleRow(m[rank], 1/factor)
		if beside != nil {
			scaleRow(beside[rank], 1/factor)
		}
		for r := range m {
			if r == rank || m[r][column] == 0 {
				continue
			}
			times := m[r][column]
			subtractRow(m[r], m[rank], times)
			if beside != nil {
				subtractRow(beside[r], beside[rank], times)
			}
		}
		rank++
	}
	if rank < len(m) {
		determinant = 0
	}
	return determinant, rank
}

func scaleRow(row []float64, factor float64) {
	for index := range row {
		row[index] *= factor
	}
}

func subtractRow(row, other []float64, times float64) {
	for index := range row {
		row[index] -= times * other[index]
	}
}

func (m numericMatrix) symmetric() bool {
	for r, row := range m {
		for c := range r {
			if math.Abs(row[c]-m[c][r]) > 1e-12*math.Max(1, math.Abs(row[c])) {
				return false
			}
		}
	}
	return true
}

// The functions that take long on a large matrix get late, which reports the end
// of the run's deadline. The run fails then, so what they return is not used.

// symmetricEigen finds the eigenvalues of a symmetric matrix, ascending, and
// the unit eigenvectors as columns, by Jacobi rotations.
func (m numericMatrix) symmetricEigen(late func() bool) ([]float64, numericMatrix) {
	a, vectors, size := m.clone(), identityMatrix(len(m)), len(m)
	for sweep := 0; sweep < 100; sweep++ {
		off := 0.0
		for r := range a {
			for c := range r {
				off += a[r][c] * a[r][c]
			}
		}
		if !(off > 1e-300) {
			break
		}
		for p := 0; p < size && !late(); p++ {
			for q := p + 1; q < size; q++ {
				if a[p][q] == 0 {
					continue
				}
				theta := (a[q][q] - a[p][p]) / (2 * a[p][q])
				t := 1 / (math.Abs(theta) + math.Sqrt(theta*theta+1))
				if theta < 0 {
					t = -t
				}
				cos := 1 / math.Sqrt(t*t+1)
				sin := t * cos
				for k := range a {
					a[k][p], a[k][q] = cos*a[k][p]-sin*a[k][q], sin*a[k][p]+cos*a[k][q]
				}
				for k := range a {
					a[p][k], a[q][k] = cos*a[p][k]-sin*a[q][k], sin*a[p][k]+cos*a[q][k]
				}
				for k := range vectors {
					vectors[k][p], vectors[k][q] = cos*vectors[k][p]-sin*vectors[k][q], sin*vectors[k][p]+cos*vectors[k][q]
				}
			}
		}
	}
	values := make([]float64, size)
	for index := range values {
		values[index] = a[index][index]
	}
	return sortEigen(values, vectors)
}

func sortEigen(values []float64, vectors numericMatrix) ([]float64, numericMatrix) {
	order := make([]int, len(values))
	for index := range order {
		order[index] = index
	}
	slices.SortStableFunc(order, func(a, b int) int {
		return compareStateful(statefulNumber(values[a]), statefulNumber(values[b]))
	})
	sortedValues, columns := make([]float64, len(values)), newNumericMatrix(len(values), len(values))
	for to, from := range order {
		sortedValues[to] = values[from]
		for r := range vectors {
			columns[r][to] = vectors[r][from]
		}
	}
	return sortedValues, columns
}

// eigen is symmetricEigen for any square matrix. Eigenvalues that are not real
// numbers are NaN.
func (m numericMatrix) eigen(late func() bool) ([]float64, numericMatrix) {
	if m.symmetric() {
		return m.symmetricEigen(late)
	}
	size := len(m)
	a := m.clone()
	values := make([]float64, 0, size)
	// QR steps with a shift split one eigenvalue, or a pair of them, off the end.
	for end := size; end > 0; {
		if end == 1 {
			values = append(values, a[0][0])
			break
		}
		split := 0
		for step := 0; step < 500 && split == 0 && !late(); step++ {
			small := func(r int) bool {
				return math.Abs(a[r][r-1]) <= 1e-14*(math.Abs(a[r][r])+math.Abs(a[r-1][r-1]))
			}
			if rowIsZero(a[end-1][:end-1]) || small(end-1) && rowIsSmall(a[end-1][:end-1], a[end-1][end-1]) {
				split = 1
				break
			}
			shift := a[end-1][end-1]
			if step%11 == 10 {
				shift += math.Abs(a[end-1][end-2])
			}
			a.shiftedQR(end, shift)
		}
		if split == 1 {
			values = append(values, a[end-1][end-1])
			end--
			continue
		}
		half := (a[end-2][end-2] + a[end-1][end-1]) / 2
		product := a[end-2][end-2]*a[end-1][end-1] - a[end-2][end-1]*a[end-1][end-2]
		root := math.Sqrt(half*half - product)
		values = append(values, half-root, half+root)
		end -= 2
	}
	vectors := newNumericMatrix(size, size)
	for index, value := range values {
		if late() {
			break
		}
		vector := m.nullVector(value)
		for r := range vectors {
			vectors[r][index] = vector[r]
		}
	}
	return sortEigen(values, vectors)
}

func rowIsZero(row []float64) bool {
	return !slices.ContainsFunc(row, func(value float64) bool { return value != 0 })
}

func rowIsSmall(row []float64, scale float64) bool {
	return !slices.ContainsFunc(row, func(value float64) bool { return math.Abs(value) > 1e-13*math.Max(1e-300, math.Abs(scale)) })
}

// shiftedQR replaces the leading block A by R*Q + shift, where Q*R = A - shift.
func (m numericMatrix) shiftedQR(size int, shift float64) {
	for index := range size {
		m[index][index] -= shift
	}
	q := identityMatrix(size)
	for column := 0; column < size-1; column++ {
		for r := size - 1; r > column; r-- {
			x, y := m[r-1][column], m[r][column]
			length := math.Hypot(x, y)
			if y == 0 || length == 0 {
				continue
			}
			cos, sin := x/length, y/length
			for c := range size {
				m[r-1][c], m[r][c] = cos*m[r-1][c]+sin*m[r][c], cos*m[r][c]-sin*m[r-1][c]
				q[c][r-1], q[c][r] = cos*q[c][r-1]+sin*q[c][r], cos*q[c][r]-sin*q[c][r-1]
			}
		}
	}
	upper := newNumericMatrix(size, size)
	for r := range size {
		copy(upper[r], m[r][:size])
	}
	product := upper.multiply(q)
	for r := range size {
		copy(m[r][:size], product[r])
		m[r][r] += shift
	}
}

// nullVector is a unit vector v with m*v = value*v.
func (m numericMatrix) nullVector(value float64) []float64 {
	size := len(m)
	vector := make([]float64, size)
	if !usable(value) {
		for index := range vector {
			vector[index] = math.NaN()
		}
		return vector
	}
	// Two steps of inverse iteration with a shift next to the eigenvalue.
	for index := range vector {
		vector[index] = 1
	}
	shifted := m.clone()
	near := value + 1e-10*math.Max(1, math.Abs(value))
	for index := range shifted {
		shifted[index][index] -= near
	}
	inverse := identityMatrix(size)
	shifted.eliminate(inverse)
	for range 3 {
		next, length := make([]float64, size), 0.0
		for r := range next {
			for c := range vector {
				next[r] += inverse[r][c] * vector[c]
			}
			length = math.Hypot(length, next[r])
		}
		if length == 0 {
			break
		}
		scaleRow(next, 1/length)
		vector = next
	}
	return vector
}

// pseudoInverse is the Moore-Penrose inverse: (AᵀA)⁺Aᵀ.
func (m numericMatrix) pseudoInverse(late func() bool) numericMatrix {
	transposed := m.transpose()
	values, vectors := transposed.multiply(m).symmetricEigen(late)
	largest := 0.0
	for _, value := range values {
		largest = math.Max(largest, value)
	}
	scaled := vectors.clone()
	for c, value := range values {
		factor := 0.0
		if value > largest*1e-12 {
			factor = 1 / value
		}
		for r := range scaled {
			scaled[r][c] *= factor
		}
	}
	return scaled.multiply(vectors.transpose()).multiply(transposed)
}

func (args pineArguments) squareMatrix() numericMatrix {
	matrix := args.matrix(0)
	if rows, columns := matrix.size(); rows != columns {
		args.fail("%s() needs a square matrix, got %dx%d", args.call.name, rows, columns)
		return nil
	}
	return matrix.numbers()
}

// cell reads the row and column arguments and checks that they are inside.
func (args pineArguments) cell(matrix *statefulMatrix) (row, column int, ok bool) {
	rows, columns := matrix.size()
	row, okRow := args.line(1, rows)
	column, okColumn := args.line(2, columns)
	return row, column, okRow && okColumn
}

// line is a row or column index below limit; a negative one counts from the end.
func (args pineArguments) line(index, limit int) (int, bool) {
	value := args.number(index)
	at := int(math.Round(value))
	if statefulUsable(value) && at < 0 {
		at += limit
	}
	if !statefulUsable(value) || at < 0 || at >= limit {
		args.fail("%s(): index %v is out of bounds, there are %d", args.call.name, value, limit)
		return 0, false
	}
	return at, true
}

// ranges are the from_row, to_row, from_column and to_column arguments.
func (args pineArguments) ranges(matrix *statefulMatrix, index int) (fromRow, toRow, fromColumn, toColumn int) {
	rows, columns := matrix.size()
	fromRow, toRow = max(0, args.integer(index, 0)), min(rows, args.integer(index+1, rows))
	fromColumn, toColumn = max(0, args.integer(index+2, 0)), min(columns, args.integer(index+3, columns))
	return fromRow, max(fromRow, toRow), fromColumn, max(fromColumn, toColumn)
}

// matrixCombine is matrix.sum or matrix.diff, with a matrix or with one number.
func matrixCombine(sign float64) func(pineArguments) statefulValue {
	return func(args pineArguments) statefulValue {
		out, second := args.matrix(0).numbers(), args.value(1)
		other := second.matrix()
		if other == nil {
			number := statefulNumeric(second)
			for _, row := range out {
				for index := range row {
					row[index] += sign * number
				}
			}
			return out.value()
		}
		numbers := other.numbers()
		if len(numbers) != len(out) || numbers.columns() != out.columns() {
			return args.fail("%s() needs matrices of one size", args.call.name)
		}
		for r, row := range out {
			for c := range row {
				row[c] += sign * numbers[r][c]
			}
		}
		return out.value()
	}
}

func matrixProduct(args pineArguments) statefulValue {
	first, second := args.matrix(0).numbers(), args.value(1)
	if other := second.matrix(); other != nil {
		numbers := other.numbers()
		if first.columns() != len(numbers) {
			return args.fail("matrix.mult() cannot multiply %dx%d by %dx%d", len(first), first.columns(), len(numbers), numbers.columns())
		}
		return first.multiply(numbers).value()
	}
	if array := second.array(); array != nil {
		if first.columns() != len(array.values) {
			return args.fail("matrix.mult() cannot multiply %dx%d by an array of %d", len(first), first.columns(), len(array.values))
		}
		values := make([]statefulValue, len(first))
		for r, row := range first {
			total := 0.0
			for c, value := range row {
				total += value * statefulNumeric(array.values[c])
			}
			values[r] = statefulNumberOrNA(total)
		}
		return statefulArrayOf("float", values)
	}
	number := statefulNumeric(second)
	for _, row := range first {
		scaleRow(row, number)
	}
	return first.value()
}

func matrixInsert(args pineArguments, rowwise bool) statefulValue {
	matrix := args.matrix(0)
	rows, columns := matrix.size()
	count, size := rows, columns
	if !rowwise {
		count, size = columns, rows
	}
	at := args.integer(1, count)
	values := slices.Repeat([]statefulValue{args.vm.missingOf(matrix.elementType)}, size)
	if array := args.value(2).array(); array != nil {
		values = slices.Clone(array.values)
	}
	if at < 0 || at > count || rows > 0 && len(values) != size {
		return args.fail("%s() cannot add %d values at %d to a %dx%d matrix", args.call.name, len(values), at, rows, columns)
	}
	if !args.room((count+1)*max(1, len(values)), len(values)) {
		return statefulNA()
	}
	if rowwise {
		matrix.rows = slices.Insert(matrix.rows, at, values)
		return statefulNA()
	}
	if rows == 0 {
		matrix.rows = make([][]statefulValue, len(values))
	}
	for r := range matrix.rows {
		matrix.rows[r] = slices.Insert(matrix.rows[r], at, values[r])
	}
	return statefulNA()
}

// matrixStatistic is a function of all the matrix's numbers, na without any.
func matrixStatistic(statistic func(numbers []float64) float64) pineBuiltin {
	return pineBuiltin{params: []string{"id"}, run: func(args pineArguments) statefulValue {
		all := &statefulArray{values: slices.Concat(args.matrix(0).rows...)}
		numbers := all.numbers()
		if len(numbers) == 0 {
			return statefulNA()
		}
		return statefulNumberOrNA(statistic(numbers))
	}}
}

// matrixTest is a matrix.is_* function that asks something of every element.
func matrixTest(square bool, holds func(r, c int, m numericMatrix) bool) pineBuiltin {
	return pineBuiltin{params: []string{"id"}, boolean: true, run: func(args pineArguments) statefulValue {
		numbers := args.matrix(0).numbers()
		if square && len(numbers) != numbers.columns() {
			return statefulBool(false)
		}
		for r, row := range numbers {
			for c := range row {
				if !holds(r, c, numbers) {
					return statefulBool(false)
				}
			}
		}
		return statefulBool(true)
	}}
}

var matrixBuiltins = map[string]pineBuiltin{
	"matrix.new": {params: []string{"rows? columns? initial_value?"}, run: func(args pineArguments) statefulValue {
		rows, columns := max(0, args.integer(0, 0)), max(0, args.integer(1, 0))
		if !args.room(max(rows, columns, rows*columns), rows*columns) {
			return statefulNA()
		}
		initial := args.vm.missingOf(args.call.generic)
		if args.has(2) {
			initial = args.value(2)
		}
		matrix := &statefulMatrix{elementType: args.call.generic, rows: make([][]statefulValue, rows)}
		for r := range matrix.rows {
			matrix.rows[r] = slices.Repeat([]statefulValue{initial}, columns)
		}
		return matrixValue(matrix)
	}},
	"matrix.rows": {params: []string{"id"}, run: func(args pineArguments) statefulValue {
		rows, _ := args.matrix(0).size()
		return statefulNumber(float64(rows))
	}},
	"matrix.columns": {params: []string{"id"}, run: func(args pineArguments) statefulValue {
		_, columns := args.matrix(0).size()
		return statefulNumber(float64(columns))
	}},
	"matrix.elements_count": {params: []string{"id"}, run: func(args pineArguments) statefulValue {
		rows, columns := args.matrix(0).size()
		return statefulNumber(float64(rows * columns))
	}},
	"matrix.get": {params: []string{"id row column"}, run: func(args pineArguments) statefulValue {
		matrix := args.matrix(0)
		if row, column, ok := args.cell(matrix); ok {
			return matrix.rows[row][column]
		}
		return statefulNA()
	}},
	"matrix.set": {params: []string{"id row column value"}, run: func(args pineArguments) statefulValue {
		matrix, value := args.matrix(0), args.value(3)
		if row, column, ok := args.cell(matrix); ok {
			matrix.rows[row][column] = value
		}
		return statefulNA()
	}},
	"matrix.row": {params: []string{"id row"}, run: func(args pineArguments) statefulValue {
		matrix := args.matrix(0)
		if row, ok := args.line(1, len(matrix.rows)); ok {
			return statefulArrayOf(matrix.elementType, slices.Clone(matrix.rows[row]))
		}
		return statefulNA()
	}},
	"matrix.col": {params: []string{"id column"}, run: func(args pineArguments) statefulValue {
		matrix := args.matrix(0)
		_, columns := matrix.size()
		column, ok := args.line(1, columns)
		if !ok {
			return statefulNA()
		}
		values := make([]statefulValue, len(matrix.rows))
		for r, row := range matrix.rows {
			values[r] = row[column]
		}
		return statefulArrayOf(matrix.elementType, values)
	}},
	"matrix.add_row": {params: []string{"id row? array_id?"}, run: func(args pineArguments) statefulValue { return matrixInsert(args, true) }},
	"matrix.add_col": {params: []string{"id column? array_id?"}, run: func(args pineArguments) statefulValue { return matrixInsert(args, false) }},
	"matrix.remove_row": {params: []string{"id row?"}, run: func(args pineArguments) statefulValue {
		matrix := args.matrix(0)
		row := len(matrix.rows) - 1
		if ok := true; args.has(1) {
			if row, ok = args.line(1, len(matrix.rows)); !ok {
				return statefulNA()
			}
		} else if row < 0 {
			return args.fail("matrix.remove_row(): the matrix is empty")
		}
		removed := matrix.rows[row]
		matrix.rows = slices.Delete(matrix.rows, row, row+1)
		return statefulArrayOf(matrix.elementType, removed)
	}},
	"matrix.remove_col": {params: []string{"id column?"}, run: func(args pineArguments) statefulValue {
		matrix := args.matrix(0)
		_, columns := matrix.size()
		column := columns - 1
		if ok := true; args.has(1) {
			if column, ok = args.line(1, columns); !ok {
				return statefulNA()
			}
		} else if column < 0 {
			return args.fail("matrix.remove_col(): the matrix is empty")
		}
		removed := make([]statefulValue, len(matrix.rows))
		for r, row := range matrix.rows {
			removed[r] = row[column]
			matrix.rows[r] = slices.Delete(row, column, column+1)
		}
		return statefulArrayOf(matrix.elementType, removed)
	}},
	"matrix.swap_rows": {params: []string{"id row1 row2"}, run: func(args pineArguments) statefulValue {
		matrix := args.matrix(0)
		first, okFirst := args.line(1, len(matrix.rows))
		second, okSecond := args.line(2, len(matrix.rows))
		if okFirst && okSecond {
			matrix.rows[first], matrix.rows[second] = matrix.rows[second], matrix.rows[first]
		}
		return statefulNA()
	}},
	"matrix.swap_columns": {params: []string{"id column1 column2"}, run: func(args pineArguments) statefulValue {
		matrix := args.matrix(0)
		_, columns := matrix.size()
		first, okFirst := args.line(1, columns)
		second, okSecond := args.line(2, columns)
		if okFirst && okSecond {
			for _, row := range matrix.rows {
				row[first], row[second] = row[second], row[first]
			}
		}
		return statefulNA()
	}},
	"matrix.fill": {params: []string{"id value from_row? to_row? from_column? to_column?"}, run: func(args pineArguments) statefulValue {
		matrix, value := args.matrix(0), args.value(1)
		fromRow, toRow, fromColumn, toColumn := args.ranges(matrix, 2)
		for _, row := range matrix.rows[fromRow:toRow] {
			for c := fromColumn; c < toColumn; c++ {
				row[c] = value
			}
		}
		return statefulNA()
	}},
	"matrix.submatrix": {params: []string{"id from_row? to_row? from_column? to_column?"}, run: func(args pineArguments) statefulValue {
		matrix := args.matrix(0)
		fromRow, toRow, fromColumn, toColumn := args.ranges(matrix, 1)
		out := &statefulMatrix{elementType: matrix.elementType}
		for _, row := range matrix.rows[fromRow:toRow] {
			out.rows = append(out.rows, slices.Clone(row[fromColumn:toColumn]))
		}
		return matrixValue(out)
	}},
	"matrix.copy": {params: []string{"id"}, run: func(args pineArguments) statefulValue { return matrixValue(args.matrix(0).copy()) }},
	"matrix.concat": {params: []string{"id1 id2"}, run: func(args pineArguments) statefulValue {
		matrix, other := args.matrix(0), args.matrix(1)
		_, columns := matrix.size()
		_, otherColumns := other.size()
		if len(matrix.rows) > 0 && len(other.rows) > 0 && columns != otherColumns {
			return args.fail("matrix.concat() needs matrices with the same number of columns")
		}
		if !args.room((len(matrix.rows)+len(other.rows))*columns, len(other.rows)*columns) {
			return statefulNA()
		}
		matrix.rows = append(matrix.rows, other.copy().rows...)
		return matrixValue(matrix)
	}},
	"matrix.reshape": {params: []string{"id rows columns"}, run: func(args pineArguments) statefulValue {
		matrix := args.matrix(0)
		all, rows, columns := slices.Concat(matrix.rows...), args.integer(1, 0), args.integer(2, 0)
		if rows < 0 || columns < 0 || rows*columns != len(all) {
			return args.fail("matrix.reshape() cannot make a %dx%d matrix of %d elements", rows, columns, len(all))
		}
		matrix.rows = make([][]statefulValue, rows)
		for r := range matrix.rows {
			matrix.rows[r] = all[r*columns : (r+1)*columns : (r+1)*columns]
		}
		return statefulNA()
	}},
	"matrix.reverse": {params: []string{"id"}, run: func(args pineArguments) statefulValue {
		matrix := args.matrix(0)
		slices.Reverse(matrix.rows)
		for _, row := range matrix.rows {
			slices.Reverse(row)
		}
		return statefulNA()
	}},
	"matrix.transpose": {params: []string{"id"}, run: func(args pineArguments) statefulValue {
		matrix := args.matrix(0)
		_, columns := matrix.size()
		out := &statefulMatrix{elementType: matrix.elementType, rows: make([][]statefulValue, columns)}
		for c := range out.rows {
			out.rows[c] = make([]statefulValue, len(matrix.rows))
			for r, row := range matrix.rows {
				out.rows[c][r] = row[c]
			}
		}
		return matrixValue(out)
	}},
	"matrix.sort": {params: []string{"id column? order? sort_field?"}, run: func(args pineArguments) statefulValue {
		matrix, column := args.matrix(0), args.integer(1, 0)
		descending := strings.HasSuffix(args.text(2, "order.ascending"), "descending")
		_, columns := matrix.size()
		if len(matrix.rows) == 0 {
			return statefulNA()
		}
		if column < 0 || column >= columns {
			return args.fail("matrix.sort(): there is no column %d", column)
		}
		keys := make([]statefulValue, len(matrix.rows))
		for r, row := range matrix.rows {
			keys[r] = row[column]
		}
		key := args.sortKey(&statefulArray{values: keys}, 3)
		slices.SortStableFunc(matrix.rows, func(a, b []statefulValue) int {
			if descending {
				a, b = b, a
			}
			return compareStateful(key(a[column]), key(b[column]))
		})
		return statefulNA()
	}},
	"matrix.sum":  {params: []string{"id1 id2"}, run: matrixCombine(1)},
	"matrix.diff": {params: []string{"id1 id2"}, run: matrixCombine(-1)},
	"matrix.mult": {params: []string{"id1 id2"}, run: matrixProduct},
	"matrix.kron": {params: []string{"id1 id2"}, run: func(args pineArguments) statefulValue {
		first, second := args.matrix(0).numbers(), args.matrix(1).numbers()
		rows, columns := len(first)*len(second), first.columns()*second.columns()
		if !args.room(rows*columns, rows*columns) {
			return statefulNA()
		}
		out := newNumericMatrix(rows, columns)
		for r, row := range out {
			for c := range row {
				row[c] = first[r/len(second)][c/second.columns()] * second[r%len(second)][c%second.columns()]
			}
		}
		return out.value()
	}},
	"matrix.pow": {params: []string{"id power"}, run: func(args pineArguments) statefulValue {
		base, power := args.squareMatrix(), args.integer(1, 0)
		if power < 0 {
			return args.fail("matrix.pow() power must not be negative")
		}
		out := identityMatrix(len(base))
		for ; power > 0 && !args.vm.late(); power /= 2 {
			if power%2 == 1 {
				out = out.multiply(base)
			}
			if power > 1 {
				base = base.multiply(base)
			}
		}
		return out.value()
	}},
	"matrix.det": {params: []string{"id"}, run: func(args pineArguments) statefulValue {
		determinant, _ := args.squareMatrix().eliminate(nil)
		return statefulNumberOrNA(determinant)
	}},
	"matrix.rank": {params: []string{"id"}, run: func(args pineArguments) statefulValue {
		_, rank := args.matrix(0).numbers().eliminate(nil)
		return statefulNumber(float64(rank))
	}},
	"matrix.trace": {params: []string{"id"}, run: func(args pineArguments) statefulValue {
		total := 0.0
		for index, row := range args.squareMatrix() {
			total += row[index]
		}
		return statefulNumberOrNA(total)
	}},
	"matrix.inv": {params: []string{"id"}, run: func(args pineArguments) statefulValue {
		numbers := args.squareMatrix()
		inverse := identityMatrix(len(numbers))
		if _, rank := numbers.eliminate(inverse); rank < len(numbers) {
			for _, row := range inverse {
				for index := range row {
					row[index] = math.NaN()
				}
			}
		}
		return inverse.value()
	}},
	"matrix.pinv": {params: []string{"id"}, run: func(args pineArguments) statefulValue {
		return args.matrix(0).numbers().pseudoInverse(args.vm.late).value()
	}},
	"matrix.eigenvalues": {params: []string{"id"}, run: func(args pineArguments) statefulValue {
		numbers, _ := args.squareMatrix().eigen(args.vm.late)
		values := make([]statefulValue, len(numbers))
		for index, value := range numbers {
			values[index] = statefulNumberOrNA(value)
		}
		return statefulArrayOf("float", values)
	}},
	"matrix.eigenvectors": {params: []string{"id"}, run: func(args pineArguments) statefulValue {
		_, vectors := args.squareMatrix().eigen(args.vm.late)
		return vectors.value()
	}},

	"matrix.avg":    matrixStatistic(meanOf),
	"matrix.max":    matrixStatistic(maxOf),
	"matrix.min":    matrixStatistic(minOf),
	"matrix.median": matrixStatistic(func(v []float64) float64 { return medianOf(sorted(v)) }),
	"matrix.mode":   matrixStatistic(func(v []float64) float64 { return modeOf(sorted(v)) }),

	"matrix.is_square":        matrixTest(true, func(int, int, numericMatrix) bool { return true }),
	"matrix.is_zero":          matrixTest(false, func(r, c int, m numericMatrix) bool { return m[r][c] == 0 }),
	"matrix.is_binary":        matrixTest(false, func(r, c int, m numericMatrix) bool { return m[r][c] == 0 || m[r][c] == 1 }),
	"matrix.is_diagonal":      matrixTest(true, func(r, c int, m numericMatrix) bool { return r == c || m[r][c] == 0 }),
	"matrix.is_antidiagonal":  matrixTest(true, func(r, c int, m numericMatrix) bool { return r+c == len(m)-1 || m[r][c] == 0 }),
	"matrix.is_symmetric":     matrixTest(true, func(r, c int, m numericMatrix) bool { return m[r][c] == m[c][r] }),
	"matrix.is_antisymmetric": matrixTest(true, func(r, c int, m numericMatrix) bool { return m[r][c] == -m[c][r] }),
	"matrix.is_identity": matrixTest(true, func(r, c int, m numericMatrix) bool {
		return r == c && m[r][c] == 1 || r != c && m[r][c] == 0
	}),
	"matrix.is_stochastic": matrixTest(false, func(r, c int, m numericMatrix) bool {
		total := 0.0
		for _, value := range m[r] {
			total += value
		}
		return m[r][c] >= 0 && math.Abs(total-1) < 1e-9
	}),
	"matrix.is_triangular": {params: []string{"id"}, boolean: true, run: func(args pineArguments) statefulValue {
		numbers := args.matrix(0).numbers()
		if len(numbers) != numbers.columns() {
			return statefulBool(false)
		}
		upper, lower := true, true
		for r, row := range numbers {
			for c, value := range row {
				upper = upper && (r <= c || value == 0)
				lower = lower && (r >= c || value == 0)
			}
		}
		return statefulBool(upper || lower)
	}},
}
