# Next tasks

Last updated: 2026-12-23.

## Immediate (P0)

- Browser specs with `chartBenchmarkProfile=phase2` (2026-12-23): `drawingSettingsUi`, `patternTools`, `drawingSnapshotMatrix`, `mobileDrawing`,
  `mobileOverlayResponsive`, `mobileReplay`, `replayFirstDay` and `desktopOverlayRegression` do not wait for the indicator panes. They pass today;
  give them `ownPhase2Indicators` and `phase2PanesSettled` when one of them is flaky. - Low
- Symbol details (2026-12-22): two devices were tested with a fake sign-in against the real merge code of the backend;
  still try it once with a real account on production. - Low
- Now possible (2026-12-22): `historyFeed.ts` can read `1D` for US stocks instead of three pages of 30m. - Low
- US stock charts, regular hours only (2026-12-22): TradingView's default session, where 2H/4H bars start at 09:30 New York; ours always
  shows 24 hours. The user set it aside for later. - Medium
- Post-market (2026-12-22): "Last update" during 16:00-20:00 New York follows the live quote; the TradingView side was not on
  screen then. Compare once in that window. - Low
- Symbol details (2026-12-22): TradingView's "More technicals" and "More seasonals" open full pages, not built. Only
  if the user wants them. - Medium
- Anchored volume profile (2026-12-22): compare once with tradingview.com signed in; the library demo does not have it. - Low
- Picture matrix of the drawing tools (2026-12-22): pictures of 2026-12-04 show the crosshair where a brush stroke began; it now
  follows the pointer. Look through the differences and take new pictures. - Low
- Price badges (2026-12-22): line tool badges are 20 px high, TradingView's 17 px; stack the trade level
  labels too. - Low
- Rust React Compiler (2026-12-22): the Next option is experimental. After each Next upgrade run
  `react-compiler-report.cjs` (expected `without a cache: 0`). - Low
- Redeploy the backend (2026-12-23) for the shapes of `plotshape` / `plotchar` / `plotarrow`, filled and curved polylines and `fillgaps`.
  The user deploys; then add a script with each of them on production. - High
- Marks in the status line and the Style tab (2026-12-23): `plotshape`, `plotchar` and `plotarrow` have neither. - Low
- `plot(offset = n)` with a positive `n` (2026-12-23): draw the points after the last bar, as `mark.ahead` does for marks. - Low
- Keep `bar_index` of a bar the same while a chart is open (2026-12-23): `withHistoryContext` (`history_context.go`) fills up to 5000 bars
  counted from the newest one, so each new bar drops the oldest. Hold the first bar instead, within `maxCompileCandles`. Backend. - Medium
- Find what makes the drawing layer read a removed chart (2026-12-23, KNOWN_ISSUES). - Low
- Show why a script failed (2026-12-22): `indicatorRuntimeCache.ts` drops `response.errors`, so the pane stays empty. TradingView marks the
  legend and shows the message; measure it first. - Medium
- Pine details to measure on TradingView (2026-12-22): windows with too few bars, functions called on some bars only, default plot
  colours, `bar_index` with `calc_bars_count`, wick and border under `barcolor`, two scripts that colour the same bar. - Low
- Symbol switch on a slow computer (2026-12-22): at a quarter of the CPU speed 2-7 frames of a click
  burst still take 100-150 ms: one whole switch is ~28 ms of processor time (React 10, 87 drawings 7,
  chart library 6). Shorter only by drawing less at once. - Low
- Undo and symbol changes (2026-12-22): on tradingview.com, check whether Ctrl+Z after a symbol change
  first goes back to the old symbol; ours edits the drawing on the old symbol unseen. - Low
- Replay 1x (2026-12-22): price candles checked on production; still watch it with RSI and MACD on. - Low
- Watchlist per layout (2026-12-22): on production, rename the list in "test", open "Duong 1" and
  check its list kept its name; then F5. - Low
- Independent layouts (2026-12-22): separation checked on production; still draw in one layout and
  check the other does not show it. - Low
