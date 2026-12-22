# Known issues

Last updated: 2026-12-22.

## Limitations

- Symbol details (2026-12-22): volume is the feed's: ticks on MT5 and FXCM. TradingView's 30 day average for FXCM is
  higher because it counts Thursdays (41 of 300 EURUSD days) exactly twice; not copied, ours is what FXCM reports.
  Seasonals of US stocks differ by up to 0.8 points from TradingView's: the broker's price at the close is not the
  exchange's closing price, and the first day of a year is the base of the whole line. The oscillator part of the rating equals TradingView's for
  92-97% of stocks, forex and CFDs checked; the rest is unexplained.
- FXCM after an API start (2026-12-22): a symbol the warmer has not reached yet still needs 4-8 s for all its days; the whole
  catalog takes an estimated 15-20 minutes.
- US stocks on 1D and longer charts (2026-12-22): closes differ from the exchange's by 0.14% (median of 235 AAPL days, 0.43% at
  the 90th percentile). They are the broker's Bid, and until early December it had no bars after about 15:45. No feed of the project has
  the official close. Closures the exchange announces at short notice are not in the calendar.
- US stock charts always show the 24-hour session (2026-12-22), like TradingView with "24 hours" chosen. Its default is regular hours only,
  where 2H/4H bars start at 09:30 New York; that choice is not built.
- FXCM prices (2026-12-22): 0.6 pip below TradingView's FX: symbols on every bar (0.3 before): the demo account's mark-up. Not corrected,
  a constant added to prices would be invented. A week whose Monday is a holiday opens on Sunday, TradingView's with its first day.
- Replay sessions created before 2026-12-22 keep their UTC bars (forex 4H, weeks from Monday); new ones have the chart's bars.
- Dialogs (2026-12-22): one cannot be dragged past the window's edge, TradingView's can.
- Price badges (2026-12-22): labels the chart library draws itself (trade level price lines) are not
  stacked with the drawings' badges. Line tool badges are 20 px high, TradingView's 17 px.
- Stats labels of a Long/Short only a few pixels large still partly cover each other, as on TradingView.
- Layouts that shared a scope before 2026-12-22 start with the same drawings once separated; the
  extra ones must be deleted by hand. Deleting a layout leaves its drawings and indicators stored
  on the server, unused.
- The layout menu shows layouts made on another device only after F5 or after opening, saving or setting
  a default. An indicator changed on both pages keeps the last save.
- Deleting a layout keeps the watchlist that was copied for it; delete it from the watchlist menu.
- `layoutWatchlists` is saved as a whole: two pages that pick a watchlist in different layouts at the
  same time may lose one of the picks.
- A page left open on another device keeps its own version of the visible chart tab and can save the
  older scope back until it is reloaded (`rebaseChartTaskTabs`).

- Session-aligned 2H/4H (2026-12-21): built from H1, so one request carries at most 1249 4H
  (2499 2H) bars (H1 limit 5000); older bars come with the next page.
  The history warmer still warms MT5's own H4 series (unused for these classes) and warms H1 only
  for priority classes (forex/metal). MT5 FX 1D stays the feed's 00:00 UTC bar. The Settings dialog has only the Canvas (Grid lines) and Events (Session breaks)
  tabs; TradingView's other tabs and its separate vertical/horizontal grid switches are not built.

- React Compiler (2026-12-17): every component compiles (no `"use no memo"`). The hazard
  scanner does not see lightweight-charts calls: review chart reads in render by hand.
  `DrawingCoordinateExtraField` computes `screenAngle` from the chart in
  render and may show the old angle until the next change of the drawing. Without a quote,
  time targets (Vertical line "Add alert", dynamic-line alert text) follow the wall clock in
  15 s steps.

- Drawings on indicator panes (2026-12-17): magnet is off in indicator panes; a Long/Short
  owned by an indicator still reads its stats from candles; drawings on other symbols owned by
  a removed indicator stay stored (hidden), not deleted; the static scene cache during a drag
  does not follow an indicator rescale; a hidden indicator's pane shows no scale labels
  (TradingView keeps its last scale visible; we keep the scale only for its drawings); the
  Demonstration cursor stroke works in the price-pane frame only.

