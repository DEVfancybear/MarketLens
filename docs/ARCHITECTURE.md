# Architecture

Last updated: 2026-12-03. Source code is authoritative; this page is a map.

## System

MarketLens is a bilingual trading workspace (charting, replay, alerts, journaling, analytics, risk
controls, multi-account MT5 execution) built as a monorepo:

```text
.github/workflows/ci.yml     CI: frontend, Go, Rust, Windows backend artifact
frontend/                    Next.js app (Vercel; vercel.json puts the page's function in Hong Kong)
backend/
  cmd/api                    Go HTTP API / BFF
  cmd/migrate                Forward-only PostgreSQL migrations (embedded)
  cmd/mt5-stream             MT5 market-data consumer
  internal/                  Go domain, repository and HTTP packages
  internal/marketfeed        Shared market-feed contract (types, tick hub, HTTP/WS handler,
                             candle/coverage helpers, prefix router) for brokerfeed + binancestream
  internal/brokerfeed        Broker sidecar feed (MT5, FXCM, OANDA): one Service per sidecar with the
                             caches, coverage, freshness, single-flight reads, tick backfill;
                             Config.Feed names it (/mt5, /fxcm, /oanda); warmer.go runs for MT5 and FXCM
  internal/binancestream     Binance feed, one Service per market: spot and USDⓈ-M perpetuals
                             (REST klines/aggTrades + one combined stream each; market.go)
  migrations/                SQL schema history
  execution/                 Rust workspace: domain, engine, adapters, gateway, mt5-vm-agent
  bridge/mt5_ea              Common MT5 Expert Advisor (broker-neutral)
  bridge/feed_protocol.py    Broker bridge protocol shared by every sidecar (freshness proof,
                             cursor/Go-to history shaping, message builders; Python 3.7-safe)
  bridge/feed_workers.py     Priority worker pool shared by every sidecar (tick > control >
                             history; N workers: MT5 1, FXCM FXCM_HISTORY_WORKERS=4)
  bridge/mt5_stream          Python MT5 market-data sidecar (ws://127.0.0.1:8765)
  bridge/feed_server.py      WebSocket side shared by the non-MT5 sidecars (FeedBridge: catalog,
                             stream.set, history/backfill on the worker pool, tick flush)
  bridge/fxcm_stream         Python FXCM sidecar, ForexConnect on Python 3.7 (ws://127.0.0.1:8766)
  bridge/oanda_stream        Python OANDA sidecar, v20 REST + pricing stream (ws://127.0.0.1:8767)
  bridge/mt5_session         MT5 session helper
  bridge/mt5_vm              Managed MT5 worker helpers (TEMPORARILY DISABLED in production runner)
  docs/                      API, AUTH, CONFIGURATION, DATABASE, backend ARCHITECTURE
build-production.ps1         Builds Go/Rust artifacts and MT5 Python venv
run-backend-production.ps1   Canonical production runner (pull, build, migrate, restart, health)
docs/                        Project memory (this folder)
```

## Technology stack

- Frontend: Next.js 16, React 19, TypeScript strict, Jotai atoms, Lightweight Charts 5.
- React Compiler (`reactCompiler` + `experimental.turbopackRustReactCompiler` in
  `frontend/next.config.mjs`: the Rust port inside Turbopack, no Babel plugin; existing
  useMemo/useCallback guarantees kept): every
  component and hook is compiled, the chart hosts included: `PriceChart`, `DrawingLayer` and
  `AlertOverlay` measure chart coordinates outside render (layout effects, viewport version
  subscription) into `createChartValueStore` stores that their render reads.
  Render code must not read mutable module state (symbol registry, `get*State()`): use
  `useMarketSymbol` / `useMarketSymbols` + `findMarketSymbol`. Checkers and rules:
  `.claude/skills/marketlens-lessons/references/react-compiler.md`.
- Backend: Go API, PostgreSQL, Rust execution gateway, Python + MetaTrader5 package, MQL5 EA.
- Auth: Firebase identity exchanged for backend sessions; Firebase push notifications.

## State management and data flow (frontend)

State lives in Jotai stores under `frontend/src/store/` (`chartStore`, `alertStore`,
`marketDataStore`, ...). Authenticated resources (replay, watchlists, drawings, indicators, alerts,
journal, layouts, trade) are owned by the Go backend; localStorage is only an anonymous/cache
fallback. Details: [frontend/docs/ARCHITECTURE.md](../frontend/docs/ARCHITECTURE.md).

```text
MarketDataService -> providers (BackendFeedProvider per Go API feed: MT5, FXCM, OANDA,
                     Binance; legacy TwelveData adapter)
  -> marketDataStore -> useMarketData() -> chartStore.candlesAtom -> useChartSeries() -> PriceChart
```

`services/market-data/candleSeries.ts` owns normalization, merge, realtime upsert and gap detection.

Chart overlays (drawings, alerts, trade levels, replay picker, drawing toolbars) read the chart
through `ChartContext`. Its value stays the same across candle ticks: `ctx.candles` is a live
getter and `ctx.candlesStore` publishes each new candle array. Subscribe with
`useChartCandles(selector)`, which re-renders only when the selector result changes (for
example `AlertOverlay` uses the last close; `DrawingLayer` re-renders only when a drawing reads
candle values or the bars change). Read `ctx.candles` at event time. The viewport version is a
separate store (`useChartCtx({ viewport })`). PriceChart's memoized pieces live in their own
files: `IndicatorPaneChrome` (pane legends and buttons) and `CurrentPriceMarker`.