- Saved setup (2026-12-22): F5 with a cleared cache keeps an indicator on production (checked);
  sign out and in, and a second computer, are still to be checked. - Low

- Drawing templates (2026-12-22): compare with tradingview.com whether a template restores the label
  text, and what it does to an existing label when the template has none. - Low

- When changing pane rendering, run the eight-indicator range sweep and check frame gaps and click-to-display times independently. Keep the empty-scene resize and first drawing checks in the drawing suite.

- After the frontend release, rerun the guest date range checks with `CHART_SWITCH_BENCHMARK=live`. The delayed monthly history test only runs against the loopback build.

- Session breaks (2026-12-21): after the Vercel deploy, open Settings… signed in on production,
  change colour/thickness/style, press Ok and check it is kept after F5 and on another device
  (account UI settings). - Low

- Bottom panel rewrite (2026-12-21): after the Vercel deploy, open Analytics signed in on
  production and check it lists the journal's 10 trades (net -$4,113 at the time), then look at
  Replay (active session) and Pine Editor in the real bottom panel height. - Low

- Analytics data source (2026-12-21): the simulator account's server report must have had 0
  closed trades while the journal had 10 (the only path to the empty state once the request
  ran; the response body itself was not read). Journal entries are written on every simulator close
  (`tradeStore.journalize`), so the two should agree; find out why `sim_positions` has no closed
  rows for this account (older trades from before the sim backend, or a failed upsert). - Medium

- Replay 3x is jerky on production (measured 2026-12-18, EURAUDm 1m, desktop): page frames
  avg 95 ms at 3x vs 49 ms at 1x on the same symbol; burst frame gap 67 ms vs 33 ms; scroll step
  per frame median 0.20 bar vs 0.035 bar, max 4.1 bars. Local dev harness with the phase2 fixture,
  five indicators and mocked backend did NOT reproduce it (60 fps at 1x and 3x; see testing.md).
  Next: measure on production with real indicator latency, or add real-latency mocks. Earlier idea: profile what runs per frame at 3x
  (batch-size dependent work, Lightweight Charts repaints per step, indicator projection). The
  trace used for this was removed again (commit after eaae93e). - High

- Replay at the live edge (2026-12-18): verified on production M1 after backend a843274.
  - New datasets end at a settled closed bar.
  - Stepping appends bars from MT5 (OHLC and volume equal `/mt5/history?refresh=true`) with no
    error.
  - "Source row" follows the appended rows (4992/5000).
  - Next stays disabled at the true tail. - Done

- Saved MACD styles (2026-12-18): migrated once on load (`styleRevision`). - Done

- Replay extension + MACD source (2026-12-18): verified on production after the redeploy
  (catalog MACD, columns, light RSI, legends in Replay, dataset grows to the new bar). - Done

- React Compiler chart hosts (2026-12-17): `PriceChart`, `DrawingLayer`, `AlertOverlay` now
  compile; their chart coordinates are measured outside render into value stores. Playwright
  render-count tests hold. - Done

- React Compiler lint rules (2026-12-17): `react-hooks/set-state-in-effect` (50 hits),
  `refs` (AlertOverlay only), `purity` (`Date.now`, mostly false positives) are off. Turn them
  on one at a time once the hits are reviewed. - Medium

- PriceChart per-tick render (2026-12-17): overlays, the drawing layer and the time toolbar
  skip ticks. PriceChart still renders per tick (~1.7x with Pine indicators: tick, then the
  runtime answer), because it owns the series update and indicator recompute. Moving that
  into a subscription saves only React reconciliation (~0.5 ms dev) but means rewriting the
  500-line series/replay effect in `PriceChart.tsx`; do it only with a measured need (fast
  crypto ticks on a weak phone). - Large

- Favorite drawing tools toolbar (2026-12-16): drag reorder, position after F5 and TV look done
  on the dev build. Checked on production signed in (reorder saved on the server, position and
  order back after F5, hide/show). - Done

- 409 on `settings/chart/task-tabs` when creating an alert (2026-12-16): fixed (refresh on
  focus/visible/30 s). Verify on production after the Vercel deploy with two tabs. - Done