- Chart task tabs (2026-12-16): two pages of one account that both save within the 30 s
  refresh window (or before a focus refresh) still get one 409 and rebase; the console shows
  it as a failed request. Data is kept either way.

- OANDA (2026-12-14): needs a v20 API token (fxTrade / fxTrade Practice); an OANDA MT5-only
  account does not give one. v20 has no tick history, so alert backfill replays S5 bid/ask
  candles (open, extremes, close); 3m bars are built from M1; no market status (unknown).

- Playwright (2026-12-14): `chartLayoutWorkspace.spec.ts` "dragging a watchlist symbol targets
  the hovered pane" times out waiting for the GBPUSD watchlist row when the dev server proxies
  the production API (fails on the unchanged code too).

- Geometric shapes (2026-12-14): Double curve still takes four clicks (TradingView two, control
  points derived; not measured reliably yet).

- Drawing click zones (2026-12-22): the labels of Fib and Gann levels are not clickable (TradingView: they are), and the
  inner part of a Fib wedge is not either (TradingView: it is, unlike every other fill).

- Fibonacci (2026-12-14): "Fib levels based on log scale" stays clickable on a linear chart
  (TradingView greys it out); the Levels line lists show line samples only (labels kept for
  screen readers).

- FXCM (2026-12-14): ForexConnect needs CPython 3.5-3.7 (3.7 is end-of-life; no newer wheel);
  the catalog is the account's subscribed offers (`FXCM_SUBSCRIBE_ALL=true` subscribes all
  517 and logs in twice the first time) minus the 393 share CFDs, hidden because their demo
  quotes and history disagree (`FXCM_INCLUDE_SHARES=true` lists them; their charts can hang); no market status (unknown, no closed pill/countdown); prices are bid like
  TradingView's FXCM charts; 3m bars are built from 1m. Needs FXCM login on the backend.
- Symbol/interval switch (2026-12-12): pickers (watchlist, Symbol Search, mobile Markets/symbol
  sheet, toolbar interval menu, typed interval, mobile interval bar) are held until the new chart
  is ready; alert/drawing jumps, Go-to/range shortcuts and layout loads still switch at once.
- Switch cost (2026-12-12, all eight indicators): a held interval switch commits candles and
  every indicator in one frame; after series reuse + crosshair hold the dev median is 96 ms
  (was 120). Each of the ~70 `setData` calls still recalculates the time scale and every pane
  inside Lightweight Charts (no batch API).
- Drawings live in the price pane; only Vertical line crosses the panes below (TradingView).
- Vertical line time alert (2026-12-16): fires on the first market tick at or after the time, so
  on a closed market it fires at the reopen; a line at or before the current market time has
  no Add Alert (TradingView shows the button on every vertical line); the condition text is
  ours because TV's dialog for it could not be read (TV reported "offline").
- Anchored volume profile (2026-12-22): built from TradingView's published options and the measured Fixed range profile;
  the library demo does not have the tool. Volume profiles fall back to the chart's own bars where the feed has no lower
  timeframe or its volume differs by more than 1% (forex tick volume, stock sessions).
- Volume profile and Regression alerts use the bars a chart last drew them from; without an open chart, the bars saved with them.
- Not bugs (measured on tradingview.com 2026-12-12): VWAP draws a vertical segment at each
  session reset; a Pine label per day (ADR 50 SR Pro) overlaps on 1D on TradingView too.
  When the window + indicators take over 700 ms the chart switches anyway with its loading state.
- RSI pane report (2026-12-12): not reproduced; hidden legends under "Maximize pane" fixed. A
  pane that vanishes without maximize is still unexplained.
- Left toolbar (2026-12-11): AI range / Measure / Zoom in buttons are not implemented; the
  drawing "?" help opens TV's help page in a new tab (TV opens a side panel); the long-press
  values tooltip is mouse-only (touch long press keeps the mobile behaviour); light-theme
  colours of the values tooltip were not measured (dark measured).
- Number fields outside the indicator and drawing settings dialogs (alerts, trade ticket,
  position inputs, copier) keep their own inputs; `TvNumberInput` covers the indicator
  inputs, hline level, drawing Coordinates and Visibility boxes (2026-12-11).