Quote daily change (watchlist Chg/Chg%): MT5 ticks arrive without a change;
`MarketDataService.applyDailyChange` sets `change = last - previous D1 close` from a cached
reference (`services/market-data/dailyChange.ts`, loaded through `HistoricalDataService`).
Watchlist display preferences (`store/watchlistDisplay.ts`) are per browser; lists stay
backend-owned (`store/watchlistStore.ts`). A read-only boot copy of the last server answer
(`store/watchlistBootCache.ts`, localStorage, keyed by Firebase uid) is painted at mount so
rows and their quote stream start before Firebase, `/auth/session` and `/sync/bootstrap`;
remote sync is off while it is on screen (`watchlistBootCacheOwnerAtom`), the bootstrap
answer replaces it, and no account / another account / sign-out drops it.
`/auth/session` reuses a valid access cookie of the token's user after a local ID-token
check (`VerifyGoogleTokenSignature`); every other path keeps Firebase's revocation check.

## Indicator runtime

Every indicator (catalog or user Pine source) is computed by the Go backend
(`backend/internal/pineruntime`); the browser only draws the returned series.

```text
PriceChart -> ensureIndicatorRuntimeResult (services/indicatorRuntimeCache.ts)
  -> LatestPerScopeScheduler (one task per indicator scope, newest candles win)
  -> IndicatorRuntimeBatcher (services/indicatorRuntimeBatcher.ts): the calls of one update
     with the same candle array and symbol context -> POST /indicator-runtime/compute-batch
     (candles once, indicators[]; lone call or older backend -> POST /indicator-runtime/compute)
  -> Go handler: candle window normalized + hashed once, one cached/deduplicated job per
     indicator (runtimeJobGroup: 4 workers, LRU 64), per-indicator status in the batch
```

Inside the Go runtime two engines evaluate Pine: a vector evaluator (`expression.go`,
`object_runtime.go`, `compiler.go`) and a per-bar stateful VM (`stateful_*.go`, chosen when a
script needs it). `engine_choice.go` decides: it walks the syntax tree and keeps a script on the vector evaluator, which is
several times faster, only when every part of it is known to give the same result there. What the vector evaluator cannot read
falls back to the VM, and the answer is remembered per source.

The VM's functions come from tables, one per namespace (`builtins_{core,ta,collections,matrix,drawing,plot,request}.go`,
`pine_variables.go`): the parameter list as in TradingView's reference and one Go function. `stateful_builtins.go` binds a call to
its overload once. `limits.go` holds what a script may use (nesting, calls, loops, text, collections, time), because scripts come
from users and share the process. Rules that both engines need live in one
shared helper each: number text (`pine_format.go`: str.tostring / str.format), `display.*`
flags (`pine_display.go`) and time buckets (`trading_calendar.go`: request.security
aggregation, time(tf), ta.vwap's session anchor). The request carries the symbol's exchange
`timezone`, `session` and `weekStart`; empty means the MT5 broker calendar of the bars (UTC
days, Sunday weeks). The browser never sends its chart display zone there.

Status line contract: each returned series may carry `statusLineVisible: false` (hline levels,
drawing objects, plots whose display drops status_line) and `statusLineKey` (linebr segments of
one plot). `IndicatorLegend` reads every output at the crosshair bar
(`indicatorStatusLineValues` in `services/indicatorStyle.ts`) and formats it with the symbol
precision, volume or percent format.

Paint order and fills: both engines return series in TradingView's paint order (fills,
plots, hlines; objects keep their place) and the chart paints them in that order.
fill(hline, hline) is a baselineFill across the pane; fill(plot, plot) is a band
(`fill_band.go`, both engines): one baselineFill series per run of bars with both values,
`band: true`, each point `{value, base, color}`, `bandEndColor` for the colour of the bar after the run (its gradient is `bandEnd`
of the `gradient` series). `fillgaps = true` gives one run whose edges may stand on different bars: `secondEdge` lists the
times of the points that belong to the second plot only. `PineBandFillPrimitive` paints it on an invisible line series.

Colours and bars per chart bar: `bgcolor()` is a series of type `background`, painted by `PineBackgroundPrimitive` on an invisible
line series; `barcolor()` one of type `barcolor` without a chart series: `barColors.ts` gives its colours to the main candles.
`plotcandle()` / `plotbar()` are four consecutive series (`part`: open, high, low, close) of type `candles` / `bars`;
`renderedIndicatorSeries` joins them into one native series. A result arrives after its candles: `PriceChart` writes only the
bars whose colour changed, and all bars once when more than 64 did.

