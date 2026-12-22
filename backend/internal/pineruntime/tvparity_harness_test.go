package pineruntime

// Opt-in TradingView parity harness. It skips unless TV_DUMP names a JSON dump
// of a TradingView chart (bars, study rows and graphics) taken as described in
// .claude/skills/marketlens-lessons/references/tradingview-parity.md
// ("Dump a TradingView study"). It runs our runtime on the same bars and
// prints the differences:
//
//	TV_DUMP=adr.json TV_TYPE=ADR TV_SESSION=1700-1700 go test -run TestTradingViewDump -v .
//
// TV_TYPE is a catalog type (or TV_SOURCE a .pine file), TV_TF the chart
// interval, TV_SESSION/TV_INPUTS/TV_STUDY optional symbol session, input
// overrides (JSON) and study name. Compare after warm-up: TradingView computes
// over history before the first dumped bar.

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"sort"
	"testing"
)

type tvDump struct {
	Symbol     string      `json:"symbol"`
	Type       string      `json:"type"`
	Minmov     float64     `json:"minmov"`
	Pricescale float64     `json:"pricescale"`
	Timezone   string      `json:"timezone"`
	Resolution string      `json:"resolution"`
	Bars       [][]float64 `json:"bars"`
	Studies    []struct {
		Name  string `json:"name"`
		Plots []struct {
			ID     string `json:"id"`
			Type   string `json:"type"`
			Target string `json:"target"`
			Title  string `json:"title"`
		} `json:"plots"`
		Rows   [][]*float64 `json:"rows"`
		Legend []string     `json:"legend"`
	} `json:"studies"`
}