- Binance (2026-12-11): watchlist volume/high/low are not 24h ticker stats (quotes carry only
  last/bid/ask from trades); the symbol name is "BTC / USDT", not TradingView's
  "Bitcoin / TetherUS"; USDⓈ-M perpetuals only (no quarterly or COIN-M futures; no funding rate,
  mark or index price, open interest); a backend without `BINANCE_FEED_ENABLED` /
  `BINANCE_FUTURES_ENABLED` simply lists no symbols of that market. Spot checked live on
  production 2026-12-11; futures checked live on production 2026-12-11.
- Colour picker light-theme colours (ring, segment, button border tokens) are estimates; only
  the dark theme was measured on tradingview.com (2026-12-11).


- Shared panes (2026-12-10): the second indicator of a pane gets the left axis like
  TradingView; a third one (and a second pane indicator in the price pane) uses a price
  scale without an axis (TradingView adds another axis; Lightweight Charts has one per side).

- Pine line ends (narrowed 2026-12-10): plot() lines are drawn by `PinePlotLinePrimitive`
  like TradingView (round caps, isolated value = half-bar dash, TV dash ratios); measured
  equal at 3/6/14/30 px spacing for widths 2 and 8. Left: anti-aliasing fractions on the
  width-2 caps differ by up to ~0.1 alpha (different sub-pixel y, not geometry). Needs the
  backend `plot` flag: an old backend falls back to lightweight-charts' butt-capped lines.
  hline() is one butt-capped stroke across the pane with TradingView's dashes; line.new and
  box borders use TradingView's drawing dashes (fixed 2026-12-10). extend.left/both, arrows,
  box text and the VM box/line setters were added 2026-12-10. Left over: box text right/bottom
  padding is ~2-3 px smaller than TradingView (symmetric 0.35·size used); size.auto for
  multi-line text is estimated ((h-1)/(lines+0.5)); a numeric text_size is used as px; the
  monospace font family was not measured; text of an extend.right box is laid out on the
  extended right edge; an arrowhead of an extend.right line that ends before the last bar
  sits at the last bar (the line is clipped there).

- Indicator calendar (decision, 2026-12-10): the user chose to keep the MT5 broker day (UTC
  days, Sunday weeks) for VWAP resets and daily request.security values, not TradingView's
  17:00 New York forex day. Do not send an exchange session for MT5 symbols unless the user
  asks; the runtime fields `timezone`/`session`/`weekStart` stay for other data sources.
- Pine runtime against the v6 reference (2026-12-22): strategies, libraries, other symbols, lower timeframes, fundamentals and
  footprint data stop with a message.
- A white `bgcolor` stays white on the light theme, while lines and candles in white are drawn dark there; not compared with
  TradingView.
- Pine visuals that still differ (2026-12-22): `plotshape`, `plotchar` and `plotarrow` draw text characters in the label's sizes, not
  TradingView's shapes and sizes; `polyline.new` has no `fill_color` and no curves; `fill(fillgaps = …)` is not read. The settings
  dialog has no "Calculated bars" field for `calc_bars_count`.
- The two timeframe fields of a script come from the Pine manual ("Declaration statements"). TradingView's own dialog was not opened:
  it lets only signed-in users add an indicator. A timeframe under the chart's, or any other
  timeframe for a script with drawings, ends with an error, and the page shows an empty pane without saying so, as for every script error.
- `bar_index` counts from the first of the 5000 bars before the newest one, so it changes for every bar when a new bar opens. A script that
  marks every 20th bar (`bar_index % 20 == 0`) moves its marks one bar on each time. Measured on the production API, EURUSDm 5m: the label of
  `bar_index` 4940 stood at 11:45, 11:50 and 11:55 for three last bars in a row; with the chart's own bars only it stayed. On TradingView
  the index of a loaded bar is fixed. Older than the tables and labels of 2026-12-22, which only made it visible.
- Seen once on production (2026-12-23): 26 uncaught "Cannot read properties of undefined (reading 'Av')" from `DrawingLayer.tsx` (`getData`
  asks `priceScale("right").width()` of a chart that was removed). It came between opening the page, a sign-in, a change from the phone to the
  desktop layout and the start of Replay; none came later. Changing the layout alone, signed out, with and without a drawing, does not cause it.