`plotshape()`, `plotchar()` and `plotarrow()` are series of type `marks` (`plot_marks.go`): one point per mark at its price (an arrow's value
is its `base`), the look once in `mark`, marks of bars to come in `mark.ahead`. `PineMarkPrimitive` paints the bars in view on an invisible
line series (geometry in `pineMarkShapes.ts`, icons shared with labels in `pineIcons.ts`). `labels[].mark` of an older backend is still drawn.
`labels[].ahead` and `mark.offset` say how many bars after the script's last bar, or after its own, a label or mark stands: while a fast Replay
draws the bars of a step, `barPlace.ts` counts them from the last bar drawn; `seriesThroughCutoff` does so for the points of a polyline.
`movesWith` (set in the page by `services/lastBarDrawings.ts`, Replay only) marks what a script draws for its last bar alone, recognised by
comparing two answers for different last bars; it stands at the last bar drawn.
The server sends the bars of a Replay step and its cursor as two messages; `replayClientStore` publishes them together, when the cursor is there.
`useChartSeries` gives a chart its bars and its Replay cursor as one frame. When a Replay starts or goes back it keeps the frame shown until the
indicators of the new one are there (0.7 s at most), because an answer that knows later bars may not be drawn.
The room that labels and marks ask for over and under the prices is limited in the chart library itself (`pixelMarginShare`, build-time patch).

`polyline.new()` is one series with `drawing: "polyline"` and a `path` (bars counted from its only point, prices, `curved`, `closed`, `fill`);
`PineDrawingPrimitive` paints it, on the price pane always from a drawing batch.

A gradient `fill()` is a band followed by a series of type `gradient` with the same bars (value and base: the prices of the top and
bottom colour); `renderedIndicatorSeries` joins them.

Labels and tables: `result.labels` and `result.tables` (`table_output.go`) are painted on the canvas. `withTextLayer` adds one last output
per indicator; its series has at most one point, on a bar of the chart, and carries `PineTextLayer` with two primitives: labels
(`pineLabelPrimitive.ts`, geometry in `pineLabelShapes.ts`) and tables over them (`pineTablePrimitive.ts`, geometry in
`pineTableLayout.ts`). Sizes and fonts come from `pineText.ts`. A table is kept as a picture per table object; an equal table of the next
result keeps the old object. Tooltips are one HTML card (`pineTooltip.ts`) that listens to the pointer only while a script has some.
`legacyIndicatorDashboard.ts` turns the `dashboard` of an older backend into a table.

force_overlay: `indicatorDrawnParts` gives the outputs of an indicator per pane. Those with `forceOverlay` are a part of their own
(`<id>#price`) on the price chart; series stores and writes are keyed by part, legends by indicator.

Inputs of the declaration: `declaration_inputs.go` lists the inputs that arguments of `indicator()` add to a script (timeframe, gaps).
`runtimeMeta` is the declaration with the user's values; whatever runs a script reads that one.

Drawings past the last bar: a Pine line/box whose right end is in the future (box.new(...,
bar_index + 20, ...)) or that uses extend.right keeps its data on chart bars and carries
`futureExtension {bars, value, toEdge}` (`object_extension.go`, both engines);
`ReferenceExtensionPrimitive` paints the rest from the time scale's logical index, so no
future time slots are created.