- Replay shake with a Long position (2026-12-16, "rung lắc chart", BTCUSDT.P 5m 10x): fixed in
  `PriceChart.tsx` (append without the library shift while following, interrupted step starts
  from the last written edge). Check on production after the Vercel deploy: Replay 10x with the
  Long position, box edge per frame should only move one way. - Done (0 backward jumps on
  production). Slight stutter that remained ("vẫn thấy hơi giật"): the burst ended before the
  next batch and the chart stood still 4-8 frames each second; fixed (burst sized from the
  batch gap, steps weighted by distance, clock starts on the current frame). Checked on
  production: 60 fps, 0 still frames, constant 9-10 bars/s. The 50-80 ms long frames seen on production came with
  the heavy probe (`series.data()` per frame); none locally without it. - Done

- OANDA feed (2026-12-14): code pushed, not live yet. The user's OANDA demo is an MT5 account
  (OANDA Global Markets). Either get a v20 token (OANDA hub "Manage API Access") into
  backend/.env (`OANDA_API_KEY`, `OANDA_ACCOUNT_ID`, `OANDA_PRACTICE=true`,
  `OANDA_FEED_ENABLED=true`) and check `/api/v1/oanda/symbols` + a chart, or serve the OANDA MT5
  account through a second `mt5_server` instance (own terminal, `MT5_STREAM_PORT=8767`,
  `MT5_TERMINAL_PATH`) behind the same `oanda` brokerfeed. Needs the user's decision. - Medium

- Quick 1m switch jolt (2026-12-14): fixed (68ed29c, c71aaeb) and checked on production with a
  pixel probe. Waiting for the user's confirmation; if it recurs, get symbol, interval and
  indicators. - Done

- Pane Maximize fix (2026-12-14): pushed (c1d5ccf); the user confirmed it fixed. - Done

- Fibonacci tools (2026-12-14): matched tradingview.com and pushed. The user reported a level
  "height" difference that did not reproduce with the same points; get the exact symbol,
  timeframe and points if it recurs. "Fib levels based on log scale" is greyed out since
  2026-12-23. - Done
- Double curve: TradingView takes two clicks and derives two control points, but its API gave
  inconsistent derived points and real clicks did not reach the hidden browser pane; measure
  with real clicks before changing ours (four clicks today). - Medium

- Trade workspace redesign (2026-12-14): done for simulator and mobile ticket; check the MT5
  view (six KPIs, sizing section, positions/pending rows) with a connected account. Needs the
  user's MT5 account. - Small
- FXCM on production: deployed and checked 2026-12-14 (124 symbols, charts open). Done:
  share filter live; `/api/v1/fxcm/symbols` lists 124 and `/api/v1/fxcm/history?symbol=EURUSD&timeframe=15m` has no `...00001` prices.
  Needs the user. - Small
- FXCM follow-ups: market status (offers carry `TradingStatus` O/C but no session times, so
  the countdown/closed pill stays unknown); FXCM share CFDs are hidden
  (`FXCM_INCLUDE_SHARES`) until a real account gives quotes that match history; compare FXCM bars with TradingView's FXCM
  charts. - Medium

- Stale-tick freshness fix (2026-12-14): Go API redeployed by the user, checked on production
  (stopped-stream reproduction + 132-window scan, 0 fresh-but-behind). - Done
- Remaining switch cost in Lightweight Charts and React (2026-12-12): double paints per full
  update, second candle/indicator write after the refresh, 74-series linebr output, drawing
  canvas follow frames, PriceChart renders per frame/second: fixed. Production (4d9dc1f): longest
  switch frame median 17-18 ms (was 51-54), max 55-71 ms. - Done
- Live stress test (2026-12-12): feed socket reopened per switch, blank first-visit interval
  switch, drawings over indicator panes: fixed, checked on production (c220d82). - Done
