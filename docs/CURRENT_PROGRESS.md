# Current progress

The multi-indicator range benchmark now logs each frame gap over 50 ms. The first three local production-build runs after separating preparation and paint had 0 such gaps in 1,340 samples, with 102 clicks and no missing labels.

Last updated: 2026-12-23 (Replay panel leaves room to the chart in low windows, emoji list drawn ahead by a worker; Text and Icons like TradingView; Replay keeps last-bar drawings and indicators in every frame; Shapes and Brushes like TradingView; Pine shapes of plotshape, plotchar and plotarrow, filled and curved polylines, fillgaps; Lines, Channels, Pitchforks and Fibonacci like TradingView; fourteen browser specs independent of the API; Pine tables, labels, gradients, force_overlay and the timeframe field; Replay checked bar by bar on production, steps count bars; bars, clock and calendar like TradingView; Pine backgrounds, bar colours, candles and bars; Pine runtime follows the v6 reference, limits for scripts; US stocks: daily candles of the regular session and session colours; Anchored VWAP, volume profiles and Regression trend like TradingView; US stocks keep the regular close in the watchlist, the title and on daily charts; first click after opening the page needs no server after ~1 s; drawing settings dialog width fixed; Symbol details: stock sessions, New York trading days, notes merged across devices; Pine scripts with two timeframes; Magnet, its menu and the toolbar's mode buttons like TradingView; Arrows, hover, handles and click zones of drawings like TradingView; Symbol details under the watchlist; Patterns group like TradingView; Position labels and price badges like TradingView; Newest packages, Rust React Compiler without Babel, symbols, ranges and favourite intervals read ahead; Zoom returns to the exact view, indicators ~4x faster on the server, ranges load in one round trip; Render stress test, read-ahead of ranges and symbols; Replay candles no longer ripple at 1x; Each saved layout has its own watchlist; Saved layouts independent of each other, delete button per layout; Line and shape templates keep the label text; Saved layouts and indicators kept across sign-out, F5 and devices; Chart keeps candles while signing in, starter watchlist symbols; Chart Settings dialog like TradingView, Session breaks colour/thickness/style, forex 2H/4H bars from 17:00 New York; Session breaks like TradingView; Bottom panel Replay / Pine Editor / Analytics rewritten, Analytics shows journaled trades; Replay candle body moves linearly, so 1x/3x animation is no longer jerky; Saved MACD styles migrated to TradingView defaults; Replay stores closed bars only, no error on the first Next after a new bar; Replay reaches the current bar, RSI legend kept in its pane in Replay, light-theme indicator colours and TradingView MACD; React Compiler hazard scan at 0: market time atom, live Watchlist quote sort, scanner reads useMemo bodies; React Compiler compiles the chart hosts too: no `"use no memo"` left; React Compiler on, every component compiled, stale-render hazards fixed; Indicator panes and re-render fixes checked on production; Ticks with price-pane indicators no longer re-render the drawing layer or the time toolbar; Candle ticks no longer re-render chart overlays (stable ChartContext, useChartCandles), PriceChart split into IndicatorPaneChrome / IndicatorPaneOverlays / CurrentPriceMarker; Indicator panes: drawings above the price pane, kept while hidden, cross-pane drag, maximized pane; pane hover no longer re-renders PriceChart; Drawing tools on indicator panes like TradingView: drawings owned by the indicator; Favorite drawing tools toolbar like TradingView: drag to reorder, position kept after F5, hide/show; Replay scrolls at one speed between batches; Replay no longer shakes drawings (Long position) on every bar; No 409 on the first chart save after another tab/device saved; Trend tools 1:1 + Vertical line time alerts; Better RSI band/guides kept in Replay; Quick 1m switch one-bar jolt fixed; Indicator pane Maximize: collapsed pane drawn, no 2 px strips; Geometric shapes (Brushes/Arrows/Shapes) vs tradingview.com; Fibonacci tools 1:1 with tradingview.com; Trade workspace redesign; FXCM feed on the shared broker feed; Weekend gaps checked; stale held tick no longer marks an old MT5 window fresh; One paint per chart update, fewer PriceChart renders; Interval switch: indicator series reused, crosshair held during writes, vertical line across panes; Live stress test: one feed socket per feed, held interval switch, drawings clipped to the price pane; No dropped frame while drawing (alert AudioContext waits for quiet input); Symbol switch held until candles + indicators are ready; cached forming bar carries the streamed price; maximized pane hides other legends; Smooth symbol switching + first-click drawing hitch; Watchlist deleted elsewhere dropped on 404; Stale watchlist delete refused with 409; Stale watchlist rename/sort refused with 409; Stale watchlist writes refused with 409; Watchlist sections/edits synced across devices; Chart history with the page after F5, indicator warm-up on the server; BTCUSDT.P price as early as MT5 after F5; Left toolbar Cursors + Forecasting menus like TradingView; Watchlist boot copy + faster /auth/session; Watchlist prices right after F5; Indicators browser without flicker; forex/metal daily change from 17:00 New York; Symbol Search performance, checked on production; Pine paint order, fill bands and display flags checked on production).

## Current milestone / phase

TradingView 1:1 desktop UI (layout + palette) and removal of Smart Money Concepts; production
backend bring-up without the managed MT5 worker (mt5_vm temporarily off).

## Completed features

- Annotations and Icons (2026-12-23): Text, Image, Emoji, Sticker and Icon compared with TradingView: pictures by pixel, typing, handles, turning,
  pointer shapes, picker, toolbar and dialogs. With them every drawing group of the rail is compared.
- CI and console (2026-12-23): the Binance history tests no longer depend on the clock, no 404 for a feed that is off (backend redeployed),
  no refused command on quick steps back in Replay.
- Replay without gaps (2026-12-23): what a script draws for its last bar alone stays while a fast step is drawn; a step back and the start of a
  Replay change bars and indicators in one frame. Page only.
- Replay with Pine drawings (2026-12-23): tried signed in on production. A polyline at the last bar no longer vanishes while a fast step is drawn,
  and labels or marks no longer flatten the candles of a low pane (TradingView's limit). Page only.
- Slow loads (2026-12-23): long Binance history is read in one go and a silent request is asked again; the page is made in Hong Kong and
  connects to the API early; Binance symbols show their last trade's price at once. All on production and checked there.
- Pine follow-ups (2026-12-23): labels keep their bar when new bars open; a script that fails says why behind its title, as on TradingView;
  the drawing layer cannot read a chart that was removed. On production since 2026-12-23 and checked there. Labels also keep their number
  after a reload (the server reads enough history for that), on production too. Replay shows labels and marks after the last bar, like
  the live chart, on production too.
- Pine marks, polylines and gaps (2026-12-23): `plotshape`, `plotchar` and `plotarrow` with TradingView's shapes, sizes and places;
  `polyline.new` with fill and curves; `fill(fillgaps = true)`. On production since 2026-12-23 and checked there.
- Shapes and Brushes (2026-12-23): all 12 tools compared with TradingView, 133 pictures by pixel, then handles, Shift, click areas, icons and
  settings. Curve and Double curve take two clicks, Arc is TradingView's, Brush and Highlighter stay in hand and are smoothed alike.
  On production since 2026-12-23 and checked there.
- Lines, Channels, Pitchforks and Fibonacci (2026-12-23): all 28 tools compared with TradingView, pictures by pixel, then every handle,
  click area, Shift, menu, icon and settings tab. Fibonacci levels carry their own text.
- Browser tests (2026-12-23): twelve that failed on the user's PC pass there, with production's API, a local one or none. They bring their
  own symbols, quotes and indicators (`tests/browser/ownMarket.ts`). So do the eight other specs with phase2, among them the drawing pictures.
- Pine tables, labels, gradients and force_overlay (2026-12-22): every table with its cells, merged cells, borders and position; labels
  in all 21 styles and sizes; `fill()` between two colours; outputs of a pane script on the price chart; tooltips; the declared
  timeframe in the settings dialog. On production since 2026-12-22 and checked there.
- Prices without a socket (2026-12-22): when a feed's WebSocket does not open, the rows get their price over REST at every attempt.
- Drawings follow the price scale (2026-12-22): a tick with a new high or a hidden overlay no longer leaves drawings at a wrong
  price; they move in the frame that paints the new scale, in every pane.
- Settings dialogs (2026-12-22): open in the middle of the window every time, on the tab used last, and never reach out of it, as on
  TradingView.
- Bars, clock and calendar (2026-12-22): US stocks' 2H/4H and session breaks start at 20:00 New York, Replay shows the same bars as the
  chart, FXCM has no weekend bars and its weeks open on Sunday, a stock's new day appears with its first price, countdown and
  clock follow the server instead of the computer. On production and checked there.
- Replay (2026-12-22): compared bar by bar with the normal chart on production. Fixed: starts that failed on bars with a volume from
  1,000,000 up, steps lost in nights and weekends, Pause on a half-drawn candle. On production and checked there.
- Cypher pattern and Sine line (2026-12-22): TradingView's Patterns menu is complete (14 tools). Every drawing is now found under
  the pointer where it is painted, also between two wide bars, and the eraser reaches 3 px instead of 20.
- Pine backgrounds, bar colours, candles and bars (2026-12-22): `bgcolor`, `barcolor`, `plotcandle` and `plotbar` are drawn, in every
  pane, both themes, Replay and the Style tab. On production and checked there.
- Every drawing tool tried on production (2026-12-22): all work; drawing, dragging and hovering drop no frame and do not render
  the chart. A right click or Escape ends a Path or Polyline as on TradingView.
- Text on lines and shapes (2026-12-22): "+ Add text" on lines too, typed in place, wrapping, position and cut line follow
  TradingView to the pixel (386 measured positions). One module for all tools; no more buttons over the chart.
- Pine v6 reference (2026-12-22): the runtime has the functions, variables and language of TradingView's reference, from one
  table per namespace. 263 of the reference's 407 example scripts draw something, 25 have nothing to draw, the other 119 stop with a
  message (71 strategies, 16 other symbols, libraries and other data requests). A script can no
  longer stop the server. On production since 2026-12-22.
- US stock charts (2026-12-22): 1D, 1W and 1M candles are built from 09:30-16:00 New York, intraday charts have TradingView's
  pre-market, post-market and overnight background in every pane, countdowns of a day and longer end with the last session and
  read "2d 5h". Every FXCM symbol is read once after an API start. A new visitor starts on EURUSD. **The candles and FXCM need a
  backend redeploy.**
- Volume-based group (2026-12-22): Anchored VWAP and both volume profiles have TradingView's options, defaults, handles and
  clicks, and follow the live bars; Regression trend is calculated again when moved. Anchored volume profile is not compared
  side by side yet.
- US stocks outside the regular session (2026-12-22): watchlist, sorts, page title and mobile list keep the regular close with
  a status dot; 1D and longer charts show the close and a second "Pre/Post/Overnight" label. Symbol details: time of the
  last post-market trade, seasonals of all three years from New York trading days, no waiting for a fixed retry.
- First click after opening (2026-12-22): ranges, neighbours and favourite intervals of the opening symbol are read as soon as
  its chart is drawn; from about 1 s on, the first pick shows in ~30 ms.
- Drawing settings dialog (2026-12-22): fixed the dialog that shrank to its title, and the toolbar menus that opened away
  from their button.
- Symbol details, remaining differences (2026-12-22): Pre-market, Post-market, Overnight and Holiday for US stocks with the
  second price line; MT5 performance and ranges from New York trading days (within about 0.1% of TradingView); notes merged
  one by one between devices.
- Pine timeframes (2026-12-22): a script can ask for a lower and then a higher timeframe, and FVG works on a higher
  timeframe without older bars of it. `request.security` works inside larger expressions, `timeframe.period` in every
  script. Redeployed and checked on production.
- Magnet (2026-12-22): snapping rule, crosshair, menus and icons of the drawing toolbar's lower buttons follow TradingView's
  measured numbers in both themes.
- Arrows and shared drawing behaviour (2026-12-22): arrow tools, hover handles, creation preview, Ellipse and Rotated
  rectangle geometry and the click zones of all tools follow TradingView's measured numbers.

- Symbol details under the watchlist (2026-12-22): TradingView's panel with price, market state, bid/ask, volume,
  day and 52 week range, notes, performance, seasonals and the technical rating, all from our own quotes and bars.
  Draggable height, sections switched in the "…" menu. Parts without a data source are left out. The watchlist scrolls to
  the chart's symbol and to a new row.
- Patterns group (2026-12-22): the first 12 tools (chart patterns, Elliott waves, cycles) match TradingView's
  geometry, labels, defaults, creation preview, dialog, toolbar, menu and icons; one table of specs and one
  factory instead of a branch per tool.
- Drawing labels (2026-12-22): Long/Short stats labels and the price badges of drawings are placed like
  TradingView's; badges no longer cover each other. The OHLC line follows the crosshair during drags.
- Build and packages (2026-12-22): frontend packages at their newest versions (`@types/node` stays on the
  Node 24 line), React Compiler in Rust instead of Babel (compile step about three times faster), every
  component compiled.
- Read-ahead (2026-12-22): range starts are known before the click; favourite intervals are read only while
  the hands are still and never twice; a symbol that was read ahead opens without asking the server.
- Zoom and waiting times (2026-12-22): zooming out and back in restores the exact view; the 8 built-in
  indicators take a quarter of the time on the server, which also reads their warm-up bars ahead
  (deployed); cold ranges load window and older bars together; rapid clicks redraw only the
  newest pick on a slow computer.
- Saved layouts on two devices (2026-12-22): a page left open merges its changes into the newest version
  instead of saving its old copy over it; the API refuses outdated writes. Checked on production.
- Render performance (2026-12-22): stress test with all 87 drawing tools and 8 indicators
  (`tests/browser/chartStress.spec.ts`); cheaper drawing paint and hover; first pick of a range or of a
  nearby symbol no longer waits for the server. Numbers in `CHART_SWITCH_BENCHMARK.md`.
- Signed-in drawings (2026-12-22): charts that are not selected also read theirs from the server; saves
  confirmed after a chart switch keep their revision.
- Drawings in multi-chart layouts (2026-12-22): undo, paste and server loads keep every drawing on its
  own chart, symbol and tab; stress spec with random use over a 2×2 grid.
- Inactive panes (2026-12-22): O/H/L/C use the symbol's number of decimals.
- Replay end (2026-12-22): the last batch is drawn to its end when the session completes.
- Replay at 1x (2026-12-22): the follow scroll moves by whole device pixels, so the candles no longer
  ripple against each other.
- Watchlist per layout (2026-12-22): every layout gets its own copy; opening it shows that list.
- Independent saved layouts (2026-12-22): Save as copies indicators and all drawings, shared ones are
  separated when opened, switching autosaves, every layout row has a delete button.

- Mobile Account panel: the sign-in button shows its label (2026-12-22).
- Seamless sign-in (2026-12-22): the anonymous chart stays painted until the account's workspace
  replaces it (`workspaceVisibleAtom`), no blank chart that looked like a page reload.
- Sign-in and starter watchlist (2026-12-22): the chart no longer goes blank while the Google
  popup is open; an empty watchlist (anonymous / new account) starts with ten symbols.

- 2026-12-21, chart date ranges. Reproduced lost clicks and the All → 1D month-start anchor on the live guest chart. Added opt-in Playwright checks for rapid picks, repeat selections and slow history.

- Backend CI fix (2026-12-21, user: "fix cicd", run 50752013603): `pineruntime/batch_windows.go`
  only built on Windows because of its `_windows` suffix; renamed to `batch_window_cache.go`.
  `GOOS=linux go vet ./...` and the pineruntime / httpserver / cmd/api tests pass.

- Settings dialog + session 4H (2026-12-21, user: do the three Session breaks limitations, "setting
  này chuyển sang ui như tradingview"): TradingView-style Settings dialog (Canvas / Events) from the
  gear menu, chart right-click and mobile; Session breaks colour, opacity, thickness, line style
  (measured dash ratios); forex/metal/index/commodity 2H/4H built from H1 at 17:00 New York in the
  backend. Dialog checked in the browser; 4H checked on production after the backend rebuild
  (API bars equal H1 sums, paging across DST, Go to date, chart countdown and session breaks).

- Session breaks (2026-12-21, user: checked the USDJPYm weekend gap, then "Làm Session breaks"):
  the weekend gap was correct backend data (Friday 21:55 UTC → Sunday 22:05 UTC, same with
  `refresh=true`). Added TradingView's Chart settings → Session breaks: off by default, dashed
  #4985E7 line at each trading day's first bar in every pane, intraday only. Checked on the local
  dev server against the production API (AUDJPYm 15m, USDJPYm 5m + Better RSI pane, mobile
  toggle) and unit tests.

- Bottom panel rewrite (2026-12-21, user: "viết lại ui bottom replay, pine editor, ngoài ra
  Analytics tôi bấm không hiển thị"): Analytics was empty although the Journal had 10 closed
  trades, because the empty simulator-account report always won; now the journal report is kept
  (`analyticsReportSource.ts`). Analytics = Strategy Tester layout (Overview / Performance summary
  / List of trades). Replay = TradingView summary rows + speed dropdown + replay account row.
  Pine Editor = TradingView toolbar, script menu, syntax highlighting, status bar. Checked in a
  local harness page (removed) and unit tests; not yet looked at on production after deploy.

- Replay 1x/3x candle motion (2026-12-18, user: "1x 3x không mượt"): the candle body used an
  ease-out while the scroll was linear, so each bar stopped halfway. Now linear (deployed).
  Measured on production (desktop, EURAUDm 1m): 1x is steady (scroll step 0.035 bar/frame,
  no stalls); 3x is still jerky (page 95 ms/frame, steps up to 4 bars). Open: NEXT_TASKS.

- Saved MACD styles migrated to TradingView's defaults (2026-12-18, user: "Chuyển đi"):
  only values that still equal the old defaults change, once per instance. MACD/Signal are
  1 px in the source too (backend redeploy).

- Replay closed-bar datasets (2026-12-18, production check on M1 and 5m, user: "có lỗi fix
  hết"): the forming bar is no longer stored as a complete row. The first Next after a new bar
  reads through instead of failing with "step requires a paused session". Play or Next on a
  completed session is a no-op. Needs a backend redeploy.

- Replay to the current bar, RSI legend in Replay, light-theme indicator colours (2026-12-18,
  user: 3 screenshots + "light theme thì ui rsi bị mất màu", "macd tương tự tham khảo
  tradingview"): Replay datasets append newer bars near their end and completed sessions
  reopen; draggable legends keep the user's offset when the chart shrinks for a moment;
  near-white indicator colours use the light text colour on the light theme; MACD matches
  TradingView's built-in (4-colour columns under 1 px lines, #ff6d00 signal, dashed zero).
  Backend part needs a redeploy.

- React Compiler, last stale reads (2026-12-17, user: "Sửa luôn", "fix hết nhé"): the hazard
  scanner now reads useMemo bodies and synchronous callbacks and reports 0 hits. Time targets
  read `marketTimeAtom`; OrderTicket's MT5 fallback comes from the catalog entry; the desktop
  Watchlist re-sorts on live quotes like mobile (re-renders only when the order changes).
  Proven by `tests/browser/watchlistLateQuoteSort.spec.ts` (Chg% arrives after the rows were
  added): fails on the pre-fix Watchlist, passes on master.

- React Compiler (2026-12-17, user: "bật react compiler", "bao nhiêu bị bỏ qua => tìm cách để
  được compiler optimize", "Tôi phát hiện một rủi ro => fix"): `reactCompiler` on with the
  stable Babel plugin. 431 functions compiled, 0 skipped, no opt-outs (was 375 compiled, ~55
  skipped). Render-time reads of mutable state (symbol catalog, clock, performance snapshot,
  trade time) now go through hooks, so compiled components cannot show stale precision, names
  or alert buttons. The chart hosts (`PriceChart`, `DrawingLayer`, `AlertOverlay`) measure
  chart coordinates outside render into value stores and compile too (2026-12-17).

- Re-render (2026-12-17, user: "tách ra để hạn chế re-render"): ChartContext no longer changes
  per candle tick (`useChartCandles` selector store); DrawingLayer and the other overlays stop
  re-rendering on ticks; PriceChart split into memoized files.

- Indicator panes like TradingView, part 2 (2026-12-17, user: "làm hết đi"): drawings in panes
  above the price pane (the user's Better RSI layout), drawings kept on the last scale while
  the indicator is hidden (also after F5), a cross-pane selection moves together, a maximized
  indicator pane shows its drawings. Pane hover no longer re-renders PriceChart.

- Drawing tools on indicator panes (2026-12-17, user: "trên tradingview tôi có thể draw tool
  trên layout indicator"): drawings made in an indicator pane belong to that indicator
  (`ownerIndicatorId`, TradingView `ownerSource`), use its scale, clamp to its pane, and are
  removed with it (undo restores both).

- Favorite drawing tools toolbar matches tradingview.com (2026-12-16, user: no drag & drop,
  position lost after F5, "chưa giống tradingview"): tools reorder by dragging (synced to the
  backend list), the dragged position survives F5, TV sizes/colours/hover, right-click "Hide
  Favorite Drawing Tools Toolbar" and the rail star to show it again.
- Replay 10x scrolls without the once-per-second stand-still (2026-12-16, user: "vẫn thấy hơi
  giật"): the burst lasts 1.1 x the measured batch gap.
- Replay 10x no longer shakes drawings (2026-12-16, user: "rung lắc chart" with a Long
  position on BTCUSDT.P 5m): appends while following skip the library's one-bar shift.
- Chart task tabs stay in step with other tabs/devices (2026-12-16, user: 409 in the console
  when creating an alert): the sync queue re-reads the server copy on focus/visible and every
  30 s, so the next save is not a revision conflict.

- Trend tools vs tradingview.com (2026-12-16, user report "chưa giống tradingview"): icons,
  hotkey hints and help links in the menu; per-tool floating toolbars, dialogs and defaults as
  measured; channel/regression alerts; Vertical line Extend; Geometric shapes flyout no longer
  spills out of its card. Vertical line "Add Alert" (user: "làm luôn") is a new `time` alert
  target evaluated by the browser, push worker and Go backend.

- Replay keeps Pine hline/fill guides (2026-12-16): the Go Replay clamp no longer clears
  `extendToVisibleRange`, so Better RSI's background and levels show in Replay. Deployed and
  checked on the production API the same day.
- OANDA feed (2026-12-14): sidecar `bridge/oanda_stream` (v20 REST + pricing stream, token in
  backend/.env only) on the shared broker bridge, served as `/api/v1/oanda` with `OANDA:<NAME>`
  ids (`OANDA_FEED_ENABLED`, default off). Non-MT5 sidecars now share `bridge/feed_server.py`.
  The legacy browser OandaProvider (`NEXT_PUBLIC_OANDA_*`, token in the bundle) is removed.
  Tests: bridge 18 (Py 3.7 + 3.14), FXCM 23, Go cmd/api/config/brokerfeed/marketfeed, test:chart
  389. Not checked live: the user's OANDA demo is an MT5 account (OANDA Global Markets), which
  may not give a v20 token.

- Quick 1m switch jolt (2026-12-14, user report "khựng/giật khung hình 1 lượt"): after a switch to
  1m the latest-bars refresh added a bar and the chart jumped one bar back a frame later; data
  replacements at the live edge now keep the right offset and a closed-bar + new-bar refresh is
  an append. A symbol also stays streamed across an interval switch (subscribe before release),
  so a cached 1m window shows the new minute's bar in the switch frame. Checked on production:
  100 interval switches and 15 watchlist switches with three indicators, no shift or blank frame,
  no frame over 50 ms.

- Indicator pane Maximize fix (2026-12-14, user report): maximizing a collapsed pane (Better RSI
  above the price pane) showed an empty pane; it is now drawn in full and collapsed again after
  Restore. A maximized pane no longer leaves the other panes as 2 px strips (squashed candles)
  plus separators at its edges: their rows are hidden and the chart grows by what they took.
  Checked in the browser (indicator above/below, price pane maximized, restore) and by
  `indicatorPaneOrder.spec.ts`.

- Geometric shapes vs tradingview.com (2026-12-14): all 16 tools measured (defaults, toolbars,
  dialogs, pixels). Arrow is now a Trendline with an arrow end (Text tab, Middle point, Price
  labels, Stats, Extend); Arrow mark up/down and Arrow marker are filled glyphs drawn to
  TradingView's pixels with a label, TradingView colours (#089981 / #CC2F3C / #1E53E5) and fonts,
  colour-only Style row and colour/text-colour toolbars; Circle, Ellipse, Rotated rectangle,
  Triangle and Arc lost the line-style button they do not have on TradingView. Brush,
  Highlighter, Rectangle, Path, Polyline and Curve already matched. Follow-up: Arrow marker
  keeps a fixed head up to 90 px (proportional from 96 px, measured 6-380 px); "Add Alert" on
  every Trendline/Arrow, an ended segment alerts on the line's continuation.

- Fibonacci tools vs tradingview.com (2026-12-14): all 11 tools re-measured (defaults, dialog
  rows, floating toolbars, geometry). Sentence-case names + TradingView order, Alt+F, own
  icons; "Use one color" writes every level + guide line (no checkbox, split swatch when
  mixed); Levels line = width + style lists; Fib channel Extend select; Text checkbox;
  disabled rows fade the swatch; fib toolbars act on all lines (no background button, width /
  style per TradingView); Pitchfan rebuilt and listed; prices on drawing labels/badges grouped
  ("47,382.8"), time badge "Mon 14 Dec '26 03:21". Same points give the same level prices as
  TradingView (the reported height difference was not reproduced).

- Trade workspace redesign (2026-12-14): account header + KPI strip, tabs with counts, flat
  account rail, new order ticket (risk presets, bid/ask Sell/Buy, spread, segmented MT5
  sizing), readable positions table and empty state; desktop and mobile ticket checked in the
  browser. MT5 live mode not yet looked at with a connected account.

- FXCM market data + broker feed shared by every broker (2026-12-14): the MT5 Go service is now
  `internal/brokerfeed` (one Service per broker sidecar, every cache/freshness/backfill
  optimisation shared); `bridge/feed_protocol.py` shared by the MT5 and FXCM sidecars; FXCM
  sidecar on ForexConnect (Python 3.7); `FXCM:EURUSD` ids, exchange FXCM, in Symbol Search,
  chart, watchlist, alerts, Replay and Pine through the router. Checked live with a demo
  account locally and on production (deployed 2026-12-14); history prices rounded to digits;
  the sidecar subscribes all 517 FXCM offers (`FXCM_SUBSCRIBE_ALL`) and lists 124 (share CFDs
  hidden, `FXCM_INCLUDE_SHARES`); history reads run in parallel on the shared
  `bridge/feed_workers.py` pool (FXCM 4 workers, Go `HistoryConcurrency`).

- Weekend gap check + MT5 freshness fix (2026-12-14): weekend gaps correct on 15 symbols x six
  timeframes (API and production chart). The API no longer treats the held tick of a symbol
  nobody streams as proof that a cached window is current (EURUSDm windows ended on Friday on
  Monday). Redeployed and checked on production (0 of 132 windows fresh-but-behind).

- One paint per chart update (2026-12-12): no-op Lightweight Charts option writes and primitive
  updates removed (each full update painted every pane twice), unchanged candles keep their
  objects across a refresh, linebr runs joined (Better RSI 83 -> 10 series), drawing canvas
  follows only a moving viewport, price marker / countdown / Pine labels out of PriceChart
  state (renders per switch 15-20 -> 3-7).

- Interval switch cost (2026-12-12): indicator series are reused by kind instead of re-created
  (0 per switch, was 84-241), the crosshair is held while a commit writes many series; dev
  longest switch frame median 120 -> 96 ms. Vertical line crosses the indicator panes like
  TradingView; VWAP reset segment and overlapping 1D Pine labels measured as TradingView's.

- Live stress test (2026-12-12): all eight catalog indicators, 30 interval/symbol switches,
  32 drawings. Fixed: the feed socket reopened on every switch with an empty watchlist; first
  visit of an interval blanked the candles ~200-250 ms; drawings spilled into the indicator
  panes below the price pane. Drawing/hover/pan stay at 60 fps with all of it on screen.

- Drawing smoothness re-checked on production (2026-12-12): the one dropped frame (alert
  AudioContext created mid-draw) is fixed; every drawing phase stays at 16.7 ms frames.
- Symbol switch without blank chart or indicator panes (2026-12-12): any symbol pick keeps the
  current chart until the new window and every shown indicator's result are ready (max 700 ms),
  then swaps in one frame; cold windows take the streamed price (frontend + API); legends of
  panes hidden by "Maximize pane" are hidden from the state.
- Smooth symbol switching (2026-12-11): watchlist rows prefetch chart history on hover /
  press / arrow keys (no blank chart on a first visit), the market-change viewport write runs
  before the first paint (no frame at the old range), the HTML price label moves in the same
  frame as the canvas on pan/zoom, and a cached symbol catches up on missed ticks before it
  paints. Drawing: the ~82 ms first-click hitch (AudioContext) is gone; the legend change
  text reuses a cached formatter. Measured frame by frame with CDP screencasts; checked on
  production (4498324).
- Watchlist deleted on another device (2026-12-11): a 404 on a list write drops the list with a
  toast instead of a sync error (frontend only). Checked on production.
- Stale watchlist delete refused (2026-12-11): `DELETE ?baseVersion=`; a list changed on another
  device is kept and comes back in the page with a toast. Checked on production.
- Stale watchlist rename/sort/sharing refused (2026-12-11): PATCH takes `baseVersion` like the
  layout PUT; the page sends every write of a list through one queue with its version.
  Checked on production after the backend rebuild.
- Stale watchlist layout writes refused (2026-12-11): `layoutVersion` per list; a layout PUT
  with an older `baseVersion` gets 409 + the stored list, the page shows it with a toast.
  Needs the backend rebuild (migration 0045); until then the frontend sends no
  `baseVersion` (the API returns no `layoutVersion`) and behaves as before.
- Watchlist sync across devices (2026-12-11): an open page re-reads `GET /watchlists` on
  focus / visible and every 30 s while visible, and shows the server's lists when they
  differ (sections, symbols, order, sort, names, active list). Before, lists were read only
  in the F5 bootstrap, so sections made on one computer never reached a tab open on another,
  and that tab's next edit wrote its old layout (without the sections) back.
- Left toolbar Cursors and Forecasting/measurement menus (2026-12-11): measured on
  tradingview.com. Cursors adds Horizontal / Vertical cursor, real pane pointer images (Dot,
  Magic, Eraser, Horizontal, Vertical), per-cursor crosshair lines/labels, Demonstration spot +
  Alt strokes fading over 4 s + hint toast, "Values tooltip on long press" switch and the
  long-press OHLC tooltip. Menus use TV group names, order, sections, dividers, row size,
  selected plate, ★ and "?" on hover; Long/Short position moved into Forecasting and
  measurement tools; new icons for the forecasting/volume/measurer tools.
- Watchlist rows at page load (2026-12-11): read-only boot copy of the last server lists
  painted before Firebase / `/auth/session` / `/sync/bootstrap`; backend `/auth/session`
  skips Firebase's revocation round trip while the access cookie is valid. Production:
  prices ~320 ms after JS start (was ~1.1 s), `/auth/session` 131-148 ms (was ~466).

- Watchlist prices right after F5 (2026-12-11): the row's 1 s tick throttle no longer
  holds back the first price or the daily change (production: values ~1 s after the rows
  appeared; after the fix on production: prices 160-190 ms and every Chg 250-370 ms after
  the rows, ticks still ~1 s apart).

- Indicators browser without flicker (2026-12-11): cached backend Store answers, previous
  rows kept (dimmed) while a query is answered, no Loading/empty flashes.

- Daily change like TradingView (2026-12-11): US stocks from the regular 16:00 New York
  close (until the next 09:30 open, NYSE holidays and early closes); forex,
  metals, indices and commodities
  measured from the 17:00 New York close (H1 bars, DST-aware) instead of the broker's
  midnight D1 close.
- Symbol Search performance (2026-12-11): virtual result list, memoised rows; open
  ~15 ms and ~10 ms per keystroke instead of 0.2-0.5 s with ~2000 symbols.
- Pine plot `display` flags like TradingView (2026-12-11): no pane -> not drawn, no
  price_scale -> no label, neither -> out of the autoscale; both engines.
- Pine fill(plot, plot) bands like TradingView (2026-12-11): both engines, per-bar colours,
  na gaps with TV's quarter-bar stub, both edges in the pane autoscale; vector-engine
  `color.rgb()`.
- Pine layer order like TradingView (2026-12-11): both runtime engines emit fills, then
  plots, then hlines, whatever the call order (measured on tradingview.com).
- Indicator settings Style tab like TradingView (2026-12-11): one 75x34 colour + line button
  per plot / hline (picker with Thickness and Line style), 34x34 fill buttons, TV row layout,
  no kind headings, "Color" names.
- Drawing dialog number boxes (2026-12-11): Coordinates and Visibility use TradingView's
  chevron number field; Visibility widens the dialog to 453 px, TV slider, typed bounds kept.
- Indicator Style parity pass (2026-12-11): the stateful Pine VM applies Style overrides
  (visibility, colour, width, line style, plot type, Price line, hline level, fill colour);
  TradingView chevron number field for indicator inputs and the hline level; measured switch
  colours; diamond / cross / circle sizes and crisp step lines measured on tradingview.com.
- Indicator plot-type menu and hline level box (2026-12-11): TV's 11 plot types + Price line
  switch, numeric hline level; backend applies them (vector compiler), chart paints them.
- Binance market data through the Go API (2026-12-11): `/api/v1/binance/*` with the MT5
  contract (shared `internal/marketfeed`), `BINANCE:<PAIR>` symbols in search/watchlist/chart,
  one shared browser pipeline for MT5 and Binance (provider, history loaders, forming bar,
  daily change, alerts). Live on production 2026-12-11: bars equal Binance klines, Chg%, live
  ticks and older pages checked; pairs tagged "Spot"; per-feed catalog outage notice.
- Binance Futures (2026-12-11): USDⓈ-M perpetuals `BINANCE:<PAIR>.P` through
  `/api/v1/binance-futures/*`, same `binancestream` code with `Market = USDMFutures`, router
  by prefix + suffix, tag "Perpetual". Live on production 2026-12-11: 816 contracts, bars
  equal Binance futures klines on 1m..1M, live ticks, search and chart checked.
- Drawing Background like TradingView (2026-12-11): no "No fill" swatch; the Background
  checkbox keeps the colour, hides the toolbar fill button and carries over to new drawings;
  toolbar menu buttons close on a second click.

- Drawing colours like TradingView (2026-12-11): colours, fill opacity, width and style picked
  on the floating toolbar become the tool's style for the next drawing (measured on the
  TradingView charting library); swatch picks keep the current opacity on both.

- Long/Short labels like TradingView (2026-12-11): PnL / Qty / ratio label centred on the
  entry line (moved into the larger zone when labels are wider than the box), TradingView
  number formats (Qty floored / crypto 3 decimals, PnL in price precision, full price
  precision), legacy blue entry lines reset to #808080 on load.
- Alert line right-click menu like TradingView (2026-12-11): glass menu, Pause/Restart ·
  Edit… · Clone · Delete | Alert lines · Change alerts color…, measured on a signed-in
  tradingview.com alert (probe deleted). "Alert lines" hides the dashed line (axis mark stays,
  pane edge stays grabbable); the colour applies to every alert line; both synced in chart
  settings.

- Left price axis for a second indicator in a pane, overlays offset by it (2026-12-10).

- Pine labels and tables drawn in their indicator's pane, on its scale (2026-12-10).

- Legend "More > Move to" (2026-12-10): indicators share panes, move into the price pane or
  a new pane, saved and undoable, as on TradingView.

- Pine drawings, rest (2026-12-10): line/box extend.left and extend.both, line arrow styles,
  box text (size, colour, alignment, wrap, font, bold/italic) and the stateful VM's
  box.*/line.* setters/getters/copy/delete, measured against tradingview.com. Verified live on
  production after the backend rebuild (both engines pixel-equal).

- Chart usable while the backend is down (2026-12-10): non-blocking status overlays,
  "Market data unavailable / Retrying automatically" notice, catalog retried while failing.

- Full TradingView pane bar (2026-12-10): price pane moves up/down, Delete / Collapse /
  Maximize pane with Restore, Ctrl+Z / Ctrl+Y undo of pane actions, order and collapsed
  state saved with the indicators.

- Pine drawings like TradingView (2026-12-10): line.new dashes and box borders (newly drawn)
  via `PineDrawingPrimitive`, measured equal to tradingview.com. Live on production after the
  backend rebuild, together with plot lines, hline dashes, `%`, math.* and math.round.

- Move pane up / down (2026-12-10): TradingView pane buttons on indicator panes, panes swap
  with their heights, order saved with the indicators (local + server positions); pane
  legends now follow a dragged separator.

- Pine leftovers (2026-12-10): hline dashes like TradingView (one stroke across the pane),
  vector line.new width uncapped, math.round(x, precision) on both engines.

- Pine plot lines like TradingView (2026-12-10): shared `PinePlotLinePrimitive` (round caps,
  half-bar isolated dash, TV dash ratios and phase), measured equal at 3/6/14/30 px spacing;
  vector engine gains `%` and math.* unary functions. Backend part needs a rebuild.

- Pane layout / scale / time labels vs TradingView (2026-12-10): desktop panes 2:1:1,
  indicator scales in symbol precision, no hline scale labels, linebr last-value label,
  TradingView crosshair date text and day marks. Backend part needs a rebuild to go live.

- Better RSI live check (2026-12-10): RSI and cycler equal an independent computation;
  plot.style_linebr keeps isolated values and splits on both Pine engines.

- Live check SMA/EMA/VWAP/VSA (2026-12-10): values, legend, settings and interval switch
  verified on production; fixed Pine colour constants (TradingView hexes) and ta.ema/ta.rma
  SMA seeding (`schema.go`, `expression.go`, `builtin_sources.go`).

- Indicator parity round 2 (2026-12-10): newest FVG box / future line ends drawn past the
  last bar without time slots (`futureExtension`); request.security warmed up on MT5 history
  of the requested timeframe (ADR oldest days); stateful VM: `hline()`, `fill()` between
  hlines, `expr[n]` on any expression (e.g. `ta.sma(...)[1]` was always na), line/box
  `extend`; vector engine: per-bar strings (`str.tostring`, `str.format`, concat,
  ternary). User decision: keep the MT5 broker day for VWAP/daily buckets.

- Indicator parity with TradingView (2026-12-10, OANDA:AUDJPY 15m, 2288 bars dumped from the
  signed-in TradingView chart and run through our runtime): SMA, EMA, MACD, Better RSI (value
  and cycler colours), VSA volume colours match to 1e-13; VWAP and ADR match after adding the
  shared trading calendar (exchange session 1700-1700 New York); FVG boxes 36/36. Shared Pine
  number text (str.tostring / str.format, 100 measured cases), `display.*` flags, status line
  per output at the crosshair bar with symbol precision; Better RSI source made valid v6. UI
  checked on localhost against the production API: add 8 catalog indicators, hide/show,
  settings input change, 15m/5m switch, remove, reload persistence.

- History paging and pan performance (2026-12-09, checked on production): older pages load
  and keep the view in place; the last page at the 5000-bar cap asks only for the bars that
  fit; panning no longer re-renders toolbars and idle overlays per frame.

- Multi-chart review (2026-12-09, tested on localhost with 2 Horizontal): Replay no longer
  crashes when switching panes during playback; toolbar, top Replay button, Select bar / Jump /
  Select date and the dashboard act on the selected chart's track only (a time picked on another
  chart replaces the session, with a confirm when trades exist); Replay dates follow the chart
  time zone. The press that selects an inactive chart also pans it, places the drawing tool or
  opens its context menu (TradingView). Chart task tabs redesigned: 40px bar, 13px
  "SYMBOL, tf" with logo, raised selected tab, close on hover.
- Dialog selects (2026-12-09): custom TradingView listbox (`TvSelect`) in drawing, Long/Short,
  indicator and alert dialogs instead of the browser's native list.

- TradingView UI review, batch 3 (2026-12-09): Long/Short stats and handles hide on leave, hovered
  handles resize directly, cheaper drags; font-size select and Bold / Italic toggles; Indicators
  dialog panel, nav, rows; legend market-status pill.

- Dependency upgrade (2026-12-09): Next 16.5.1, React 19.3.1, jotai 3, firebase 13,
  firebase-admin 14, ESLint 10, Playwright 1.65, Go 1.27.5 + all Go modules; unused React Query and
  framer-motion removed; npm audit and govulncheck clean.

- Toolbars, legend and Symbol Search matched to measured TradingView (2026-12-09): toolbar
  text colour, Trade pill, inset hover/active boxes on both side toolbars, legend title /
  interval / change, Symbol Search panel, chips and rows.

- Chart pane palette re-measured on TradingView (2026-12-09): black pane, #303030 grid, no
  scale borders, axis-coloured time labels (dark and light).

- Replay review (2026-12-09, tested live on production): playback glides instead of jumping a
  bar per update, no per-second `setData`; status no longer stuck on PAUSED after the last
  bar; Restart works in a traded session and Previous bar asks before discarding trades
  (both fork); end/start buttons disabled; no duplicate bar download per start/fork or per
  fill; glide lag capped at 2 bars for throttled tabs (64c59c0); the backend Replay trading reset
  clears positions and the equity curve, so traded rewinds reset in place.
- Alert popups (in-app toasts) close by themselves after 20 s instead of staying until closed
  (2026-12-08).
- Drawing load no longer re-uploads a stale localStorage cache: no 409 on symbol switch, no
  re-created deleted drawings, no overwritten newer edits from other tabs/devices (2026-12-07).
- Chart task tabs sync across browser tabs/devices: a 409 rebases this tab's edits onto the
  server copy instead of replacing the visible chart and toasting "Chart tabs changed
  elsewhere"; nothing is saved before the server document is loaded (2026-12-07).
- Backend session refresh is coordinated: no 401 burst after the access cookie lapses, no
  concurrent rotation of one refresh token (2026-12-07; backend part needs a rebuild).
- Price auto-scale stays on when the chart is dragged (only a price-axis drag goes manual) and
  bar spacing is kept on width changes, both like TradingView (2026-12-07).
- Batch indicator compute (2026-12-07): `POST /indicator-runtime/compute-batch` (Go) and the
  frontend `IndicatorRuntimeBatcher`: the indicators of one chart update share one request and
  one candle upload; fallback to `/compute` on an older backend (production backend needs a
  rebuild to use it).
- Candle and indicator render performance (2026-12-07): indicators written whole with a tail
  `update` plan (no full `setData` per new bar), viewport windowing removed, cached Intl
  formatters, no layout reads per tick in the alert overlay. Dev benchmark: tick React commit
  2890 -> 1342 ms, pan/zoom 1829 -> 465 ms, append indicator `setData` 73 -> 0.
  Follow-up the same day: drawings no longer repaint on forming-bar ticks (unless a drawing
  reads candle values), indicator requests share one candle JSON/Blob, viewport frames no
  longer re-render PriceChart (pan/zoom React ~370 ms).

- Time-axis day/month marks at the chart time zone's midnight instead of UTC midnight
  (2026-12-07).

- Long/Short position stats labels no longer pile up over the legend when the position is
  scrolled out of view; labels pinned to the pane edge stack (2026-12-07).
- Production data check 2026-12-07: USDCHFm 1m/1H around the weekend gap match MT5 (the
  05:06-06:00 UTC+7 Monday-open dip is in the broker's own rates).

- The MT5 warmer also reads each symbol's 4H (400 bars) and 1W (100 bars) first-load windows
  between the shallow and deep 1M stages (2026-12-04; live, 4H 0.19-0.43 s, 1W 0.07-0.09 s).
- Then 1H/30m/15m/2H first-load windows for priority symbols only: watchlists, opened
  symbols, currencies and metals (2026-12-04; live: forex 1H/30m/15m/2H first reads
  0.19-0.69 s, were 0.7-1.7 s).

- Switching to an interval not loaded yet no longer waits a flat 750 ms for a backend fill
  that lands in ~150 ms: pending fills are polled at 100/150/250/500/750 ms (2026-12-04).

- Text and Image tools 1:1 with TradingView, and the left-rail Magnet / Lock / Hide modes
  (2026-12-04). The Text/annotations flyout now offers only Text and Image (other annotation
  tools stay registered for saved drawings). Text: inline box at the click (top-left anchor,
  14 px, line height = font size, 2 px padding), Enter = new line, Escape or a click away
  commits (fixes the production bug where clicking away deleted the typed text); dialog tabs
  Text + Visibility. Image: selecting the tool opens the "Image" dialog (JPG/PNG/WEBP <= 2 MB,
  Transparency), Ok places one centre anchor at the pane centre with the natural CSS-px size,
  Ctrl+V pastes a clipboard picture, corner handles resize with the aspect ratio kept; Style tab
  = picture + Transparency. Magnet flyout: Weak / Strong / Snap to indicators. Lock and Hide
  are chart-wide modes (Hide: drawings / indicators / positions and orders / all), always
  enabled, synced with the drawing preferences. "New drawings" sync moved from the rail into
  the Object tree header (TradingView has no rail button for it).

- Drawings are clipped to the chart pane like TradingView: extended trend lines and rays stop
  at the price scale; axis badges and position labels still show on the scales (2026-12-04,
  verified on production: USDCHFm 4H, anonymous).
- Switching intervals with an indicator no longer crashes the tab (15m -> 30m -> 15m with SMA
  50 threw `Value is null` every frame): lightweight-charts upgraded to 5.3.0, which fixes
  the time-point bug; regression spec `lwcTimeframeSwitchDataLayer.spec.ts` (2026-12-04).

- Reset chart view (Alt+R, navigation bar, context and settings menus) lands like
  TradingView: 6px bars, 10 bars of right offset, autoscale on, in one frame; the same
  defaults for a fresh chart. "Scroll to the most recent bar" lands exactly (2026-12-04).

- The Go cache no longer answers a chart's latest window with a short earlier read (e.g. the
  6-bar daily-change quote served as 300 daily bars); it tracks its contiguous latest
  coverage (`internal/mt5stream/latest_coverage.go`) (2026-12-04, verified on production:
  EURAUDm 6-bar then 300-bar 1D read, GBPUSDm 1D chart painted once with 300 bars).

- The Go API warms MT5 history while the single history slot is idle, breadth-first
  (every symbol to 72 monthly bars, then 240) in the order watchlist, opened, Market Watch,
  currencies/metals, indices, commodities, crypto, stocks (`internal/mt5stream/warmer.go`,
  `MT5_HISTORY_WARM_ENABLED`) (2026-12-04, verified on production: a warmed EURGBPm 1M paints
  complete in ~2.1 s vs ~11-14 s cold).

- A symbol/interval never loaded before paints on every interval, once and complete (no
  two-step seed paint, no EMA flicker), and failed reads retry until complete instead of
  waiting for the 5-minute 1W/1M refresh; one shared loader for the chart and layout panes
  (`mt5LatestWindowLoader.ts`) (2026-12-04, verified on production).

- Closed-browser messages use the account's chart zone: unknown device zones are NULL
  instead of 'UTC' (migration 0044); verified live: worker Discord message showed
  Asia/Ho_Chi_Minh (UTC+7) (2026-12-04).
- Saved layout panes, chart tabs and the chart symbol open the broker's spelling of a saved
  symbol (`EURUSD` -> `EURUSDm`) once the MT5 catalog loads; an unknown symbol shows
  "Invalid symbol" instead of a blank chart (2026-12-04).
- Chart snapshot (Download image / Copy image, Ctrl+Alt+S / Ctrl+Shift+S, mobile tools,
  journal) is built like TradingView's export, measured on tradingview.com: chart widget only
  (no toolbars, buttons or crosshair) in a 1px frame, 9px sides, 26px "Created with
  MarketLens, <date> UTC" header, 59px logo footer, theme colours, every chart of a
  multi-chart layout, legends/last-price label/Pine labels repainted, drawings and alerts
  composited, file name `<symbol>_<local date>_<local time>.png` (2026-12-04).
- Indicator legends stack under the symbol legend like TradingView, also when it wraps in a
  narrow multi-chart cell or is a preview card (they overlapped before) (2026-12-04). Only
  the legend rows take input; the chart beside a short row gets taps, drawing clicks and
  pans (the box swallowed them on mobile and broke `mobileDrawing.spec.ts`) (2026-12-04).
- MT5 candles move on every live tick like TradingView (forming bar + adjacent intraday bar,
  rates reads stay authoritative); non-active MT5 panes in multi-chart layouts refresh their
  rates (they froze before); the left edge of MT5 history stops after 2 empty pages instead of
  re-requesting on every pan (2026-12-04).
- MT5 ticks missed while the Go API restarts or reconnects are backfilled from the sidecar
  (`ticks.backfill`) for alert symbols, so a touch inside the gap still fires; verified live
  after the rebuild: the last hour of ETHUSDm is continuous (2026-12-04).
- Push on iPhone (Home Screen web app), dead FCM token pruning, recurring "Every time"
  cadence by market time; all verified live 2026-12-04.
- Wick-only alert touches verified live on ETHUSDm M1 with the browser closed: every
  touched level (9/9) fired on the exact first crossing tick, including M1 wick-only touches
  (2026-12-04).
- Alerts on extended trend lines follow the extension (was: expired at point B); computed
  alert levels rounded to the quote precision in every channel; closed-browser messages use
  the chart time zone instead of UTC; trendline alerts verified with the browser closed
  (2026-12-04).
- Alerts: recurring trigger 500 fixed (untyped interval parameter), CI runs the alerts
  PostgreSQL integration test, no resend of an already-synced snapshot on tab hide; waits for
  a Go API rebuild (2026-12-04).
- Date-range bar (1D...All) and Go to dialog (Date / Custom range) matched 1:1 with
  TradingView; backend rebuilt and verified live. Fixed: the active chart went blank when a
  background interval write pruned its flat series (2026-12-04).
- MT5 history for unstreamed symbols no longer reports `refreshPending` on every read: the Go
  API keeps the bridge's freshness proof per series. Verified live after the rebuild
  (2026-12-04).

- Charting, drawing engine/tool registry, indicators, alerts, push notifications.
- Desktop shell and theme matched 1:1 to TradingView Supercharts (2026-12-01).
- Smart Money Concepts feature removed from frontend and backend (2026-12-01).
- Long/Short Position tool matches TradingView (2026-12-02).
- TradingView parity for icons (own icon set, lucide removed), menus, dialogs, Symbol Search,
  Alerts/Replay/Watchlist panels, toasts and splash (2026-12-02).
- Pine hline()/fill() span the pane; endless right scroll fixed; Playwright suite green (2026-12-02).
- TradingView zoom/navigation parity, instant interval switching, dead-code cleanup (2026-12-02).
- Trend tools group (17 line/channel/pitchfork tools) matched 1:1 with TradingView: creation
  preview, selection chrome, settings dialogs, text alignment, coordinates; per-tool plugins
  merged into data-driven factories; render memo by identity (2026-12-02).
- `parity-workflow` skill: general procedure for 1:1 parity work on any feature (2026-12-02).
- Brushes group (Brush, Highlighter) matched with TradingView: factory defaults, dialog tabs
  (Style + Visibility), Highlighter Thickness presets, Brush arrow ends and Background fill,
  band-only axis chrome, floating toolbar controls, smooth strokes (sub-bar sample time); stroke controls/toolbar fill/axis chrome
  are manifest data (2026-12-03).
- Shapes group matched with TradingView: per-shape factory defaults and dialog tabs, Rectangle
  text layout (Top/Inside/Bottom, padding, wrap), drag cursors and crosshair, "+ Add text" on
  hover; drawing right-click menu and toolbar More rebuilt 1:1 (submenus, Add alert button);
  price alert line redrawn as a series primitive with the TradingView hover pill (2026-12-03).
- Shapes follow-ups: Path/Curve/Double curve ends, extend and Background, two-click Curve,
  Apply Defaults, alert delete confirmation, measured anchor cursors; Long/Short re-checked
  (pane-sized box, TradingView toolbar colours, no Coordinates tab) (2026-12-03).
- Third Shapes/Long-Short round: Text "Anchor drawing" (screen-anchored drawings), measured
  light-theme alert line colours, Long/Short 11 Stats info blocks with legacy migration, entry
  line painted from "Lines", toolbar "Create limit order" (ticket prefill only) (2026-12-03).
- Fibonacci group (10 tools) matched with TradingView: geometry, default levels/colours,
  per-tool settings rows from the manifest (`FibStyleFields.tsx`); Gann/Pitchfan hidden from
  the palette (2026-12-03).
- Forecasting/Measurers group (10 tools) matched with TradingView: flyout sections and order,
  range fills/arrows/info labels with live volume, Position forecast (2 points, status badge),
  Sector gradient, Anchored VWAP bands, volume profile colours; dialog profile "measure"
  (2026-12-03). Follow-up: Fixed range VP 1000 rows / 100 % value area, Sector toolbar with
  both background colours.
- Interval menu groups (TICKS ... DAYS) collapse/expand on header click, remembered locally
  (2026-12-03).
- Desktop watchlist rebuilt 1:1 with TradingView (2026-12-03): measured layout and column
  insets, title menu (Share/Copy/Rename/Add section/Clear/Create/Upload/Open list Shift+W),
  "..." display menu (Group by, columns, logo, symbol/name), sort cycle, TradingView tick flash
  with ~1 s row refresh, square pair logos, TradingView context menu. Daily Chg/Chg% now uses
  the previous D1 close (was tick-to-tick); metal symbols with mislabelled broker currencies
  (`XAUUSD247m`) are classified as metals.
- Indicator runtime/projection fixes: warm-up-only history merge, series clipped to chart bars,
  proportional indicator pane sizes (2026-12-02).
- Ctrl/Cmd + wheel zooms around the cursor; verified against live TradingView (2026-12-02).
- `marketlens-lessons` agent skill with verified lessons from recent fixes (2026-12-02).
- README.md / README.en.md rewritten as developer-facing READMEs for GitHub discoverability
  (2026-12-02); demo GIF and 4 screenshots from the live app added under `docs/media/`
  (2026-12-04).
- New monochrome "eye" logo for the app favicon/icons and both READMEs (2026-12-04).
- Alert delivery reliability (2026-12-04): every trigger path notifies the open tab once per
  event, push fans out to all of the user's devices, stale quotes never trigger, recurring
  re-arm on the browser clock, persistent popup, sound unlock, service-worker notifications,
  chart-zone alert times, stable create-alert Value. Frontend live via Vercel; the MT5
  sidecar tick replay waits for a production backend restart.
- Alert follow-up (2026-12-04): one event per "Every time" period across the tab and every
  device (backend re-arm window), near-instant closed-browser alerts (Go tick watcher),
  push fan-out keyed by the signed-in user, execution accounts 503 fixed in the gateway.
  Frontend parts are live; backend parts wait for the user's rebuild.
- Backend-authoritative replay, authenticated resource sync, journal, analytics, simulated trading.
- Desktop/mobile surfaces, Vietnamese/English localization.
- Go/Rust durable execution commands, events, audit, copy routing, common MT5 EA, prop risk guard.
- Windows Credential Manager custody for managed broker credentials.

## In progress

- Starting production backend with `EXECUTION_MT5_MANAGED_WORKER_ENABLED=false`
  (`api.tradingterminal.io.vn` returned Cloudflare 530 on 2026-12-01: origin offline).
- Visual parity pass with live data (legend, watchlist details widget); watchlist done
  and live on tradingterminal.io.vn 2026-12-03 (Vercel deploys on push to master). Local Go API + MT5
  sidecar serve live candles on this dev box.

## Recently modified files (2026-12-16, task tabs 409)

- `frontend/src/services/api/{chartTaskTabsSyncQueue,chartTaskTabsSyncRuntime}.ts`,
  `frontend/src/store/chartTaskTabsRuntimeStore.ts`, `frontend/src/hooks/useChartLayoutPersistence.ts`,
  `frontend/tests/chart/chartTaskTabsSyncQueue.test.ts`.

## Recently modified files (2026-12-16, RSI guides in Replay)

- `backend/internal/pineruntime/{replay_cutoff.go,replay_cutoff_test.go,builtin_runtime_test.go}`, lessons (series-and-drawings).

## Recently modified files (2026-12-14, pane Maximize fix)

- `frontend/src/components/chart/{chartMaximizedPane.ts,PriceChart.tsx,indicators/indicatorPaneLayout.ts}`, `frontend/tests/chart/chartMaximizedPane.test.ts`, `frontend/tests/browser/indicatorPaneOrder.spec.ts`, lessons (series-and-drawings).

## Recently modified files (2026-12-12, held symbol switch + streamed forming bar)

- `frontend/src/hooks/useChartSymbolSwitch.ts`, `frontend/src/components/{watchlist/Watchlist.tsx,toolbar/SymbolSearch.tsx,mobile/MobileMarkets.tsx,mobile/MobileSymbolPicker.tsx}`, `frontend/src/services/market-data/{chartHistoryPrefetch.ts,MarketDataService.ts}`, `frontend/src/services/{indicatorRuntimeCache.ts,indicatorRuntimePolicy.ts}`, `frontend/src/hooks/useMarketData.ts`, `frontend/src/components/chart/{PriceChart.tsx,ChartLayoutWorkspace.tsx}`, `frontend/tests/chart/{indicatorRuntimePrepare,feedLiveCandles}.test.ts`, `frontend/tests/browser/indicatorPaneOrder.spec.ts`, `backend/internal/mt5stream/{forming_bar.go,forming_bar_test.go,service.go}`, lessons (data-and-backend, series-and-drawings, testing).

## Recently modified files (2026-12-11, smooth symbol switching)

- `frontend/src/components/chart/{afterCommit.ts,PriceChart.tsx,chartLegendFormat.ts}`, `frontend/src/hooks/useMarketData.ts`, `frontend/src/services/market-data/{MarketDataService.ts,chartHistoryPrefetch.ts}`, `frontend/src/components/watchlist/Watchlist.tsx`, `frontend/src/services/notifications/sound.ts`, `frontend/tests/chart/afterCommit.test.ts`, `.claude/skills/marketlens-lessons/references/{chart-viewport,data-and-backend,testing,series-and-drawings}.md`.

## Recently modified files (2026-12-11, chart after F5 + indicator warm-up)

- `frontend/src/services/market-data/{chartBootSelection.ts,chartHistoryPrefetch.ts}`, `frontend/src/hooks/{useChartHistoryPrefetch.ts,useMarketData.ts}`, `frontend/src/components/layout/GlobalRuntime.tsx`, `frontend/tests/chart/chartBootSelection.test.ts`, `backend/internal/pineruntime/{history_context.go,history_context_test.go,handler.go,models.go}`, `frontend/src/services/{indicatorRuntimeCache.ts,indicatorRuntimeBatcher.ts,indicatorRuntimePolicy.ts,api/resources/indicatorRuntimeApi.ts}`, `frontend/tests/architecture/pineIndicatorBoundary.test.ts`; removed `frontend/src/services/indicatorWarmupCandles.ts` and its test.

## Recently modified files (2026-12-11, BTCUSDT.P price after F5)

- `frontend/src/services/market-data/providers/{BackendFeedProvider.ts,streamHandshakes.ts}`, `frontend/tests/watchlist/streamHandshakes.test.ts`, `.claude/skills/marketlens-lessons/references/data-and-backend.md`.

## Recently modified files (2026-12-11, Cursors + Forecasting menus)

- `frontend/src/types/drawingToolManifest.ts`, `frontend/src/components/toolbar/DrawingToolbar.tsx`, `frontend/src/components/chart/drawing/{CursorModeOverlay.tsx,cursorPointer.ts,DrawingToolIcon.tsx,settings/drawingToolPreferences.ts}`, `frontend/src/components/chart/{LongPressValuesTooltip.tsx,valuesTooltip.ts,DrawingLayer.tsx,PriceChart.tsx}`, `frontend/src/store/chartStore.ts`, `frontend/src/i18n/localization.ts`, `frontend/src/app/globals.css`, `frontend/tests/chart/cursorModes.test.ts`, `frontend/tests/drawing/{tradingViewRequestedCatalogParity,drawingToolPreferences}.test.ts`, toolbar Playwright specs.

## Recently modified files (2026-12-11, plot display flags)

- `backend/internal/pineruntime/{pine_display.go,pine_display_test.go,compiler.go,models.go,
  stateful_eval.go,stateful_runtime.go}`, `frontend/src/components/chart/PriceChart.tsx`,
  `frontend/src/types/indicators.ts`.

## Recently modified files (2026-12-11, fill(plot, plot) bands)

- `backend/internal/pineruntime/{fill_band.go,fill_band_test.go,compiler.go,expression.go,
  schema.go,models.go,stateful_runtime.go}`, `frontend/src/components/chart/{pineBandFillPrimitive.ts,
  PriceChart.tsx}`, `frontend/src/services/indicatorSeriesWritePlan.ts`,
  `frontend/src/types/indicators.ts`, `frontend/tests/chart/pineBandFill.test.ts`.

## Recently modified files (2026-12-11, Pine layer order)

- `backend/internal/pineruntime/{compiler.go,stateful_runtime.go,layer_order_test.go}`.

## Recently modified files (2026-12-11, Binance feed)

- `backend/internal/{marketfeed,binancestream}/` (new), `backend/internal/mt5stream/*`,
  `backend/internal/{config/config.go,httpserver/server.go,alertworker/watcher.go}`,
  `backend/cmd/api/{main.go,pine_security_history.go}`, `backend/docs/{API,CONFIGURATION}.md`
- `frontend/src/services/market-data/{backendFeeds,formingBar,latestBars,latestWindowLoader,historyFreshness,tickPrice,alertTicks,symbols,MarketDataService,HistoricalDataService,dailyChange,historyPolicy}.ts`,
  `providers/BackendFeedProvider.ts`, `services/api/resources/marketFeedApi.ts`,
  `store/marketSymbolStore.ts`, `hooks/{useMarketData,useMarketDataBootstrap,useMarketSymbolCatalog}.ts`,
  `components/chart/ChartLayoutWorkspace.tsx`, `server/pushAlertEvaluator.ts`,
  `services/security/contentSecurityPolicy.ts`, tests (`backendFeeds`, `feedLiveCandles`, renamed feed tests)

## Recently modified files (2026-12-11, colour picker behaviour like TradingView)

- `frontend/src/components/ui/ColorPicker.tsx`, `frontend/src/components/chart/DrawingSettingsToolbar.tsx`, `ObjectSettingsDialog.tsx`, `frontend/src/app/globals.css`, `frontend/src/i18n/documentLocalization.ts`, tests (`drawingInteractions.spec.ts`, `mobileOverlayResponsive.spec.ts`, `mobileDrawing.spec.ts`)

## Recently modified files (2026-12-11, colour picker like TradingView)

- `frontend/src/components/ui/{ColorPicker.tsx,colorPickerModel.ts}`, `frontend/src/app/globals.css`, `drawing/settings/{DrawingSettingsFields,FibStyleFields,LineStyleSections,MeasureStyleFields}.tsx`, `ObjectSettingsDialog.tsx`, `PositionSettingsDialog.tsx`, tests (`colorPickerModel.test.ts`, `drawingInteractions.spec.ts`, `mobileOverlayResponsive.spec.ts`)

## Recently modified files (2026-12-11, drawing Background)

- `frontend/src/components/ui/ColorPicker.tsx`, `chart/DrawingSettingsToolbar.tsx`,
  `chart/ObjectSettingsDialog.tsx`, `drawing/tools/plugins/shared.ts` (+ callout, table,
  pattern renderers), `drawing/persistence/drawingCodec.ts`, tests.

## Recently modified files (2026-12-11, drawing toolbar colours)

- `frontend/src/components/chart/DrawingSettingsToolbar.tsx`,
  `frontend/tests/browser/{drawingInteractions,mobileDrawing}.spec.ts`.

## Recently modified files (2026-12-10, indicator parity round 2)

- Go: `pineruntime/{object_extension.go,security_history.go,handler.go,object_runtime.go,
  stateful_eval.go,stateful_runtime.go,request_security.go,expression.go,value.go,compiler.go,
  models.go}`, `cmd/api/{main.go,pine_security_history.go}`
- Frontend: `chart/referenceExtensionPrimitive.ts`, `chart/PriceChart.tsx`, `types/indicators.ts`
- Tests: `object_extension_test.go`, `security_history_test.go`, `vector_text_test.go`,
  `pine_display_test.go`, `builtin_runtime_test.go`, `label_metadata_test.go`,
  `tests/chart/referenceExtension.test.ts`

## Recently modified files (2026-12-10, indicator parity)

- Go: `pineruntime/{pine_format.go,pine_display.go,trading_calendar.go,expression.go,
  stateful_eval.go,stateful_runtime.go,object_runtime.go,compiler.go,request_security.go,
  runtime_common.go,runtime_jobs.go,models.go,value.go,builtin_sources.go,sources/rsi.pine}`
- Frontend: `services/indicatorStyle.ts`, `chart/IndicatorLegend.tsx`, `chart/PriceChart.tsx`,
  `types/indicators.ts`, `services/indicatorRuntimePolicy.ts`
- Tests: `pine_format_test.go`, `pine_display_test.go`, `trading_calendar_test.go`,
  `tvparity_harness_test.go` (opt-in), `tests/chart/indicatorStyle.test.ts`

## Recently modified files (2026-12-09, multi-chart production check)

- `chart/PriceChart.tsx` (Replay -> live realign, candle effect `ready` dep),
  `chart/chartViewportController.ts` (`scrollToPosition`), `frontend/package.json` +
  lockfile (`engines.node` 24.x for the Vercel push routes)
- Tests: `tests/chart/chartViewportController.test.ts`

## Recently modified files (2026-12-09, multi-chart review)

- `chart/paneGestureHandoff.ts` (new), `ChartLayoutWorkspace.tsx`, `ChartTaskTabs.tsx`,
  `PriceChart.tsx`, `replayCandlePresentation.ts`, `ChartArea.tsx`, `TopToolbar.tsx`
- `services/replay/replayActiveChart.ts` (new), `replaySocket.ts`, `store/replayLayoutStore.ts`,
  `utils/time.ts`, `replay/ReplayTimingMenu.tsx`, `ReplayDashboard.tsx`,
  `ReplayFloatingToolbar.tsx`, `ReplaySelectionLayer.tsx`, `ReplayClientRuntime.tsx`
- Tests: `tests/chart/multiChartReplayFixes.test.ts` (new), `tests/browser/chartLayoutWorkspace.spec.ts`

## Recently modified files (2026-12-07, batch indicator compute)

- backend: `internal/pineruntime/handler.go`, `models.go`, `runtime_jobs.go`, new `batch_runtime_test.go`.
- frontend: `src/services/indicatorRuntimeCache.ts`, `indicatorRuntimeScheduler.ts`, `api/resources/indicatorRuntimeApi.ts`, new `indicatorRuntimeBatcher.ts`; tests `tests/chart/indicatorRuntimeBatcher.test.ts`, `indicatorRuntimeScheduler.test.ts`, new `tests/browser/indicatorRuntimeRoute.ts`, `chartRenderBenchmark.spec.ts`, `chartLayoutWorkspace.spec.ts`, `chartViewportSync.spec.ts`, `mt5ColdHistoryLoad.spec.ts`, `mt5HistoryPublication.spec.ts`.

## Recently modified files (2026-12-07, render performance)

- frontend/src (follow-up): `PriceChart.tsx`, `ChartContext.tsx`, new `chartViewportVersion.ts`, `DrawingLayer.tsx`, `drawing/renderer/renderMemo.ts`, `drawing/tools/ToolRegistry.ts`, `positionRenderer.ts`, `plugins/DataDrivenTools.ts`, `plugins/RangeTools.ts`, `plugins/PositionForecastTool.ts`, `services/api/client.ts`, `services/api/resources/indicatorRuntimeApi.ts`, `services/indicatorRuntimeCache.ts`, new `services/indicatorRuntimePayload.ts`; tests `tests/chart/indicatorRuntimePayload.test.ts`, `tests/drawing/drawingMarketCandles.test.ts`.
- frontend/src: `PriceChart.tsx`, `ChartArea.tsx`, `DrawingLayer.tsx`, `AlertOverlay.tsx`, `ChartTimeToolbar.tsx`, `IndicatorLegend.tsx`, `DrawingSettingsToolbar.tsx`, `ChartNavigationControls.tsx`, `chartTimeNavigation.ts`, `drawing/tools/plugins/axisLabels.ts`, `services/indicatorSeriesWritePlan.ts`, `indicatorSeriesProjection.ts`, `indicatorRuntimePolicy.ts`, `indicatorRuntimeCache.ts`, `chartOptimizationRollout.ts`, `chartBenchmarkHarness.ts`, `market-data/candleRepository.ts`, `utils/format.ts`; deleted `services/candleViewport.ts`, `services/indicatorComputationCache.ts`, `tests/chart/candleViewport.test.ts`; new `tests/browser/chartRenderBenchmark.spec.ts`.

## Recently modified files (2026-12-04, Text / Image / Magnet / Lock / Hide)

- `frontend/src/types/{drawing,drawingToolManifest}.ts`, `components/chart/{DrawingLayer,ChartArea,ObjectSettingsDialog,PriceChart}.tsx`,
  `components/chart/drawing/{TextBoxEditor,DrawingToolIcon}.tsx`, `drawing/image/{imageFile.ts,ImageSettingsFields.tsx,ImageUploadDialog.tsx}`,
  `drawing/tools/{ToolRegistry,adapters}.ts`, `drawing/tools/plugins/{TextTool,ImageTool,ProjectionRichTools}.ts`,
  `drawing/interaction/DrawingInteractionManager.ts`, `drawing/persistence/drawingCodec.ts`,
  `drawing/settings/{drawingSettingsSchema,drawingToolPreferences}.ts`, `drawing/testing/adapterContractAudit.ts`,
  `drawing/objectTree/ObjectTreePanel.tsx`, `components/toolbar/DrawingToolbar.tsx`, `components/mobile/MobileDrawingPalette.tsx`,
  `components/trade/TradeLevels.tsx`, `components/ui/icons.tsx`, `store/chartStore.ts`, `i18n/localization.ts`
- `frontend/tests/drawing/textImageTools.test.ts` (new), `allToolAdapterContract`, `drawingSettingsSchema`,
  `drawingToolPreferences`, `specialHandleProfiles`, `toolManifest`, `tradingViewRequestedCatalogParity`, `waveDCatalog`
  unit tests; `tests/browser/{drawingInteractions,chartLayoutWorkspace,drawingSnapshotMatrix,mobileFeatureParity}.spec.ts`

## Recently modified files (2026-12-04, Reset chart view)

- `frontend/src/components/chart/chartViewportController.ts`, `chartRegistry.ts`,
  `chartTheme.ts`, `chartVisualProfile.ts`
- `frontend/tests/chart/chartViewportController.test.ts`, `chartVisualProfile.test.ts`,
  `frontend/tests/browser/chartZoomAnchor.spec.ts`, `chartViewportSync.spec.ts`

## Recently modified files (2026-12-04, MT5 history warmer)

- `backend/internal/mt5stream/{latest_coverage.go,latest_coverage_test.go}` (short-cache fix).
- `backend/internal/mt5stream/{warmer.go,warmer_test.go,service.go}`,
  `backend/internal/watchlists/repo.go`, `backend/internal/config/config.go`,
  `backend/cmd/api/main.go`, `backend/.env.example`.

## Recently modified files (2026-12-04, broker symbol for layout panes)

- `frontend/src/services/market-data/symbols.ts`, `frontend/src/store/{replayLayoutStore,
  marketSymbolStore,chartStore}.ts`, `frontend/src/components/chart/{InvalidSymbolNotice.tsx,
  ChartArea.tsx,ChartLayoutWorkspace.tsx}`, `frontend/tests/chart/paneSymbolResolution.test.ts`.

## Recently modified files (2026-12-04, MT5 live candles)

- `frontend/src/services/market-data/{mt5FormingBar.ts,mt5LatestBars.ts,MarketDataService.ts,
  HistoricalDataService.ts,providers/Mt5Provider.ts}`, `frontend/src/hooks/useMarketData.ts`,
  `frontend/src/components/chart/ChartLayoutWorkspace.tsx`, `frontend/src/types/marketData.ts`,
  `frontend/tests/chart/mt5FormingBar.test.ts`.

## Recently modified files (2026-12-04, tick backfill)

- `backend/internal/mt5stream/{backfill.go,backfill_test.go,service.go}`,
  `backend/cmd/api/main.go`, `backend/bridge/mt5_stream/{mt5_server.py,test_mt5_server.py}`.

## Recently modified files (2026-12-04, alert delivery)

- Alerts: `frontend/src/hooks/{useAlertEngine,usePushTriggerReconcile,useForegroundAlertPush}.ts`,
  `store/alertStore.ts`, `services/notifications/*`, `server/{pushAlertEvaluator,pushFanOut}.ts`,
  `app/api/push/send/route.ts`, `app/firebase-messaging-sw.js/route.ts`,
  `components/alerts/AlertCenter.tsx`; time zone: `store/chartStore.ts`,
  `components/chart/ChartTimeToolbar.tsx`; backend: `bridge/mt5_stream/mt5_server.py`,
  `internal/mt5stream/service.go` (deployed only after the production backend restart).

## Recently modified files (2026-12-01)

- TradingView UI: `frontend/src/app/globals.css`, `components/layout/*`, `components/toolbar/*`,
  `components/chart/{ChartArea,ChartTimeToolbar,chartTheme}`, `components/ui/{IconButton,Resizer}`.
- SMC removal: deleted `components/smc`, `services/smc`, `workers/smc.worker.ts`, `store/smcStore.ts`,
  `hooks/useSmcEngine.ts`, `types/smc.ts`, `toolbar/SmcMenu.tsx`, `chart/smcMenuItems.ts`; backend
  `internal/settings/*`, migration `0043_drop_user_settings_smc`.
- `run-backend-production.ps1` — managed-worker toggle; install/receipt/readiness gated behind it.
- `backend/.env.example` — `EXECUTION_MT5_MANAGED_WORKER_ENABLED=false`.
- `AGENTS.md` — removed old-coder and codebase-memory mandates and the deploy-script section.
- `docs/ARCHITECTURE.md` — new consolidated architecture map.
- Removed: `tools/`, `.artifacts/`, `.codebase-memory/`, `.cbmignore`, `docs/agent-evidence/`,
  `docs/fixtures/`, historical/phase docs in `docs/`, `backend/docs/`, `frontend/docs/`.
