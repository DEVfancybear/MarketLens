# Market data, WebSocket, MT5 and backend

### Test saved state by opening a second page, not by looking at the first
- Symptom: a layout saved with "Save as" looked right until sign-out or F5, then the chart had no
  indicators, on every device.
- Cause: indicators and drawings are filtered by `drawingLayoutIdAtom`. Save as gave them a new
  scope while the chart tab document (`taskTabs`), which sets that scope on load, kept the old one.
- Do: whatever changes `drawingLayoutIdAtom` or `activeLayoutIdAtom` must reach
  `captureActiveTask` and the effect deps in `useChartLayoutPersistence`. Two tabs cannot share a scope
  (the API answers 400). Assert against a new store fed with what the server kept.
- Where: `chartTaskTabsRuntimeStore.ts`, `layoutStore.ts`, `tests/chart/savedLayoutReload.test.ts`
  (stores with `@/` imports load in Node through `tests/shims/alias.ts`). Added: 2026-12-22.

### A saved layout owns its scope: copy the objects, never share or move them
- Symptom: layouts saved from one chart showed the same drawings; editing one changed the others.
- Cause: Save as first moved only the open symbol's drawings to a new scope (the rest were lost), and
  the fix for that kept the scope, so every layout read and wrote the same drawings.
- Do: use `copyLayoutScope`. It reads every symbol from the server and gives new ids to drawings
  and indicators; remap what points at them (`ownerIndicatorId`, `pane` "<id>#2", `group.id`).
  Open layouts through `openLayoutAtom`, which separates shared scopes and saves the layout it
  replaces. Test that an edit in one layout is absent from the other, on more than one symbol.
- Where: `store/layoutScopeCopy.ts`, `store/layoutStore.ts`, `store/chartTaskTabsRuntimeStore.ts`,
  `tests/chart/savedLayoutReload.test.ts`. Added: 2026-12-22.

### Keep a small per-layout choice out of the layout row
- Symptom (avoided): remembering the watchlist inside `layout.state` would PUT the whole row on every
  pick, so a page with an older copy would overwrite newer indicators.
- Do: store such a choice as its own chart settings key (`layoutWatchlists`), save it when it
  changes, restore it in `applyTask` / `loadLayoutAtom`. A cross-device refresh must not change a
  selection the open layout owns (`keepSelection`), or it is remembered under the wrong layout.
- Remembering which object is open does not make it separate: layouts pointing at one watchlist still
  rename each other's. Copy it, and save nothing until the copy has its server id.
- Where: `store/layoutStore.ts`, `store/watchlistStore.ts`, `tests/chart/savedLayoutReload.test.ts`.
  Added: 2026-12-22.

### Let each queued write fail on its own, and treat DELETE 404 as done
- Symptom: indicators added after one failed delete were never saved; nothing showed on screen.
- Cause: the batch ran deletes first and stopped at the first error, then queued the same delete
  again, so a 404 blocked every later save until the page was reloaded.
- Do: catch per item, drop a delete answered 404, requeue only what failed and schedule a retry.
  Flush every debounced queue in `signOutFromTerminal` before `backendLogout`.
- Where: `scheduleIndicatorSync` in `chartStore.ts`, `services/auth/terminalAccount.ts`. Added: 2026-12-22.

### Do not bucket bars with floor(t / step) * step
- Symptom: TradingView's FX:USDJPY 4H bars open at 22:00/02:00/... UTC, MT5's H4 at 00:00/04:00. The same mistake came back in Replay.
- Cause: TradingView anchors forex/metal/index/commodity 2H and 4H at 17:00 New York (DST-aware), US stocks at 20:00;
  MT5 anchors at UTC midnight. Any `floor(t / step) * step` silently re-anchors them to UTC.
- Do: ask `marketfeed.BarClock.Bar`; history and Replay share it. For "is this tick in the next bar" use the bar's own open
  (`next <= t < next + step`), as `formingBar.tickBarUpdate` does; map freshness times with the clock too.
- Where: `backend/internal/marketfeed/bar_clock.go`, `brokerfeed/session_bars.go`, `frontend/src/services/market-data/formingBar.ts`.
  Added: 2026-12-21, sharpened 2026-12-22.

### Drop a feed's closed-market bars when serving, not when caching
- Symptom: FXCM charts had a candle on Saturday (EURUSD 12 December: 23 ticks); its weeks opened up to 12 pips from TradingView's.
- Cause: FXCM quotes a little before its market opens and folds that into its own weeks.
- Do: filter in `historySnapshot` (`openMarketCandles`) and build the weeks from the days that are left. Removing bars from the cache would
  break page coverage (first/last time, counts). A served page may be shorter than `limit`: only `hasMore` says history ended.
- Where: `backend/internal/brokerfeed/weekend.go`, `weekend_test.go`. Added: 2026-12-22.

### Read the time with serverNow(), never Date.now()
- Symptom: "Market open" came 57 s after 09:30, countdown and clock were 50 s behind TradingView. Every API and the code were right.
- Cause: the computer's clock was 50 s slow. Compare it with a `Date` response header before searching the code.
- Do: `serverNow()` for anything compared with market time, `onServerClockSet` for timers. Date.now() stays for local ages.
  Until a tick arrives it returns exactly `Date.now()`: a value microseconds lower failed an assertion about "now".
- Where: `frontend/src/services/market-data/serverClock.ts`, `tests/chart/serverClock.test.ts`. Added: 2026-12-22.

### One helper, one question
- Symptom: moving a stock's session breaks to 20:00 New York also removed its market phases and countdown.
- Cause: `sessionBreakSessionFor` was used for "where are the lines" and, elsewhere, for "when does this market trade".
- Do: check every caller before changing what a helper returns; add `tradingSessionFor`-like names when callers ask something else.
- Where: `dailyChange.ts`, `sessionBreaks.ts`. Added: 2026-12-22.

### Separate TCP retransmission from Pine execution
- Symptom: a 5,000-bar EURUSDm batch took 823 ms on Windows, including 192 ms
  of API work. Repeated stalls appeared in roughly 310 ms increments.
- Cause: in a separate reproduction a 313 ms pause between response chunks
  coincided with a TCP timeout and 63,483 retransmitted bytes on that socket.
  This does not identify the cause of packet loss or prove production has it.
- Do: compare request arrival, handler entry and exit, response chunks and
  browser timing. Reuse only acknowledged immutable closed bars. Verify every
  shared reference on a prepend and keep the current bar explicit. Retry a
  missing window once with the full chart. Exclude replay. Check the longer
  and shorter plot overlaps independently before omitting values.
- Where: `pineruntime/batch_window_cache.go`, `indicatorRuntimePayload.ts`,
  `indicatorRuntimeApi.ts`, `TestBatchWindowUpload`. Added: 2026-12-21.

### Publish each streaming quote with its subscribed candles
- Symptom: Edge attributed 51 ms to a WebSocket callback while dragging back.
- Cause: the hot path scanned all subscriptions, published quote and candle separately,
  and shifted a 20,000-element array on overflow. These are avoidable costs in the callback.
- Do: index subscriptions by normalized tick symbol while keeping the chart's exact key.
  Use publishMarketTick for one Jotai notification and a ring for tick evidence. Check
  wraparound, detach, replay of a missed tick and volume across multiple intervals.
- Where: `MarketDataService.ts`, `marketDataStore.ts`, `feedLiveCandles.test.ts`. Added: 2026-12-21.

### Measure both directions of an indicator batch
- Symptom: a 5,000-bar batch took 975 ms with 639 ms in the browser's response phase.
- Cause: Server-Timing stops at serialization. A loopback trace also showed stalls during
  upload and after the proxy finished writing. A fetch worker reproduced the latter.
- Do: match each request by start time and size. Record upload completion and first/last
  writes at the proxy separately from Resource Timing. Negotiate price deltas through the
  catalog, verify exact reconstruction and cache only the immutable prefix. Keep the original
  format for clients without the capability. Measure actual transfer sizes on each symbol.
- Where: `indicatorRuntimePayload.ts`, `indicatorRuntimeApi.ts`, `pineruntime/{handler,models}.go`. Added: 2026-12-21.

### Separate Pine computation, serialization and download timing
- Symptom: a paginated indicator batch took 821 ms to finish although Server-Timing
  measured only about 208 ms through JSON encoding.
- Cause: the VM repeatedly scanned non-indexed variables, converted constant inputs and
  parsed unchanged colors. Dense price columns still encoded each float as decimal text.
- Do: cache only literal, non-source inputs within the current VM, evaluate dynamic colors
  before testing reuse, and rebuild the history cell list when a late branch declares a cell.
  Negotiate byte planes for dense history, validate lengths and finite values, and keep
  numeric columns compatible with older servers. Compare decoded values and compressed bytes.
  Negotiate compression on the compute routes at the origin. CDN compression alone does not
  cover the upstream hop. Time request start, first byte and download separately in the browser.
  When restoring large batches, yield between columns after the slice budget and recheck abort.
  On subsequent ticks an opt-in client may return a tag for the closed plot points.
  Verify times, values, base and colour on the server before emitting a tail alone.
  Bind the reply to the immutable candle window captured when sending the request.
  In JSON an empty columnTags object requests tags, while an absent or null map opts out.
  See `TestVerifiedPlotTail` and `prepareColumnReuse`.
  When 4,900 bars grew to 5,000 a full batch still sent 287,815 bytes. On a strict
  prepend, use the last closed candle to find a candidate. Send the new history,
  recomputed warm-up and live tail, and skip the overlap only after checking the
  tag of its exact plotted values, times, colors and bases. The warm-up length is
  a transfer heuristic, never proof that recursive plots have converged. Exercise
  the full fallback on edits inside the overlap in `TestIndicatorPageOverlap`.
- Where: `backend/internal/pineruntime/{stateful_runtime,stateful_eval,models,chart_window_test}.go`,
  `frontend/src/services/indicatorRuntimePayload.ts`. Added: 2026-12-21.

Key files: `frontend/src/store/marketDataStore.ts`,
`services/market-data/MarketDataService.ts` + `providers/*`, `hooks/useMarketData.ts`,
`backend/` (Go API), `bridge/mt5_stream/mt5_server.py` (MT5 sidecar).

### Prepend strict history pages without rebuilding the live window
- Symptom: work after a page response could block a drag frame for 44 ms.
- Cause: the merge rebuilt a timestamp map and sorted thousands of current candles even when the page ended before all of them.
- Do: normalize the incoming page, compare its last time with the repository start and prepend only what fits. Retain the current chunks including the forming tick. Keep the overlap path for corrections and duplicates.
- Where: `frontend/src/services/market-data/candleRepository.ts`, `frontend/tests/chart/candleRepository.test.ts`. Added: 2026-12-18.

### Measure Pine history allocation and response encoding separately
- Symptom: a 5,000-bar batch of eight scripts allocated hundreds of MB and repeated each timestamp across plots.
- Cause: the evaluator copied immutable values and stored unreferenced cell history. Dense series also returned times already present in the request.
- Do: retain indexed cells across every branch and preserve implicit pivot history. Send compact columns only for an opt-in client and an exact suffix of the original candles. Copy series headers before changing the response and compare the hydrated values, colors and bases to the legacy response.
- Where: `backend/internal/pineruntime/chart_batch_bench_test.go`, `backend/internal/pineruntime/chart_window_test.go`, `frontend/src/services/indicatorRuntimePayload.ts`. Added: 2026-12-18.

### Fetch only the missing bars for indicator warm-up
- Symptom: one cold EURUSDm 15m request spent 228 ms in prepare and 8 ms in runtime.
- Cause: the feed received the entire 3000-bar target even with 900 chart bars already
  posted. MT5 also normalized the merged cache before checking strict cursor coverage.
- Do: subtract the normalized chart length from the target before requesting history.
  Cache by symbol, timeframe and first bar, recording the depth requested. Reuse deeper
  reads as the chart grows and fetch more when the chart shortens. Only trust recorded
  page coverage for strict-before queries because the merged cache can contain gaps.
- Where: `backend/internal/pineruntime/history_context.go`, `backend/internal/brokerfeed/service.go`, `backend/internal/pineruntime/history_context_test.go`. Added: 2026-12-13.

### Separate RSI compute time from the first browser round trip
- Symptom: adding RSI to a 900-bar chart took about 408 ms in browser network timings.
- Cause: the request carried ~86 KB of JSON across origins. The Go handler also rebuilt
  the scalar scope and parsed the same recursive cycler expression for each of 3000 bars.
- Do: compare the handler's Server-Timing phases with browser timings and benchmark a
  cache miss using local history. Reuse the parser's operations within one recurrence,
  fall back for unsupported syntax, and compare against the parser at threshold crossings.
  Send large gzip bodies only when the catalog advertises support. Check both compute
  routes and their CORS preflights when changing the transport.
- Where: `backend/internal/pineruntime/{compiler,scalar_plan,handler,indicator_latency_test}.go`, `backend/internal/httpserver/server.go`, `frontend/src/services/indicatorRuntimePayload.ts`. Added: 2026-12-13.

### Run chart request compression in a worker
- Symptom: a 5,000-bar trace included 10.2 ms of deflate on the UI thread while moving the pointer.
- Cause: piping a Blob through CompressionStream is asynchronous but can still run on its caller's thread.
- Do: post the immutable Blob to a shared worker. Keep the capability gate, matching request IDs,
  timeout and local fallback. Disable page compression in the browser test and verify gzip still arrives.
- Where: `indicatorRuntimePayload.ts`, `public/indicator-gzip-v1.js`, `indicatorAdd.spec.ts`. Added: 2026-12-18.

### Start the chart's history with the page, not after the workspace bootstrap
- Symptom: after F5 the signed-in chart read its history only at ~1.1 s (`1m limit=900` right
  after `/sync/bootstrap`), although the symbol catalog answered at ~0.6 s.
- Cause: `useMarketData` is enabled by `workspaceReadyAtom`; the account's layout owns the
  active symbol and interval, and localStorage held the symbol but not the interval.
- Do: remember the active chart once the workspace owns it (`chartBootSelection.ts`) and let
  `useChartHistoryPrefetch` read that window as soon as the catalog has the symbol, into the
  one market data store. `useMarketData` claims a running read
  (`claimChartHistoryPrefetch`) instead of a second one, and paints a finished one as a cached
  series. Never paint before the bootstrap: the chart must show what the account selects.
- Where: `frontend/src/services/market-data/{chartBootSelection.ts,chartHistoryPrefetch.ts}`, `frontend/src/hooks/{useChartHistoryPrefetch.ts,useMarketData.ts}`, `frontend/src/components/layout/GlobalRuntime.tsx`, `frontend/tests/chart/chartBootSelection.test.ts`. Added: 2026-12-11.

