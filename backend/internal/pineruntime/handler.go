package pineruntime

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/gofiber/fiber/v3/middleware/compress"
)

type Handler struct {
	windows batchWindows
	// history feeds request.security with older bars of its timeframe.
	history SecurityHistory
	// historyContext keeps warm-up bars read for historyContextBars.
	historyContext *historyContextCache
	securityCache  *securityCache
	timeout        timeouter
	compileJobs    *runtimeJobGroup[CompileResponse]
	indicatorJobs  *runtimeJobGroup[IndicatorRuntimeResponse]
}

type timeouter interface {
	WithTimeout(context.Context) (context.Context, context.CancelFunc)
}

type runtimeTimeout struct{}

func (runtimeTimeout) WithTimeout(ctx context.Context) (context.Context, context.CancelFunc) {
	return context.WithTimeout(ctx, defaultCompileTimeout)
}

func NewHandler() *Handler {
	timeout := runtimeTimeout{}
	return &Handler{
		historyContext: newHistoryContextCache(),
		timeout:        timeout,
		compileJobs:    newRuntimeJobGroup[CompileResponse](defaultRuntimeCacheEntries, timeout),
		indicatorJobs:  newRuntimeJobGroup[IndicatorRuntimeResponse](defaultRuntimeCacheEntries, timeout),
	}
}

// UseSecurityHistory sets where request.security loads bars older than the
// chart window (see SecurityHistory). Without it only the chart bars are used.
func (h *Handler) UseSecurityHistory(source SecurityHistory) *Handler {
	h.history = source
	h.securityCache = newSecurityCache()
	return h
}

func (h *Handler) Register(router fiber.Router) {
	g := router.Group("/pine-runtime")
	g.Get("/capabilities", h.capabilities)
	g.Post("/meta", h.meta)
	g.Post("/inputs", h.inputs)
	g.Post("/styles", h.styles)
	g.Post("/compile", h.compile)
	router.Get("/indicator-runtime/catalog", h.indicatorCatalog)
	router.Post("/indicator-runtime/definition", h.indicatorDefinition)
	// Compress at the origin too: a CDN can only compress the last hop.
	// Limit this to the chart responses and honor the client's encodings.
	compressPlots := compress.New(compress.Config{Level: compress.LevelBestSpeed})
	router.Post("/indicator-runtime/compute", compressPlots, h.computeIndicator)
	// Large history batches are transfer-bound. Use the normal compression
	// level for those columns while keeping small updates on the fast path.
	compressHistory := compress.New(compress.Config{Level: compress.LevelDefault})
	router.Post("/indicator-runtime/compute-batch", func(c fiber.Ctx) error {
		if len(c.BodyRaw()) >= 6*1024 {
			return compressHistory(c)
		}
		return compressPlots(c)
	}, h.computeIndicatorBatch)
}

func (h *Handler) capabilities(c fiber.Ctx) error {
	return c.JSON(PineRuntimeCapabilities{
		LanguageVersion: 6,
		ExecutionMode:   "closed-bar",
		Supported: []string{
			"series-history", "explicit-v6-booleans", "lazy-logical-operators",
			"if-ternary", "for-for-in-while-break-continue", "user-functions-methods-udts",
			"switch", "tuples", "enums", "varip-on-closed-bars", "function-overloads-defaults",
			"arrays", "ordered-maps", "matrices", "ta", "math", "str", "time", "color",
			"plot-hline-fill", "gradient-fill", "plotshape-plotchar-plotarrow", "line-box-label-linefill-polyline", "table",
			"plotcandle-plotbar-barcolor-bgcolor", "force-overlay", "indicator-timeframe",
		},
		Partial: []string{
			"request.security-current-symbol", "request.security-gaps-lookahead", "type-qualifier-validation", "alerts-declarations",
		},
		EngineRequired: []string{
			"realtime-rollback", "strategy-broker-emulator", "libraries-imports",
			"multi-symbol-external-data", "request.security_lower_tf", "financial-seed-footprint-data",
		},
	})
}

func (h *Handler) indicatorCatalog(c fiber.Ctx) error {
	response, err := builtInIndicatorCatalog()
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(IndicatorCatalogResponse{
			Indicators: []IndicatorDefinition{},
			Errors:     []RuntimeError{{Message: err.Error()}},
		})
	}
	response.GzipRequests = true
	response.CandleDeltas = true
	response.MaxCandles = maxCompileCandles
	return c.JSON(response)
}

func (h *Handler) indicatorDefinition(c fiber.Ctx) error {
	var req IndicatorDefinitionRequest
	if err := json.Unmarshal(c.Body(), &req); err != nil {
		return fiber.NewError(fiber.StatusBadRequest, "invalid request body")
	}
	definition, err := indicatorDefinition(req)
	if err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(IndicatorDefinitionResponse{
			Errors: []RuntimeError{{Message: err.Error()}},
		})
	}
	return c.JSON(IndicatorDefinitionResponse{
		Definition: definition,
		Errors:     []RuntimeError{},
	})
}