request.security history: `pineruntime.SecurityHistory` (set with
`Handler.UseSecurityHistory`, MT5 adapter in `cmd/api/pine_security_history.go`) supplies
bars of the requested timeframe older than the chart window; `security_history.go` prepends
them (only bars on the calendar's period boundary) in both engines, as TradingView runs the
request on the timeframe's own history. Both engines run on those bars only the part of the script
the requested expression depends on (`assignmentsNeededBy`, `statefulStatementsFor`).

The HTTP limit is 4 requests in flight. With batches the scheduler starts up to 32 indicator
tasks at once so they share a request; after a 404/405 on the batch route it falls back to 4
tasks, one request each.

## Desktop UI shell (TradingView 1:1)

The desktop terminal reproduces the TradingView Supercharts frame, measured at 1600×900:

```text
Header 38px (full width; 52px corner slot, symbol pill 128×28 at x=56)
4px gutter (platform background)
Left drawing toolbar 52px | 4px | chart (+ 38px time-range bar) | 4px | widget pages 302px | icon rail 45px
                                  4px
                                  bottom panel: 38px text-tab bar, expands to the stored height
```

- `components/layout/TerminalLayout.tsx` owns the frame; gutters are `Resizer` handles.
- `components/layout/RightSidebar.tsx` exports the widget page (`RightSidebar`) and the 45px icon
  rail (`RightWidgetRail`: Watchlist, Alerts, Object tree; clicking the active page collapses it).
- The watchlist page is a `SidebarSplit`: watchlist above, symbol details below, saved as a share of the height.
  `components/symbolDetails` draws the details of the selected chart's symbol; the numbers come from pure modules in
  `services/symbolDetails` (trading days, performance, seasonals, technical rating, market state). `historyFeed.ts`
  reads three calendar years of trading days and five days of intraday bars through `HistoricalDataService` 400 ms after the
  last symbol change, only while the panel is on screen, then every minute the newest intraday bars with `refresh`;
  `symbolDetailsStore` keeps the last 30 symbols. A window the server is still filling is shown at once and read again
  with `waitMs`; sections that need more days than are there stay empty (`daysComplete`). The live price moves today's bar in the panel, no second stream.
- MT5 daily bars are cut at 00:00 UTC, so for MT5 (`detailPlan`) all trading days are summed from intraday bars, read page
  by page once a day: 4H for 17:00 New York classes, 30m within the regular session for US stocks. FXCM and Binance daily
  bars are the trading days already.
- `services/market-data/stockPhase.ts` names the part of the US stock day (pre, open, post, overnight, holiday, closed).
  Outside the regular session the panel keeps that session's close, volume and performance and shows the live price in a
  second line, like TradingView. The first "Last update" is the last 1m bar before the post-market ended.
- One quote carries both prices of a US stock: `MarketQuote.last` is always the live price (alerts, orders, intraday
  charts), `regular` the finished session's open, close and change. `withDailyChange` sets it from the bars of the daily
  change (`sessionReferenceWindow`: 30m for stocks, 1H else). Lists read `listedQuote(quote)`: watchlist, both sorts,
  mobile market list, page title, details panel.
- `store/marketStatusStore.ts`: `marketStatusAtom` (label in the panel, `MarketStatusDot` in the lists) and
  `offHoursPricesAtom`. Charts of 1D and longer put their price label on the regular close and the live price in a
  second label (`CurrentPriceMarker`, lines by `sessionPriceLines.ts`); intraday charts and Replay keep one label.
- Height and visible sections of the panel are UI settings (`symbolDetails`). Notes are `settings.ui.symbolNotes`:
  `{ symbol: { noteId: note | null } }`, null once deleted. A save names only the changed notes and the backend merges
  objects key by key, so two devices keep each other's notes. `symbolNotesStore` tracks unsaved note ids, adopts the
  document a save returns, and reads the account again when the page is looked at (`useSymbolNotesSync`). Lists of the
  first version are read and written back by id. Signed out, notes stay in localStorage.
- Theme tokens in `src/app/globals.css` are the TradingView palette (dark: #222 gutters, #000
  panels, #2e2e2e hover, #dbdbdb/#b8b8b8/#8c8c8c text, #2962ff accent; light: #ebebeb/#fff).
  `components/chart/chartTheme.ts` mirrors them for the canvas.
- Chart task tabs strip is shown only when more than one task exists; "New chart tab" lives in the
  header layout menu.
- Task tabs sync (`services/api/chartTaskTabsSyncQueue.ts`): whole-document PUT
  `/settings/chart/task-tabs` with the server revision, debounced 250 ms. The queue is primed
  with the server document by the workspace bootstrap and sends nothing before that. A 409
  (another browser tab/device saved first) rebases this tab's edits onto the server copy
  (`rebaseChartTaskTabs`: the visible task keeps its local version) and saves again; after 3
  rebases in a row the server copy is adopted with a warning toast.
- Session breaks (Chart settings, `uiStore.sessionBreaksVisibleAtom`, persisted in UI settings):
  `services/market-data/sessionBreaks.ts` turns the plotted candles into the open times of each
  trading day's first bar (trading day from `dailyChange.tradingDayBounds`: 17:00 New York for
  forex-like classes, 20:00 New York for US stocks, UTC day otherwise; zone math once per day).
  `PriceChart` keeps one `SessionBreaksPrimitive` (pane primitive, zOrder bottom) per chart pane
  via `syncSessionBreakPrimitives`, re-synced after pane rebuilds; it repaints only when the list
  or the style (`sessionBreaksStyleAtom`: colour with alpha, width 1-4, solid/dashed/dotted)
  changes. Both are edited in `toolbar/ChartSettingsDialog.tsx` (TradingView Settings: Canvas,
  Events; open state `chartSettingsOpenAtom`), which applies edits live and restores the opening
  values on Cancel.
- Bar clocks (`backend/internal/marketfeed/bar_clock.go`): `BarClock.Bar(timeframe, from, until)` is the only place that says which
  bar holds a price: UTC (Binance), broker (MT5), with 2H/4H from 17:00 New York (MT5 forex, metals, indices, commodities), US stock
  (2H/4H from 20:00 New York, days of the regular session), New York days (FXCM, OANDA). `Service.BarClock(symbol)` picks it,
  `Router.BarClock` hands it to Replay, which stores it with the session.
- A Replay step is one replay interval, or a jump to the next stored bar when no track has one inside it (`walkReplaySteps`), so N steps
  reveal N bars whatever the market's hours. The backend's cursor is the truth: the chart animates bars already revealed, and Pause
  finishes that animation at once.
- Session-aligned bars (`backend/internal/brokerfeed/session_bars.go`): 2H/4H of these classes are folded from H1, 1W of FXCM and
  OANDA from 1D, in `History`, `CachedHistory` and `HistoryAround`. Freshness times are mapped to those bars; the cut first bar
  of a window is dropped. `weekend.go` leaves out bars that open while the market is closed; the cache keeps them.
- Regular-session bars (`backend/internal/brokerfeed/stock_days.go`, `marketfeed/us_sessions.go`): 1D/1W/1M of MT5 US stocks are folded from
  the feed's 30m bars of 09:30-16:00 New York (NYSE holidays, 13:00 closes) under the broker's bar times. The sessions of a symbol
  are kept in memory: the newest page answers, older pages fill in behind it, a `refresh` reads the recent sessions again. In
  the browser `MarketDataService.barWithTick` drops ticks outside `tradingHours` for these bars.
- Extended-hours background: `services/market-data/extendedHours.ts` turns the plotted bars of a US stock into runs of one
  `stockPhase` (by bar open time), `chart/extendedHoursPrimitive.ts` fills them under the grid. It and the session breaks are
  attached to every pane by `panePrimitiveSync` (`chart/panePrimitives.ts`).
- Bar countdown (`countdownModel.ts`): bars of a day and longer end at `lastMarketClose(session, formal end)`.
- Current time (`services/market-data/serverClock.ts`): `serverNow()` is the server's time, from `received_at` of live ticks (the largest of
  5-10 minutes, against `performance.now()`). Countdown, bottom clock, `wallClockAtom` and Replay use it, never `Date.now()`.