### Warm-up bars belong on the server, not in every indicator request
- Symptom: an unexplained `history limit=5000` after F5 on a 1m chart, then one
  `indicator-runtime/compute-batch` per second with ~503 KB up and ~733 KB down (EMA + RSI),
  320-435 ms each.
- Cause: Pine runs from the first bar of the dataset, so the browser downloaded 5000 bars of
  warm-up (`indicatorRuntimeCache.loadHistoryContext`), posted them with every computation and
  got values back for all of them, then dropped those outside the 900 chart bars.
- Do: send `historyContextBars`; the runtime prepends the missing older bars from the feed
  (`pineruntime/history_context.go`, cached per symbol/interval/first bar for 10 min), runs only
  scripts that need them on the longer window and answers ordinary series for the posted bars
  (reference series keep their points). The browser posts only the chart bars
  (`indicatorRuntimeCache.withHistoryContext`). Measure request bodies yourself: the API
  client (ky) keeps its own `fetch` reference, so wrapping `window.fetch` after load sees
  nothing, and cross-origin resource entries report 0 bytes. Wrap `window.Request` instead
  (ky builds one per call; read `init.body.size`), and to check values post the same request
  from the page and compare it with the old shape value by value.
- Checked on production (XAUUSDm 5m, EMA 200 + RSI 14): 900 bars + `historyContextBars`
  gave the same values as 5000 posted bars (max diff 0 over 900 points), 88 KB up / 84 KB
  down instead of 487 / 454 KB.
- Where: `backend/internal/pineruntime/{history_context.go,history_context_test.go,handler.go,models.go}`,
  `frontend/src/services/indicatorRuntimeCache.ts`. Added: 2026-12-11.

### Do not let a script's window slide with the newest bar
- Symptom: marks of `bar_index % 20 == 0` moved one bar on with each new bar, live and in Replay (production, 2026-12-23).
- Cause: `bar_index` counts from the first bar of the window, and "keep the newest N bars" drops one for each new one. It was
  written three times: the server's warm-up, the browser's full series, and the bars of a request.
- Do: open the window at a step of a fixed time grid that leaves at least N bars and allow N/5 more. That needs no state, so another
  instance, a restart and a prepend give the same first bar. In a store, trim in one step (`excessCandles`). Test it by
  appending bars one at a time and counting how often the first bar changes; a snapshot test cannot see it.
  Then test it a second way: the same last bar with 300, 900 and 950 chart bars, because the first bar must not depend on the chart either.
- Where: `history_context.go` (`historyContextFromGrid`), `indicatorCandleWindow.ts`, `candleSeries.ts`. Added: 2026-12-23.

### Read a feed's history in pages when you need a number of bars
- Symptom: `bar_index` of a bar was 5280 or 5880 after a reload, though no new bar changed it (production, EURUSDm 5m, 2026-12-23).
- Cause: `History(limit)` silently clamps to `MaxHistoryLimit` (5000) and gives fewer on built timeframes (MT5 2H: 2500, 4H of a stock: 1504).
  The caller asked for 5700, got 5000 and took that for the start of the feed. Test fakes returned any count, so no test saw it.
- Do: loop with `before` = the first bar's time while `hasMore` is true, with a bound on the pages. A short answer is not the start of the
  series; only `hasMore: false` is. Do not cache the bars of a read that failed half way. Give a fake feed the real page limit.
- Where: `cmd/api/pine_security_history.go`, `cmd/api/pine_security_history_test.go`. Added: 2026-12-23.

### Keep the reason of a failed computation, not only the time of the retry
- Symptom: a script that failed left an empty pane and no word about it.
- Cause: `executeRuntimeRequest` read `response.errors.length` to plan a retry and dropped the text.
- Do: keep script errors (answered with 200 and `errors`, or 408) apart from transport failures, and keep the text until a run succeeds,
  or the sign blinks at every retry. Show it with `IndicatorErrorStatus`.
- Where: `indicatorRuntimeCache.ts` (`getIndicatorRuntimeError`), `IndicatorLegend.tsx`, `pineErrors.spec.ts`. Added: 2026-12-23.

### Keep a feed socket open for a while after its last symbol leaves
- Symptom: live test 2026-12-12 (anonymous, empty watchlist): 20 symbol/interval switches opened
  the MT5 stream WebSocket 31 times (production: 29), with "WebSocket is closed before the
  connection is established" warnings; every switch paid a new handshake and snapshot.
- Cause: `MarketDataService` unsubscribes the old chart kline before it subscribes the new one.
  With no watchlist symbol on that feed the provider's symbol set hit 0 in between and
  `BackendFeedProvider.unsubscribe` closed the socket at once.
- Do: when the set empties, `scheduleIdleClose()` closes only after `FEED_IDLE_CLOSE_MS` (10 s);
  `subscribe` and `disconnect` cancel it. Count `page.on("websocket")` in a probe after any
  change to the subscription order.
- Where: `providers/BackendFeedProvider.ts`; test `tests/chart/backendFeedIdleClose.test.ts`.
  Added: 2026-12-12.

### A second feed socket waits for the first one's handshake
- Symptom: after F5 the BTCUSDT.P row (Binance Futures stream) filled ~150 ms after the MT5
  rows, on every load, although the backend had BTC cached and both sockets started together.
- Cause: browsers run at most one WebSocket handshake per host at a time (RFC 6455 §4.1).
  Every feed stream is on the API host, so the second socket's handshake only starts when the
  first one opens (production: alone 120-130 ms each, together the second 270-340 ms).
- Do: a feed whose socket is queued behind another handshake (`streamHandshakes.ts`) reads
  its cached quotes once over REST `/<feed>/ticks` (~65 ms on the warm HTTP/2 connection);
  the stream snapshot still follows and the tick order check drops the duplicate. Measure
  with the `marketlens:feed:<feed>:<stage>` User Timing marks, not guesses: an earlier
  guess blamed `/sync/bootstrap` because the BTC request happened to follow it.
- Where: `frontend/src/services/market-data/providers/{BackendFeedProvider.ts,streamHandshakes.ts}`, `frontend/tests/watchlist/streamHandshakes.test.ts`.

### Re-read server-owned lists while the page is open; whole-layout writes overwrite
- Symptom: watchlist sections made on one computer never appeared on another; the other
  computer's next edit could erase them on the server.
- Cause: watchlists were read only in the F5 bootstrap, and every edit PUTs the whole layout
  (symbols + sections), so a stale tab's edit is last-writer-wins over newer data.
- Do: re-read on focus/visible and on an interval (`refreshRemoteWatchlistsAtom`), compare
  through the same pipeline as the bootstrap (`readRemoteWatchlists` + `watchlistsSignature`,
  ids that differ only locally left out) and drop a read that a local write overlapped.
  Polling alone leaves a window: whole-layout writes also carry `baseVersion` and the server
  refuses an older one with 409 + the stored list (`layout_version`, `ConflictError`); on
  409 show the stored list and drop writes queued before it (`watchlistLayoutVersion.ts`).
  PATCH (rename/sort/sharing) is versioned too, but only once the client sends it through the
  same per-list queue (`writeListAtVersion`); an unqueued write that bumps the version makes a
  page conflict with itself, so PATCH without `baseVersion` neither checks nor bumps.
  DELETE is versioned through `?baseVersion=` and the same queue; on 409 put the list back.
  A 404 on any list write means another device deleted it: drop it locally with its queued
  writes (`dropListDeletedElsewhere`), do not report it as a sync failure.
  Apply the same pattern to any other multi-device list.
- Where: `frontend/src/store/{watchlistStore.ts,watchlistRemoteRefresh.ts,watchlistLayoutVersion.ts}`,
  `hooks/useWatchlistRemoteRefresh.ts`, `tests/watchlist/{watchlistRemoteRefresh,watchlistLayoutVersion}.test.ts`,
  `backend/internal/watchlists/{repo.go,handler.go,handler_test.go}`. Added: 2026-12-11.

### Do not chain a page load behind Firebase's revocation round trip
- Symptom: after F5 the signed-in workspace (watchlist rows, settings, drawings) waited ~0.9 s:
  Firebase's own user reload (`identitytoolkit accounts:lookup`, ~360 ms), then
  `/auth/session` (~470 ms while other API calls take ~65 ms), then `/sync/bootstrap`.
- Cause: `EnsureGoogleSession` always ran `VerifyIDTokenAndCheckRevoked`, a Firebase RPC, even
  when the browser already held a valid access cookie of that user, which authorizes every
  API call without any Firebase check (refresh does not consult Firebase either).
- Do: `reuseAccessCookie` verifies the ID token locally (`VerifyGoogleTokenSignature`) and
  answers from the cookie when it matches; no/expired cookie, another user or a refresh
  rotation keep the revocation check. On the frontend, paint server-owned lists from a
  read-only boot copy (`store/watchlistBootCache.ts`) instead of waiting for the bootstrap;
  block remote sync while it is on screen and let the bootstrap answer replace it.
- Where: `backend/internal/auth/service.go`, `verify.go` + `service_test.go`
  (`...SkipsRevocationRoundTrip`); `watchlistStore.ts`, `useWorkspaceBootstrap.ts`.
  Node tests load `watchlistStore` through `tests/shims/alias.ts` (`@/` alias). Added: 2026-12-11.

### Allow both dev origins in CORS
- Symptom: live WebSocket returned 403 in the browser preview.
- Cause: the API allowed only `http://localhost:3000`, but the preview and Playwright use
  `http://127.0.0.1:3000`.
- Do: start the local API with
  `CORS_ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000`.
- A second dev server (another port, e.g. a worktree on :3002) loads REST history through the
  dev proxy but its `/mt5/stream` WebSocket fails: the proxy forwards the page origin. Test
  tick-driven behaviour on :3000, with a unit test, or after deploy (seen 2026-12-04).

### A down backend must never leave a blocking spinner
- Symptom: with the Go API not running (or answering 502) the chart showed "Loading market
  data" forever in an `absolute inset-0 z-20` overlay over the whole chart area; the time
  axis toolbar (time zone, Go to) could not be clicked (platformUi.spec timed out), and a
  page with cached symbols never fetched the failed catalog again.
- Cause: `loadLatestWindow` retries forever, so `loadingAtom` never turned false; the
  overlay took pointer events; `useMarketSymbolCatalog` polled only while no symbols were listed.
- Do: chart status overlays are `pointer-events-none`. A failed history load sets
  `historyLoadErrorAtom` (`useMarketData`), and `chartDataNotice` (`chartLoadingPolicy.ts`)
  turns it into "Market data unavailable · Retrying automatically"; the catalog is polled
  while it failed and toasts only the first failure.
- Where: `ChartArea.tsx`, `useMarketData.ts`, `useMarketSymbolCatalog.ts`,
  `tests/browser/chartDataUnavailable.spec.ts`. Added: 2026-12-10.

### MT5 bars come from rates; live ticks only move the forming bar
- Symptom: the last candle stood still and then jumped every poll (15m: 5 s, 1D: 60 s,
  1W/1M: 5 min) while the bid streamed several ticks a second; TradingView moves it on
  every tick and opens the next bar on its first tick.
- Cause: MT5 candles were updated only by the `refresh=true` rates poll.
- Do: history and every correction stay with rates (`TICK_ONLY.mt5 = false`, no
  `CandleEngine`). A live `tick` message (never a `snapshot` quote, it can be minutes old)
  goes through `tickBarUpdate`: inside the last bar it sets close/high/low (+1 tick
  volume); on the boundary it opens only the adjacent intraday bar. Never a non-adjacent
  bar, never 1D/1W/1M bars (broker sessions/calendar). Keep `closed` as rates set it: a
  `closed: false` bar wins over history in `mergeHistoryWithLiveCandles`, so the next
  rates read could not correct it. After a rates read, `reapplyLatestTick` puts back a
  tick received after the request started.
- Where: `services/market-data/formingBar.ts`, `MarketDataService.ts`,
  `latestBars.ts`, `tests/chart/formingBar.test.ts`. Added: 2026-12-04. Since 2026-12-11 the
  same path serves Binance (klines are its "rates"); a Binance tick adds its traded quantity
  (`BarTick.volume`, `tickVolume` on the quote event) instead of one tick.

### A new broker is a sidecar on the shared bridge protocol, never a new Go service
- Symptom: every MT5 optimisation (merged candle cache, latest coverage, freshness proofs,
  single-flight reads, background refresh, forming-bar fold, tick backfill) lived in
  `mt5stream` with "mt5" hard-coded, so a second broker (FXCM) would have copied ~2000 lines.
- Do: one `brokerfeed.Service` per broker sidecar (`Config.Feed`/`Label`, default MT5), one
  route prefix in `cmd/api/main.go` (`FXCM:`) and one `backendFeeds.ts` entry (`catalog:
  "broker"`). The sidecar implements `bridge/feed_protocol.py` (freshness proof, `limit + 1`
  cursor probe, Go-to shaping, message builders) and, unless it is MT5, subclasses
  `bridge/feed_server.FeedBridge` (catalog, `stream.set`, history/backfill on the worker pool,
  tick flush) so it only adds the broker client (FXCM, OANDA). Never write a
  literal `"mt5"` in `brokerfeed`; `feed_name_test.go` fails if a source name leaks.
- Broker data differs from MT5's contract: FXCM `PointSize` is the pip (EUR/USD 0.0001), the
  catalog `point` must be the price step `10^-digits`; brokers report CFDs in their contract
  currency (USOil base = quote = USD), so classify by path (`commodit`/`energ`) before
  treating base + quote as a currency pair.
- Broker SDK prices are float64: ForexConnect history returned `1.0887200000000001` on
  production. Round bars and backfill ticks to the offer's `digits` in the sidecar
  (`round_prices`), the same as live ticks, before they reach the cache and alert levels.
- FXCM subscriptions: a new account streams ~20 of 517 offers. `SetSubscriptionStatus` one
  offer per blocking request took ~3 s each (25 min for 497); one request with a child per offer
  (`subscription_request`, 50 per batch) took 7 s for 333. The open session's offers table and
  listener then showed only 240 of 517 (re-reading the table for 60 s did not help) while a new
  login listed all, so the sidecar logs in again once after subscribing.
- Check every new broker instrument group against its own history before listing it: compare
  the offer quote (price, time) with the last 1m bar. FXCM demo share CFDs failed (weekend
  quotes up to 628% off and 24-40 h newer than the last bar, Asian history 67 h behind,
  `.ext` no history), so their charts hung on "Loading market data" (the freshness proof
  never passes, the frontend keeps refetching). Shares are hidden (`FXCM_INCLUDE_SHARES`).
