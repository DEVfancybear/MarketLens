package main

import (
	"context"
	"fmt"
	stdlog "log"
	"os"
	"os/signal"
	"syscall"

	"github.com/marketlens/backend/internal/alerts"
	"github.com/marketlens/backend/internal/alertworker"
	"github.com/marketlens/backend/internal/auth"
	"github.com/marketlens/backend/internal/binancestream"
	"github.com/marketlens/backend/internal/brokerfeed"
	"github.com/marketlens/backend/internal/config"
	"github.com/marketlens/backend/internal/db"
	"github.com/marketlens/backend/internal/db/gen"
	"github.com/marketlens/backend/internal/drawings"
	"github.com/marketlens/backend/internal/execution"
	"github.com/marketlens/backend/internal/httpserver"
	"github.com/marketlens/backend/internal/indicators"
	"github.com/marketlens/backend/internal/journal"
	"github.com/marketlens/backend/internal/layouts"
	"github.com/marketlens/backend/internal/marketfeed"
	"github.com/marketlens/backend/internal/pineruntime"
	"github.com/marketlens/backend/internal/pinescripts"
	"github.com/marketlens/backend/internal/replay"
	"github.com/marketlens/backend/internal/settings"
	"github.com/marketlens/backend/internal/simtrading"
	objectstorage "github.com/marketlens/backend/internal/storage"
	"github.com/marketlens/backend/internal/tradeauth"
	"github.com/marketlens/backend/internal/users"
	"github.com/marketlens/backend/internal/watchlists"
	"github.com/marketlens/backend/internal/workspace"
	"github.com/rs/zerolog/log"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		stdlog.Fatalf("config error: %v", err)
	}

	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()

	alertScheduler := alertworker.New(alertworker.Config{
		Enabled: cfg.AlertEvaluatorEnabled, URL: cfg.AlertEvaluatorURL,
		Secret: cfg.PushWorkerSecret, Interval: cfg.AlertEvaluatorInterval,
		Timeout: cfg.AlertEvaluatorTimeout,
	})
	alertScheduler.Start(ctx)

	mt5Service := brokerfeed.NewService(brokerfeed.Config{
		Enabled:        cfg.MT5StreamAPIEnabled,
		BridgeURL:      cfg.MT5BridgeWSURL,
		DialTimeout:    cfg.MT5BridgeDialTimeout,
		ReadLimitBytes: cfg.MT5BridgeReadLimitBytes,
		ReconnectMin:   cfg.MT5BridgeReconnectMin,
		ReconnectMax:   cfg.MT5BridgeReconnectMax,
		// Replay MT5 ticks missed across an API restart or bridge reconnect.
		OnTickBackfill: alertScheduler.Kick,
	})
	mt5Service.Start(ctx)
	mt5Handler := brokerfeed.NewHandler(mt5Service)

	// FXCM: the same broker service as MT5 on the FXCM sidecar
	// (bridge/fxcm_stream), under /fxcm with "FXCM:<NAME>" ids.
	fxcmService := brokerfeed.NewService(brokerfeed.Config{
		Feed:           "fxcm",
		Label:          "FXCM",
		Enabled:        cfg.FXCMFeedEnabled,
		BridgeURL:      cfg.FXCMBridgeWSURL,
		DialTimeout:    cfg.MT5BridgeDialTimeout,
		ReadLimitBytes: cfg.MT5BridgeReadLimitBytes,
		ReconnectMin:   cfg.MT5BridgeReconnectMin,
		ReconnectMax:   cfg.MT5BridgeReconnectMax,
		// The sidecar reads history on FXCM_HISTORY_WORKERS workers.
		HistoryConcurrency: cfg.FXCMHistoryWorkers,
		OnTickBackfill:     alertScheduler.Kick,
	})
	fxcmService.Start(ctx)

	// OANDA: the same broker service on the OANDA sidecar (bridge/oanda_stream,
	// v20 API with the account's token), under /oanda with "OANDA:<NAME>" ids.
	oandaService := brokerfeed.NewService(brokerfeed.Config{
		Feed:           "oanda",
		Label:          "OANDA",
		Enabled:        cfg.OANDAFeedEnabled,
		BridgeURL:      cfg.OANDABridgeWSURL,
		DialTimeout:    cfg.MT5BridgeDialTimeout,
		ReadLimitBytes: cfg.MT5BridgeReadLimitBytes,
		ReconnectMin:   cfg.MT5BridgeReconnectMin,
		ReconnectMax:   cfg.MT5BridgeReconnectMax,
		// The sidecar reads history on OANDA_HISTORY_WORKERS workers.
		HistoryConcurrency: cfg.OANDAHistoryWorkers,
		OnTickBackfill:     alertScheduler.Kick,
	})
	oandaService.Start(ctx)

	// Binance spot: same contract as MT5 under /binance, one upstream stream
	// shared by every user, ticks retained and backfilled for alerts.
	binanceService := binancestream.NewService(binancestream.Config{
		Enabled:        cfg.BinanceFeedEnabled,
		RESTURL:        cfg.BinanceRESTURL,
		WSURL:          cfg.BinanceStreamURL,
		QuoteAssets:    binancestream.ParseQuoteAssets(cfg.BinanceQuoteAssets),
		OnTickBackfill: alertScheduler.Kick,
	})
	binanceService.Start(ctx)
	// Binance USDⓈ-M perpetuals: the same service code on the futures market,
	// under /binance-futures with "BINANCE:<PAIR>.P" ids.
	binanceFuturesService := binancestream.NewService(binancestream.Config{
		Enabled:        cfg.BinanceFuturesEnabled,
		Market:         binancestream.USDMFutures,
		RESTURL:        cfg.BinanceFuturesRESTURL,
		WSURL:          cfg.BinanceFuturesStreamURL,
		QuoteAssets:    binancestream.ParseQuoteAssets(cfg.BinanceFuturesQuoteAssets),
		OnTickBackfill: alertScheduler.Kick,
	})
	binanceFuturesService.Start(ctx)
	marketHandlers := []*marketfeed.Handler{mt5Handler}
	if cfg.BinanceFeedEnabled {
		marketHandlers = append(marketHandlers, binancestream.NewHandler(binanceService))
	}
	if cfg.BinanceFuturesEnabled {
		marketHandlers = append(marketHandlers, binancestream.NewHandler(binanceFuturesService))
	}
	if cfg.FXCMFeedEnabled {
		marketHandlers = append(marketHandlers, brokerfeed.NewFeedHandler(fxcmService))
	}
	if cfg.OANDAFeedEnabled {
		marketHandlers = append(marketHandlers, brokerfeed.NewFeedHandler(oandaService))
	}

	// Server-side consumers (alert watcher, Replay, Pine request.security)
	// read any app symbol through one router: "BINANCE:<PAIR>.P" ids go to
	// Binance futures, other "BINANCE:..." ids to spot, "FXCM:..." to FXCM,
	// "OANDA:..." to OANDA,
	// every other id to MT5.
	var routes []marketfeed.Route
	if cfg.BinanceFeedEnabled {
		routes = append(routes, marketfeed.Route{Prefix: binancestream.Prefix, Source: binanceService})
	}
	if cfg.BinanceFuturesEnabled {
		routes = append(routes, marketfeed.Route{
			Prefix: binancestream.Prefix,
			Suffix: binancestream.USDMFutures.Suffix,
			Source: binanceFuturesService,
		})
	}
	if cfg.FXCMFeedEnabled {
		routes = append(routes, marketfeed.Route{Prefix: fxcmPrefix, Source: fxcmService})
	}
	if cfg.OANDAFeedEnabled {
		routes = append(routes, marketfeed.Route{Prefix: oandaPrefix, Source: oandaService})
	}
	markets := marketfeed.NewRouter(mt5Service, routes...)
	pineRuntimeHandler := pineruntime.NewHandler().UseSecurityHistory(feedSecurityHistory{service: markets})
	for _, handler := range marketHandlers {
		handler.UseContextReader(pineRuntimeHandler.PrepareHistoryContext)
	}

	// Connect to Postgres when a URL is configured. In local dev without a DB,
	// the server still boots and /health/ready reports the DB as unconfigured.
	var pool *db.Pool
	if cfg.DatabaseURL != "" {
		pool, err = db.New(ctx, cfg.DatabaseURL)
		if err != nil {
			stdlog.Fatalf("database error: %v", err)
		}
		defer pool.Close()
		log.Info().Msg("connected to database")
	} else {
		log.Warn().Msg("DATABASE_URL not set; starting without a database (readiness will report unconfigured)")
	}

	// Assemble the auth stack only when both a database and a Firebase service
	// account are available. Protected workspace routes use the same middleware
	// and stay unmounted when auth cannot be assembled.
	var authHandler *auth.Handler
	var settingsHandler *settings.Handler
	var watchlistsHandler *watchlists.Handler
	var drawingsHandler *drawings.Handler
	var indicatorsHandler *indicators.Handler
	var pineScriptsHandler *pinescripts.Handler
	var alertsHandler *alerts.Handler
	var layoutsHandler *layouts.Handler
	var workspaceHandler *workspace.Handler
	var replayHandler *replay.Handler
	var journalHandler *journal.Handler
	var simTradingHandler *simtrading.Handler
	var executionHandler *execution.Handler
	var tradeAuthHandler *tradeauth.Handler
	var pineScriptsStore *pinescripts.Repo
	var screenshotSigner objectstorage.Signer
	if cfg.ObjectStorageConfigured() {
		signer, storageErr := objectstorage.NewS3Signer(objectstorage.Config{
			Endpoint: cfg.ObjectStorageEndpoint, Bucket: cfg.ObjectStorageBucket,
			Region: cfg.ObjectStorageRegion, AccessKey: cfg.ObjectStorageAccessKey,
			SecretKey: cfg.ObjectStorageSecretKey, SessionToken: cfg.ObjectStorageSessionToken,
			PathStyle: cfg.ObjectStoragePathStyle,
		})
		if storageErr != nil {
			stdlog.Fatalf("object storage init error: %v", storageErr)
		}
		screenshotSigner = signer
	}
	if pool != nil {
		pineScriptsStore = pinescripts.NewRepo(pool.Pool)
		pineScriptsHandler = pinescripts.NewHandler(pineScriptsStore, nil)
	}
	switch {
	case pool == nil:
		log.Warn().Msg("protected api routes disabled: no database configured")
	case !cfg.FirebaseConfigured():
		log.Warn().Msg("protected api routes disabled: Firebase service account not configured")
	default:
		verifier, verr := auth.NewVerifier(ctx, cfg)
		if verr != nil {
			stdlog.Fatalf("auth init error: %v", verr)
		}
		tokens := auth.NewTokenService(cfg)
		sessions := auth.NewSessionService(auth.NewPgSessionStore(gen.New(pool.Pool)), cfg)
		svc := auth.NewService(verifier, users.NewRepo(pool.Pool), sessions, tokens)
		authHandler = auth.NewHandler(svc, tokens, cfg)

		requireAuth := auth.RequireAuth(tokens)
		requireActiveSession := auth.RequireActiveSession(sessions)
		settingsStore := settings.NewRepo(pool.Pool)
		secretBox, secretErr := settings.NewSecretBox(cfg.AuthJWTSecret)
		if secretErr != nil {
			stdlog.Fatalf("integration settings encryption init error: %v", secretErr)
		}
		settingsHandler = settings.NewHandler(settingsStore, requireAuth).
			WithIntegrations(
				settings.NewIntegrationRepo(pool.Pool), secretBox, cfg.PushWorkerSecret, cfg.ChartTimeZone,
			)
		watchlistsStore := watchlists.NewRepo(pool.Pool)
		watchlistsHandler = watchlists.NewHandler(watchlistsStore, requireAuth)
		drawingsStore := drawings.NewRepo(pool.Pool)
		drawingsHandler = drawings.NewHandler(drawingsStore, requireAuth)
		indicatorsStore := indicators.NewRepo(pool.Pool)
		indicatorsHandler = indicators.NewHandler(indicatorsStore, requireAuth)
		pineScriptsHandler = pinescripts.NewHandler(pineScriptsStore, requireAuth)
		alertsStore := alerts.NewRepo(pool.Pool)
		if alertScheduler.Enabled() && (cfg.MT5StreamAPIEnabled || cfg.BinanceFeedEnabled || cfg.BinanceFuturesEnabled || cfg.FXCMFeedEnabled || cfg.OANDAFeedEnabled) && cfg.AlertTriggerWatchInterval > 0 {
			alertworker.NewWatcher(alertworker.WatcherConfig{
				PollInterval: cfg.AlertTriggerWatchInterval,
			}, markets, alertsStore, alertScheduler).Start(ctx)
		}
		alertsHandler = alerts.NewHandler(alertsStore, requireAuth).WithWorkerTrigger(
			cfg.PushWorkerSecret, secretBox.VerifyDeliveryToken,
		)
		layoutsStore := layouts.NewRepo(pool.Pool)
		layoutsHandler = layouts.NewHandler(layoutsStore, requireAuth)
		workspaceHandler = workspace.NewHandler(settingsStore, watchlistsStore, drawingsStore, indicatorsStore, pineScriptsStore, alertsStore, layoutsStore, requireAuth)
		journalHandler = journal.NewHandler(journal.NewRepo(pool.Pool), screenshotSigner, requireAuth)
		simTradingHandler = simtrading.NewHandler(simtrading.NewRepo(pool.Pool), requireAuth)
		if cfg.ExecutionAdminToken != "" {
			tradeAuthService := tradeauth.NewService(pool.Pool, svc, cfg)
			tradeAuthHandler = tradeauth.NewHandler(
				tradeAuthService,
				requireAuth,
				requireActiveSession,
				cfg,
			)
			executionClient, executionErr := execution.NewClient(
				cfg.ExecutionAdminURL,
				cfg.ExecutionAdminToken,
			)
			if executionErr != nil {
				stdlog.Fatalf("execution gateway client init error: %v", executionErr)
			}
			executionEAProxy, executionEAErr := execution.NewEAProxy(cfg.ExecutionEAURL)
			if executionEAErr != nil {
				stdlog.Fatalf("execution EA proxy init error: %v", executionEAErr)
			}
			executionHandler = execution.NewHandler(
				executionClient,
				requireAuth,
				requireActiveSession,
			).
				WithEAProxy(executionEAProxy)
		} else {
			log.Warn().Msg("execution API routes disabled: EXECUTION_ADMIN_TOKEN not configured")
		}
		if cfg.ReplayEngineEnabled {
			replayStore := replay.NewRepo(pool.Pool)
			replayService := replay.NewService(replayStore, markets, cfg.ReplayMaxBars, cfg.ReplayMaxTracks)
			replayEngine := replay.NewEngine(replayStore, cfg.ReplayDisconnectGrace, cfg.ReplayActorLeaseTTL)
			replayEngine.SetDatasetExtender(replayService)
			if err := replayEngine.Start(ctx); err != nil {
				stdlog.Fatalf("replay engine init error: %v", err)
			}
			replayHandler = replay.NewHandler(replayService, requireAuth, replayEngine)
			replay.NewCleaner(replayStore, cfg.ReplayCleanupInterval, cfg.ReplaySessionRetention, cfg.ReplayDatasetRetention).Start(ctx)
			log.Info().Int("max_bars", cfg.ReplayMaxBars).Int("max_tracks", cfg.ReplayMaxTracks).Msg("backend replay Phase 5 enabled")
		}
		log.Info().Msg("protected api routes enabled")
	}
	// Warm history of watchlist symbols first, then of symbols users opened, then
	// of the rest of the catalog, while no history read runs.
	var followed brokerfeed.WarmSymbolSource
	if pool != nil {
		followed = watchlists.NewRepo(pool.Pool).FollowedSymbols
	}
	if cfg.MT5HistoryWarmEnabled {
		mt5Service.StartHistoryWarmer(ctx, followed)
	}
	if cfg.FXCMHistoryWarmEnabled {
		fxcmService.StartHistoryWarmer(ctx, brokerfeed.WarmSymbolsOf("FXCM:", followed))
	}

	srv := httpserver.New(
		cfg,
		pool,
		authHandler,
		settingsHandler,
		watchlistsHandler,
		drawingsHandler,
		indicatorsHandler,
		pineScriptsHandler,
		alertsHandler,
		layoutsHandler,
		workspaceHandler,
		journalHandler,
		simTradingHandler,
		executionHandler,
		tradeAuthHandler,
		replayHandler,
		marketHandlers,
		pineRuntimeHandler,
	)

	if err := srv.Start(ctx); err != nil {
		stdlog.Fatalf("server error: %v", err)
	}

	fmt.Println("shutdown complete")
}

// fxcmPrefix marks FXCM symbols in app ids ("FXCM:EURUSD"), as TradingView
// names them; the FXCM feed itself speaks the bare names ("EURUSD").
const fxcmPrefix = "FXCM:"

// oandaPrefix marks OANDA symbols in app ids ("OANDA:EURUSD", "OANDA:US30USD"),
// as TradingView names them; the OANDA feed speaks the bare names.
const oandaPrefix = "OANDA:"
