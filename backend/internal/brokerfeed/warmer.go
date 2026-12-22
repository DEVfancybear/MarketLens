package brokerfeed

import (
	"context"
	"github.com/marketlens/backend/internal/marketfeed"
	"sort"
	"strings"
	"time"

	"github.com/rs/zerolog/log"
)

// MT5 builds every timeframe from M1 history, which a terminal downloads on
// the first read of a symbol and then keeps on disk. That first read is slow
// and grows with depth: a cold 1M window of 60 bars took ~8 s on the single
// MT5 history slot, while the same read once warm took 0 ms (measured on the
// local terminal right after warming). The warmer reads in small steps, only
// while the history slot is idle, so users rarely meet a cold symbol.
//
// It works breadth-first: every symbol first gets the depth a chart's first
// load needs (60 monthly bars for 1M), then every symbol is deepened. Warming
// each symbol to full depth in catalog order reached only ~17 of 358
// production symbols in the first 10 minutes.
//
// A warm 1M did not make intraday charts fast. Measured on production
// 2026-12-04 on symbols already warmed to 1M: the first 4H read still took
// 1.2-2.5 s and the first 1W read 0.75-1.4 s, while 1D/1H/30m/15m/5m/1m took
// 90-460 ms. The cost is the first intraday read of a symbol (whichever
// interval: a first 2H read took ~1.8 s, the 4H right after it ~330 ms), and
// it stayed paid: 10+ minutes later the same 4H reads took 73-230 ms. So,
// between the shallow and the deep 1M stages, every symbol gets one 4H read
// and one 1W read at the depth of the chart's first load.
//
// After that deploy (production 2026-12-04) the warmed 4H took 0.19-0.43 s and
// 1W 0.07-0.09 s, but each interval turned out to be built separately: on
// 4H-warmed symbols the first isolated 2H read still took 1.1-1.7 s, 1H
// 0.77-1.72 s, 30m 0.73-1.44 s and 15m ~0.88 s (5m 0.53 s; 1m/3m/1D under
// 0.4 s). Building those for all 358 symbols costs ~5 s of the history slot
// each, so the 1H/30m/15m/2H stages cover only priority symbols: watchlists,
// symbols users opened, and currencies and metals.
//
// Indicators that ask for daily bars read them on their own: 100-170 ms of the
// first computation of a symbol (production 2026-12-22). One deep daily read
// per symbol keeps them in the Go cache, which answers every later cursor
// inside it (marketfeed.PageFromLatest).
//
// Days, weeks and months of US stocks are built from half hours (stock_days.go),
// so nobody reads the broker's own 1D and 1W of a stock: every stock gets its
// newest 5,000 half hours instead, and stocks users follow or opened get their
// whole history.
const (
	// warmMonthlyStep bounds one warm read, so a user read waits behind at
	// most one step.
	warmMonthlyStep = 24
	// warmShallowBars is the first stage: the 60-bar 1M first load, rounded up
	// to whole steps.
	warmShallowBars = 72
	// warmMonthlyMaxBars is the deep 1M stage (20 years of M1).
	warmMonthlyMaxBars = 240
	// warmIntradayBars and warmWeeklyBars are the chart's first-load windows
	// for 4H and 1W (frontend historyPolicy INITIAL_BARS), read in one step.
	warmIntradayBars = 400
	warmWeeklyBars   = 100
	// warmDailyBars holds the 501 daily bars before the longest chart window
	// indicators run on (1,200 4H bars, about 200 days).
	warmDailyBars    = 800
	warmHourlyBars   = 600
	warm30MinuteBars = 720
	warm15MinuteBars = 900
	warm2HourBars    = 500
	// FXCM's server answers slowly: 90 daily bars of a symbol nobody opened
	// took 0.6-1.7 s and 1,200 of them 4-8 s (production 2026-12-22). These are
	// the days the symbol details read and the first load of a 1H chart.
	warmFXCMDailyBars  = 1200
	warmFXCMHourlyBars = 600
	// warmIdleGrace is how long after a user read reached MT5 a warm read may
	// start. It keeps the warmer out of bursts (older pages while scrolling)
	// and stays below the 3 s latest-bars refresh of 1m charts, which would
	// otherwise starve it.
	warmIdleGrace = 2 * time.Second
	warmIdlePoll  = 250 * time.Millisecond
	// warmShortReadConfirmations bounds how often a short read is repeated
	// while MT5 may still be downloading older bars.
	warmShortReadConfirmations = 2
	// warmRetryAfter is when a symbol whose warm read failed is tried again.
	warmRetryAfter = time.Hour
	// warmPassInterval re-reads the symbol sources after a full pass.
	warmPassInterval = 15 * time.Minute
	// maxOpenedSymbols bounds the symbols remembered from user reads.
	maxOpenedSymbols = 512
)