- Switch commit cost with all eight indicators (2026-12-12): series reused instead of
  re-created (0 created per switch, was 84-241) and the crosshair held during the writes; dev
  longest frame median 120 -> 96 ms. Production (8748d73): median 51-54 ms, max 64-67 ms (was 80-150). Left: ~70 `setData` calls each recalculate the time scale
  and every pane inside Lightweight Charts, plus the paint; React render of PriceChart. - Done
- Vertical line across indicator panes, VWAP at session reset, ADR labels on 1D (2026-12-12):
  measured on tradingview.com; vertical line fixed, VWAP and labels already match. - Done
- Quick symbol switching flicker + drawing smoothness (2026-12-11): prefetch on watchlist
  hover/press, pre-paint viewport reset, same-frame price label, cached-series catch-up,
  idle AudioContext. Checked on production (4498324). - Done
- Symbol switch with indicators (2026-12-12): measured, indicator panes were empty 4-26 frames;
  the switch now waits for the results. - Done
- Go API with `forming_bar.go` redeployed by the user (2026-12-12) and checked on production. - Done
- RSI pane missing (user report 2026-12-12): if it recurs without "Maximize pane", get the steps
  (P1, unknown).
- Watchlist sections not synced to another computer (2026-12-11): open pages re-read the
  lists on focus/visible and every 30 s; checked on production. - Done