func (h *Handler) meta(c fiber.Ctx) error {
	var req MetaRequest
	if err := json.Unmarshal(c.Body(), &req); err != nil {
		return fiber.NewError(fiber.StatusBadRequest, "invalid request body")
	}
	meta := ExtractMeta(req.SourceCode)
	return c.JSON(MetaResponse{
		Name:       meta.Name,
		ShortTitle: meta.ShortTitle,
		Overlay:    meta.Overlay,
		Timeframe:  meta.Timeframe,
		Version:    meta.Version,
		Properties: meta.Properties,
		Errors:     []RuntimeError{},
	})
}

func (h *Handler) inputs(c fiber.Ctx) error {
	var req InputsRequest
	if err := json.Unmarshal(c.Body(), &req); err != nil {
		return fiber.NewError(fiber.StatusBadRequest, "invalid request body")
	}
	return c.JSON(InputsResponse{Inputs: ExtractInputs(req.SourceCode), Errors: []RuntimeError{}})
}

func (h *Handler) styles(c fiber.Ctx) error {
	var req StylesRequest
	if err := json.Unmarshal(c.Body(), &req); err != nil {
		return fiber.NewError(fiber.StatusBadRequest, "invalid request body")
	}
	return c.JSON(StylesResponse{Styles: ExtractStyles(req.SourceCode), Errors: []RuntimeError{}})
}

func (h *Handler) compile(c fiber.Ctx) error {
	var req CompileRequest
	if err := json.Unmarshal(c.Body(), &req); err != nil {
		return fiber.NewError(fiber.StatusBadRequest, "invalid request body")
	}
	ctx, cancel := h.timeout.WithTimeout(c.Context())
	defer cancel()

	key, err := compileRuntimeKey(req)
	if err != nil {
		return fiber.NewError(fiber.StatusBadRequest, "invalid runtime properties")
	}
	canonical := req
	canonical.ScriptID = ""
	response, err := h.compileJobs.Do(ctx, key, func(jobCtx context.Context) (CompileResponse, error) {
		response := Compile(h.securityContext(jobCtx), canonical)
		return response, jobCtx.Err()
	})
	if err != nil {
		return c.Status(runtimeErrorStatus(err)).JSON(CompileResponse{
			Meta: ExtractMeta(req.SourceCode),
			Result: IndicatorResult{
				ID:     req.ScriptID,
				Series: []IndicatorSeries{},
			},
			Errors: []RuntimeError{{Message: err.Error()}},
		})
	}
	response.Result.ID = runtimeResultID(req.ScriptID, "custom")
	return c.JSON(response)
}

// Include decode, feed, calculation (including queueing) and JSON encoding
// in the server measurement. Network transfer and OPTIONS are separate.
func writeIndicatorResponse(c fiber.Ctx, body any, start, decoded, prepared time.Time) error {
	computed := time.Now()
	err := c.JSON(body)
	end := time.Now()
	ms := func(d time.Duration) float64 { return float64(d) / float64(time.Millisecond) }
	c.Set("Server-Timing", fmt.Sprintf("total;dur=%.2f, decode;dur=%.2f, prepare;dur=%.2f, runtime;dur=%.2f, encode;dur=%.2f",
		ms(end.Sub(start)), ms(decoded.Sub(start)), ms(prepared.Sub(decoded)), ms(computed.Sub(prepared)), ms(end.Sub(computed))))
	return err
}

func (h *Handler) computeIndicator(c fiber.Ctx) error {
	start := time.Now()
	var req IndicatorRuntimeRequest
	if err := json.Unmarshal(c.Body(), &req); err != nil {
		return fiber.NewError(fiber.StatusBadRequest, "invalid request body")
	}
	decoded := time.Now()
	if err := validateReplayCutoff(req.ReplayCutoff); err != nil {
		return fiber.NewError(fiber.StatusBadRequest, "invalid runtime properties")
	}
	ctx, cancel := h.timeout.WithTimeout(c.Context())
	defer cancel()

	warmup := historyContextWindow{candles: req.Candles}
	if req.HistoryContextBars > 0 && indicatorNeedsHistoryContext(req) {
		warmup = h.withHistoryContext(ctx, req.Symbol, req.Timeframe, req.Candles, req.HistoryContextBars)
	}
	req.Candles = warmup.candles
	window, err := indicatorRuntimeCandleWindow(req.Candles, req.ReplayCutoff)
	if err != nil {
		return fiber.NewError(fiber.StatusBadRequest, "invalid runtime properties")
	}
	prepared := time.Now()
	result := h.runIndicator(ctx, req, window)
	result.Result = chartBarsOnly(result.Result, warmup.chartFrom)
	return writeIndicatorResponse(c.Status(result.Status), result.IndicatorRuntimeResponse, start, decoded, prepared)
}