// warmStage warms every symbol's `timeframe` series to `bars`, `step` bars
// deeper per read. A priorityOnly stage warms only priority symbols
// (warmCandidates).
type warmStage struct {
	timeframe    string
	bars         int
	step         int
	priorityOnly bool
	symbols      warmSymbols
	// sessions reads every regular session of a stock (fillStockDays).
	sessions bool
}

// warmSymbols limits a stage to US stocks or to everything else.
type warmSymbols int

const (
	warmEverySymbol warmSymbols = iota
	warmStocks
	warmNotStocks
)

func (symbols warmSymbols) include(item Symbol) bool {
	return symbols == warmEverySymbol || usStock(item) == (symbols == warmStocks)
}

// warmStockSessions keys the sessions stage in historyWarmState.
const warmStockSessions = "sessions"

// warmStagesOf are the stages of a feed. They run in order; each covers every
// symbol before the next starts.
func warmStagesOf(feed string) []warmStage {
	if feed == "fxcm" {
		return fxcmWarmStages
	}
	return warmStages
}

var fxcmWarmStages = []warmStage{
	{timeframe: "1D", bars: warmFXCMDailyBars, step: warmFXCMDailyBars},
	{timeframe: "1H", bars: warmFXCMHourlyBars, step: warmFXCMHourlyBars},
}

var warmStages = []warmStage{
	{timeframe: "1M", bars: warmShallowBars, step: warmMonthlyStep},
	{timeframe: "1D", bars: warmDailyBars, step: warmDailyBars, symbols: warmNotStocks},
	{timeframe: stockSourceTimeframe, bars: marketfeed.MaxHistoryLimit, step: marketfeed.MaxHistoryLimit, symbols: warmStocks},
	{timeframe: "4H", bars: warmIntradayBars, step: warmIntradayBars},
	{timeframe: "1W", bars: warmWeeklyBars, step: warmWeeklyBars, symbols: warmNotStocks},
	// The terminal needs a stock's old M1 bars before it can build old half hours.
	{timeframe: "1M", bars: warmMonthlyMaxBars, step: warmMonthlyStep, priorityOnly: true, symbols: warmStocks},
	{timeframe: warmStockSessions, bars: 1, priorityOnly: true, symbols: warmStocks, sessions: true},
	{timeframe: "1H", bars: warmHourlyBars, step: warmHourlyBars, priorityOnly: true},
	{timeframe: "30m", bars: warm30MinuteBars, step: warm30MinuteBars, priorityOnly: true},
	{timeframe: "15m", bars: warm15MinuteBars, step: warm15MinuteBars, priorityOnly: true},
	{timeframe: "2H", bars: warm2HourBars, step: warm2HourBars, priorityOnly: true},
	{timeframe: "1M", bars: warmMonthlyMaxBars, step: warmMonthlyStep},
}

// WarmSymbolSource lists symbols users follow (for example every saved
// watchlist). They are warmed first.
type WarmSymbolSource func(ctx context.Context) ([]string, error)

// WarmSymbolsOf keeps the followed symbols whose app id starts with `prefix`
// ("FXCM:"), in the feed's own spelling.
func WarmSymbolsOf(prefix string, source WarmSymbolSource) WarmSymbolSource {
	if source == nil {
		return nil
	}
	return func(ctx context.Context) ([]string, error) {
		followed, err := source(ctx)
		out := make([]string, 0, len(followed))
		for _, symbol := range followed {
			if name, ok := strings.CutPrefix(marketfeed.NormalizeSymbol(symbol), prefix); ok && name != "" {
				out = append(out, name)
			}
		}
		return out, err
	}
}

type historyWarmState struct {
	// depth: bars a series (warmSeriesKey) is warmed to.
	depth map[string]int
	// exhausted: MT5 has no older bars for the series.
	exhausted map[string]struct{}
	// failed: symbols whose last warm read failed (any timeframe).
	failed map[string]time.Time
}

func warmSeriesKey(symbol, timeframe string) string {
	return timeframe + ":" + symbol
}

func newHistoryWarmState() historyWarmState {
	return historyWarmState{
		depth:     map[string]int{},
		exhausted: map[string]struct{}{},
		failed:    map[string]time.Time{},
	}
}

func (state historyWarmState) needs(symbol string, stage warmStage) bool {
	key := warmSeriesKey(symbol, stage.timeframe)
	if _, ok := state.exhausted[key]; ok {
		return false
	}
	if at, ok := state.failed[symbol]; ok && time.Since(at) < warmRetryAfter {
		return false
	}
	return state.depth[key] < stage.bars
}

type openedSymbol struct {
	symbol string
	at     time.Time
}