- Never build a request id from the clock. With parallel bridge history reads, ids made of
  `time.Now().UnixNano()` collided on Windows (coarse clock): the second request replaced the
  first in `pendingHistory`, which waited the full 60 s timeout (30 instruments: one or two
  took 62 s / 122 s while the sidecar answered every read in <= 3 s). Use the service counter
  (`nextHistoryID`); `TestParallelHistoryRequestsGetDistinctIDs` guards it.
- Blocking broker SDK calls go on the shared `bridge/feed_workers.py` pool, and the Go service's
  `HistoryConcurrency` must equal the sidecar's worker count (more only queues there, fewer
  wastes workers). FXCM: one price history communicator per worker; 4 workers are ~1.8x
  faster, 6 or 8 add nothing on the demo server.
- Where: `backend/internal/brokerfeed/`, `backend/bridge/{feed_protocol.py,fxcm_stream/}`,
  `frontend/src/services/market-data/{backendFeeds.ts,symbols.ts}`,
  `frontend/tests/chart/backendFeeds.test.ts`. Added: 2026-12-14.

### A new market feed is a backend source, never a second browser pipeline
- Symptom: Binance used to be a separate browser provider (direct WebSocket + REST from the
  browser, no cache, no forming-bar or freshness logic), duplicating what MT5 already did.
- Do: the Go API serves every feed with one contract (`internal/marketfeed`: types, `Hub`,
  handler, candle/coverage helpers, `NewRouter`); a feed implements only the source side
  (`brokerfeed` for the MT5 and FXCM sidecars, `binancestream`). In the browser everything is shared (`BackendFeedProvider`,
  `marketFeedApi`, `loadFeedPage`, `latestWindowLoader`, `latestBars`, `formingBar`,
  `historyFreshness`, `dailyChange`); per-feed differences live only in `backendFeeds.ts`.
  Gate on `isBackendFeed(provider)`, never on `provider === "mt5"` (MT5-only: sessions/market
  status). Binance app ids are `BINANCE:<PAIR>` because brokers list the same names
  (`BTCUSDT`) at other prices; the wire speaks raw names (`feedSymbol` / `appSymbolId`).
- Load catalogs with `Promise.all` per feed: a failed feed keeps its last catalog and its
  watchlist entries (no `sanitizeWatchlistsForCatalogAtom` that round), a 404 means the feed
  is disabled on that backend, and a ready catalog retrying one feed must not flip the status
  (chart effects depend on it).
- Where: `backend/internal/marketfeed/`, `backend/internal/binancestream/`,
  `services/market-data/backendFeeds.ts`, `store/marketSymbolStore.ts`,
  `tests/chart/backendFeeds.test.ts`, `tests/chart/feedLiveCandles.test.ts`. Added: 2026-12-11.

### Decode Binance stream payloads with every case-twin field declared
- Symptom: the Go Binance service subscribed fine but no tick or kline ever arrived
  (decode errors; when they decoded, open time and low were wrong).
- Cause: `encoding/json` matches keys case-insensitively. Binance sends twins: `e` (event
  type, string) and `E` (event time, number), `t`/`T`, `l`/`L`, `v`/`V`, `q`/`Q`, `m`/`M`. With
  only `e` declared, `"E":123` lands in it and fails; `T` overwrote the kline open time `t`,
  `L` the low `l`.
- Do: declare both twins with exact tags in every Binance struct (`aggTradeEvent`,
  `klineEvent`), even the ones you ignore, and test with a real payload that contains them.
- Where: `backend/internal/binancestream/stream.go`, `service_test.go`. Added: 2026-12-11.

### Every MT5 chart pane needs its own rates refresh
- Symptom: in a 2-chart layout the non-active MT5 pane kept its last bar from load time
  (no new 1m bars after minutes) while its price label moved.
- Cause: only `useMarketData` (active chart) polled MT5 rates; `usePaneMarketData` loaded
  history once.
- Do: other panes call `refreshFeedLatestBars` through `enqueuePaneHistory` every
  `2 x latestBarsRefreshMs` (min 10 s), skipping the key the active chart already polls.
- Where: `components/chart/ChartLayoutWorkspace.tsx`, `services/market-data/latestBars.ts`.
  Added: 2026-12-04.

### Never request an older page the bounded series would discard
- Symptom: on production BTCUSDm 15m, at 4900 of 5000 bars a pan left downloaded 1000 bars
  (100 kept), then downloaded another 1000 bars that the store dropped entirely, before the
  cursor was marked exhausted (2026-12-09).
- Cause: `loadOlderCandles` always asked for `historyPageBars(timeframe)`, while the store
  keeps the newest `MAX_CANDLES_PER_SERIES` (5000) bars and trims the oldest.
- Do: ask for `olderHistoryPageBars(timeframe, loaded, MAX_CANDLES_PER_SERIES)`; 0 marks the
  cursor exhausted without a request. The 5000-bar cap itself is a design limit shared by
  the store, the indicator runtime (`indicatorCandleWindow.ts`) and the Go Pine runtime
  (`maxCompileCandles`, a fifth more): raising it means raising all three (backend rebuild).
- Where: `historyPolicy.ts`, `hooks/useMarketData.ts`; `tests/chart/historyPolicy.test.ts`.
  Added: 2026-12-09.

### Bound empty older-history pages per cursor
- Symptom: at the start of a symbol's history every pan at the left edge re-sent the same
  `before=` request (2 attempts, each with sidecar retries on the single MT5 history
  worker) and logged "Older history load failed".
- Cause: MT5 cannot tell a cold page from the first bar, so an empty page has no
  `has_more`; `loadOlderCandles` returned `retry` forever.
- Do: `loadHistoryPage` returns an empty unannotated page (no throw); `loadOlderCandles`
  marks the cursor exhausted after `MAX_EMPTY_OLDER_PAGES` (2) empty pages. `loadHistory`
  still throws on it so caches (indicator/replay context) never store a cold empty page.
- Where: `hooks/useMarketData.ts`, `HistoricalDataService.ts`. Added: 2026-12-04.

### Resolve saved symbols against the broker catalog wherever they are restored
- Symptom: a saved 2-pane layout on production showed pane 2 (`EURUSD 15m`) blank with no
  message; the broker (Exness) only lists `EURUSDm`.
- Cause: only the active chart symbol went through `resolveCatalogMarketSymbolId` when the
  catalog loaded. Layout panes, chart tabs and `setSymbolAtom` used the saved spelling, and
  a symbol missing from the catalog silently cleared the series.
- Do: run every restored symbol through `resolveMarketSymbolId` (`symbols.ts`): it is in
  `normalizeChartPanes` and `setSymbolAtom`, and `resolveChartPaneSymbolsAtom` re-runs it
  when the catalog loads after a cold-start restore. Never guess between two variants. Show
  `InvalidSymbolNotice` for what still does not resolve.
- Where: `store/replayLayoutStore.ts`, `store/marketSymbolStore.ts`,
  `components/chart/InvalidSymbolNotice.tsx`, `tests/chart/paneSymbolResolution.test.ts`.
  Added: 2026-12-04.

### A cold MT5 load recovers on its own; never hand it to the periodic refresh
- Symptom: a symbol/interval the browser never loaded stayed blank on 1M (and 1W); the same
  symbol on 1m looked fine. Reproduced on production (seed hidden ~9 s) and with
  `page.route` failures (blank until the 5-minute refresh).
- Cause: every failure during the cold load (network, 5xx, bridge timeout, unverifiable
  window) went to the periodic refresh effect: 2 retries (1 s, 3 s), then its interval:
  3 s on 1m, 5 minutes on 1W/1M.
- Do: first loads go through `loadLatestWindow`: poll a pending fill without
  `refresh=true` (it cancels the fill), one explicit refresh only when a finished read lacks
  the current bar, back off 1-10 s on failures until complete, publish once. The periodic
  refresh and the favorite prefetch wait for `historyCompleteKey`. Panes use the same loader
  through `enqueuePaneHistory`.
- Never paint the pending seed (`canPublishHistoryPage` requires not pending). Tried
  2026-12-04 and reverted the same day: the chart loaded in two steps, and an EMA computed on
  the 24-bar seed was a short stub that was recomputed on every 750 ms poll (the user saw it
  flicker) until the full window landed.
- Where: `services/market-data/latestWindowLoader.ts`, `historyFreshness.ts`,
  `hooks/useMarketData.ts`, `components/chart/ChartLayoutWorkspace.tsx`;
  `tests/browser/mt5ColdHistoryLoad.spec.ts`. Added: 2026-12-04.

### Poll a pending MT5 fill fast first; measure the fill before choosing a poll interval
- Symptom: on production every switch to an interval the browser had not loaded showed
  "Loading market data" for ~1.1-1.5 s although every API call answered in 80-550 ms.
- Cause: the latest-window read answers a pending seed (e.g. 200 of 720 bars); the backend
  had the full window 100-180 ms later (measured with 50 ms polls on 10 symbol/intervals),
  but `loadLatestWindow` waited a flat 750 ms before asking again.
- Do: `pendingFillPollDelayMs` (`historyPolicy.ts`): 100, 150, 250, 500, then 750 ms.
  Polls are cheap cache reads (the fill is single-flight, never `refresh=true`). Measure a
  pending flow per request (`prodtime`-style probe: request start/end + loader on/off)
  before blaming MT5.
- Where: `historyPolicy.ts`, `latestWindowLoader.ts`, `tests/chart/latestWindowLoader.test.ts`,
  `tests/browser/mt5ColdHistoryLoad.spec.ts` ("paints without a 750 ms wait"). Added: 2026-12-04.

### A slow cold MT5 read is MT5's M1 download; warm it, do not reshape the request
- Symptom: a symbol's first 1M load took ~10-12 s on production; the same read a second time
  took 0 ms, and so did 1W/1D/4H of that symbol.
- Cause: MT5 builds every timeframe from M1 and downloads a symbol's M1 history on its first
  read, then keeps it on disk; cost grows with depth (cold 1M: 24 bars ~2 s, 60 bars ~8 s,
  12-bar steps to full depth 31 s). Merging the seed and the fill into one read was measured
  and does not help.
- Do: let the Go warmer (`internal/brokerfeed/warmer.go`) pre-read 1M in small steps while the
  single history slot is idle; it yields to every user read (slot, flights, background fills,
  2 s grace). Keep the grace below the 3 s latest-bars refresh of 1m charts or the warmer
  starves. Do not run warm reads with `refresh=true`.
- Warm breadth-first and by what users chart: depth-first in catalog order (240 bars per
  symbol, stocks first on Exness) reached ~17 of 358 symbols in 10 minutes. Stage 1 warms
  every symbol to the first-load depth (72 monthly bars), stage 2 deepens; Market Watch and
  currencies/metals go before stocks (`warmClassRank`).
- A warmed 1W/1M window must not lose its freshness proof after 60 s: it is current until
  the next bar can open (`barCurrentUntilNextOpen`, 14 h broker-clock margin because MT5 bar
  times are the broker's clock). Otherwise every first load waits for a native refresh
  (~1.6 s measured on a warmed EURGBPm 1M).
- A warm 1M does not warm intraday charts. Production 2026-12-04, symbols already warm on 1M:
  first 4H read 1.2-2.5 s, first 1W 0.75-1.4 s, the rest 90-460 ms. The cost is the first
  intraday read of a symbol (a first 2H took ~1.8 s, the 4H right after ~330 ms) and it
  stayed paid 10+ minutes later (4H 73-230 ms). So stages 2-3 read 4H@400 and 1W@100 per
  symbol (`warmStages`). Correction after deploy: each interval is built separately; the
  "others become fast" effect lasts only minutes (isolated first reads on 4H-warmed
  symbols: 2H/1H/30m/15m 0.7-1.7 s). Measure each interval in isolation, spaced out. Warming
  every interval for every symbol costs ~5 s of the slot per symbol, so 1H/30m/15m/2H are
  `priorityOnly` stages (watchlist, opened, currencies/metals). Measure per timeframe with `refresh=true` reads (they bypass the Go
  cache) before assuming one warm timeframe covers the others.
- FXCM is slow for another reason (its server answers 1200 daily bars in 4-8 s) but the same warmer helps: one pass of 1D and 1H
  per symbol (`warmStagesOf`). Stages are per feed; do not give a feed MT5's stages.
- Where: `warmer.go`, `warmer_test.go`, `History`/`HistoryAround` record opened symbols.
  Added: 2026-12-04.

### Never serve the Go history cache by count alone
- Symptom: a chart loaded a few bars, then the rest ~10 s later. On production
  `1D&limit=300` answered 6 bars marked fresh and complete right after the watchlist quote's
  `1D&limit=6` read (XAGUSDm, EURAUDm).
- Cause: `s.history` merges every read (quotes, 5-bar refreshes, seeds, older pages, Go-to
  windows); `limitCandles(cache, limit)` said nothing about how deep the newest contiguous
  window was.
- Do: a latest-window cache hit goes through `cachedLatestWindow` (requested bars inside the
  latest coverage, or the series start); record coverage only from latest reads (before=0,
  around=0) in `performHistoryRequest`. Probe with the real API after a short read, not only
  a cold read.
- Where: `internal/brokerfeed/latest_coverage.go`, `latest_coverage_test.go`. Added: 2026-12-04.

### One store, one connection per symbol
- Do: all providers fan events into `marketDataStore`; `MarketDataService.subscribe` dedupes by
  `subscriptionKey`. Never open a second socket or store for a symbol (project rule).

### Production API down looks like a frontend bug
- Symptom: empty chart plus "MT5 symbol catalog failed" toast on the live site.
- Cause: `api.tradingterminal.io.vn` returned Cloudflare 530 (origin down).
- Do: check the API before debugging the UI; for local work run the Go API + sidecar (see
  `tooling.md`).

### Daily Chg/Chg% is last minus the previous session close, never minus the previous tick
- Symptom: watchlist XAU showed +0.01% while TradingView showed +2.6%; every MT5 row hovered
  around 0.00%.
- Cause: `BackendFeedProvider` computed `change` from the previous tick. TradingView's Chg is
  `last - close of the previous daily session`.
- Do: MT5 quotes leave `change`/`changePct` NaN; `MarketDataService.applyDailyChange` fills
  them from the newest finished D1 bar (`services/market-data/dailyChange.ts`), refetched
  when the next D1 bar finishes. Show "—" while the reference loads.
- Forex, metals, indices, commodities: never use the broker D1 close. Exness D1 closes at
  00:00 UTC, but TradingView ends those days at 17:00 New York (DST-aware); EURAUD showed
  +0.11% vs TradingView's +0.27% (2026-12-11). `dailySessionFor` + `sessionChangeReference`
  read that close from H1 bars and return null (retry) when the window does not reach it.
  Exness pauses every index/energy/metal CFD 17:00-18:00 New York (UKOIL until 20:00), so
  the last bar before the pause is that close. Crypto keeps D1 (TradingView: Etc/UTC).
  US stocks (`NEW_YORK_STOCK_SESSION`): the regular close, kept until the next 09:30 open,
  like TradingView's Chg before the open. Trading days come from `usMarketCalendar.ts`
  (NYSE rules: holidays skipped, 13:00 early closes; New Year on a Saturday is not
  observed); `usMarketCalendar.test.ts` pins the official 2026-2028 list. Unscheduled
  closures (days of mourning) are not derivable from rules. Exness stock CFDs trade
  extended hours, so their D1 close is ~19:00 New York (AAPLm read -0.10% vs TradingView
  -3.08%). Our "last" is the Exness extended-hours price, so before the open our Chg% is
  TradingView's Chg plus the pre-market move; that is expected, not a bug. Exness stops
  some regular-hours-only stocks (JPM, KO, XOM, BABA) at ~15:45 New York.
  OANDA DE30EUR / AU200AUD / HK33HKD end their TradingView day earlier (their futures
  break), so those three can differ from OANDA by a few tenths of a percent.
- Measure TradingView's Chg with its public scanner
  (`POST https://scanner.tradingview.com/<global|cfd|crypto>/scan`, columns
  `close, change, change_abs, open, high, low, timezone`) and match it against our H1 bars
  per candidate boundary hour; high/low of the current day pins the session start.
- Where: `dailyChange.ts`, `MarketDataService.ts`, `tests/watchlist/dailyChange.test.ts`.
  Added: 2026-12-03, sharpened 2026-12-11.

### Read the running bar with `refresh=true`; a plain window keeps its first snapshot
- Symptom: today's volume in the symbol details stood still for up to an hour (FXCM 1H: 269 against 4,985; USDJPYm 33
  against 1,126). Seen only on production with real data.