- Smart Money Concepts overlays were removed (frontend engines/worker/store/menu and the backend
  `user_settings.smc` section, dropped by migration 0043).

## WebSocket

One subscription per symbol through `MarketDataService`; providers stream realtime ticks/candles
that are upserted into the shared candle series. The MT5 sidecar exposes a loopback WebSocket
(8765) consumed by the Go backend, never by the browser directly. The browser does not call
Binance either: the Go API owns the Binance connection.

The active chart's history starts with the page: the last active symbol/interval
(`chartBootSelection.ts`) is read by `useChartHistoryPrefetch` once the symbol catalog
answers, before the workspace bootstrap selects the chart; `useMarketData` claims that read
(`chartHistoryPrefetch.ts`) or paints it from the store.

Indicator warm-up (bars before the chart's first candle) is added by the Pine runtime from the
feed when a request names `historyContextBars` (`pineruntime/history_context.go`). The
browser posts only the chart bars and the target count (`indicatorRuntimeCache.withHistoryContext`).
The server reads those bars before the request arrives: `/history?contextBars=N` (N = bars the chart's
indicators run on in total) starts `Handler.PrepareHistoryContext` once the window is answered, which
also reads the timeframes scripts asked for in the last ten minutes. A computation joins a running read.
A history answer holds at most 5000 bars, so `feedSecurityHistory` (`cmd/api`) reads several pages for one window.

Browsers handshake one WebSocket per host at a time, and every feed stream is on the API host.
A feed whose socket starts while another feed's handshake is in flight reads its cached quotes
once over REST `/<feed>/ticks` (`providers/streamHandshakes.ts`), so its rows do not wait for
the other handshake; the stream snapshot follows as usual. A socket that closes without having opened
triggers the same read, so rows have a price while the stream is unreachable.

### Backend market feeds (MT5, FXCM, Binance spot, Binance Futures): one pipeline

The Go API serves both feeds with one contract, `/api/v1/<feed>/{symbols,ticks,market-status,
history,history/around,stream}`. `internal/marketfeed` holds everything shared: types, the `Hub`
tick fan-out (drop-oldest subscribers), the HTTP/WS handler, candle merge/limit/coverage
helpers, the `PageCoverages` older-page cursor cache and `MergeBackfill`. `brokerfeed` and
`binancestream` only implement the source side. `marketfeed.NewRouter` routes ids by prefix and
suffix (`BINANCE:BTCUSDT.P` to Binance Futures, `BINANCE:BTCUSDT` to Binance spot, anything else
to MT5; the most specific route wins whatever the registration order) for the alert watcher,
replay and Pine `request.security`, so those consumers work on every feed.

Broker feeds (`internal/brokerfeed`): every broker runs a loopback Python sidecar that speaks
one bridge protocol (`backend/bridge/feed_protocol.py`: `symbols`, `tick`, `history`,
`ticks_backfill`, `market_status` in; `stream.set`, `history.request`, `history.cancel`,
`ticks.backfill` out), and the Go API runs one `brokerfeed.Service` per sidecar
(`Config.Feed`/`Label`): MT5 (`/mt5`, broker names as ids, fallback route) and FXCM
(`/fxcm`, `FXCM:<NAME>` ids, `FXCM_FEED_ENABLED`) and OANDA (`/oanda`, `OANDA:<NAME>` ids,
`OANDA_FEED_ENABLED`). Every optimisation (merged candle cache,
latest coverage, freshness proofs against the broker's newest tick, single-flight reads,
background refresh, forming-bar fold, tick backfill) therefore serves every broker. Blocking SDK
calls run on `bridge/feed_workers.py` (`PriorityWorkerPool`); the Go service sends as many
history reads at once as the sidecar has workers (`Config.HistoryConcurrency`: MT5 1, because
MetaTrader5 is single-threaded; FXCM `FXCM_HISTORY_WORKERS`, read by both the API and the
sidecar, default 4, each worker with its own ForexConnect price history communicator); a new broker
is a sidecar plus a `brokerfeed.NewService` + route in `cmd/api/main.go` and one entry in
`backendFeeds.ts`. The history warmer reads per feed (`warmStagesOf`): FXCM 1D and 1H of every symbol. FXCM
(`bridge/fxcm_stream`): ForexConnect login (Trading Station, demo or real, never trades), catalog =
the account's subscribed offers (`FXCM_SUBSCRIBE_ALL`, default true, subscribes every disabled
offer in batches of 50 after login and logs in once more to load them: 517 on the demo; share
CFDs are hidden unless `FXCM_INCLUDE_SHARES=true`, leaving 124), bid OHLC + tick volume, 3m built from 1m, freshness against the
offer time, tick backfill from `t1` history; no session status (market status stays unknown).
OANDA (`bridge/oanda_stream`): v20 API with the account's token (`OANDA_API_KEY`,
`OANDA_ACCOUNT_ID`, `OANDA_PRACTICE`; backend only, never in the browser), catalog = the account's
instruments (Forex/Metals/Indices/Commodities/Bonds folders), bid candles aligned like TradingView
(daily 17:00 New York, weekly Sunday), 3m built from M1, one pricing stream for the `stream.set`
instruments (restarted when the set changes), freshness against the newest price (pricing REST for a
symbol nobody streams), tick backfill rebuilt from S5 bid/ask candles (v20 has no tick history).
The non-MT5 sidecars share `bridge/feed_server.py` (`FeedBridge`) and only add the broker client.