// computeIndicatorBatch computes several indicators over one candle list: a
// chart posts its candles once per update instead of once per indicator. Each
// indicator runs as the same deduplicated, cached job as /compute and reports
// its own status, so one failing indicator does not fail the others.
func (h *Handler) computeIndicatorBatch(c fiber.Ctx) error {
	start := time.Now()
	var req IndicatorRuntimeBatchRequest
	if err := json.Unmarshal(c.Body(), &req); err != nil {
		return fiber.NewError(fiber.StatusBadRequest, "invalid request body")
	}
	if req.CandleDeltas != nil && !req.expandCandles() {
		return fiber.NewError(fiber.StatusBadRequest, "invalid candle deltas")
	}
	decoded := time.Now()
	if len(req.Indicators) == 0 || len(req.Indicators) > maxIndicatorRuntimeBatchItems {
		return fiber.NewError(fiber.StatusBadRequest, "indicators must hold 1 to 32 entries")
	}
	if req.WindowToken != "" && !h.windows.restore(&req) {
		// Never evaluate a partial window on a cache miss.
		return c.JSON(fiber.Map{"retryFullWindow": true})
	}
	window, err := indicatorRuntimeCandleWindow(req.Candles, req.ReplayCutoff)
	if err != nil {
		return fiber.NewError(fiber.StatusBadRequest, "invalid runtime properties")
	}
	ctx, cancel := h.timeout.WithTimeout(c.Context())
	defer cancel()

	// Scripts that depend on older bars share one warm-up window (read once,
	// cached); the others run on the posted candles alone.
	requests := make([]IndicatorRuntimeRequest, len(req.Indicators))
	needsContext := false
	for index, item := range req.Indicators {
		requests[index] = req.indicatorRequest(item)
		if req.HistoryContextBars > 0 && indicatorNeedsHistoryContext(requests[index]) {
			needsContext = true
		}
	}
	warmup := historyContextWindow{candles: req.Candles}
	contextWindow := window
	if needsContext {
		warmup = h.withHistoryContext(ctx, req.Symbol, req.Timeframe, req.Candles, req.HistoryContextBars)
		if warmup.chartFrom > 0 {
			if contextWindow, err = indicatorRuntimeCandleWindow(warmup.candles, req.ReplayCutoff); err != nil {
				return fiber.NewError(fiber.StatusBadRequest, "invalid runtime properties")
			}
		}
	}

	prepared := time.Now()
	results := make([]IndicatorRuntimeBatchResult, len(req.Indicators))
	var wg sync.WaitGroup
	for index, request := range requests {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if warmup.chartFrom > 0 && indicatorNeedsHistoryContext(request) {
				request.Candles = warmup.candles
				result := h.runIndicator(ctx, request, contextWindow)
				result.Result = chartBarsOnly(result.Result, warmup.chartFrom)
				results[index] = result
				return
			}
			results[index] = h.runIndicator(ctx, request, window)
		}()
	}
	wg.Wait()
	response := IndicatorRuntimeBatchResponse{Results: results, WindowToken: h.windows.remember(&req)}
	if req.CompactSeries {
		response.compactBatchColumns(req.Candles, req.PackedSeries, req.Indicators)
	}
	return writeIndicatorResponse(c, response, start, decoded, prepared)
}

// runIndicator runs one indicator job keyed by its candle window and returns
// the response with the HTTP status /compute answers it with.
func (h *Handler) runIndicator(ctx context.Context, req IndicatorRuntimeRequest, window runtimeCandleWindow) IndicatorRuntimeBatchResult {
	failed := func(status int, err error) IndicatorRuntimeBatchResult {
		return IndicatorRuntimeBatchResult{
			Status: status,
			IndicatorRuntimeResponse: IndicatorRuntimeResponse{
				Result:   IndicatorResult{ID: req.IndicatorID, Series: []IndicatorSeries{}},
				Errors:   []RuntimeError{{Message: err.Error()}},
				Warnings: []RuntimeError{},
			},
		}
	}
	key, err := indicatorRuntimeKeyForWindow(req, window)
	if err != nil {
		return failed(fiber.StatusBadRequest, errors.New("invalid runtime properties"))
	}
	canonical := req
	canonical.IndicatorID = ""
	canonical.SourceCode = indicatorSourceCode(req)
	canonical.Config = runtimeConfigForKey(req.Config)
	response, err := h.indicatorJobs.Do(ctx, key, func(jobCtx context.Context) (IndicatorRuntimeResponse, error) {
		response := ComputeIndicatorRuntime(h.securityContext(jobCtx), canonical)
		return response, jobCtx.Err()
	})
	if err != nil {
		return failed(runtimeErrorStatus(err), err)
	}
	response.Result.ID = runtimeResultID(req.IndicatorID, "indicator")
	return IndicatorRuntimeBatchResult{Status: fiber.StatusOK, IndicatorRuntimeResponse: response}
}

func runtimeResultID(value, fallback string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return fallback
	}
	return value
}

func runtimeErrorStatus(err error) int {
	if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
		return fiber.StatusRequestTimeout
	}
	if errors.Is(err, errRuntimeQueueFull) {
		return fiber.StatusServiceUnavailable
	}
	return fiber.StatusInternalServerError
}