- Cause: the server's cached latest window counts as current until the next bar opens, so its last bar keeps the
  volume and range of the first read. Ticks never carry volume. Binance streams its bars and is not affected.
- Do: read the window once, then join a small `refresh: true` tail (`latestRefreshBars`) over it (`joinTail`); with a hole
  in between, read the whole window with `refresh`.
- Where: `services/symbolDetails/historyFeed.ts`, `tests/watchlist/symbolDetails.test.ts`. Added: 2026-12-22.

### Build MT5 trading days from intraday bars, not from the feed's 1D
- Symptom: performance of MT5 symbols was off, gold 1M +0.53% against TradingView's -1.18%, AAPL 1W 2.46% against 0.67%.
- Cause: Exness daily bars open at 00:00 UTC. Re-dating them (next lesson) does not move their open and close.
- Do: `detailPlan` + `sessionDayBars`: 4H bars for 17:00 New York classes (the backend anchors them there, 1249 a page),
  30m for US stocks, because only half hours start at 09:30. A page cuts its oldest day: keep those bars and join them to
  the page before. Never mix both sources, and pass on whether the days are complete: a year or a 52 week range whose
  start is missing shows nothing, not a number from the wrong base.
- Where: `services/symbolDetails/historyFeed.ts`, `tests/watchlist/symbolDetails.test.ts`. Added: 2026-12-22.

### Do not take a window that is still pending for the whole history
- Symptom: a symbol new to the server left the details panel short for up to 6.6 s, and after the last poll the 90 bars it
  had counted as all there is.
- Cause: pending fills were polled on a flat 2.5 s timer, and giving up was treated as "complete".
- Do: show the partial bars, ask again with `waitMs` and `pendingFillPollDelayMs`, call it complete only without
  `refreshPending` or with as many bars as asked for, otherwise start over later.
- Where: `services/symbolDetails/historyFeed.ts` (`readWindow`). Added: 2026-12-22.

### Store a list that several devices edit as an object by id
- Symptom: device B adding a note deleted the note device A had just added on the same symbol.
- Cause: the settings PATCH merges objects key by key but replaces arrays whole.
- Do: `{ id: item | null }`, null for a deleted item (a missing key means "unchanged"), send only changed ids, adopt the
  document the PATCH returns, drop a GET that started before a save. Keep reading the old list format.
- Where: `services/symbolDetails/symbolNotes.ts`, `store/symbolNotesStore.ts`, `backend/internal/settings/model.go`
  (`deepMerge`). Added: 2026-12-22.

### Date a daily bar by its trading day, not by the UTC date of its open
- Symptom: a year's first bar and "N days ago" were one day off on FXCM; Exness forex had a sixth, tiny
  day per week.
- Cause: FXCM daily bars open at 17:00 New York (21:00/22:00 UTC of the date before). Exness bars open at
  00:00 UTC and Sunday evening is a bar of its own with ~2 hours in it.
- Do: go through `tradingDayBars(candles, sessionBreakSessionFor(symbol))`: date = open + 4 h, Sunday merged into
  Monday for 17:00 New York classes unless the symbol also trades on Saturday. FXCM's bar that opens on Saturday
  22:00 UTC (a few ticks) is dropped: TradingView has none, and merged it moves Monday's open. Today's bar is summed from
  1H bars (`currentDayBar`). `dailySessionFor` is null for FXCM, `sessionBreakSessionFor` is not.
- The MT5 session report is often `unknown` on production: a tick of the last five minutes proves an open market,
  the calendar a closed one, otherwise show nothing (`marketState`).
- Where: `services/symbolDetails/{dailyBars,marketState}.ts`. Added: 2026-12-22.

### Do not trust broker currency metadata for metals
- Symptom: `XAUUSD247m` grouped under Forex, flag-only logo, no pip digit.
- Cause: Exness reports it with `currency_base: "USD"` under a `Forex` path.
- Do: `marketSymbolFromMt5` takes the base from a metal code prefix (XAU/XAG/XPT/XPD) before
  the broker's field. Symbol search ranks shorter ticker-prefix hits first so `XAUUSD`
  picks `XAUUSDm`, not the 24/7 variant.
- Where: `services/market-data/symbols.ts`, `tests/watchlist/symbolCatalog.test.ts`.
  Added: 2026-12-03.

### Every alert trigger path must notify the open tab, once per event
- Symptom: "price touched the alert, no notification" kept coming back after fixes.
- Cause: only the path where this tab committed first notified. `alreadyTriggered` (worker
  or another tab won the race) returned "discarded", the 60 s reconcile ignored the
  `triggerAlert` result, and Firebase never shows a push while any tab of the site is
  visible (it calls the page's `onMessage`, which did not exist). A one-time alert fired by
  a desktop tab never reached the phone: the worker only evaluates active alerts.
- Do: route every path through `deliverAlert` / `presentAlertLocally`
  (`services/notifications/notify.ts`); it claims `alertNotificationKey` (canonical event id)
  first. Only the committing evaluator (`remoteChannels`) sends Telegram/Discord; push
  fans out by signed-in user (`/api/push/send` `fanOut: true`, no token needed), and a
  worker device that lost the race still pushes to itself. Keep `eventKey` in FCM data =
  the SW tag (the SW drops a second copy while the first is shown).
- Where: `useAlertEngine.ts`, `usePushTriggerReconcile.ts`, `useForegroundAlertPush.ts`,
  `alertNotificationDedupe.ts`, `tests/alerts/alertDeliveryReliability.test.ts`.
  Added: 2026-12-04.

### Never evaluate alerts on one polled MT5 tick per interval
- Symptom: a wick on the chart crossed the alert line, the alert never fired.
- Cause: the sidecar polled `symbol_info_tick` every 100 ms, which returns only the newest
  tick; MT5 bars (chart history) include the ticks in between. A read-only probe of the
  local terminal found 3 in-between XAUUSD ticks within one second.
- Do: `changed_tick_messages` replays in-between bid changes with `copy_ticks_from(...,
  COPY_TICKS_INFO)` before the newest tick. Go retains 16384 ticks per symbol for the
  worker's replay.
- Where: `backend/bridge/mt5_stream/mt5_server.py` (`intermediate_tick_payloads`),
  `test_mt5_server.py`, `internal/brokerfeed/service.go`. Added: 2026-12-04.

### Gate alerts on the browser clock, never on broker/snapshot timestamps
- Symptom: an "Every time" alert fired twice at once (two toasts, log rows 02:15 and 02:37).
- Cause: the first quote after subscribing was the sidecar's cached snapshot (21 minutes
  old); it triggered, and the 60 s re-arm gate compared that old event time with `now`, so
  the next live tick fired again. Broker clocks also run ahead (+36 s seen).
- Do: `isLiveAlertQuote` (stale quotes are only the previous price) and
  `recurringRearmBlocked` with a local fire time (`services/alertConditions.ts`).
- Where: `hooks/useAlertEngine.ts`, `tests/alerts/alertDeliveryReliability.test.ts`.
  Added: 2026-12-04.

### Enforce alert rules in the canonical backend, not per evaluator
- Symptom: one "Every time" alert sent three Discord messages within 20 s (open tab, then
  the worker twice), each a new event.
- Cause: the re-arm gate lived in each evaluator: the browser had its own, the worker kept
  one per push device, and `Repo.Trigger` accepted any new market time. N evaluators = N
  events.
- Do: put the rule in `Repo.Trigger` (`RecurringRearmWindow`, returns the existing event
  as `alreadyTriggered`); evaluators may pre-filter (`recurringRearmActive` with the
  canonical `lastTriggeredAt`) but the backend decides. Integration test:
  `repo_integration_test.go` (needs `ALERTS_INTEGRATION_DATABASE_URL`).
- Where: `backend/internal/alerts/repo.go`, `frontend/src/server/pushAlertEvaluator.ts`.
  Added: 2026-12-04.

### iPhone push needs the installed Home Screen web app
- Symptom: Windows and Discord got the alert, the user's iPhone never did.
- Cause: iOS (16.4+) delivers web push only to a site opened from the Home Screen as a web
  app; a Safari tab has no `Notification`/push at all. Without a web app manifest, "Add to
  Home Screen" makes a Safari shortcut, so the iPhone could never register a token. The
  installed app's user agent also lacks "Safari", which the Google sign-in webview guard
  rejected.
- Do: keep `app/manifest.ts` (`display: standalone`) and `appleWebApp`; pass
  `isStandaloneDisplay()` to `assertGoogleAuthBrowser`; on iOS tabs show
  `IOS_HOME_SCREEN_PUSH_MESSAGE` instead of "not supported".
- Where: `frontend/src/app/manifest.ts`, `services/platform/displayMode.ts`,
  `services/auth/browserAuthPolicy.ts`, `services/notifications/push.ts`,
  `tests/ui/browserAuthPolicy.test.ts`. Added: 2026-12-04.

### Prune unregistered FCM tokens and report send failures by code
- Symptom: fan-out said `sent: 2, devices: 3`; the phone never showed the alert while
  Windows did, and nothing said which device failed or why.
- Cause: no code path removed a token FCM reports as unregistered, so stale devices piled
  up and the evaluator retried them every run; "sent" counts FCM accepting the message,
  not the device showing it.
- Do: classify errors with `pushSendErrors.ts` (`isDeadPushTokenError`), unregister dead
  tokens in `/api/push/send`, return `failed` codes (never tokens). In the service worker,
  always reach `showNotification` even when `getNotifications` fails.
- Where: `frontend/src/server/pushSendErrors.ts`, `app/api/push/send/route.ts`,
  `server/pushAlertEvaluator.ts`, `app/firebase-messaging-sw.js/route.ts`. Added: 2026-12-04.

### Re-arm "Every time" by market time everywhere the backend does
- Symptom: with the browser closed, an "Every time" alert that stayed true fired 64 s, then
  119 s apart instead of every 60 s.
- Cause: `Repo.Trigger` re-arms by the event's market time (`triggered_at` = tick time). The
  evaluator gated by wall clock and then matched the first replayed tick since its last run,
  still inside that window: the backend returned `alreadyTriggered`, and the Go watcher's
  1-minute kick cooldown was spent on nothing.
- Do: in the evaluator split replay ticks with `splitAtRecurringRearm` (earlier ticks are only
  the previous point of a crossing); the watcher's `blocked` checks the tick's market time.
  All `lastTriggeredAt` values in the evaluator are market times (ms).
- Where: `frontend/src/server/{pushAlertEvaluator,pushAlertDeliveryPolicy}.ts`,
  `backend/internal/alertworker/watcher.go`, tests in `alertDeliveryReliability.test.ts` and
  `watcher_test.go`. Added: 2026-12-04.