Binance (`internal/binancestream`): one `Service` per `Market` (`market.go`: `Spot`,
`USDMFutures`). A market only describes what differs: feed name/label, REST base and path
(`/api/v3` vs `/fapi/v1`), stream URL (futures: `wss://fstream.binance.com/market/stream`;
the legacy `/stream` acks SUBSCRIBE but sends no market data), exchangeInfo filter, id suffix
and catalog path. Spot lists the TRADING spot pairs of `BINANCE_QUOTE_ASSETS`; futures lists the
TRADING `PERPETUAL` and `TRADIFI_PERPETUAL` contracts of `BINANCE_FUTURES_QUOTE_ASSETS`
(quarterlies are left out). Per market: One combined-stream WebSocket (at most 5 control messages/s and 1000
streams) carries `aggTrade` for symbols browsers or alerts stream and `kline_<interval>` for
series read in the last 30 minutes. Trades are coalesced per 100 ms into low/high/last ticks
(volume = traded quantity). When a symbol's trade stream opens, its newest trade is read from
REST and sent as a snapshot (`showLastTrades`), so a quiet pair has a price at once. Klines keep the cached latest window current, so the browser's
periodic latest-bars refresh is a memory read. History goes to REST once (single-flight,
429/418 back-off); a window longer than Binance's 1000 bars is read as spans of time at once
(`klineSpans`), and a silent request is sent again on a second connection (`fetch`). Older
pages are cursor-cached; reconnect gaps are backfilled from
`aggTrades`. Weekly bars open Monday 00:00 UTC, monthly bars on the 1st.

Frontend: `services/market-data/backendFeeds.ts` is the only place that knows how the feeds
differ (label, id prefix and suffix, exchange, broker or crypto catalog). App ids are MT5 broker
names, `FXCM:<NAME>` for FXCM, `BINANCE:<PAIR>` for Binance
spot and `BINANCE:<PAIR>.P` for Binance perpetuals (TradingView naming; displayed `BTCUSDT` /
`BTCUSDT.P`, exchange "BINANCE", tag Spot / Perpetual). Broker-variant matching
(`symbolAliases.ts`: `EURUSD.r`, `XAUUSDm`) applies to MT5 ids only, so a perpetual never takes
the spot pair's quotes, alert ticks or saved charts. `marketFeedApi.ts` (REST), `BackendFeedProvider` (one
WebSocket per feed), `HistoricalDataService.loadFeedPage`, `latestWindowLoader`, `latestBars`,
`formingBar`, `historyFreshness` and `dailyChange` serve every feed. `marketSymbolStore` loads
the catalogs in parallel; a feed that fails keeps its last catalog and its watchlist entries. A
feed that is off answers with an empty catalog and `disabled: true` (an older backend with 404): not an outage.

Feed chart bars come from history (`/api/v1/<feed>/history`: MT5 rates, Binance klines). The
active chart re-reads the latest bars every `latestBarsRefreshMs` (3 s on 1m ... 5 min on
1W/1M) and the other panes of a layout every 2x that (`refreshFeedLatestBars`,
`services/market-data/latestBars.ts`). Between reads, live ticks from `/api/v1/<feed>/stream`
move the forming bar and open the adjacent intraday bar (`formingBar.ts`, applied in
`MarketDataService`; an MT5 tick adds one to the tick volume, a Binance tick its traded
quantity); the next history read overwrites those values. Snapshot quotes never touch bars.

A series the browser does not hold yet loads through `loadLatestWindow`
(`services/market-data/latestWindowLoader.ts`): the Go API answers a cold read with a
small seed plus `refreshPending` and fills the full window in the background; the loader
polls and paints once, complete. MT5 builds every timeframe from M1 history, which the
terminal downloads on a symbol's first read and keeps on disk, so a cold 1M read is slow
(~8 s for 60 bars) and the same read once warm is instant on every timeframe. The Go API
therefore warms symbols in the background (`internal/brokerfeed/warmer.go`,
`MT5_HISTORY_WARM_ENABLED`, default true): watchlist symbols (`watchlists.Repo.FollowedSymbols`)
first, then symbols users opened, then Market Watch, then the rest of the catalog by asset
class (currencies/metals, indices, commodities, crypto, stocks), reading 1M in steps of 24
bars: every symbol to 72 bars first (a chart's first load), then 800 daily bars of every symbol (scripts
with daily values), then every symbol to 240. Reads
run only while the single MT5 history slot is idle (no read running or queued, no background
fill, no user read in the last 2 s).