- A page that was open before the release of 2026-12-22 loses a script's table when the new backend answers, until it is reloaded.
- Realtime: scripts run on the bars as they are at the time of the request. There is no rollback, and `varip` acts like `var`.
- request.security warm-up history (2026-12-10) comes from the MT5 history API for timeframes
  MT5 has (1m..4H, 1D, 1W, 1M); multi-day/week/month periods ("2D", "3M") and other sources
  still warm up on the chart bars only. Without MT5 (local runs) the first days of a daily
  ta.sma(...)[1] stay na / partial as before.

- History depth (2026-12-09): a chart holds at most 5000 bars per symbol/interval
  (`MAX_CANDLES_PER_SERIES`), like TradingView's Basic plan; panning further left shows empty
  space (BTCUSDm 15m reaches ~52 days, 1m ~3.5 days). The indicator runtime (frontend
  `MAX_RUNTIME_CANDLES`, Go `maxCompileCandles`) uses the same 5000, so a larger cap must
  raise all three and needs a backend rebuild. The user chose to keep 5000 (2026-12-10).
  No "end of loaded history" notice yet.

- Legend market-status pill (2026-12-09) is hidden while the MT5 session helper reports
  `unknown` (local sidecar without the helper). The Closed colours were not measurable (the
  market was open), so Closed uses the faint text on a neutral tint.

- Line-family price-axis badges (`priceAxisValueLabelRect` in `axisLabels.ts`) of a point outside
  the visible price range are clamped to the scale edge. The position tool no longer does
  (2026-12-07); the shared helper also sizes the DOM hit target for on-chart text editing, so
  change it with that in mind.

- Flaky Go test (2026-12-04): `TestColdMonthlyHistoryPaintsSeedThenBackfillsRequestedWindow`
  (`backend/internal/brokerfeed`) failed once in CI (run 47372580751) with a second limit-60
  background refresh left unanswered by the test bridge; rerun passes. Not reproduced locally.

- Image tool (2026-12-04): pictures are stored inline in the drawing as a data URL (re-encoded
  to <= 1600 px / ~1 MB), not uploaded to a file store like TradingView's /chart-images/, so
  large pictures make the layout payload heavier. A corner resize can differ from the pointer
  by ~2 px (inverse projection of the new centre). No rotation (TradingView stores angle 0 by
  default too).
- Left-rail Lock (2026-12-04): TradingView also offers "Lock indicators" in that menu; we have
  no indicator dragging to lock, so only the drawings lock mode exists.
- Text/annotations flyout (2026-12-04): only Text and Image are offered (user request); Note,
  Price note, Pin, Table, Callout, Comment, Price label, Signpost, Flag and X post still load
  and edit from saved layouts but cannot be created.

- Saved symbols the broker does not list (2026-12-04): a layout pane or chart symbol is mapped
  to the broker's spelling only when exactly one catalog symbol matches (`EURUSD` ->
  `EURUSDm`). With two variants (`EURUSDm` and `EURUSD.raw`) or no match the chart shows
  "Invalid symbol"; pick the symbol again from the search. Drawings saved under the old
  spelling stay with that spelling.
- Chart snapshot (2026-12-04): DOM overlays are repainted as text and boxes (no SVG icons,
  no text shadows, no gradients); a new DOM overlay appears in the image only when it carries
  `data-chart-snapshot`. The image uses lightweight-charts' screenshot resolution (1x CSS px,
  like TradingView's export).