- Watchlist stale-write 409 (2026-12-11): backend rebuilt, checked on production (API 409,
  page 409 -> stored list + toast, cross-device refresh picked up another device's section). - Done
- Watchlist rename/sort/sharing 409 (2026-12-11): backend rebuilt, checked on production (stale
  PATCH 409, three quick sort clicks 200 with +1 each, stale sort click -> 409 + toast). - Done
- Watchlist delete 409 (2026-12-11): backend rebuilt, checked on production with a throwaway
  list (stale delete 409 + list kept + toast, then delete 200). - Done
- Watchlist deleted on another device -> 404 drops it with a toast (2026-12-11): checked on
  production. - Done
- Indicator warm-up on the server (2026-12-11): backend rebuilt, frontend switch pushed; same
  values with ~5x smaller requests on production. - Done
- Chart history with the page after F5 (2026-12-11): checked on production, the 900-bar read
  runs 604-673 instead of 1110-1179 and the chart paints at the bootstrap. - Done

- BTCUSDT.P price as early as MT5 after F5 (2026-12-11): cached quotes over REST while a
  feed socket waits for another handshake. Checked on production: BTC quote ~65 ms after its
  socket starts, before MT5 (was ~330 ms, after MT5). - Done

- Left toolbar Cursors + Forecasting menus like TradingView (2026-12-11): done locally,
  unit + Playwright green; checked on production (a277475), crosshair-follow fix after. - Done
- Toolbar items still missing vs TradingView: AI range, Measure and Zoom in buttons under the
  group buttons (P1, medium).
- Watchlist prices after F5 (2026-12-11): checked on production, prices 160-190 ms and
  Chg 250-370 ms after the rows (before ~975 ms); ticks keep the 1 s pace. - Done
- Watchlist boot copy + faster `/auth/session` (2026-12-11): checked on production, prices
  ~320 ms after JS start (before ~1.1 s), `/auth/session` 131-148 ms (before ~466). - Done


- Daily change (Chg%) like TradingView: forex, metals, indices, commodities from 17:00 New
  York; US stocks from the regular 16:00 close until the next 09:30 open; crypto on the UTC
  day (2026-12-11, checked on production). NYSE holidays and 13:00 early closes are
  modelled (`usMarketCalendar.ts`); unscheduled closures (days of mourning) are not. - Done

- Check on tradingterminal.io.vn after the Vercel deploy: rectangle dialog Border button
  (colour + line, picker with Thickness / Line style), Background button, toolbar picker
  ring / "+" / Opacity look like tradingview.com; dialog picker stays open after a pick,
  right-click a custom colour > Remove color, toolbar width/style menus (2026-12-11). - Small
- Check on tradingterminal.io.vn after the Vercel deploy: indicator Settings > Style, a plot
  colour button opens the picker with Thickness / Line style and the chart line follows
  (2026-12-11). - Small
- Measure the colour picker in TradingView's light theme and replace the guessed light
  tokens (`--color-swatch-*`, `--segment-*`, `--color-button-*` in globals.css). - Small

- Check on tradingterminal.io.vn after the Vercel deploy: change a rectangle's colours on
  the floating toolbar, draw another one, it keeps that style; untick Background in the
  dialog: fill button gone, next rectangle without a body (2026-12-11). - Small

- Other menus still use the older flat `tv-menu` chrome; tradingview.com menus now use the
  glass card (`tv-menu-glass`, see the alert line menu). Move them over one by one, measuring
  each. - Medium

- Rebuild the backend for two small drawing fixes: no price-scale label on VM line.new, vector
  line.new default width 1 (2026-12-10). - Done (verified on production 2026-12-10)

- Rebuild the backend and check Better RSI on XAUUSD live: no labels on 80/70/60/40/30/20,
  "Oversold color" label at its last value, RSI/cycler labels with 3 decimals (2026-12-10).
  - Done (verified on production 2026-12-10, see HANDOFF)
- Third and further indicators of one pane: TradingView adds more axes (L1R2); MarketLens
  scales them without an axis (one LWC axis per side) (2026-12-10). - Large


- History depth: the user decided on 2026-12-10 to keep the 5000-bar cap. Do not raise
  `MAX_CANDLES_PER_SERIES` / `MAX_RUNTIME_CANDLES` / Go `maxCompileCandles` unless asked. - Done

- Push routes (2026-12-09): jose override deployed; confirm on a real device that a
  closed-browser alert arrives again (the routes answer 401 unauthenticated). Drop the
  `jwks-rsa` > `jose` override once jwks-rsa or firebase-admin ships CommonJS-safe code or
  Vercel enables require(esm) (the architecture test tells). - Small
- Multi-chart: not yet covered: 3+ pane layouts (Grid 2x2) with Replay "all charts" and touch
  (pen/touch presses are handed off but only tested with a mouse). - Small

- Dependency upgrade 2026-12-09 done for frontend + Go. Ask the user whether to upgrade the Rust
  execution gateway (`backend/execution` Cargo workspace) and the Python sidecars
  (`backend/bridge/mt5_stream`, `backend/bridge/tv_stream`). Production backend needs a rebuild
  for the new Go modules. - Small

- Whole-UI TradingView 1:1 review requested by the user (2026-12-09), watchlist first; chart
  pane palette, watchlist sort, tab title, toolbars, legend, Symbol Search, Indicators dialog,
  drawing dialog select / Bold / Italic, dialog select popups (`TvSelect`) and the legend
  market-status pill done. Left: menus, the
  rest of the settings dialogs (OK/Cancel buttons measured: OK #f2f2f2 black text r8 h34,
  Cancel 1px white border), bottom panels, light theme pass (light values of the new tokens are
  estimates). Anonymous TradingView now locks drawings; measure on the signed-in pane, delete
  probe drawings, never save the layout. - Large

- Replay 10x skipped bars / gaps and M5 10x shaking (user, 2026-12-09): fixed (live ticks no
  longer rebuild the Replay series; per-bar duration from chart bars per tick). User to confirm
  smoothness on M5 10x in a visible tab. - Small

- Replay "không mượt / lag" and Replay bugs (user, 2026-12-09): fixed (1800bbe, 64c59c0)
  and verified on production 2026-12-09 (completed state, confirmations, position cleared on
  Restart). Left: the user to confirm the glide feels smooth in a visible browser tab. - Small
- Replay backend reset kept positions: fixed 2026-12-09 (positions + equity points cleared,
  rewind needs resetTrading for any order/position, Go tests; 20ecc13). Backend rebuilt by
  the user and verified on production the same day: Previous bar and Restart in a traded
  session keep the session id, send one command (no fork) and clear the position. - Done

- Alert popups did not close by themselves (user screenshot 2026-12-08): fixed, 20 s
  auto-close (`ALERT_TOAST_DURATION_MS`, 93713e6). Verified on production 2026-12-08: a live
  AUDJPYm trigger's popup closed after exactly 20 000 ms. - Done

00000000000000. `/drawings/batch` 409 on symbol switch (stale localStorage drawing cache
   re-uploaded): fixed 2026-12-07 (641635a, `reconcileCachedDrawings`). Verified on production:
   a drawing deleted on the server with a stale cache copy is not re-sent on load (no batch, not
   re-created, cache cleaned). The BTCUSDm path + horizontal ray rewritten at 16:03:46 had not
   been deleted by the user; they stay as they are. - Done
0000000000000. "Chart tabs changed elsewhere" toast (user screenshot): fixed 2026-12-07 by
   rebasing task-tab saves on 409 (`rebaseChartTaskTabs`) and priming the sync queue from the
   bootstrap. Verified on production 2026-12-07: two tabs, different chart tabs edited in each
   -> PUT 409, GET, PUT 200, no toast, each tab kept its chart; reload showed both edits. - Done
000000000000. 401 burst on page load after the access cookie lapsed: fixed 2026-12-07 (session
   coordination in `services/api/client.ts`, `accessExpiresIn`/`accessExpiresAt` from the Go
   auth routes). Verified on production 2026-12-07 with the rebuilt backend (`accessExpiresIn`
   live, refresh first, no 401, no console errors once the restart was over). - Done
00000000000. Chart drag turned price auto-scale off (user screenshot XAUUSDm 5m, candles cut
   off, VSA axis negative): fixed 2026-12-07 (5d02542), plus bar spacing kept on width changes.
   Verified on production 2026-12-07 (BTCUSDm 5m with VSA: vertical drags keep the price
   fitted, VSA stays 0-4K). - Done
0000000000. Candle/indicator render performance: done 2026-12-07 (benchmark spec
   `tests/browser/chartRenderBenchmark.spec.ts`). Verify on production after deploy: pan,
   zoom, live ticks and an indicator on a 1m chart; no page errors. Move the lessons file from
   the notes folder into `.claude/skills/marketlens-lessons/references/`. - Small
000000000b. Render follow-ups: done 2026-12-07 (drawings repaint on ticks only for
   `readsCandleValues` tools; shared candle JSON/Blob for indicator requests; viewport version
   store). - Done
00000000c. Batch indicator compute: done 2026-12-07 (`POST /indicator-runtime/compute-batch`,
   frontend `IndicatorRuntimeBatcher` with fallback to `/compute`). Backend rebuilt by the
   user; verified on production 2026-12-07 after fix 9c7ce9d (AUDJPYm 1m, 3 indicators: 11
   `compute-batch` 200 in 40 s, 0 `/compute`). - Done

000000000. Long/Short stats labels piled over the legend when off-screen: fixed 2026-12-07,
   verified on production (ETHUSDm 1m legend clear). - Done
00000000a. Time axis in a non-UTC chart zone: fixed 2026-12-07 (`zonedTimeScaleBehavior.ts`):
   day/month marks at the chart zone's midnight, also after a runtime zone change. Verified
   on production (USDCHFm 1m, UTC+7): one "7 Dec" at the Monday open, "07:00" at UTC
   midnight. - Done

00000000. Text / Image tools and Magnet / Lock / Hide modes like TradingView: done 2026-12-04
   (329f7c8, merged 5e7145c) and verified on production (signed-in session, probe deleted):
   Text group = Text + Image, text box at the click, text kept after a click away, Image
   dialog 380 px with Ok disabled until a picture, Lock/Hide toggle on and off. - Done

0000000. Drawings painting over the price/time scales: fixed 2026-12-04 and merged to
   master (PR 2; clip in `renderDrawing`, badges via `paintOnAxis`).
   Verified on production 2026-12-04 (USDCHFm 4H, anonymous): a Ray stops at the price
   scale; line badges and position labels still on the scales. - Done
000000. Interval-switch crash with an indicator (lightweight-charts 5.3.0): verified on
   production 2026-12-04 (0 page errors over 7 switches). Fast pending-fill polling verified
   on production (9554dea): uncached 30m/4H/2H/1H complete in 360-372 ms, no loader. - Done
000001. MT5 warmer 4H/1W stages: deployed (499a0c1) and verified on production 2026-12-04:
   warmed 4H 0.19-0.43 s (was 1.6-1.9 s), 1W 0.07-0.09 s (was 0.75-1.4 s). Open: 2H/1H/30m/15m
   first reads still 0.7-1.7 s (each interval is built separately). User approved warming
   them for priority symbols (watchlists, opened, currencies/metals): deployed (e0dc432) and
   verified on production: forex first reads 1H 0.22-0.69 s, 30m 0.22-0.38 s, 15m/2H
   0.19-0.23 s (stocks outside the set still 0.8-1.4 s). If indices/energies/crypto charts
   feel slow, consider adding their class. Watch whether
   warmed symbols get slow again after hours. - Medium

00000. Reset chart view like TradingView: done and verified on production 2026-12-04
   (abebdd8). - Done

0000. Cold MT5 load (f47f2fa + 39326f5, one complete paint) verified on production
   anonymously. A cold 1M still takes ~12 s because MT5 downloads the symbol's M1 history on
   its first read (one read instead of seed + fill does not help: measured, the cost is the
   download). Done in code 2026-12-04: the Go API warms MT5 history while the history slot is
   idle (`internal/mt5stream/warmer.go`), deployed 2a6887a and running (catalog #0-17 warm
   ~10 min after the rebuild). Short-cache fix (14d6915) and breadth-first warmer (cd4266e)
   deployed and verified 2026-12-04 (see HANDOFF): GBPUSDm 1D paints once with 300 bars;
   ~20 min after the rebuild EURGBPm (#110 in the warm order, warmed) paints 1M complete in
   ~2.1 s, NZDUSDm (#146, not reached yet) still ~10.8 s. Open: (a) after the first warm pass
   (estimate: within ~1-2 h of a rebuild) re-time a hidden symbol late in the order; (b) done and
   verified 2026-12-04 (02486b5): a 1W/1M proof holds until the next bar can open
   (`barCurrentUntilNextOpen`); a warmed EURGBPm 1M painted complete ~0.4 s after selection
   (was ~2.1 s); (c) confirm signed in with
   EMA/Better RSI. - Medium


000. MT5 live candles: done and re-verified on production after the 2026-12-04 backend
   rebuild (see HANDOFF). Saved layout panes with a non-broker spelling (`EURUSD` vs
   `EURUSDm`) now open the broker symbol, or show "Invalid symbol": done 2026-12-04.
00. Chart snapshot like TradingView: done 2026-12-04 (see HANDOFF). Legend overlap in narrow
   cells fixed the same day (27daefc); the legend box no longer blocks chart taps beside
   short rows (mobileDrawing spec green again). - Done

0. Alerts after the 2026-12-04 rebuild (c5aa5bc) - verified live: accounts 200, browser
   closed "Every time" = one event every 60-61 s, event committed <= ~3 s after the tick,
   fan-out from a tab without push permission. iPhone push verified after installing the
   Home Screen web app: `sent: 3, devices: 4`, one unregistered token pruned, the user
   confirmed the iPhone received it. Wick-only touches verified on live ETHUSDm M1
   (browser closed): 9 of 9 touched levels fired on the exact first crossing tick,
   including two levels touched only by the M1 wick (crossDown 1543.7, crossUp 1546.7)
   and several touched for under a second. Done. "Price below", trendline ray alerts and
   one-event-per-alert with the tab open verified the same day. - Low
0a. MT5 tick backfill across API restarts: done and verified live 2026-12-04 (7c3af63).
0c. Closed-browser messages in the chart time zone: done and verified live 2026-12-04 after
   migration 0044 (Discord "16:14:12 UTC+7, Asia/Ho_Chi_Minh, Bộ xử lý nền").
0b. Test push on a phone and a desktop Chrome with notifications allowed: one-time alert
   fired by the desktop tab must arrive on the phone (fan-out), and a worker-fired alert must
   pop up in a visible tab (foreground FCM). The in-app browser blocks notifications, so
   this was not covered on 2026-12-04. — Low

1. Bring the production API back (Cloudflare 530) by running `.\run-backend-production.ps1` on
   the production host; it also applies migration 0043 (drops `user_settings.smc`). — Low
2. With live data, compare MarketLens against tradingview.com/chart side by side and fix remaining
   pixel gaps: chart legend (description, interval, change/%) and the watchlist details widget.
   Menus/dialogs/panels were done 2026-12-02; the alert price line and the watchlist list
   2026-12-03. — Medium
1. Confirm GitHub Actions is green for the latest `master` commit. — Low
2. Run `.\run-backend-production.ps1` on the production host with the managed worker disabled and
   confirm local/public health gates pass. — Low

## Upcoming (P1)

- Pine, not supported yet: PENDING by the user's decision 2026-12-22. All but the last stop with a message. - Large
  - Strategies: `strategy.*` needs an order simulator, a trade list and a report.
  - Libraries (`import`).
  - Data of other symbols in `request.*`.
  - Timeframes below the chart's (`request.security_lower_tf`).
  - Calculation per tick with rollback (`varip` acts like `var` until then).
- React Compiler (Next 16.5 `reactCompiler`): PENDING by the user's decision 2026-12-09.
  With `react-hooks/refs`, `set-state-in-effect`, `purity` turned on, ESLint reports 173
  findings in 49 files; fix those first (or opt in per component with
  `compilationMode: 'annotation'` + `"use memo"`), then measure re-renders before/after. - Large
- Lazy-load the always-mounted dialogs in `src/components/Terminal.tsx` (ObjectSettingsDialog
  1479 lines, TradeSecurityDialog 1073, IndicatorSettingsDialog 912, ...) with `next/dynamic`
  gated on their open state, measured with `next analyze`; keep each dialog's effects that run
  while closed. - Medium

1. Apply `.claude/skills/parity-workflow` to the remaining drawing groups one by one
   (Lines, Channels, Pitchforks and Fibonacci done again 2026-12-23, Arrows and Patterns/Elliott 2026-12-22; next Annotations,
   Icons) - behaviour and settings dialogs. Brushes, Shapes and the 10
   Forecasting/Measurers tools (2026-12-03) are done; Ghost feed multi-point path is open (see
   KNOWN_ISSUES); Gann tools stay hidden until a user asks; Text "Anchor drawing", light alert colours and the Long/Short stats/Lines/limit-order
   gaps were closed 2026-12-03. Double curve geometry and Curve coordinate order are pending
   (user decision). - High
2. Apply the lessons waiting in the side-session notes (`brushes-lessons.md`,
   `shapes-lessons.md`) to `.claude/skills/marketlens-lessons/references/` (those sessions could
   not edit `.claude/`). - Low
3. Investigate the intermittent `replayFirstDay.spec.ts` failure (see KNOWN_ISSUES). - Medium
2. Close the Trend tools gaps listed in KNOWN_ISSUES (separate price/text font fields,
   colour-with-thickness control). - Medium
3. Vertical line time alerts checked on production 2026-12-16 (fired once on time). - Done

1. GitHub visibility: add a signed-in Replay screenshot to `docs/media/` and both READMEs
   (README GIF and screenshots were added 2026-12-04); enable private vulnerability
   reporting; publish a `v1.0.0` release; add a no-MT5 path that runs on public Binance data
   so `docker compose up` works for outsiders. — Medium

1. Re-enable the managed MT5 worker: restore worker install/readiness tooling from git history,
   set `EXECUTION_MT5_MANAGED_WORKER_ENABLED=true`, pass the disposable Demo-account gate before any
   Live/funded onboarding. — High
2. Production smoke checks for frontend/API after deployment; verify audit/event persistence across
   restarts. — Medium

## Blocked

- Managed MT5 activation: blocked by the decision to keep mt5_vm off.
- Native Binance: deliberately disabled until a separate security/reconciliation design exists.