The Go candle cache merges every read of a series (latest windows, older pages, Go-to
windows, 5-bar refreshes). A latest-window read is served from memory only when the series'
latest coverage (`internal/brokerfeed/latest_coverage.go`: the range overlapping latest reads
proved contiguous up to the newest bar, plus whether it reaches the series start) holds the
requested number of bars; otherwise it answers `refreshPending` and fills in the background.

The Go API keeps the last 16384 MT5 ticks per symbol in memory for the alert watcher and the
closed-browser evaluator (`TicksSince`). After every bridge connect it sends `ticks.backfill`
for those alert symbols and the sidecar replies with `ticks_backfill` chunks from
`copy_ticks_range`, so ticks missed during an API restart or reconnect are still evaluated
(`internal/brokerfeed/backfill.go`).

## Drawing and alerts

Drawings and indicators belong to a scope (`drawingLayoutIdAtom` + chart id). Each saved layout owns
one scope (`state.drawingContextId`) and each chart tab shows one. "Save as" copies a scope
(`store/layoutScopeCopy.ts`); layouts are opened through `openLayoutAtom`, which saves the one left
behind and separates layouts that still share a scope. Every open or save reads the stored layouts first
and merges the chart's changes into them (`store/layoutMerge.ts`); writes carry `baseUpdatedAt` (409 when
the layout was saved elsewhere since).