// warmResult is what one warmSymbol call proved.
type warmResult struct {
	ok        bool
	depth     int
	exhausted bool
}

// StartHistoryWarmer warms the feed's history in the background until ctx ends.
// Each symbol is warmed once per process; a restart re-reads them, which costs
// almost nothing once the terminal holds their history.
func (s *Service) StartHistoryWarmer(ctx context.Context, source WarmSymbolSource) {
	if !s.cfg.Enabled {
		return
	}
	go s.runHistoryWarmer(ctx, source, warmPassInterval)
}

func (s *Service) runHistoryWarmer(ctx context.Context, source WarmSymbolSource, passInterval time.Duration) {
	state := newHistoryWarmState()
	for {
		followed := s.followedWarmSymbols(ctx, source)
		for _, stage := range warmStagesOf(s.cfg.Feed) {
			warmed := 0
			for {
				// Re-rank after every symbol: a symbol a user just opened, or
				// Market Watch, goes ahead of the rest of the catalog.
				candidates := s.warmCandidates(followed, state, stage)
				if len(candidates) == 0 || ctx.Err() != nil {
					break
				}
				symbol := candidates[0]
				key := warmSeriesKey(symbol, stage.timeframe)
				warm := s.warmSeries
				if stage.sessions {
					warm = s.warmSessions
				}
				result := warm(ctx, symbol, stage, state.depth[key])
				if ctx.Err() != nil {
					return
				}
				if !result.ok {
					state.failed[symbol] = time.Now()
					continue
				}
				delete(state.failed, symbol)
				state.depth[key] = result.depth
				if result.exhausted {
					state.exhausted[key] = struct{}{}
				}
				warmed++
			}
			if warmed > 0 {
				log.Info().Int("symbols", warmed).Str("timeframe", stage.timeframe).
					Int("bars", stage.bars).Str("feed", s.cfg.Feed).Msg("warmed bridge history")
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(passInterval):
		}
	}
}

func (s *Service) followedWarmSymbols(ctx context.Context, source WarmSymbolSource) []string {
	if source == nil {
		return nil
	}
	listed, err := source(ctx)
	if err != nil {
		log.Warn().Err(err).Str("feed", s.cfg.Feed).Msg("list symbols to warm bridge history")
		return nil
	}
	return listed
}

// warmCandidates orders catalog symbols that still need `stage`: followed
// symbols, then opened symbols (newest first), then Market Watch, then the
// rest of the catalog by asset class (warmClassRank). A priorityOnly stage
// keeps followed and opened symbols and, from the catalog, only currencies and
// metals. Symbols outside the catalog (another broker's names) are skipped.
func (s *Service) warmCandidates(followed []string, state historyWarmState, stage warmStage) []string {
	s.mu.RLock()
	catalog := append([]Symbol(nil), s.symbols...)
	opened := make([]openedSymbol, 0, len(s.openedSymbols))
	for symbol, at := range s.openedSymbols {
		opened = append(opened, openedSymbol{symbol: symbol, at: at})
	}
	s.mu.RUnlock()
	if len(catalog) == 0 {
		return nil
	}
	sort.Slice(opened, func(i, j int) bool { return opened[i].at.After(opened[j].at) })
	ranked := append([]Symbol(nil), catalog...)
	sort.SliceStable(ranked, func(i, j int) bool {
		if ranked[i].Visible != ranked[j].Visible {
			return ranked[i].Visible
		}
		return warmClassRank(ranked[i].Path) < warmClassRank(ranked[j].Path)
	})

	inCatalog := make(map[string]struct{}, len(catalog))
	for _, item := range catalog {
		if stage.symbols.include(item) {
			inCatalog[marketfeed.NormalizeSymbol(item.Name)] = struct{}{}
		}
	}
	seen := map[string]struct{}{}
	out := []string{}
	add := func(raw string) {
		symbol := resolveCatalogSymbolLocked(raw, catalog)
		if _, ok := inCatalog[symbol]; !ok {
			return
		}
		if _, ok := seen[symbol]; ok {
			return
		}
		seen[symbol] = struct{}{}
		if state.needs(symbol, stage) {
			out = append(out, symbol)
		}
	}
	for _, symbol := range followed {
		add(symbol)
	}
	for _, item := range opened {
		add(item.symbol)
	}
	for _, item := range ranked {
		if stage.priorityOnly && warmClassRank(item.Path) != 0 {
			continue
		}
		add(item.Name)
	}
	return out
}

// warmClassRank orders the catalog by the asset class in the folders of the
// broker's symbol path (e.g. `Standard\Forex\EURUSDm`): currencies and metals,
// indices, commodities, crypto, stocks, then indicator-only rates
// (`Forex_Indicator`) and anything else.
func warmClassRank(path string) int {
	segments := strings.FieldsFunc(strings.ToLower(path), func(r rune) bool { return r == '\\' || r == '/' })
	class := ""
	if len(segments) >= 2 {
		class = strings.Join(segments[:len(segments)-1], "/")
	}
	switch {
	case strings.Contains(class, "indicator"):
		return 6
	case strings.Contains(class, "forex"), strings.Contains(class, "fx"),
		strings.Contains(class, "metal"):
		return 0
	case strings.Contains(class, "indic"), strings.Contains(class, "idx"):
		return 1
	case strings.Contains(class, "energ"), strings.Contains(class, "commod"):
		return 2
	case strings.Contains(class, "crypto"):
		return 3
	case strings.Contains(class, "stock"), strings.Contains(class, "share"),
		strings.Contains(class, "equit"):
		return 4
	default:
		return 5
	}
}

// warmSeries reads the symbol's `stage.timeframe` history from `depth` bars
// deeper, one step at a time, until `stage.bars` or until MT5 has no older
// bars.
func (s *Service) warmSeries(ctx context.Context, symbol string, stage warmStage, depth int) warmResult {
	previous := -1
	confirmations := 0
	result := warmResult{ok: true, depth: depth}
	limit := depth + stage.step
	if depth > 0 {
		limit = depth - depth%stage.step + stage.step
	}
	for limit <= stage.bars {
		if !s.waitHistoryIdle(ctx) {
			return warmResult{}
		}
		msg, err := s.requestHistory(ctx, symbol, stage.timeframe, limit, 0, 0, false)
		if err != nil || msg.Error != "" {
			if ctx.Err() == nil {
				reason := msg.Error
				if err != nil {
					reason = err.Error()
				}
				log.Debug().Str("symbol", symbol).Str("timeframe", stage.timeframe).
					Int("limit", limit).Str("error", reason).
					Str("feed", s.cfg.Feed).Msg("warm bridge history")
			}
			return warmResult{}
		}
		got := len(msg.Candles)
		if got >= limit {
			previous, confirmations = got, 0
			result.depth = limit
			limit += stage.step
			continue
		}
		// Fewer bars than asked: the start of history, or MT5 still downloading.
		// The same depth read again without growth means the start.
		if got == previous || confirmations >= warmShortReadConfirmations {
			result.depth = got
			result.exhausted = true
			return result
		}
		previous = got
		confirmations++
	}
	return result
}

// warmSessions reads a stock's regular sessions back to the start of history.
func (s *Service) warmSessions(ctx context.Context, symbol string, stage warmStage, _ int) warmResult {
	if !s.waitHistoryIdle(ctx) {
		return warmResult{}
	}
	if series, _ := s.refreshStockDays(ctx, symbol, false); !series.known() {
		return warmResult{}
	}
	if err := s.fillStockDays(ctx, symbol, func([]Candle) bool { return false }); err != nil {
		if ctx.Err() == nil {
			log.Debug().Err(err).Str("symbol", symbol).Str("feed", s.cfg.Feed).Msg("warm stock sessions")
		}
		return warmResult{}
	}
	return warmResult{ok: true, depth: stage.bars, exhausted: true}
}

// waitHistoryIdle blocks until no history read runs or waits, no background
// fill is pending and no user read reached MT5 for warmIdleGrace. It returns
// false when ctx ends.
func (s *Service) waitHistoryIdle(ctx context.Context) bool {
	for {
		s.mu.RLock()
		idle := s.connected &&
			len(s.historySlots) == 0 &&
			len(s.historyFlights) == 0 &&
			len(s.backgroundRefresh) == 0 &&
			time.Since(s.lastUserHistoryAt) >= warmIdleGrace
		s.mu.RUnlock()
		if idle {
			return true
		}
		select {
		case <-ctx.Done():
			return false
		case <-time.After(warmIdlePoll):
		}
	}
}

// noteHistoryOpened remembers a symbol a user read, so the warmer reaches it
// before the rest of the catalog.
func (s *Service) noteHistoryOpened(symbol string) {
	if symbol == "" {
		return
	}
	now := time.Now()
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ok := s.openedSymbols[symbol]; !ok && len(s.openedSymbols) >= maxOpenedSymbols {
		oldest, oldestAt := "", now
		for name, at := range s.openedSymbols {
			if at.Before(oldestAt) {
				oldest, oldestAt = name, at
			}
		}
		delete(s.openedSymbols, oldest)
	}
	s.openedSymbols[symbol] = now
}

// noteUserHistoryRequest records that a user read is about to reach MT5; warm
// reads wait warmIdleGrace after it.
func (s *Service) noteUserHistoryRequest() {
	s.mu.Lock()
	s.lastUserHistoryAt = time.Now()
	s.mu.Unlock()
}