- Alerts and API restarts (2026-12-04): the API keeps MT5 ticks only in memory. Since
  2026-12-04 it asks the sidecar for the ticks it missed (`ticks.backfill`, last hour after a
  cold start, since the last retained tick after a reconnect) for every symbol an alert reads,
  and hides that symbol's ticks until the answer arrives (at most 10 s). Limits: the gap is
  refilled only up to 1 h back (the evaluator's replay window); it needs the updated sidecar,
  and an older sidecar never answers, so each connect then delays that symbol's alerts by
  10 s and the gap stays lost. Measured before the fix on the 2026-12-04 rebuild: ~33 s
  without ticks (price moved 1553.5 -> 1556.6 in it). Verified live after the 7c3af63
  rebuild: the last hour of ETHUSDm is continuous (largest gap 7.4 s), including that
  earlier 07:26 gap.
- Alerts list: a triggered trendline/channel alert shows the line's current projection,
  not the level at trigger time (the event keeps the right `targetPrice`). The drawing
  alert dialog shows the raw projected float (1556.9557434442443). Cosmetic.
- Alerts (2026-12-04): an alert already satisfied when created fires on the quote at
  creation, so its event time can be ~1 s before the alert's creation time. Cosmetic.
- Alerts on drawings are a snapshot of the geometry at creation; moving or re-extending the
  drawing later does not update the alert. Alerts created on an extended trend line before
  7bf8113 kept a segment target and stop at point B: recreate them.

- Date-range bar / Go to (2026-12-04): production backend rebuilt and verified (1Y -> 1D,
  00:00 exchange-time starts, 4H Go to time). Slow MT5 pages: while older history loads the
  range fits the loaded bars, then widens. "All" pages in at most 20 older pages (and MAX_CANDLES_PER_SERIES), so a very
  long history shows the oldest bar the chart could load, not the first bar the broker has.

- Alerts (2026-12-04): closed-browser alerts take ~1-3 s (tick watcher in the Go API + the
  Vercel evaluator + FCM; measured: event in the API <= ~3 s after the tick). The watcher covers the newest 5000 armed alerts; others rely on the schedule.
  "Every time" means at most once per 60 s, not TradingView's once-per-bar options. A
  duplicate push of an event is dropped by the service worker only while the first one is
  still on screen.

- Watchlist (2026-12-03): daily Chg/Chg% follows the broker's D1 session (Exness closes at
  00:00 server time), so it differs from TradingView symbols on other feeds/sessions (OANDA
  closes 17:00 New York) by the move between those hours. Not offered from TradingView's
  watchlist: flags, notes, compare, Volume / Extended-hours columns (MT5 quotes carry no
  volume), Currency/Sector/Exchange grouping, table/tile and advanced view, list alerts and the
  details widget redesign. Signed-out lists live in memory only (lists are backend-owned).
  Long broker names (`XAUUSD247m`) truncate with an ellipsis at the default sidebar width, as
  TradingView does; widen the sidebar to see them.
- Managed MT5 worker (mt5_vm) is disabled in the production runner; managed broker connect/execution
  through the worker is unavailable until re-enabled. Common-EA execution is unaffected.
- `backend/bridge/mt5_vm` Python tests and `tools/`-based gauntlets reference scripts removed from
  the tree; they are not part of CI and will fail if run until the tooling is restored.
- Native Binance has domain values but no production transport (`NATIVE_ADAPTER_NOT_ENABLED`).
- External services (PostgreSQL, Cloudflare, Firebase, brokers, MT5 terminals) cannot be validated
  by repository tests.

- Flat top/bottom and Disjoint channel share `textColor`/`fontSize`/`bold`/`italic` between the
  "Prices" row and the Text tab; TradingView keeps them separate.