Drawings, alert, position and replay overlays store time/price domain coordinates and project
them to pixels from the active chart context. `subscribeChartViewportEvents` tells them when to project again: input, time
range, size, and a price scale that moved by itself (`chart/priceScaleEvents.ts`). The drawing engine uses a tool registry
(`components/chart/drawing/tools/ToolRegistry`) with adapters. Tool behaviour is declared in
`types/drawingToolManifest.ts` (defaults, settings features, axis/handle topology, coordinate
rows); families that differ only by data share one factory (`LineFamilyTools`, `AxisLineTools`,
`ChannelTools`, `PitchforkTools`, `LabeledPatternTools` over the `PATTERN_SPECS` table of
`patternGeometry.ts`, `axisShape.ts` for Ellipse, Arc and Rotated rectangle, `openCurve.ts` for Curve and Double curve, `IconTools.ts` for Emoji, Sticker and Icon with
the pictures of `types/emojiCatalog.ts`) and read effective values through
`resolveDrawingProperty`. Tools that are an indicator on anchors (Anchored VWAP, volume profiles; manifest `study`) keep their
options in `drawing.study` and take defaults, limits and dialog rows from `types/studyTools.ts`. They and Regression trend read
the chart's bars through `data/drawingBars.ts`: `CanvasRenderer` binds bars to the time projector, because one drawing can be on
several charts. `displayPoints` puts their handles on the data. `data/profileDetail.ts` loads lower timeframe bars for profiles. Adapters report the true pixel distance to what they paint; `hittest/HitTestEngine.ts` alone
decides what a mouse, pen or finger reaches (an adapter's `mouseReach` where a line is not hit from 3 px past its edge), and gives a selected text shape its whole inside (`isInside`).
Selection chrome (handles, axis badges/bands, creation anchors) is drawn centrally by
`renderer/CanvasRenderer.ts` + `plugins/axisLabels.ts`; the render memo compares drawings by
object identity (the store is immutable). `ObjectSettingsDialog` builds its tabs from
`settings/drawingSettingsSchema.ts` features; line-profile style rows live in
`settings/LineStyleSections.tsx`. Stored drawings pass `persistence/drawingCodec.ts`, which also
runs shape-based legacy migrations. The text of a line or shape is placed, wrapped and painted by `plugins/attachedText.ts`
for every tool (`attachText`). While painting, a tool reports where its text went; `CanvasRenderer.placedTexts()` hands
that to the hit test, the `text` cursor and `TextBoxEditor`, so there are no DOM buttons over the chart. "+ Add text" is the
same text painted for a hovered, selected drawing without one (`renderer/textPrompt.ts`, manifest `chartText`). Drawing
cursors are resolved in `interaction/drawingCursor.ts` (per-anchor cursors from the manifest
`anchorCursors`) and applied as a CSS variable on the chart
container (hovering a drawing wins over the cursor mode). Cursor modes (Cross, Horizontal /
Vertical cursor, Dot, Arrow, Demonstration, Magic, Eraser) take crosshair lines, axis labels
and the pane pointer image from the manifest `pointer` via `drawing/cursorPointer.ts`;
`CursorModeOverlay` writes `--chart-pane-cursor` on the chart root and globals.css applies it
to the LWC pane cells. `LongPressValuesTooltip` (preference `valuesTooltipOnLongPress`) shows
the OHLC card after a still mouse hold; left-toolbar flyouts render manifest `section` /
`menuDividerBefore` data; a drag moves the LWC crosshair with `chart.setCrosshairPosition` (`followPointer`).
Anchors a tool adds at creation (Curve, Double curve) come from the adapter's `completePoints`, used by the preview and the commit;
`shiftPoint` is where Shift puts the last point; manifest `staysActive` keeps Brush and Highlighter in hand after a stroke. An adapter's `placePoints` lays the last point of a new drawing where the tool keeps
it (Parallel channel, Fib wedge), its `moveAnchor` says what each handle does to the others, and `angleAnchors` which points Shift turns; toolbar colour buttons that
replace the stroke/fill buttons (Long/Short, Sector) come from `toolbarColors`; `toolbarLineWidth`
keeps the width button beside them (Sector). Shape fills go through
`plugins/shared.ts` `shapeFill`, which honours the Background checkbox.
Pixel-sized tools (Image, manifest `pixelSized`) keep one time/price anchor plus a CSS-px size:
drags project the pointer with sub-bar time and the adapter's `settleTransform` turns the live
points into the stored centre and `imageSize` at commit. The left-rail Lock and Hide buttons are
chart-wide modes in the synced drawing preferences (`lockDrawings`, `hideScope`/`hideActive`,
`hiddenChartLayers`), not per-drawing flags.
Fibonacci tools share `plugins/fibGeometry.ts` (level resolution over the tool's manifest
preset from `types/fibLevels.ts`, colours, band fills, label text/placement). Price-level tools
come from one factory (`fibRetracementFamily.ts`: retracement/extension/channel); time tools
from `FibTimeTools.ts`; radial tools (circles/arcs/wedge) from `RadialLevelTools.ts`. The
dialog's Fibonacci Style tab is `settings/FibStyleFields.tsx`, driven by the manifest
`fibSettings.rows`. Forecasting/Measurers tools use the "measure" settings profile:
`settings/MeasureStyleFields.tsx` renders the manifest `measureSettings.rows`; range and forecast
label text/boxes come from `plugins/measureLabels.ts`, which reads live bars (with volume) from
`Projector.market.candles`.
Screen-anchored drawings (Text "Anchor drawing", manifest `screenAnchorable`) store
`anchorPosition` (canvas fractions) + `anchorRef`; every projection path wraps toX/toY with
`coordinates/screenAnchor.ts` `screenAnchoredProjectors` (renderer, spatial index, hit test via
`canvasSize`, axis markers), and committed moves re-base the anchor. Long/Short label text comes
from `tools/positionStatsText.ts` over the info blocks resolved by `resolvePositionInfoBlocks`
(`types/drawing.ts`); the toolbar's "Create limit order" calls `prefillOrderFromPositionAtom`.
The right-click menu and the floating toolbar's More menu share one action list
(`drawing/useDrawingActions.tsx` + `DrawingActionList.tsx`). The alert engine runs from
`GlobalRuntime`; alerts persist to the backend and fan out via push notifications. Price alert
lines are one series primitive per chart (`chart/alertLinePrimitive.ts`: dashed pane line +
price-axis marker); `AlertOverlay.tsx` owns hit strips, dragging, the hover pill and its delete
button. Its right-click menu (`AlertContextMenu.tsx`, glass `tv-menu-glass` chrome) has
TradingView's items; the chart-wide "Alert lines" / "Change alerts color…" choice is
`alertLineDisplayAtom` (`chartStore`, model `chart/alertLineDisplay.ts`), saved locally and in
the chart settings document (`alertLineDisplay`).

Drawings belong to a pane owner: `Drawing.ownerIndicatorId` (TradingView `ownerSource`; absent
= price series). `coordinates/chartPaneResolver.ts` measures the LWC pane rows under the
drawing canvas and gives each owner a pane space (top, height, value <-> local y from the
indicator's own series, `ChartCtx.indicatorScaleSeries`; rows map to owners through
`ChartCtx.drawingPaneOwners`). Painting goes through `drawingRenderer.withDrawingPane`
(translate to the pane top, pane `toY`), projections through `drawingPanes.drawingCanvasToY`;
hit test and SpatialIndex take the resolver. The first click picks the owner, later points clamp
to its pane. Drawing coordinates start at the price pane top; the canvas reaches up over the
panes above it (`--drawing-canvas-above`, negative y there): read pointer origins with
`FrameRectCache.getDrawingOriginRect`, never the canvas rect, and the renderer translates by
`drawingCanvasAbove` (`Projector.top`). A hidden indicator keeps its last scale in the resolver
(`tv:drawingPaneScales`). A cross-pane selection moves through `TransformSession.otherPanes`
(same screen offset per pane). Removing an indicator removes its drawings inside the same undo command
(`indicators/paneLayoutHistory.ts`). Undo history is one list per layout scope (chart tab); each step
keeps its symbol, layout and chart, and `chartStore` (`editedChartAtom`) applies it there even when
another chart is active.

## Trading and MT5

```text
Browser --session--> Go API/BFF --loopback admin--> Rust execution gateway --> PostgreSQL ledger
MT5 EA (per account) --HTTPS /execution-ea--> Go relay --loopback--> Rust EA listener
```

- Browser never sees the Rust admin token or supplies an owner ID; Go injects the owner.
- One MT5 terminal per account, all running the same common EA; EA pairs with a one-use token.
- Rust owns routing, sizing, risk validation and idempotent command lifecycle.
- Listeners: Go 8080 (public via proxy), Rust EA 8790 and admin 8791 (loopback only).
- Broker credentials for managed accounts live in Windows Credential Manager, never PostgreSQL.

### Managed MT5 worker (mt5_vm) — temporarily off

`run-backend-production.ps1` skips the managed-worker install, receipt and readiness gates unless
`EXECUTION_MT5_MANAGED_WORKER_ENABLED=true`. The supporting `tools/` scripts were removed from the
tree; restore them from git history (before this change) before re-enabling.