### Never do arithmetic on an untyped SQL parameter
- Symptom: after a backend rebuild every "Every time" alert trigger returned 500 ("Alert sync
  failed"); unit tests and CI were green.
- Cause: `triggered_at > $3 - ($4::bigint * interval '1 millisecond')`. PostgreSQL cannot pick
  the `-` operator for an unknown-typed `$3` (date/timestamp/timestamptz), so the statement
  fails at plan time. Unit tests never reach PostgreSQL.
- Do: compute bounds in Go and compare columns with plain parameters, or cast (`$3::timestamptz`).
  Any new repository SQL needs the integration test run: CI's `backend` job runs PostgreSQL 16
  with `ALERTS_INTEGRATION_DATABASE_URL`; add the matching variable for other packages.
- Where: `backend/internal/alerts/repo.go` (`Trigger`), `repo_integration_test.go`,
  `.github/workflows/ci.yml`. Added: 2026-12-04.

### One bad row must not fail a whole list endpoint
- Symptom: `GET /execution/accounts` returned 503 on every poll while `account-layout`
  (same gateway) returned 200.
- Cause: the Rust gateway's `list_accounts` decoded every `execution_accounts.metadata` as a
  full `EaAccountSnapshot`; managed (`windows_vm`) rows hold `{}` or
  `{managedEa, eaVersion, terminalBuild}`, so the 500 hid every EA account too. Go turns
  any gateway failure into 503.
- Do: filter rows to the shape the endpoint owns (`connector_kind = 'ea'`; managed accounts
  come from the connector endpoint) and skip + `warn!` a row that does not decode. When one
  gateway route 503s and its siblings work, suspect data, not the process.
- Where: `backend/execution/crates/execution-gateway/src/main.rs` (`list_accounts`).
  Added: 2026-12-04.

### Never turn a missing stored time zone into "UTC" at load
- Symptom: closed-browser Discord/Telegram alerts said "Múi giờ hiển thị: UTC" while the
  open tab's messages used the chart zone (Asia/Ho_Chi_Minh).
- Cause: "unknown" was turned into the string "UTC" at three layers: `pushAlertStore` at
  load, Go `normalizePushDevice` on write, and the `push_tokens.notification_time_zone`
  column (`NOT NULL DEFAULT 'UTC'`). Fixing only the frontend changed nothing live: the DB
  still returned "UTC". So the sibling-device fallback (`ownerNotificationTimeZones`) and the
  Go API's saved chart setting (`resolveIntegrationTimeZone`, used only for an empty zone)
  never ran.
- Do: keep "unknown" unknown end to end (NULL column, empty in Go, undefined in TS); only the
  final message formatter may default to UTC. When a fallback "never runs", check every
  layer that stores the value, including column defaults, and verify live, not by unit test.
- Where: `frontend/src/server/pushAlertStore.ts`, `backend/internal/alerts/{model,push_devices}.go`,
  migration `0044_push_device_unknown_time_zone`. Added: 2026-12-04.

### Backfill in-memory ticks after a reconnect, and hide the symbol until it lands
- Symptom: after a Go API rebuild no ticks existed for ~33 s; a level touched and left in
  that gap would never fire, although the chart (copy_rates) shows the wick.
- Cause: `brokerfeed.Service` keeps ticks only in memory and the sidecar only streams new
  ticks. Serving live ticks before the gap is refilled would also move the watcher's and
  the evaluator's cursors (received_at) past the gap, so later-merged ticks are skipped.
- Do: on each bridge connect send `ticks.backfill` for `TicksSince` symbols
  (`replayStream`), starting at the last tick held when the connection opened
  (`backfillFrom`), not the current last tick: a chart or watchlist can stream the symbol
  live before an alert reads it, and that live tick would hide the whole gap (seen live
  2026-12-04: 1 tick merged); give merged ticks `ReceivedAt` = market time; keep the symbol out of
  `TicksSince` while `backfillPending` (bounded, an old sidecar never answers); kick the
  evaluator when done. Do not backfill chart/watchlist-only symbols.
- Where: `backend/internal/brokerfeed/backfill.go`, `backfill_test.go`,
  `bridge/mt5_stream/mt5_server.py` (`backfill_tick_payloads`). Added: 2026-12-04.

### Never prune a protected flat-only candle series
- Symptom: after YTD (or any switch to an interval under 900 bars) the chart went blank about
  2 s later and stayed blank; the range buttons stayed disabled.
- Cause: series under the repository threshold (`getChartOptimizationDecision`, 900 bars on a
  capable device) live only as flat arrays in `candlesAtom`. `commitCandleRepository` deleted
  every flat key without a repository whenever another key was committed, so the background
  favourite prefetch of 1m (900 bars) dropped the active 1D series.
- Again (2026-12-22): the short series of *other* symbols were still dropped, so the months of a hovered
  symbol were read ahead, thrown away by the next 900-bar write and read again by the click.
- Do: prune flat series with `pruneFlatCandleSeries`. "No repository" does not mean "evicted": only a series
  that just lost its repository goes. Short series of other symbols have their own budget (48 series,
  20,000 bars, oldest first).
- Do: when something read ahead is read again, log the store's writes and evictions with their keys first. The
  24-series limit was the suspect here and had evicted nothing.
- Where: `store/marketDataStore.ts`, `services/market-data/candleRepository.ts`; `candleRepository.test.ts`,
  `dateRangeSymbol.spec.ts` ("pointing at a symbol"). Added: 2026-12-04. Updated: 2026-12-22.

### Test cold MT5 windows on purpose
- Symptom: date ranges worked locally but not on production.
- Cause: production often answers a first window with a few cached bars (`refreshPending`,
  or the 6 bars the daily-change request cached for `1D limit=6`); locally the cache is warm.
- Do: probe with Playwright `page.route` on `/api/v1/mt5/history`: answer the first request
  per interval with `candles.slice(-6)` (optionally `refreshPending: true`) and delay
  `before=` pages a few seconds, then poll `__chartInteractionTest.snapshot()`. Do not hammer
  production to make a symbol cold: its MT5 refresh queue backs up for every user.
- Where: `ChartTimeToolbar.tsx` (range flow), `hooks/useMarketData.ts`. Added: 2026-12-04.

### Keep the bridge's freshness proof when the API holds no tick
- Symptom: a symbol nobody streams (watchlist daily change, prefetch, alerts) answered every
  cached `/mt5/history` read with `refreshPending: true, freshnessKnown: false`; the browser
  polled forever and each read queued another native refresh on the single MT5 history slot
  (`defaultHistoryConcurrency = 1`), slowing every user.
- Cause: `historyFreshness` judged only from `s.ticks` (streamed ticks). The sidecar already
  proves freshness against MT5's own newest tick (`freshness_known`, `minimum_fresh_bar_time`),
  but that proof was dropped after the response.
- Do: `applyHistory` stores the proof per series (`historyVerified`); without a streamed tick
  `historyFreshness` trusts it for `historyVerificationTTL` (half a bar, 15-60 s). Measured
  locally: old binary pending on every read after the first; new binary pending only once
  per TTL.
- Where: `backend/internal/brokerfeed/service.go`; test
  `TestVerifiedHistoryWithoutStreamedTickIsNotRefreshedAgain`. Added: 2026-12-04.

### A held tick proves freshness only while its symbol streams
- Symptom: Monday 2026-12-14, EURUSDm 1m/15m/1H/4H `/mt5/history` returned windows ending on
  Friday 21:45 with `freshnessKnown: true, stale: false` and no refresh; every other cold
  window answered `refreshPending` as designed. The chart healed only through the browser's
  `refresh=true` poll.
- Cause: `historyFreshness` trusted `s.ticks[symbol]`, but `s.ticks` keeps the last tick of
  every symbol ever streamed. EURUSDm was streamed on Friday and by nobody since, so its
  Friday tick "proved" the Friday window current. Same mid-week for any symbol that stopped
  streaming.
- Do: `liveTickLocked`: a held tick counts only while the symbol is in the stream set sent on
  this connection (`streamedSince`, set in `syncStreamSymbols`, cleared on connect/disconnect)
  and it arrived after the symbol joined (the bridge sends each added symbol's current tick).
  Otherwise fall back to the bridge proof (`historyVerified`) or report unknown + background
  refresh. Check cold windows after a weekend with `/history` without `refresh` for symbols
  nobody has open.
- Where: `backend/internal/brokerfeed/service.go`; tests
  `TestHistoryFreshnessIgnoresTickOfSymbolNoLongerStreamed`,
  `TestBrowserSubscriptionsReplaceBridgeDynamicSymbolSet`. Added: 2026-12-14.

### Anything grouped by array identity needs stable arrays on every path
- Symptom: production sent one `/indicator-runtime/compute` per indicator after the batch route
  went live (AUDJPYm 1m, 3 indicators: 12 single requests in 40 s, 0 batches); the dev
  benchmark showed batches.
- Cause: `IndicatorRuntimeBatcher` groups calls by the candle array reference. A chart with
  fewer bars than the warm-up target (1m: 5000) merged history per indicator into a new array.
  The benchmark fixture had 5000 bars, so the merge path never ran.
- Do: memoize derived candle arrays per source arrays (the cache of `indicatorCandleWindow`). The
  warm-up merge is gone since 2026-12-11 (the server adds warm-up bars), but any new derived
  array must stay stable too. Benchmark or probe with a short chart (production 1m loads ~900
  bars), and count `compute-batch` vs `compute` with `performance.getEntriesByType("resource")`.
- Where: `indicatorRuntimeCache.ts`, `indicatorRuntimeBatcher.ts`. Added: 2026-12-07.

### Never let two calls rotate the same refresh token
- Symptom: after the access cookie lapsed (15 min), a page load logged one 401 per backend
  request (12 on production, 2026-12-07) before the client refreshed and retried.
- Cause: every request went out with the expired cookie; the 401 recovery's `/auth/refresh`
  could run at the same time as the bootstrap `/auth/session`, and both rotate the refresh
  cookie. A replayed refresh token makes `SessionService.Rotate` call
  `RevokeAllUserSessions` (signs the user out everywhere).
- Do: session calls go through `runSessionOp` in `services/api/client.ts` (one at a time per
  tab, Web Lock across tabs); requests wait only when the stored expiry is stale and refresh
  first. The backend returns `accessExpiresIn` + `accessExpiresAt` from `/auth/google`,
  `/auth/session`, `/auth/refresh`. Never call `apiClient` for auth routes outside these helpers.
- Use the relative lifetime: the browser expires a cookie by Max-Age on its own clock. On
  production the test browser's clock was 40 s slow, so the absolute server time read as 940 s
  and the refresh would have come after the cookie was gone (`accessExpiryFromAuthBody`).
- Where: `tests/ui/apiClientSessionTiming.test.ts`, `backend/internal/auth/handler_test.go`
  (`assertAccessExpiry`), `service_test.go`. Added: 2026-12-07.

### After sign-out a 401 is the answer, not a reason to refresh
- Symptom: after signing out, the console kept logging `POST /auth/refresh 401`, one pair per
  retry of `GET /settings/integrations` (production, 2026-12-07).
- Cause: `usePushAlertSync` loaded the delivery credential whenever `workspaceReady` was true,
  and a signed-out workspace is ready too; every 401 then ran `recoverBackendSession`
  (refresh, then Firebase exchange), which can only fail.
- Do: `markBackendSignedOut()` (Firebase reports no user) and a successful `auth/logout` set a
  flag in `services/api/client.ts` that skips 401 recovery until a session call succeeds. A
  hook that calls user-scoped endpoints gates on `backendSessionAtom`, not `workspaceReady`.
- Where: `tests/ui/apiClientSessionTiming.test.ts` ("after sign-out a 401 ..."),
  `hooks/usePushAlertSync.ts`. Added: 2026-12-07.

### Rebase a whole-document save on 409; never swap the visible chart for the server copy
- Symptom: toast "Chart tabs changed elsewhere ... Your pending version remains in this browser
  session" and the chart jumping to another symbol (user screenshot, 2026-12-07).
- Cause: every browser tab/device on one account PUTs the whole task-tab document (the active
  task's workspace includes symbol and interval) at the revision it last saw. The tab that
  saved second got 409, adopted the server copy and `applyTask` replaced its visible chart.
  Also: a revision-0 placeholder built while the backend login had failed was enqueued as
  soon as a session appeared (effects read the commit's stale `workspaceReady`).
- Do: `ChartTaskTabsSyncQueue` keeps the last server document as the merge base; on 409 GET,
  `rebaseChartTaskTabs(base, local, server)` (visible task = local), PUT again; adopt the
  server copy only after repeated conflicts. Send nothing until `prime` (after the bootstrap
  hydration). Compare server copies with sorted keys: jsonb reorders object keys.
- Where: `services/api/chartTaskTabsSyncQueue.ts`, `store/chartTaskTabsStore.ts`,
  `tests/chart/chartTaskTabsSyncQueue.test.ts` ("two browser tabs ..."). Added: 2026-12-07.

### Save a shared document from what the chart was loaded from, not from the page's list
- Symptom: a page left open on a second device saved an old layout over a newer one on switching, Save or
  "set default"; opening the old copy also deleted indicators added elsewhere.
- Cause: `PUT /layouts/:id` had no version check and the page's layout list was read on page load only.
- Do: read, merge (base, chart, server), then write with `baseUpdatedAt`; on 409 read and merge again.
  Keep the base per layout (`layoutBasesAtom`) and move it only when that version is on the chart: moving
  it on every list read makes the other page's additions look like deletions of layouts in other tabs.
  Queue reads after writes, or a quick A → B → A opens the version from before the save.
- Where: `store/layoutStore.ts`, `store/layoutMerge.ts`, `tests/chart/savedLayoutReload.test.ts` ("two
  pages"). Added: 2026-12-22.

### Treat the localStorage drawing cache as possibly stale; never let it beat the server
- Symptom: `POST /drawings/batch` 409 when switching symbol with the app open in more than one
  tab/device (2026-12-07); two BTCUSDm drawings were rewritten at that moment.
- Cause: `loadDrawingsForSymbolAtom` uploaded every cached drawing missing from the server or
  with a higher `clientRevision`, using the cache's old `serverRevision`. A drawing deleted
  elsewhere (tombstone, higher revision) or edited elsewhere gave 409; the 409 retry
  (`rebaseDrawingBatchForLastWriteWins`) then dropped the precondition and re-created or
  overwrote it.
- Do: reconcile with `reconcileCachedDrawings`: upload a cached drawing only if it never
  reached the server, or if it has newer edits and the server revision equals its
  `serverRevision`. Real unsynced edits live in the outbox, not in the cache.
- Where: `components/chart/drawing/persistence/drawingConflictPolicy.ts`,
  `tests/drawing/drawingConflictPolicy.test.ts`. Added: 2026-12-07.

### Settle optimistic Replay controls on the command reply, not on a matching event
- Symptom: Step onto the last bar left the panel on PAUSED while the server was `completed`;
  every further Next bar got 400 "step requires a paused session" (production 2026-12-09).
- Cause: `setOptimisticControls` overrides were only dropped when a server state equalled the
  override. A reply with a status the client did not predict never matched, so the override
  stuck forever.
- Do: `runReplayCommand` takes `optimisticToken()` before sending and calls
  `settleControls(result.snapshot, keys, token)` after; the store remembers the last server
  status/speed (`serverControls`) for replies older than applied events. Set an optimistic
  status only when it actually changes (Step sets `paused` only if playing).
- Where: `store/replayClientStore.ts`, `services/replay/replaySocket.ts`;
  `tests/replay/replayClientStore.test.ts`. Added: 2026-12-09.

### Rewinding a traded Replay discards the trades: confirm, then reset the whole ledger
- Symptom: after one simulated order, Restart always failed (409 "rewinding a traded replay
  requires a fork or resetTrading confirmation"), and Previous bar silently forked a fresh
  account (orders, positions and P&L gone) (production 2026-12-09).
- Do: `restartActiveReplay`/`stepActiveReplay(-n)`/backward `moveActiveReplayTo` ask through
  `setReplayTradeResetConfirm` (registered by `ReplayClientRuntime`; no dialog registered =
  refused). Restart / Previous bar then send `restart`/`seek` with `resetTrading: true`
  (`rewindTradedReplay`); a reply that still holds trading state (backend before the reset
  fix) falls back to a fork. Select bar backwards still forks (its time may be outside the
  dataset).
- Backend: `ledger.reset` must clear every table without an order foreign key too.
  `DELETE replay_orders` cascades only to fills; `replay_positions` and
  `replay_equity_points` (max drawdown peak) stayed behind until 2026-12-09. A rewind needs
  `resetTrading` when ANY order or position exists (`hasTradingState`), not only fills: a
  pending order was submitted at a later simulated time.
- Where: `services/replay/replaySocket.ts`, `components/replay/ReplayClientRuntime.tsx`,
  `backend/internal/replay/trading.go` (`resetLedgerStatements`), `runtime_repo.go`;
  `backend/internal/replay/trading_test.go`. Added: 2026-12-09.

### The Replay stream's opening snapshot is not new data
- Every Replay WebSocket starts with a `snapshot` event of the state the client just hydrated
  from create/fork/connect. Re-preparing it re-downloaded every track's bars and redrew the
  chart once per start/fork. Skip it when the session id matches, its `lastEventSeq` is not
  newer and every track already has bars. Trading events (one fill = four events) refresh only
  `snapshot.trading`, once per burst and off the event chain (`scheduleTradingRefresh`), never
  the bars. Where: `ReplaySocket.handle`. Added: 2026-12-09.

### In a multi-chart layout, Replay controls act on the selected chart's track only
- Symptom: 2 Horizontal, Replay on chart 1, select chart 2: the floating toolbar stayed on
  chart 2, Select bar / Jump / Select date moved chart 1's session, the dashboard showed
  chart 1's price with chart 2's precision, labels ignored the chart time zone (2026-12-09).
- Cause: controls read "is a Replay session open" instead of "does the session own this
  slot". The backend runs one session at a time; its tracks carry `slot`.
- Do: gate on `replaySessionOwnsSlot(snapshot?.tracks, slot)` (toolbar visibility, top
  Replay button, timing menu). A time picked on a chart the session does not own goes
  through `replayActiveChartAt`: it moves the owned session, or replaces it with one for
  the selected chart (`replaceReplaySession`, which confirms through
  `setReplayTradeResetConfirm("replace")` when orders/positions exist). Read the focus track
  as `tracks.find(t => t.slot === activeSlot)`, and format/parse times with
  `resolvedChartTimeZoneAtom` (`formatDateInput`/`parseDateInput(value, timeZone)`).
- Where: `store/replayLayoutStore.ts`, `services/replay/replayActiveChart.ts`,
  `ReplayTimingMenu`, `ReplayDashboard`, `ReplayFloatingToolbar`, `TopToolbar`;
  `tests/chart/multiChartReplayFixes.test.ts`. Added: 2026-12-09.

### Server dependencies must load without Node's require(esm) (Vercel has it off)
- Symptom (production, 2026-12-09, after firebase-admin 13.5 -> 14.6): every `/api/push/*`
  route and `/api/notifications/send|test` answered 500 with an empty body, even without a
  Bearer token; `/api/notifications/capabilities` (no firebase-admin import) stayed 200.
  The Logs panel filled with "Closed-browser alert snapshot sync failed".
- Cause (Vercel runtime log): `ERR_REQUIRE_ESM`, jwks-rsa 4 (CommonJS, pulled by firebase-admin
  14) does `require('jose')` and jose 6 is ESM only. The Vercel function runtime runs Node 24
  but with require(esm) disabled, so the route module crashes at load. Local Node 24, CI and a
  traced-files copy all have require(esm) on and never fail; pinning `engines.node` changed
  nothing.
- Do: reproduce with `node --no-experimental-require-module -e "require('<pkg>')"`. Fix with a
  targeted npm override to a version that ships CommonJS (here `"jwks-rsa": { "jose": "5.10.0" }`,
  same `importJWK`/`exportSPKI` API). After a dependency upgrade, probe one push route
  unauthenticated on production (401 healthy, empty 500 = load crash) and read the Vercel
  runtime log (project Logs page) before guessing.
- Where: `frontend/package.json` overrides,
  `tests/architecture/serverModulesWithoutRequireEsm.test.ts`. Added: 2026-12-09.

### Check in which region Vercel makes the page
- Symptom: every page open waited 0.34 s for the HTML, a static file 0.07 s.
- Cause: `x-vercel-id: hkg1::iad1`: the user enters in Hong Kong, the function ran in Washington (Vercel's default). The page
  has a CSP nonce, so it is made for every visit.
- Do: `frontend/vercel.json` `functions["src/app/page.tsx"].regions`. `preferredRegion` is deprecated in Next 16. Leave routes
  that talk to a database near that database. After the push look at `x-vercel-id` and that the deployment succeeded.
- Measure the HTML with `finalResponseHeadersStart`: `responseStart` is the `103 Early Hints` answer (33 ms). A hidden tab does
  not paint: one gave "9.75 s to first content", the visible page 0.53 s.
- Where: `frontend/vercel.json`. Added: 2026-12-23.

### A symbol catalog outage is per feed: judge it by the chart symbol's feed
- Symptom: with MT5's `/symbols` down and Binance up, an MT5 chart showed no "Market data
  unavailable" notice and a new profile opened `BINANCE:0GUSDC` (alphabetically first pair);
  `chartDataUnavailable.spec.ts` mobile case failed since 47ecf55 (2026-12-11).
- Cause: the catalog status is "error" only when every feed fails, so one answering feed kept
  it "ready"; the empty default symbol then fell back to the first streamable symbol.
- Do: use `symbolCatalogDown(symbol, status, failedFeeds)` (`marketSymbolCatalogFailedFeedsAtom`)
  for the outage notice and the invalid-symbol check; an empty symbol belongs to MT5 and waits
  for it; without MT5 the fallback is `BINANCE:BTCUSDT`. Toast once per newly failed feed
  ("MT5 symbol catalog failed").
- Where: `frontend/src/store/marketSymbolStore.ts`, `hooks/useMarketData.ts`,
  `components/chart/InvalidSymbolNotice.tsx`, `tests/browser/chartDataUnavailable.spec.ts`.
  Added: 2026-12-11.

### Keep broker-variant matching to MT5 ids: `.P` is a market, not a broker suffix
- Symptom (unit test before release): `symbolsShareBrokerIdentity("BINANCE:BTCUSDT.P",
  "BINANCE:BTCUSDT")` was true, so a perpetual chart could show the spot pair's quote
  (`marketDataStore` falls back to `resolveObservedSymbol`), take spot ticks for its alerts
  (`alertTicks`) and reopen a saved `.P` chart as spot when the futures catalog failed.
- Cause: `isBrokerAffix` accepts any `.` suffix (`EURUSD.r`, `US30.cash`), and TradingView names
  perpetuals `<PAIR>.P`. Spot and perpetual trade at different prices.
- Do: broker spellings are an MT5 concept; `symbolAliases.ts` matches variants only when both ids
  belong to the MT5 feed (`backendFeedOfSymbol(id) === "mt5"`); exchange ids match exactly. A new
  exchange feed or suffix needs no alias work.
- Where: `frontend/src/services/market-data/symbolAliases.ts`, `tests/chart/backendFeeds.test.ts`.
  Added: 2026-12-11.

### Binance USDⓈ-M market data streams live on /market/stream
- Symptom: `wss://fstream.binance.com/stream` answers SUBSCRIBE with `{"result":null}` and then
  sends no aggTrade/kline data; `wss://fstream.binance.com/market/stream` sends both (measured
  2026-12-11). An ack is not proof that data will flow.
- Do: keep `USDMFutures.WSURL` / `BINANCE_FUTURES_STREAM_URL` on `/market/stream`. When you add
  or move a stream endpoint, check a real tick arrives (a throwaway `go run` against live
  Binance), not just the subscribe reply.
- Where: `backend/internal/binancestream/market.go`. Added: 2026-12-11.

### A cached symbol must catch up on ticks it missed while detached
- Symptom: switching back to a symbol already in the store showed its old close in the
  legend and price marker, then jumped 80-110 ms later when `refreshFeedLatestBars` answered.
- Cause: the cache-hit path painted the stored bars; ticks that arrived after the chart
  unsubscribed the kline were kept only in `MarketDataService.liveTicks` (watchlist feed).
- Do: `unsubscribe` of a kline records `noteSeriesDetached(symbol, tf)` (the prefetch publish
  does too); the cache-hit branch of `useMarketData` calls `catchUpCachedSeries(symbol, tf)`
  before `getCandles`, which runs `reapplyLatestTick` with ticks received after that time.
  Warm same-symbol interval picks also catch up before the first keyed render, then publish
  the interval and cached bars in one write. Exclude replay and cold windows. Reapplying
  the same quote from the passive effect must preserve tick volume.
  Only coalesce background latest-bar checks during a burst of interval changes
  on the same symbol. Cancel the pending check on cleanup and let a visibility
  catch-up take its place. Keep live ticks, cold reads and single picks immediate.
  Cover the quiet interval boundary and symbol changes in `historyPolicy.test.ts`.
- Where: `MarketDataService.ts`, `useMarketData.ts`, `useChartSymbolSwitch.ts`, `chartHistoryPrefetch.ts`. Added: 2026-12-11.

### Subscribe the new interval before releasing the old one
- Symptom: on an interval switch to a cached 1m window after the minute rolled, the chart
  showed the old window and shifted one bar ~130 ms later, when the latest-bars refresh
  brought the new minute's bar (production pixel probe, 2026-12-14).
- Cause: `selectMarketAtom` unsubscribed the old kline first. With no watchlist row for the
  symbol, its subscriptions dropped to zero for a moment: `MarketDataService.unsubscribe`
  deleted `liveTicks` (so `catchUpCachedSeries` always saw `tick: null`) and the feed sent
  `unsubscribe` + `subscribe` for the symbol (a stream round trip and a snapshot per switch).
- Do: subscribe the new series, then release the old one; `BackendFeedProvider.subscribe`
  sends nothing when the symbol is already streamed (another interval). Debug catch-up with a
  temporary `console.warn` of `liveTicks.get(...)` and the cached last bar time.
- Where: `store/marketDataStore.ts` `selectMarketAtom`, `providers/BackendFeedProvider.ts`;
  `tests/chart/marketDataStoreSubscriptions.test.ts`, `backendFeedIdleClose.test.ts`.
  Added: 2026-12-14.

### Prefetch a watchlist row's history before the click lands
- Symptom: the first visit of each symbol showed an empty chart for ~200-300 ms (75 ms
  debounce + request), seen as a flicker when clicking through the watchlist quickly.
- Do: `useChartPickWarmup` on hover (80 ms; history and plots, a pick takes the running read over),
  `prefetchChartSelection(symbol, tf)` (backend feeds only) on primary pointerdown and for the row after the next one
  on arrow keys; `useMarketData` claims the prefetch. Production (2026-12-11): 150 ms hover ->
  no blank frame in 10 switches; a press with no hover at all -> ~200 ms blank (the fetch starts
  at the press). Before: ~300 ms blank on every first visit. Since 2026-12-12 a click is held
  until the chart can switch whole (next lesson), so even a press with no hover never blanks.
- Measure on production without the test harness: count saturated pixels of the candle canvas
  (the largest `canvas` with `style.zIndex === "1"`) per rAF; under 40 = blank.
- At rest `useNeighbourWarmup` reads the nearest rows one after the other. Tests that count history or
  compute requests must count the chart's own symbol only (`indicatorAdd.spec.ts`).
- Where: `Watchlist.tsx`, `useChartSymbolSwitch.ts`, `chartHistoryPrefetch.ts`. Added: 2026-12-11,
  extended 2026-12-22.

### Let a first history read wait for the fill it started
- Symptom: the first pick of a symbol the server had not loaded took ~320 ms, others ~140 ms.
- Cause: the server answered a short pending window at once, and the client asked again ~100 ms later.
- Do: send `waitMs` (`FILL_WAIT_MS`) when the chart cannot switch without the full window. The server
  caps it (`maxHistoryFillWait`) and answers pending afterwards. Callers without it are unchanged.
- Bars folded from another timeframe (forex 2H/4H from 1H, a stock's 1D from 30m) fill under the source's key. Waiting on the
  asked key returned at once; `pendingFills` names the keys to wait for. A new fold must be added there.
- Where: `brokerfeed/service.go` `AwaitHistoryFill`, `marketfeed/handler.go`, `latestWindowLoader.ts`.
  Added: 2026-12-22.

### Read a long window as spans of time together, not page after page
- Symptom: the first indicator on a Binance symbol took 0.4-1.7 s, on MT5 0.06-0.37 s.
- Cause: Binance returns at most 1000 bars; each page waited for the one after it to learn where it ends.
- Do: on an interval of fixed length compute every page's start and end and read them at once. Leave the oldest page without
  a start, then a short one means the pair has no older bars. A halt leaves gaps: go on page by page for what is missing.
- Never let a span reach before 1970: Binance ignored such an end and returned the newest bars (weekly, 5000 bars).
- Compare with the page by page read on real history, closed bars only: the running bar differs between any two reads.
- Where: `binancestream/rest.go` `klineSpans`, `rest_test.go`. Added: 2026-12-23.

### A trade stream has no price until somebody trades: read the last trade when it opens
- Symptom: the details panel and the watchlist showed a dash for quiet Binance pairs for more than 14 s, BTCUSDT for 1-2 s.
- Cause: `@aggTrade` sends only trades from the subscription on; the backend's first `snapshot` had no tick.
- Do: after SUBSCRIBE read the newest trade (`Market.lastTrade`), subscribe first so no trade falls in between. Send it as `snapshot`,
  never as `tick`: the page counts a `tick` as live (volume, alerts). Keep it out of `tickHistory`. A newer live trade wins.
- Look up the request weight: futures `aggTrades` costs 20 of 2400 a minute, `/fapi/v2/ticker/price` 1. The spot price ticker has no time.
- Probing: spot and futures use the same raw name (`BTCUSDT`); look at the socket's URL before calling a tick the wrong symbol's.
- Where: `binancestream/stream.go` `showLastTrades`, `service_test.go`. Added: 2026-12-23.

### Ask again when a kept connection stays silent
- Symptom: one history request in production had no answer for 20 s, the client's whole time limit.
- Cause: likely a dead kept connection: nothing fails, the request just waits. Go repeats a request by itself only
  when the connection reports an error.
- Do: after a wait longer than any normal answer (measure it: 0.7 s, so 0.8 s) send a GET once more through a client with
  its own transport; the first answer of any status counts. Not while the server asks to back off, and only for GET.
- Where: `binancestream/rest.go` `fetch`, `TestAStuckConnectionDoesNotHoldARead`. Added: 2026-12-23.

### Build a US stock's daily, weekly and monthly bars from its regular session
- Symptom: AAPLm's daily open was 0.41% off TradingView on average, TSLAm's 0.67%, and today's candle began hours before 09:30.
- Cause: Exness trades some stocks nearly around the clock and cuts its D1 at 00:00 UTC. TradingView's 1D is always the regular session,
  whatever session the intraday chart shows.
- Do: fold the 30m bars of 09:30-16:00 New York on the server (`stock_days.go`) under the broker's bar times, so drawings and caches
  keep their dates. Keep off-hours ticks out of the bar in the browser too (`inTradingHours` in `barWithTick`). Closes stay
  0.2-0.3% off: that is the broker's price, not a wrong boundary.
- Check: compare 300 days with `mainSeries().data().bars()` on tradingview.com, matched by day; KOm (regular hours only) must not change.
- Where: `stock_days.go`, `us_sessions.go`, `stock_days_test.go`, `feedLiveCandles.test.ts`. Added: 2026-12-22.

### A read-ahead must be joinable by the click and wait for quiet hands
- Symptom (2026-12-22): the favourites read-ahead (1m, 5m) sent requests while the pointer moved, and a
  click on 1m during its read sent the same request again.
- Cause: the read-ahead kept its request to itself, and a seed page that was too short was discarded and
  read again by the click.
- Do: start every background read behind `whenIdle` (`services/whenIdle.ts`, 250 ms without pointer,
  wheel or keys) and read through the same loader as the click (`whenChartWindowReady`), nearest
  favourite first (`favoritesByDistance`). Never abort a shared promise because one caller left.
- Do: prepare in the read-ahead exactly what the click waits for, through one shared function. The click asked for
  the older bars of a view wider than 900 bars, the read-ahead did not: 81-131 ms instead of 14-33
  (`prepareWideWindow` in `useChartSymbolSwitch.ts`).
- Do: remember the last input for the whole page and wait only the rest of the 250 ms. Listening per call was deaf
  between two calls and added 250 ms to every step of a chain (`whenIdle.test.ts`).
- Do: start at once for the symbol the page opens on (`readAheadDelay`), after its own plots (`whenChartAtRest`). Keep the
  delay for symbols opened later: walking a watchlist would read every range of every row.
- Do: let a page that was asked for arrive (`keepPages`); 6M asked for the same 2H page twice after a click on YTD.
- Guard: `favoriteIntervals.spec.ts`, `dateRangeSymbol.spec.ts`, `openReadAhead.spec.ts`, `dateRangePaging.spec.ts`.
  Added: 2026-12-22.

### Key a remembered answer by everything it depends on
- Symptom: about one run in twenty a range that was read ahead asked `time-navigation/resolve` again when clicked.
- Cause: one start was kept per range button. A neighbour without a quote is on the day of its last weekly bar, and its
  answer replaced the one of the chart's own symbol.
- Do: use `createRangeResolutions` (range + exchange day). When reads ahead serve several symbols, no cache may hold a
  single entry that the last caller wins.
- Where: `rangeResolutions.ts`, `rangeResolutions.test.ts`, `dateRangeHover.spec.ts`. Added: 2026-12-22.

### Read what the next request needs while the answer travels
- Symptom: a new symbol waited for window, warm-up bars, daily bars and computation in a row.
  `Server-Timing` showed 200 ms "runtime" for ADR, of which 25 ms was computing: the rest was its first
  daily read, hidden inside the script run.
- Do: `/history?contextBars=` starts those reads as soon as the window is answered, and a computation
  joins a running read (`historyContextCache.read`) instead of starting its own. Clone Fiber query strings
  before a goroutine uses them (they point into the reused request buffer).
- Do: a range's older page can start before the window is known: end it inside the expected window and
  drop the overlap (`pageBesideLatestWindow`). 300 daily MT5 bars reach 349 days back, not 420: Sunday
  has a short bar.
- Where: `pineruntime/history_context.go`, `marketfeed/handler.go`, `chartHistoryPrefetch.ts`,
  `dateRangePaging.spec.ts`. Added: 2026-12-22.

### Keep what cannot change per bar on the expression, and compare against the old engine
- Symptom: FVG took 260 ms on 5,000 bars; names, operators and regular expressions were looked up again
  on every bar, and `request.security` ran the whole script again for each call.
- Do: resolve once per program (`statefulCellRef`, `resolveStatefulBuiltin`, package-level regexps) and run
  only the statements the requested expression depends on (`statefulStatementsFor`). Benchmark with real
  candles: flat fixtures hide the expensive branches.
- Do: record every built-in's output with the original engine first and compare after each step. Make the
  comparison script delete its old output: after a failed build it reported "identical" from a stale file.
- Where: `pineruntime/runtime_reuse_test.go`. Added: 2026-12-22.

### Run on another timeframe only what the requested expression needs
- Symptom: `request.security("15", …)` assigned before `request.security("60", …)` failed with "lower-timeframe
  request.security() is unsupported", though the second call does not use the first.
- Cause: the vector engine ran every assignment before the call on the requested bars. The stateful VM already
  picked the needed ones; the rule existed in one engine only.
- Do: test a rule about `request.security` in both engines (`securityEngines` in `runtime_reuse_test.go`).
- Do: keep computed assignments by position, not by name: a variable can be reassigned between two calls. A
  function's parameters are not the script's variables, a named argument (`length=`) is no use of `length`.
- Where: `pineruntime/request_security.go` (`contextFor`, `assignmentsNeededBy`). Added: 2026-12-22.

### Evaluate request.security before the expression around it
- Symptom: `request.security(t, "60", close) * 2` drew twice the chart's own close, without any error.
- Cause: the vector engine handled the call only as a whole right-hand side; elsewhere a fallback returned the third
  argument as already computed. Code that runs one bar at a time (self references, label texts) has one candle.
- Do: go through `withSecurityValues`; pass `securityFunctions` where the caller evaluates bar by bar. Never let an
  unsupported call return a plausible value: remove the fallback so that it is an error.
- Do: raise the error where the value is used, not where it is computed: scripts keep switched off averages on
  timeframes the chart cannot serve (`evalContext.failed`).
- Where: `pineruntime/request_security.go`, `TestSecurityInsideALargerExpressionReadsItsTimeframe`. Added: 2026-12-22.

### Limit what a user's script may use, and test it with hostile scripts
- Symptom: `f(x) => f(x) + 1` ended the whole API process. `s := s + s` took 4 GB and ran 10 s past its deadline, a loop of
  matrix products 44 s.
- Cause: a stack overflow in Go is a fatal error, `recover()` does not catch it. A deadline only works where the code looks at it.
- Do: count depth, text, elements and loop turns against `limits.go`; check the size before allocating. Work that is long inside
  one function asks `vm.late()`. Every new way to grow or nest something gets a case in `TestHostileScripts`.
- Where: `pineruntime/limits.go`, `limits_test.go`. Added: 2026-12-22.

### Choose the Pine engine by what is known to be equal, not by a list of features
- Symptom: scripts drew wrong values without an error (calls under a condition, `x := nz(x[1]) + ta.sma(…)`), because a pattern
  search over the source sent them to the vector evaluator.
- Do: `needsVirtualMachine` allows only what the vector evaluator is known to calculate like Pine, everything else goes to the
  bar-by-bar VM. Test a rule in both engines with `onVirtualMachine`.
- Do: take functions and parameters from the reference's text and keep them as data (`pineBuiltins`); run the reference's own
  example scripts as a smoke test (local only, do not commit TradingView's text).
- Where: `pineruntime/engine_choice.go`, `engine_choice_test.go`, `pine_reference_test.go`. Added: 2026-12-22.

### In Pine v6 a bool without data is false, never na
- Symptom: FVG with a higher timeframe input stopped with "Pine v6 condition expects bool, got na" while no bar of
  that timeframe was complete.
- Cause: `request.security` filled the chart bars before the first bar with na for every type.
- Do: fill by type (`missingSecurityValue`): false for a v6 bool, na for the rest and for v5. Do not relax
  `booleanValue`: `if close` must stay an error in v6.
- Do: the same holds for `condition[1]` on the first bar (`valueBack`).
- Do: test a timeframe input with no history source; with one, the first bars are never missing.
- Where: `pineruntime/stateful_eval.go`, `TestFVGOnAHigherTimeframeWithoutOlderBars`. Added: 2026-12-22.

### Cache on a catalog array only if the array is replaced, never edited
- Symptom (caught in review): cached symbol lookups would have kept the last account's broker names.
- Cause: `MARKET_SYMBOLS` is one array that `replaceMarketSymbols` splices; a WeakMap keyed on it never misses.
- Do: key on `marketSymbolsAtom`'s value or the `snapshot` in `symbols.ts`.
- Where: `symbolAliases.ts`, `backendFeeds.test.ts`. Added: 2026-12-22.

### Create the alert AudioContext in idle time, not in the first click
- Symptom: the first pointerdown on the page (often the first drawing click) hitched ~82 ms.
- Cause: `new AudioContext()` costs ~80 ms of main thread; the unlock listener created it
  inside the gesture.
- Do: where sticky user activation exists (`'userActivation' in navigator`, Chromium and
  Firefox) create it later, once input has been quiet for 1 s (pointer, wheel, touch, keys)
  AND in a `requestIdleCallback` slice with at least 40 ms left; never on a give-up timer.
  Until then an alert creates it itself. Safari still needs creation inside the gesture.
- Not enough (production 2026-12-12): an idle slice alone. While a trend line follows the
  cursor the browser reports 40-50 ms idle between moves, and the 10 s give-up fired mid-draw:
  the 75 ms constructor dropped a 50 ms frame. Find it with long-animation-frame entries
  (`IdleRequestCallback`) plus a wrapped `AudioContext` constructor that logs its time.
- Where: `services/notifications/sound.ts` `installAlertSoundUnlock`,
  `tests/ui/alertSoundUnlock.test.ts`. Added: 2026-12-11. Updated: 2026-12-12.

### Hold a symbol or interval switch until candles and every indicator result are ready
- Warm the indicators too (2026-12-18): with eight built-ins, preloading only the candles
  left the first 5m and 1m picks waiting for the 700 ms fallback. After the active chart
  settles, prepare the first two other favorites sequentially via `whenChartWindowReady`.
  Share requests with clicks and stop scheduling on selection changes or a hidden tab.
  Do not restart on ticks or publish pending history. Record click-to-HUD delay separately
  from RAF gaps. See `useMarketData.ts`, `indicatorAdd.spec.ts`, `chartSwitchBenchmark.spec.ts`.
- Symptom: a press with no hover blanked the chart ~200 ms (production); with indicators on,
  every switch (cached symbols too) left the indicator panes empty for 4-26 frames while the
  server computed them; clicking quickly through rows never let a result land at all.
- Do: every symbol picker calls `useChartSymbolSwitch().switchSymbol(id)` (never `setSymbolAtom`
  directly); the watchlist highlights `pendingSymbol`. It calls `whenChartWindowReady(symbol,
  tf, SWITCH_HOLD_MS, indicators)`: it starts the window read and then
  `prepareIndicatorRuntimeResults` for every shown indicator (generic: catalog, Pine, overlay or
  pane; context from `liveIndicatorRuntimeContext`, the same builder PriceChart uses, so keys
  match). The chart keeps the old symbol until that resolves (budget 700 ms), then
  `flushSync(() => setSymbol(...))` so the cached-series effects run before the paint.
  A superseding click or another symbol change drops the pending switch (`from`).
- Measured locally (prod API, 10 switches, EMA + RSI): 0 blank candle frames, 0 empty RSI
  frames (before: 4-26); switch ~330 ms after the click cold, ~185 ms cached (probe clicks).
  Clicking uncached rows faster than that skips the ones in between (last pick wins); a probe
  that clicks every 500 ms sees "none" for those rows: widen GAP before calling it a regression.
- Intervals too (2026-12-12): the toolbar interval menu, the typed interval prompt and the mobile
  interval bar set `setTimeframeAtom` directly, and a first visit of 1H/4H/1D blanked the candles
  for 13-16 frames (~200-250 ms, live test with all eight indicators). They now call
  `useChartTimeframeSwitch().switchTimeframe(tf)` (same module, same pending state; show
  `shownTimeframe` as selected). A symbol picked while an interval is pending keeps that
  interval and the reverse. The Go-to/range shortcuts in `ChartTimeToolbar` still switch at once
  (they wait for the first bars themselves).
- Multi-chart: two charts of a layout can show the same symbol + interval, so the pending switch
  is keyed by the active chart too (`activeLayoutIdAtom` + `activeChartSlotAtom`). Activating
  another chart calls `commitPendingChartSwitch(store)` first and syncs the result into the
  chart being left; without it a 1H pick on chart 2 landed on chart 1 when the user clicked
  chart 1 before the window arrived (`chartLayoutWorkspace.spec.ts` "a cold inactive timeframe").
- Warm intervals (2026-12-21): a pick could start an indicator batch just before cached
  candles caught up with the streamed quote, then request the updated window again.
  Use the `display` purpose to wait for missing plots only. Publish the cached series and
  active pane together. Let `PriceChart` revalidate the displayed snapshot after a quiet
  interval. New ticks and cold plots must still be checked immediately. Keep speculative
  prefetch independent and test a mix of ready and missing plots.
- Where: `hooks/useChartSymbolSwitch.ts`, `chartHistoryPrefetch.ts`, `indicatorRuntimeCache.ts`;
  `tests/chart/indicatorRuntimePrepare.test.ts`. Added: 2026-12-12. Updated: 2026-12-21.

### When clicks outrun the chart, mark the pick at once and draw only the newest
- Symptom: at a quarter of the CPU speed 20 of 24 rapid symbol clicks made frames over 100 ms, and some
  switches were replaced by the next click before they were painted.
- Do: `startHeldSwitch` is "behind" when picks come within 125 ms or the last switch took over 33 ms: it
  sets the pending pick (row highlight) and commits after that paint, if still the newest.
- Do: reading ahead waits for `whenIdle` (hands quiet for 250 ms), or its answers are decoded mid-gesture.
- Where: `useChartSymbolSwitch.ts`, `symbolBurst.spec.ts`, `dateRangeHover.spec.ts`. Added: 2026-12-22.

### A cached latest window must carry the streamed price in its forming bar
- Symptom: a cold BTCUSDm chart painted close 46,222 while the stream was at 46,437, then jumped
  on the first latest-bars refresh.
- Cause: the Go MT5 service serves a complete, current-by-bar window from its candle cache; the
  forming bar there is what the last MT5 rates read left, ticks never touch it. The browser
  re-applied only ticks received after its read started.
- Do: the API folds the symbol's newest streamed tick (Bid) into the forming bar of a window
  served from memory (`brokerfeed/forming_bar.go`, the cache is not modified); the browser calls
  `MarketDataService.applyStreamedPrice` on every cold-window publish (`liveTicks` holds only
  streamed symbols, so its tick is the current price whenever it arrived).
- Where: `forming_bar_test.go`, `tests/chart/feedLiveCandles.test.ts`. Added: 2026-12-12.

### Keep the candle objects of unchanged bars across a history refresh
- Symptom: ~150 ms after each cached interval switch the whole candle series and every
  indicator were written again (`replace`), although only the forming bar had moved.
- Cause: the refresh merge (`mergeHistoryWithLiveCandles`, used below the repository
  threshold) normalizes every bar into a new object; `resolveRealtimeSeriesUpdatePlan`
  compares the prefix by reference, so a new prefix means `replace`.
- Do: `shareUnchangedCandles(existing, next)` (`candleSeries.ts`) in `setCandlesAtom`:
  value-equal bars keep the existing object; the plan becomes `update-latest`. The chunked
  repository already shares (`mergeHistoryIntoCandleRepository`).
- Where: `store/marketDataStore.ts`; `tests/chart/chartRepaintGuards.test.ts`. Added: 2026-12-12.

### Keep a broker token in its backend sidecar, never in a NEXT_PUBLIC_ variable
- Symptom: the legacy browser `OandaProvider` read `NEXT_PUBLIC_OANDA_API_KEY`, which Next.js
  inlines into the JS bundle: anyone could read the account token.
- Do: the token lives in `backend/.env` and is read only by the sidecar (`bridge/oanda_stream`);
  the browser reads `/api/v1/oanda/...` like any feed. Removed: `OandaProvider.ts`, the OANDA
  branch of `HistoricalDataService`, the oanda.com CSP sources and every `NEXT_PUBLIC_OANDA_*`.
- Where: `backend/bridge/oanda_stream/oanda_server.py`, `frontend/src/services/market-data/backendFeeds.ts`. Added: 2026-12-14.

### Sidecar code must run on Python 3.7 and 3.14: no get_event_loop, keep the stream socket early
- Symptom: `asyncio.get_event_loop()` outside a running loop raises "There is no current event
  loop" on Python 3.14 (FXCM/OANDA bridge tests failed); a pricing-stream socket read as
  `connection.sock` after `getresponse()` was `None`, so a `stream.set` change could not end
  the blocking read.
- Do: `asyncio.run(main())` and `asyncio.get_running_loop()` inside coroutines (both exist on 3.7);
  `http.client` hands the socket to the response when the server will close, so take
  `connection.sock` right after an explicit `connection.connect()`.
- Where: `backend/bridge/feed_server.py`, `OandaSession._stream`; run the bridge tests with both
  `C:\Users\Duong\sdk\python37` and `python314`. Added: 2026-12-14.

### A revision-guarded sync queue must re-read the server, not wait for a 409
- Symptom: a red 409 (`PUT settings/chart/task-tabs`, "revision conflict") in the console when
  creating an alert; the save then succeeded.
- Cause: the queue's base revision only advanced on its own saves. Another browser tab or
  device of the same account (any chart change there) moved the server revision, and this page
  learned it only from the 409 on its next save. Not the backend: PATCH /settings and the PUT
  lock the row, and PATCH never carries `taskTabs`.
- Do: re-read on focus, visibilitychange and an interval while visible
  (`ChartTaskTabsSyncQueue.refresh`, like `useWatchlistRemoteRefresh`); merge with the
  conflict rules and do not mark the merge dirty (two open pages would save in turn forever).
  Reproduce such reports with two tabs of one account and log `expectedRevision` from the
  request body (`await input.clone().text()` for ky's Request objects).
- Where: `services/api/chartTaskTabsSyncQueue.ts`, `hooks/useChartLayoutPersistence.ts`,
  `tests/chart/chartTaskTabsSyncQueue.test.ts`. Added: 2026-12-16.

### Add an alert target kind to both evaluators and every sanitizer together
- Symptom: Vertical line had no "Add Alert" (TradingView has one); a time-based target was
  missing from `TechnicalAlertTarget`.
- Cause: alert targets are a versioned union evaluated in TS (`dynamicAlertTargets.ts`: open
  tab and closed-browser push evaluator) and in Go (`technical_evaluator.go`: canonical
  `Trigger` + watcher); the Go JSON decoder rejects unknown fields and kinds.
- Do: a new kind needs the TS type + `sanitizeTechnicalAlertTarget`, the TS evaluator, Go
  struct field + `validateTechnicalTarget` (reject the field on other kinds) + Go evaluator,
  and its labels (AlertCenter, `alertConditionLabel`). The time kind (`{kind:"time", time}`)
  has no price: `targetAt` reports it invalid, it fires once on the first observation at or
  after `time` (none before it seen, or no earlier observation), at that price, which is also
  its target price; the dialog forces "Only once" and condition `crossUp` (unused).
- Where: `types/technicalAlerts.ts`, `services/dynamicAlertTargets.ts`,
  `backend/internal/alerts/{model,technical_evaluator}.go` + tests. Added: 2026-12-16.

### Hold the chart snapshot while the document is hidden
- Symptom: in a five-minute background tab the price chart rendered 973 times with zero animation frames.
- Cause: store subscriptions still published candles to chart effects while browser paint was suspended.
- Do: use `useChartCandles` in chart panes and leave feed readers live. Read the latest snapshot
  on visibility and use `scheduleVisibleHistoryRefresh` for one overdue poll. If Edge froze
  a partially advanced window, wait for the next bar or a bounded fallback to avoid two scrolls.
  For sparse corrections with identical timestamps, use `candlePriceCorrections` outside Replay and conflation.
- Where: `hooks/useCandles.ts`, `PriceChart.tsx`, `tests/browser/chartTabResume.spec.ts`,
  `tests/chart/chartRepaintGuards.test.ts`. Added: 2026-12-17.

### Share the immutable closed prefix across ticks of one bar
- Symptom: a single native candle update still flattened the repository, compared every
  previous row and hashed the full OHLCV history on each quote.
- Cause: new arrays lost the guarantee that only the last bar had changed.
- Do: use `withFormingBar` and compare `closedBars` identity. Flatten with `Array.from`
  before structured cloning. Any historical edit needs a fresh base. Cache the hash and
  request prefix by base and only continue plots with a server-provided live plan for that
  window. Recalculate from the original seed on each tick to avoid drift.
- Where: `services/formingBar.ts`, `tests/chart/formingBarIncremental.test.ts`,
  `backend/internal/pineruntime/forming_bar_test.go`. Added: 2026-12-18.

### Write numbers for Postgres in plain decimals
- Symptom: starting Replay on FXCM EURUSD 1D answered 500, 4H worked (production, 2026-12-22).
- Cause: `strconv.FormatFloat(v, 'g', -1, 64)` prints an exponent from 1,000,000 up and below 0.0001; `pgtype.Numeric.Scan` cannot read
  one. The error was discarded, so the value became NULL and broke a NOT NULL column. Nine days with a volume over a million did it.
- Do: format with `'f'`. When one interval of a symbol fails and another works, compare the data of the two before the code.
- Where: `backend/internal/replay/repo.go` (`numeric`), `TestNumericKeepsLargeAndSmallValues`. Added: 2026-12-22.

### Count Replay steps in bars, not in clock time
- Symptom: "Forward 10 bars" moved 5 daily bars of AAPLm and 2 forex 4H bars before a weekend; 10x played 4 bars a second there.
- Cause: the step added count x interval to the clock and jumped over a gap only when the whole span was empty.
- Do: walk one step at a time (`walkReplaySteps`). Test a step over a weekend and a holiday; dense fixtures cannot show it.
- Where: `backend/internal/replay/runtime_repo.go`, `TestRuntimeStepCountsBarsNotClockTime`. Added: 2026-12-22.

### Ask for the ticker where live bars are switched off
- Symptom: a symbol picked during Replay had no price in the tab title until Replay ended (AAPLm, production, 2026-12-22).
- Cause: `useMarketData` is what subscribes the chart's symbol, and Replay disables it. A symbol opened before Replay keeps its
  stream, so a test that starts Replay on the first symbol passes on the broken code.
- Do: hold a `ticker` subscription while the bars are off (the store counts references). The single layout renders `ChartArea`
  without `ChartPanePreview`, so put what every active chart needs in `ChartArea`.
- Where: `ChartArea.tsx`, "a symbol picked during Replay" in `tests/browser/replayPause.spec.ts`. Added: 2026-12-22.

### Grow a Replay dataset when the session nears its tail; never freeze it at creation
- Symptom: a Replay session started earlier stopped "completed" at the bar where the session was
  created (09:45) while the live chart was already at 10:45; Play/Next did nothing.
- Cause: the dataset was read once (`CachedHistory` tail) when the session was created; the
  shared, checksum-deduplicated `replay_dataset_bars` never received the bars that closed later,
  and `applySynchronizedStep` marks the session completed at `track.LastTime`.
- Do: the engine calls `DatasetExtender.ExtendSessionData` before play/step/clock steps (at most
  every 3 s, only within 100 rows of the tail and once a new bar can exist). It appends newer
  bars only (`Repo.AppendDatasetBars`: row lock, seq = row_count + i, bars after `last_time`; the
  prefix and checksum stay valid), and `reopenCompletedReplay` turns a completed session back to
  paused when a track gained rows. The client gates Play/Next with `replayCanMoveForward`
  (wall clock vs `lastAvailableTime + 2 * interval`), not `status === "completed"` alone.
- Also (production check, M1 and 5m): store closed bars only (`closedReplayBars`, at creation
  and on extension). Rows are written `complete` and never rewritten, so the forming bar froze
  with its partial OHLC. The next bar can be appended only once it closes, which is
  `last + 2 * interval`. When the cached feed window does not have the closed bar yet, read
  through (`refresh=true`) instead of failing the click. A Play or Next on a session that is
  still completed is a silent no-op (`completedForwardMove`), not a 400 error ("step requires a
  paused session" appeared on the first click after a new bar). Trim inside
  `replayHistoryWindow`, before its "one real future row" check: trimming later in `Create` let
  a start at the last closed bar begin at the tail (production M1, 13:50).
- Never store a just-closed bar from the feed cache. The cache builds the latest bars from
  streamed ticks. About 20 s after the close it still held close 1.65787 / volume 34, while MT5
  had 1.65784 / 38 (EURAUDm M1). Appends read through (`refresh=true`). New datasets drop bars
  that closed less than `replayCacheSettle` ago (`settledReplayBars`); extension appends them
  from MT5 later. Verify by comparing the dataset tail with `/mt5/history?refresh=true`. Note:
  the server and MT5 clocks ran about 45 s ahead of the test machine, so do not judge
  "forming" by the browser clock.
- When a dataset grows, tell the client: `cursor.advanced` carries `rowCount` and
  `lastAvailableTime` (`cursorAdvancedPayload`), and `replayClientStore.applyEvent` updates
  `track.dataset`. Without it the panel showed "Source row 4109/4108" and `replayCanMoveForward`
  used the creation-time tail.
- Where: `backend/internal/replay/extend.go`, `engine.go` (`extendBeforeStep`),
  `runtime_repo.go`, `frontend/src/services/replay/replayForward.ts`,
  `components/replay/useReplayAtEnd.ts`; tests `extend_test.go`, `tests/replay/replayForward.test.ts`.
  Added: 2026-12-18.

### Keep large indicator batches from monopolizing a pan frame
- Symptom: accepting a compact response while paging can take a full frame or more
  even when the server has finished and the chart is already displaying candles.
- Cause: JSON parsing, column hydration and synchronous chart publication can run in
  the same microtask checkpoint. Routine candle writes also sorted the eviction list
  while the repository cache was still under budget.
- Do: allow the browser to yield after parsing a large history response, check for
  cancellation again before hydration, and keep small batches on the immediate path.
  For older candle pages, preserve an already strictly ascending array. Yield between
  decoding a large page and notifying synchronous chart subscribers, then check the
  abort signal and selection generation again before publication.
  Compare cache totals before ranking eviction candidates. Report rAF gaps separately
  from API latency and inspect CPU traces before assigning a cause to a single long frame.
- Where: `services/indicatorRuntimePayload.ts`, `services/api/resources/indicatorRuntimeApi.ts`,
  `services/market-data/candleRepository.ts`, `tests/chart/indicatorRuntimePayload.test.ts`,
  `tests/chart/candleRepository.test.ts`, `HistoricalDataService.ts`, `useMarketData.ts`.
  Added: 2026-12-18. Updated: 2026-12-21.

### Never let an empty server report replace a local one that has rows
- Symptom: Analytics said "No closed trades yet" while the Journal tab listed 10 closed trades
  (production, 2026-12-21).
- Cause: `AnalyticsPanel` used `remoteReport ?? localReport`; the simulator account's server
  report (closed `sim_positions` only) exists and has 0 trades, so it always won over the report
  built from the journal.
- Do: pick between two sources by coverage, not by presence (`pickAnalyticsReport`: server report
  only when it has at least the journal's trade count). When a tab is empty, compare it with the
  sibling tab that reads the same data before redesigning the empty state.
- Where: `frontend/src/services/analyticsReportSource.ts`, `components/analytics/AnalyticsPanel.tsx`,
  `tests/trade/analyticsReportSource.test.ts`. Added: 2026-12-21.

### Gate painting on `workspaceVisible`, saving on `workspaceReady`
- Symptom: clicking Sign in blanked every chart while the Google popup was open; after a
  successful login the chart went blank again for ~1 s and the user reported "page reload"
  (production, 2026-12-22). The document never reloaded.
- Cause: one flag did two jobs. `workspaceReady` must be false from the identity change until
  the bootstrap is applied (else anonymous state is saved over the account), and the charts used
  the same flag to pass empty candles.
- Do: charts and market data use `workspaceVisibleAtom` (true from anonymous through sign-in,
  false on a cold load and when an account is left); anything that writes to the account uses
  `workspaceReadyAtom`. Read the next chart's window before applying the workspace.
- Verify: the local dev server has no Firebase config and the Browser pane blocks popups from
  agent clicks. Simulate by setting the auth atoms with a mocked `/sync/bootstrap`, and sample
  candle pixels per frame in Playwright Chrome (a background pane tab runs rAF at 1/s).
- Where: `store/authStore.ts`, `hooks/useWorkspaceBootstrap.ts`, `store/accountChartSelection.ts`,
  `tests/ui/workspaceVisibility.test.ts`. Added: 2026-12-22.