func TestTradingViewDumpPlots(t *testing.T) {
	path := os.Getenv("TV_DUMP")
	if path == "" {
		t.Skip("TV_DUMP not set")
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var dump tvDump
	if err := json.Unmarshal(raw, &dump); err != nil {
		t.Fatal(err)
	}
	candles := make([]Candle, 0, len(dump.Bars))
	for _, b := range dump.Bars {
		candles = append(candles, Candle{Time: int64(b[0]), Open: b[1], High: b[2], Low: b[3], Close: b[4], Volume: b[5]})
	}
	req := IndicatorRuntimeRequest{
		IndicatorType: os.Getenv("TV_TYPE"),
		IndicatorID:   "parity",
		Timeframe:     os.Getenv("TV_TF"),
		Symbol:        dump.Symbol,
		SymbolType:    dump.Type,
		Mintick:       dump.Minmov / dump.Pricescale,
		Timezone:      dump.Timezone,
		Candles:       candles,
	}
	if s := os.Getenv("TV_SESSION"); s != "" {
		setParitySession(&req, s, dump.Timezone)
	}
	if src := os.Getenv("TV_SOURCE"); src != "" {
		body, _ := os.ReadFile(src)
		req.SourceCode = string(body)
	}
	if inputs := os.Getenv("TV_INPUTS"); inputs != "" {
		var values map[string]any
		if err := json.Unmarshal([]byte(inputs), &values); err != nil {
			t.Fatal(err)
		}
		req.Config = map[string]any{"inputValues": values}
	}
	resp := ComputeIndicatorRuntime(context.Background(), req)
	if len(resp.Errors) > 0 {
		t.Fatalf("errors %+v", resp.Errors)
	}
	ours := map[string]map[int64]float64{}
	keys := []string{}
	for _, s := range resp.Result.Series {
		m := map[int64]float64{}
		for _, p := range s.Data {
			m[p.Time] = p.Value
		}
		ours[s.Key] = m
		keys = append(keys, fmt.Sprintf("%s(%s,%d)", s.Key, s.Type, len(s.Data)))
	}
	fmt.Println("our series:", keys)
	study := dump.Studies[len(dump.Studies)-1]
	if name := os.Getenv("TV_STUDY"); name != "" {
		for _, s := range dump.Studies {
			if s.Name == name {
				study = s
			}
		}
	}
	fmt.Println("tv study:", study.Name, "rows", len(study.Rows), "legend", study.Legend)
	for col, plot := range study.Plots {
		if plot.Type == "colorer" {
			continue
		}
		title := plot.Title
		mine, ok := ours[title]
		if !ok {
			fmt.Printf("plot %s %q: missing in ours\n", plot.ID, title)
			continue
		}
		maxDiff, compared, onlyTV, onlyOurs, tailMax := 0.0, 0, 0, 0, 0.0
		var worstT int64
		firstMismatch := ""
		seen := map[int64]bool{}
		for _, row := range study.Rows {
			if len(row) < col+3 || row[1] == nil {
				continue
			}
			tm := int64(*row[1])
			seen[tm] = true
			tv := row[col+2]
			v, has := mine[tm]
			tvHas := tv != nil && !math.IsNaN(*tv)
			if !tvHas && !has {
				continue
			}
			if tvHas != has {
				if tvHas {
					onlyTV++
				} else {
					onlyOurs++
				}
				if firstMismatch == "" {
					firstMismatch = fmt.Sprintf("t=%d tv=%v ours=%v(has=%v)", tm, tvHas, v, has)
				}
				continue
			}
			compared++
			d := math.Abs(*tv - v)
			if compared > 500 && d > tailMax {
				tailMax = d
			}
			if d > maxDiff {
				maxDiff, worstT = d, tm
			}
			if d > 1e-6*math.Max(1, math.Abs(*tv)) && firstMismatch == "" {
				firstMismatch = fmt.Sprintf("t=%d tv=%.8f ours=%.8f", tm, *tv, v)
			}
		}
		extra := 0
		times := make([]int64, 0)
		for tm := range mine {
			if !seen[tm] {
				extra++
				times = append(times, tm)
			}
		}
		sort.Slice(times, func(i, j int) bool { return times[i] < times[j] })
		fmt.Printf("plot %-8s %-16q compared=%d onlyTV=%d onlyOurs=%d extraTimes=%d maxDiff=%.3g at %d tailMax(after500)=%.3g first=%s\n", plot.ID, title, compared, onlyTV, onlyOurs, extra, maxDiff, worstT, tailMax, firstMismatch)
	}
}

func TestTradingViewDumpColorers(t *testing.T) {
	path := os.Getenv("TV_DUMP")
	if path == "" {
		t.Skip()
	}
	raw, _ := os.ReadFile(path)
	var dump tvDump
	_ = json.Unmarshal(raw, &dump)
	candles := make([]Candle, 0, len(dump.Bars))
	for _, b := range dump.Bars {
		candles = append(candles, Candle{Time: int64(b[0]), Open: b[1], High: b[2], Low: b[3], Close: b[4], Volume: b[5]})
	}
	resp := ComputeIndicatorRuntime(context.Background(), IndicatorRuntimeRequest{IndicatorType: os.Getenv("TV_TYPE"), IndicatorID: "parity", Timeframe: "15", SymbolType: dump.Type, Mintick: dump.Minmov / dump.Pricescale, Candles: candles})
	colors := map[string]map[int64]string{}
	for _, s := range resp.Result.Series {
		m := map[int64]string{}
		for _, p := range s.Data {
			c := s.Color
			if p.Color != nil {
				c = *p.Color
			}
			m[p.Time] = c
		}
		colors[s.Key] = m
	}
	study := dump.Studies[len(dump.Studies)-1]
	titles := map[string]string{}
	for _, p := range study.Plots {
		titles[p.ID] = p.Title
	}
	for col, plot := range study.Plots {
		if plot.Type != "colorer" {
			continue
		}
		title := titles[plot.Target]
		mine := colors[title]
		mapping := map[int]string{}
		conflicts, compared := 0, 0
		for _, row := range study.Rows {
			if len(row) < col+3 || row[1] == nil || row[col+2] == nil {
				continue
			}
			tm := int64(*row[1])
			c, ok := mine[tm]
			if !ok {
				continue
			}
			idx := int(*row[col+2])
			compared++
			if compared <= 500 {
				continue
			}
			if prev, seen := mapping[idx]; seen && prev != c {
				conflicts++
				if conflicts < 4 {
					fmt.Printf("  conflict t=%d tvIndex=%d ours=%s expected=%s\n", tm, idx, c, prev)
				}
			} else {
				mapping[idx] = c
			}
		}
		fmt.Printf("colorer %s -> %q compared=%d conflicts=%d mapping=%v\n", plot.ID, title, compared, conflicts, mapping)
	}
}

type tvGraphics struct {
	Idx    []int64            `json:"idx"`
	Times  []*float64         `json:"times"`
	Lines  map[string][]tvObj `json:"lines"`
	Boxes  map[string][]tvObj `json:"boxes"`
	Labels map[string][]tvObj `json:"labels"`
	Cells  map[string][]tvObj `json:"cells"`
}

type tvObj map[string]any

func TestTradingViewDumpObjects(t *testing.T) {
	path := os.Getenv("TV_DUMP")
	if path == "" {
		t.Skip()
	}
	raw, _ := os.ReadFile(path)
	var dump struct {
		tvDump
		Graphics tvGraphics `json:"graphics"`
	}
	if err := json.Unmarshal(raw, &dump); err != nil {
		t.Fatal(err)
	}
	candles := make([]Candle, 0, len(dump.Bars))
	for _, b := range dump.Bars {
		candles = append(candles, Candle{Time: int64(b[0]), Open: b[1], High: b[2], Low: b[3], Close: b[4], Volume: b[5]})
	}
	req := IndicatorRuntimeRequest{IndicatorType: os.Getenv("TV_TYPE"), IndicatorID: "parity", Timeframe: "15", Symbol: dump.Symbol, SymbolType: dump.Type, Mintick: dump.Minmov / dump.Pricescale, Timezone: dump.Timezone, Candles: candles}
	if s := os.Getenv("TV_SESSION"); s != "" {
		setParitySession(&req, s, dump.Timezone)
	}
	if inputs := os.Getenv("TV_INPUTS"); inputs != "" {
		var values map[string]any
		_ = json.Unmarshal([]byte(inputs), &values)
		req.Config = map[string]any{"inputValues": values}
	}
	resp := ComputeIndicatorRuntime(context.Background(), req)
	if len(resp.Errors) > 0 {
		t.Fatalf("errors %+v", resp.Errors)
	}
	timeOf := func(v any) int64 {
		x := int(v.(float64))
		if x >= 0 && x < len(dump.Graphics.Times) && dump.Graphics.Times[x] != nil {
			return int64(*dump.Graphics.Times[x])
		}
		return -1
	}
	firstBar := int64(dump.Bars[0][0])
	type seg struct {
		t1, t2 int64
		y1, y2 float64
		text   string
	}
	tvSegs := func(objs []tvObj, xk1, xk2, yk1, yk2 string) []seg {
		out := []seg{}
		for _, o := range objs {
			s := seg{t1: timeOf(o[xk1]), y1: o[yk1].(float64)}
			if xk2 != "" {
				s.t2 = timeOf(o[xk2])
			}
			if yk2 != "" {
				s.y2 = o[yk2].(float64)
			}
			if txt, ok := o["t"].(string); ok {
				s.text = txt
			}
			if s.t1 >= firstBar+86400*3 {
				out = append(out, s)
			}
		}
		sort.Slice(out, func(i, j int) bool { return out[i].t1 < out[j].t1 || (out[i].t1 == out[j].t1 && out[i].y1 < out[j].y1) })
		return out
	}
	var tvL, tvB, tvLab []seg
	for _, v := range dump.Graphics.Lines {
		tvL = append(tvL, tvSegs(v, "x1", "x2", "y1", "y2")...)
	}
	for _, v := range dump.Graphics.Boxes {
		tvB = append(tvB, tvSegs(v, "x1", "x2", "y1", "y2")...)
	}
	for _, v := range dump.Graphics.Labels {
		tvLab = append(tvLab, tvSegs(v, "x", "", "y", "")...)
	}
	ourL, ourB, ourLab := []seg{}, []seg{}, []seg{}
	for _, s := range resp.Result.Series {
		if len(s.Data) < 1 || s.Data[0].Time < firstBar+86400*3 {
			continue
		}
		last := s.Data[len(s.Data)-1]
		item := seg{t1: s.Data[0].Time, y1: s.Data[0].Value, t2: last.Time, y2: last.Value}
		switch {
		case s.Type == "baselineFill":
			if s.BaseValue != nil {
				item.y2 = *s.BaseValue
			}
			ourB = append(ourB, item)
		case len(s.Data) <= 2 && s.ExtendToVisibleRange == nil:
			ourL = append(ourL, item)
		}
	}
	for _, l := range resp.Result.Labels {
		if l.Time != nil && *l.Time >= firstBar+86400*3 {
			ourLab = append(ourLab, seg{t1: *l.Time, y1: l.Price, text: l.Text})
		}
	}
	for _, list := range [][]seg{ourL, ourB, ourLab} {
		sort.Slice(list, func(i, j int) bool {
			return list[i].t1 < list[j].t1 || (list[i].t1 == list[j].t1 && list[i].y1 < list[j].y1)
		})
	}
	report := func(kind string, tv, ours []seg) {
		fmt.Printf("%s: tv=%d ours=%d\n", kind, len(tv), len(ours))
		n := len(tv)
		if len(ours) < n {
			n = len(ours)
		}
		bad := 0
		for i := 0; i < n; i++ {
			a, b := tv[len(tv)-1-i], ours[len(ours)-1-i]
			if a.t1 != b.t1 || a.t2 != b.t2 || math.Abs(a.y1-b.y1) > 1e-6 || math.Abs(a.y2-b.y2) > 1e-6 || a.text != b.text {
				bad++
				if bad <= 4 {
					fmt.Printf("  diff[-%d] tv={%d %d %.6f %.6f %q} ours={%d %d %.6f %.6f %q}\n", i+1, a.t1, a.t2, a.y1, a.y2, a.text, b.t1, b.t2, b.y1, b.y2, b.text)
				}
			}
		}
		fmt.Printf("  mismatches(last %d)=%d\n", n, bad)
	}
	report("lines", tvL, ourL)
	report("boxes", tvB, ourB)
	report("labels", tvLab, ourLab)
	cells := []string{}
	for _, v := range dump.Graphics.Cells {
		for _, c := range v {
			cells = append(cells, fmt.Sprintf("%v,%v=%v", c["row"], c["column"], c["text"]))
		}
	}
	sort.Strings(cells)
	fmt.Println("tv cells:", cells)
	for _, table := range resp.Result.Tables {
		ours := []string{}
		for _, cell := range table.Cells {
			ours = append(ours, fmt.Sprintf("%v,%v=%v", cell.Row, cell.Column, cell.Text))
		}
		fmt.Println("our cells:", table.Position, ours)
	}
}

func setParitySession(req *IndicatorRuntimeRequest, session, timezone string) {
	req.Session = session
	req.Timezone = timezone
	req.WeekStart = "monday"
}