- Shapes (2026-12-03, pending by the user's decision): Double curve keeps a cubic through 4
  anchors; TradingView's two-lobe geometry was not resolved. Curve stores [start, through, end],
  so its Coordinates rows are ordered differently from TradingView's [start, end, through]. The
  alert delete confirmation is covered by typecheck/unit suites only (no alert browser fixture).
- Text "Anchor drawing": anchor positions are stored as fractions of the drawing canvas, so an
  anchored text moves proportionally when the pane is resized; TradingView's resize behaviour
  was not measured.
- Long/Short (2026-12-03): default Risk stays 1% (TradingView 25%) on purpose, confirmed by the
  user, because the position pre-fills the order ticket. "Create limit order" fills the ticket
  with the inferred type (limit, or stop when the entry is on the far side of the market) and
  never places an order. Old positions keep their stored "Lines" colour (often #089981), which
  the renderer now paints as the entry line. TradingView's hidden `tpPL`/`slPL` blocks are not
  offered (they are not in its dialog).
- Level rows in drawing dialogs use a colour swatch plus a line-style button instead of
  TradingView's single colour-with-thickness control. Brush's Line row has the same split
  (colour swatch + width button, no style list).
- Brush/Highlighter: TradingView's "smooth: 5" stroke smoothing is approximated by our
  midpoint-quadratic curve plus 0.75 px point simplification (samples keep sub-bar time since
  2026-12-03, so curves no longer staircase); creation-time axis bands are not drawn while the
  stroke is being painted (not measured on TradingView).
- Drawing dialog Visibility tab (2026-12-11): rows, number boxes, slider and the 453 px dialog
  match tradingview.com, but there are no Ticks / Seconds / Ranges rows (the chart has no such
  intervals). Light-theme slider colours mirror the measured dark cold-gray steps (not measured).

- Fibonacci (2026-12-03): saved Fib Retracements now draw level 0 at the second point
  (TradingView semantics); old drawings flip visually but keep their points. Trend-Based Fib
  Time shows the generic two-point preview line until the third click. Pitchfan and the Gann
  tools are hidden from the palette (old drawings still render) and were not matched.

- Forecasting/Measurers (2026-12-03): Ghost feed stays a 2-point tool drawing ghost candles from
  the creation snapshot; TradingView's is a multi-point path finished by double-click with
  generated candles (averageHL/variance). Position forecast status is evaluated from the chart's
  candles (success when the target price traded before the target time); TradingView keeps a
  server-side status that marked a measured past forecast "failure" although price reached the
  target. Bars pattern keeps the bars copied at creation (moving the second point later does not
  re-copy) and only offers HL bars (no Mirrored/Flipped/mode options).

- `tests/browser/replayFirstDay.spec.ts` "active Replay First day keeps one candle readable" is
  intermittent (logical range sometimes starts at 51 instead of <= 0), also on the code before
  2026-12-02; it passed in the final full run (86 passed, 1 skipped). Not investigated yet.

## Technical debt

- Dependency pins after the 2026-12-09 upgrade: `@types/node` stays on 22.x, the oldest
  runtime the deps allow (26.x types would allow APIs older runtimes lack); the lockfile needs
  npm >= 11 (`npm ci` on npm 10 / Node 22 fails on typescript-eslint's optional TS 7.1 peer), so
  the frontend CI job runs Node 24; `gorilla/websocket` is a commit
  pseudo-version (GO-2026-6278 fix, no tag yet) - move to the next tag when released;
  `overrides["@firebase/firestore"]["@grpc/grpc-js"] = 1.14.7` until firebase pins a patched
  grpc-js.

- `rewindTradedReplay` keeps a fork fallback for a backend whose trading reset leaves
  positions (before 20ecc13). Production runs the fixed backend since 2026-12-09; the fallback
  only matters for an old backend build.
- Replay datasets hold at most 5,000 source rows (`Source row n/5000`): on a 1m chart that is
  about 3.5 days back, so "First day" and Random bar cannot go further back.
- Windows-only Rust managed-agent tests run only in the Windows artifact job.
- `docs/CHANGELOG.md` keeps long historical entries that reference removed docs/tools.
- lightweight-charts 5.3 paints every pane twice for each full update (`_adjustSizeImpl` sets
  pane sizes unconditionally). Worked around by skipping no-op option writes and primitive
  updates (`plainDataEqual.ts`); a real option change (theme, resize, pane layout) still pays
  the second paint. Re-check when upgrading the library.
- A live tick still posts the whole candle window (up to 5,000 bars) once per chart update;
  since 2026-12-07 the indicators of an update share it through
  `/indicator-runtime/compute-batch`. A delta protocol (send only the changed bars) would need
  backend session state. Until the production backend is rebuilt with the batch route, the
  frontend falls back to one `/compute` request per indicator (404/405 -> fallback).

## Workarounds

- Scripted HTTP test server accepts only `BrokenPipe`, `ConnectionReset`, `ConnectionAborted` on
  intentional client disconnects; other I/O errors must fail.
- Older clones may still point `origin` at `DEVfancybear/tradingview.git`; update to
  `DEVfancybear/MarketLens`.
