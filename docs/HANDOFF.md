# Handoff

Last updated: 2026-12-23.

## Replay panel in a low window, the emoji list scrolls smoothly (2026-12-23)

User: UI fault when Replay is opened, the icon list sticks while scrolling ("test on live").

- The bottom panel had a fixed limit of 560 px whatever the window: at 756 px the chart was left with 150. It now leaves 380 px to the chart
  (`layout/bottomPanelSize.ts`, `useBottomPanelHeight`). The chosen height stays stored and comes back in a taller window.
- The favourites toolbar is fixed to the window and stood on the open panel. It moves up as far as needed while a panel is open (`maxTop` of
  `useDraggableDialog`), its chosen place stays stored. This is our choice, not measured on TradingView.
- Emoji list: the page's own frames were fine, the browser's drawing was not. It drew each colour emoji again for every stretch that scrolled in: 1.4 s of
  raster work for two passes, tasks up to 59 ms (measured on production). A worker (`public/emoji-sheets-v1.js`, `services/emojiSheets.ts`) now draws them
  into 30 pictures, once per screen scale and theme; the buttons show cells of those. 31 ms, longest task 1 ms (dev server, same script). First
  pictures ~0.1 s after the pointer enters the rail, all after ~1 s. Without a worker the picker shows the characters as before.
- Checked on production (`f61e001b`), signed out: 34-56 ms of raster work in seven runs, four of them without a frame over 20 ms (single ones up to 39 ms in the others);
  in a 756 px window the panel stopped at 390 px (330 since the next change) and the toolbar stands above it.
- "Recently used", Stickers and Icons still are characters: few of them.
- Tests: `tests/browser/{bottomPanel,annotationTools}.spec.ts`, `tests/ui/bottomPanelSize.test.ts`. 1,636 unit tests, build and the browser specs of dialogs,
  toolbars and phones pass; the whole browser suite was not run.

A running Replay on production, signed in, AUDUSDm 5m with RSI ("lỗi ui rsi"): play, pause, 1 and 4 quick steps back, next, +10, -10 and exit were right.
Three faults of the layout were left and are fixed:

- The floating Replay toolbar covered the RSI pane and the time axis. While the Replay panel is open it is gone, the panel has the same controls (a start opens
  the panel). With the panel closed or on another tab it stands 8 px above the time axis and the navigation buttons move above it.
- The lowest price label of the RSI pane was cut: the pane was 71 px high and three labels under its middle need 86. The chart's share went from 320 to 380 px.
- The words of "Click a bar on the chart…" and "Cancel (Esc)" ran over their boxes in a narrow panel.
- The grip of the floating Replay toolbar did nothing. It is dragged inside its chart now (`ChartPopupSurface`; arrow keys too, double click or Home puts it back).
  The toolbar goes each time the Replay panel opens, so its place is stored (`replayToolbarPosition.ts`, `tv:replayToolbarOffset`, per browser) with the new
  options `initialOffset` and `onPlaced` of `useDraggableSurface`.
- Tests: `replayPause.spec.ts`, the two with "Replay toolbar" in the name.

## Annotations and Icons like TradingView, the last differences of Shapes and Brushes (2026-12-23)

User: do the last two tool groups with the same steps, and fix what the Shapes and Brushes report still listed. Of Annotations only Text and
Image are offered (user decision of 2026-12-04), so those two were compared; the hidden note tools keep their old editor.

- Text (`TextTool.ts`): box, margins, line places, frame and wrap follow measured formulas, 32 pictures equal. A new Text is typed in the same
  editor as the text of a line (`TextBoxEditor`), with its toolbar open. It is one step of the history. Left empty it goes when it is
  deselected. With Text wrap a square handle at the right side sets the width (`textWrapWidth`, 200 at first, 100 at least).
- Icons (`IconTools.ts`, one factory): the one Emoji tool is now Emoji, Sticker and Icon, as in TradingView. 72 px at first, corners scale around
  the point, a drag beside a corner turns the picture (`iconSize`, `rotation`). Frame, handles and pointer shapes measured, frames equal by pixel.
  Saved emoji become the tool of their tab, about as large as they were (`legacyIcon` in `drawingCodec.ts`).
- Picker (`EmojiPickerPopover.tsx`): TradingView's size, groups, order and list of emoji (`types/emojiList.ts`), "Recently used", one list that is laid
  out only where it is seen. Phones open the same picker; before they could only place the default picture.
- Shapes and Brushes: Shift on a Rectangle side, third point of Rotated rectangle, width button, width menu and colour line of Highlighter.
- Menus of the floating toolbar lie over the page and stay inside the window (`useElementAnchor`, shared with the colour picker). They were kept
  inside the chart, so "More" stood 22 px off its button and price labels covered it. Sub-menus turn to the left without room, a click keeps them
  open, and on phones they open under their row; there a tap closed them at once.
- For every drawing dialog: a click on the words of a checkbox row switches it. The rail's buttons stand 38 px apart (they were 38.5).
  Icons of Text, Image and Icons drawn again.
- Measured on the dev server: a move, scale or turn paints one frame per pointer move in 0.2-0.4 ms and renders no drawing component again.
- The first opening of the picker stopped the page for 0.3 s: the browser lays out an emoji in 0.4 ms the first time. Replaced the same day by pictures
  drawn in a worker, see the section above.
- Checked on production (`1b28d2e5`, picker and phone again on `73a5fd16`): Text, Image, Emoji, Sticker, Icon (place, scale, turn, undo, move, dialog, remove, a
  reload), toolbar menus, Shift on a Rectangle, Rotated rectangle, Highlighter. 60 frames a second in every drag, no drawing component rendered.
- Tests: `tests/drawing/{iconTools,textImageTools,emojiCatalog,boxSelectionHandles}.test.ts`, `tests/browser/{annotationTools,mobileDrawing}.spec.ts`. The
  sample pictures of all 75 tools were taken again: the old ones were older than the work on Lines, Fibonacci and Shapes.
- Left as it is: KNOWN_ISSUES, "Icons". The user was asked about open emoji and icon fonts and chose to keep the device's.
- Next: all drawing groups of the rail are compared now.

## CI, and two failed requests in the console (2026-12-23)

User: "fix hết bugs", what the production check of the section below brought up. The page works with the older backend.

- CI of `ca47888e` was red: `TestKlinesReturnsTheNewestBarsWhateverThePairMissed` built its bars from the clock, a new 5m bar opened before the
  client read the clock too, and the client rightly asked for one page more. `restClient` now has a clock (`now`), the tests give both the same.
- 404 for `/api/v1/oanda/symbols` on each page load: a feed that is off had no routes. Now every feed has them and one that is off answers with an
  empty catalog and `disabled: true`, which the page takes like the 404 before. Checked on production after the redeploy (2026-12-23): none of
  the 97 requests of a page load fails, OANDA answers 200 with `disabled`, the other four feeds are connected.
- 409 on quick clicks on Previous bar: the command after two steps back went out with the version in the store, which waits for the bars of the
  step before. `sendVersionedReplayCommand` now goes on from the version of the last reply. It was sent again before, so nothing was lost.
  Checked on production (`9a5d1df4`): 4 and 8 quick clicks go back 4 and 8 bars, every command answers 200.
- `replayMultiChartAvailability.spec.ts` failed once in a full run: it pressed Enter before the chart had its bars. It waits for them now, and so does
  `mobileReplay.spec.ts`.
- Go tests, 1,621 unit tests and the whole browser suite pass (201, 28 opt-in ones skipped).
- Tests: `feed_name_test.go`, `service_test.go` (feed that is off), `marketSymbolCatalog.test.ts`, `replayPause.spec.ts` (its server refuses old versions).

## Replay: what stands on the last bar, and a step back (2026-12-23)

User: "Còn lại => fix", the two points left by "Polylines in a fast Replay" below. Page only, no backend redeploy.

- What a script draws for its last bar alone (`if barstate.islast` with `label.new(bar_index, …)` or a short line or box,
  `plotshape(barstate.islast)`, `show_last = 1`) blinked at 2x and more: the server computes a step of several bars at once and the page
  hid it until the step's last bar was drawn. One answer does not tell such a label from a signal, two do: it is gone from its bar and stands as
  far from the other last bar. `withLastBarDrawings` (`services/lastBarDrawings.ts`) compares each Replay answer with the newest one for another
  last bar, earlier or later, and both get the note `movesWith` (`rememberReplayAnswer`); labels, marks and drawings with it stand at the last bar
  drawn (`barPlace.ts`, `seriesThroughCutoff`).
- The first version (`409368a7`) passed its tests and still blinked on production: 119 of 361 frames at 10x after some steps back. Two reasons. Answers
  made on the way back were compared with nothing. And the server sends the bars of a step and its cursor as two messages: between them the page asked for
  the new bars with the old cursor, and that answer took the place of the noted one. Now the store publishes bars with their cursor (`waitingBars`), which
  also saves one request per step, and an answer shown again from the cache is the fallback for the next step.
- Counted again on production with `ca47888e` (EURUSDm 5m, 10x, over bars seen before): polyline, mark, line, label and EMA are in all 835 frames of two
  runs of 70 bars, 4 quick clicks go back 4 bars, a step forward asks for indicators once.
- Quick clicks on Previous bar lost steps on production (4 clicks, 2 bars): the next click counted from a bar the server had already left. It now counts from
  where the step before goes (`lastStepBack` in `replaySocket.ts`).
- A step back, or the start of a Replay, left the chart without indicators for ~0.4 s: the answer at hand knows later bars and may not be shown.
  `useChartSeries` now returns bars and Replay cursor together and keeps the old picture until the indicators of the earlier bar are there,
  0.7 s at most; then both change in one frame. Later bars are never mixed into an earlier chart. After several quick clicks the newest step that is
  ready is shown. The answer is asked for at the click (`seekingTo` in `replayClientStore`), not after the server has moved: still one request.
  Only where a Replay step is a whole bar of the chart: with 1m steps on a 1h chart the bar at the target is partly formed and the chart's own
  bar knows what came after it, so there the page waits for the server's bars.
- `replayClientStore.replaceBars` takes the whole answer of `GET …/bars`: bars and cursor change in one step.
- Tests: `tests/browser/replayPause.spec.ts` looks at every frame of three steps of ten bars with answers after 0 and 300 ms, of the start, of
  Previous bar, Rewind 10 and four quick clicks; `tests/chart/lastBarDrawings.test.ts`, `tests/replay/replayClientStore.test.ts`. Before the fix
  the label was missing in 56 frames of the fast run, every indicator in 36 frames after a step back.
- Limits: KNOWN_ISSUES, "Replay from 2x on".
- Found on the way: the React Compiler had skipped `PriceChart` since `80c56f92` and `LineControl`: a `void revision` in a useMemo, a
  `ref.current ??= …` in an effect, a prop default that reads another prop. All rewritten, the report says `without a cache: 0` again (477 compiled).
  1,620 unit tests and the whole browser suite pass (201, 28 opt-in ones skipped); render benchmark 373 renders per 240 ticks (379 before), p95 16.8 ms.

## Shapes and Brushes like TradingView (2026-12-23)

User: do these two tool groups with the same steps as the earlier ones. All 12 tools of the two menus were compared.

- Curve and Double curve (`openCurve.ts`): two clicks, the other points are added by `completePoints` for preview and commit. Points are stored
  [start, end, through…] as TradingView does; `pointOrder: "ends-first"` marks new drawings, older ones keep order and picture.
- Arc and Ellipse share `axisShape.ts`; with Shift an axis end of an Ellipse gives a circle. Rectangle and Circle follow the pixel rules and
  the point roles of TradingView (`boxSelectionHandles.ts`).
- Brush and Highlighter: manifest `staysActive` keeps them in hand, a click leaves a dot, `strokeSmoothing: "average"` marks strokes with
  TradingView's smoothing. Older strokes keep their picture. Pen pressure stays, TradingView has none.
- Escape first deselects, a second one puts the tool down, for every tool (`useHotkeys`). The page attaches its shortcuts once, in
  `Terminal`; it did so twice, which only did no harm because both added the same function.
- Every tool: handles stand on half pixels, a handle is hit within 7.7 px. Click reach per tool: `mouseReach`.
- 12 icons drawn again; the group's button starts with Brush.
- Tests: `tests/drawing/{openCurves,axisShapes,pressureStroke,boxSelectionHandles,clickZones}.test.ts`,
  `tests/browser/{drawingInteractions,tradeHotkey}.spec.ts`. Measured numbers: lessons, `tradingview-parity.md`, "Measured Shapes and Brushes".
- Double curve looks very large away from the pane's upper left corner. TradingView's does too: checked with real clicks in two places.
- Checked on production after the deploy (`3dd6f384`): all 12 tools and the arrows of the same menu (draw, hover, select, move, settings, delete),
  Brush staying in hand, dot, Delete, Escape twice, curves with two clicks, a reload. No frame above 19 ms while drawing, dragging or hovering.

## Polylines in a fast Replay, bars flattened by labels in a low pane (2026-12-23)

Found while Replay was tried signed in on production with one script that has all marks, polylines and `fillgaps` (BTCUSDT.P 5m). Page only,
no backend redeploy.

- From 2x on a `polyline.new` that reaches the last bar was gone while the bars of a step were drawn: at 10x in 89 of 219 frames and 105 of
  343. The server computes the step at once and the page hid the polyline until its last bar was there. `seriesThroughCutoff`
  (`indicatorDrawingBatch.ts`) now places it from the last bar drawn, as lines and labels are: a point of a later bar waits there.
- In a low pane (188 px, the bottom panel open) labels and marks with text took nearly the whole height as room over and under the prices: the
  scale ran from about 10,000 to 70,000 and the candles were a flat line. TradingView's price scale gives such room at most 70% of the pane between
  its margins (read in its public bundle). The chart library has no limit, so `tools/chart-time-scale-loader.cjs` adds the same rule to
  both builds (`pixelMarginShare`). Nothing changes while the room asked for is smaller.
- Tests: `tests/browser/replayPause.spec.ts` looks at every frame of three steps of ten bars (174 frames without the polyline before the fix),
  `chartTimeScaleLoader.spec.ts` compares both builds with the stock library, `tests/chart/indicatorDrawingBatch.test.ts`.
- Replay itself on production, signed in: three single steps, 10 bars forward, back, 10 back, two runs at 10x. All shapes, texts, the filled curve,
  the arrow line and the `fillgaps` area are drawn; marks with an offset stand 5 and 8 bars after the bar drawn. Over the API the answer at 13
  cutoffs in a row equals the answer for only those bars, for three scripts. After Exit Replay the live chart is back.
- Checked on production after the deploy (commit 7ed322cd): the same script on EURUSDm 5m in a window 430 px high, before and after: the price scale
  spans 1.064-1.074 instead of 1.060-1.080. A fast Replay with a polyline ends right there; its frames were not counted again on production (the page
  ran in the background, one frame a second), only in the browser test.
- Left then, done in the section at the top: labels and marks **on** the script's last bar, and indicators after a step back.

## A Binance symbol had no price until its next trade (2026-12-23)

Found on production while the fix below was checked. On production since 2026-12-23 (backend redeployed by the user). The page did not change.

- The details panel and the watchlist showed a dash for a Binance symbol until somebody traded it: BTCUSDT 1.1-2 s, ONTUSDT, KAVAUSDT and
  RUNEUSDT longer than 14 s. The chart had its candles all the time. MT5 symbols have a price at once (the sidecar keeps the last tick).
- Cause: the trade stream brings only trades from the subscription on, and the backend had nothing to put in the first message.
- Now `syncOnce` reads the newest trade of every symbol whose trade stream just opened (`showLastTrades`, `Market.lastTrade`): spot `aggTrades`
  with one row, futures `/fapi/v2/ticker/price`. It is a real trade with its own time. It goes out as a `snapshot`: no live tick, no volume,
  not in the alert history. A newer live trade is never replaced. Four reads at once, so chart history keeps half of the REST calls.
- Measured on real Binance from the user's PC: a price after 0.3-0.4 s on five pairs of spot and futures each, 60 new pairs together within 2 s.
- Checked after the redeploy on the live page: eight pairs of spot and futures have a price 0.71-1.17 s after the pick, also KAVAUSDT, last traded
  264 s before. History, first indicators, Pine numbers and Replay answers were checked again and are as before.
- Tests: `service_test.go` (`TestAQuietPairShowsItsLastTradeAtOnce`, `TestALiveTradeIsNotReplacedByAnOlderOne`, `TestAPairPickedAgainShowsTheTradesItMissed`).

## Slow loads: Binance history, page open (2026-12-23)

The user asked to fix every slow load. Everything a user does was measured on production first; two causes were worth fixing.

- Binance history (`binancestream/rest.go`, on production since 2026-12-23): Binance returns at most 1000 bars a request, and the pages were read
  one after the other. A first indicator on a Binance symbol waited 0.4-1.7 s for 5100 bars (MT5: 0.06-0.37 s). The pages are now spans of
  time read together (`klineSpans`). Months have no fixed length, and a pair whose trading was halted leaves gaps: these go on page by page.
- A Binance request that got no answer held the chart for the whole 20 s limit (seen once on production, cause not proven: a dead kept
  connection behaves exactly so in a test). `fetch` asks again on a second connection after 0.8 s; 450 answers with 1000 bars took at most
  0.7 s. No second request while Binance asks to back off.
- Page open (Vercel deploys it): the page's HTML was made in Washington (`iad1`) for a user who enters in Hong Kong, about 0.28 s of the
  0.34 s. `frontend/vercel.json` moves that one function to `hkg1`. The push and notification routes stay: they talk to Firestore, whose
  region is not recorded here. The page also asks the browser to connect to the API early (`apiOrigin.ts`, `preconnect` in `layout.tsx`).
  Checked on production after the deploy (commit 93d15c58, `x-vercel-id: hkg1::hkg1`): a later visit has the HTML after 0.14 s (0.34 before) and
  the candles after 0.58 s (0.69); a first visit 0.26 s (0.46) and 1.17 s (1.19, the scripts decide there). Push routes still answer.
- Measured, before and after, on real Binance from the user's PC: 5100 bars of 8 pairs 0.82-1.73 s, now 0.29-0.59 s (one of 1.5 s). Closed bars are
  identical to the page by page read in 22 cases of spot and futures; only the running bar moves between two reads.
- Checked after the redeploy: 5000 bars 0.37-0.61 s where 1000 bars take 0.21-0.33 s; the first indicator with 5000 bars before the chart 0.40-1.03 s
  (median 0.54 s) on 12 pairs. 4999 closed bars of each of 6 pairs equal Binance's. Pine numbers and Replay answers did not change.
- Looked at and left: watchlist, interval and range clicks 22-113 ms; search 114-436 ms; MT5 first reads of 32 symbols up to 0.9 s, some 1.5 s (MT5 builds
  the timeframe). A stock's days from the API's `1D` bars instead of 30m pages are the same days but not faster. Smaller pages for that panel
  save a chart 0.17 s only when both reads meet in the single MT5 slot.

## Labels and marks after the last bar in Replay (2026-12-23)

Found while Replay was checked on the production page. On production since 2026-12-23 (backend redeployed by the user).

- Replay left out every label and mark after the last bar (`label.new(bar_index + 3, …)`, `plotshape(offset = 3)`): `clampIndicatorResultToReplay` cut
  the answer at the cutoff. The script runs on the bars up to the cutoff only, so nothing there tells of the future. They stay now, as the ends
  of lines and boxes always did.
- From 2x on a Replay step brings several bars, computed at once and drawn one by one. A label then stood up to a whole step too far to the
  right, often out of view. The API sends `labels[].ahead` (bars after the script's last bar) and `mark.offset`; the page puts a label that far
  after the last bar drawn (`placeLabels`), and shows a mark once its own bar is drawn (`pineMarkStyleFor`), at that bar's price.
- Tests: `replay_cutoff_test.go` (`TestReplayAnswersLikeALiveChartOfTheSameBars`), `pine_marks_test.go`, `tests/chart/{pineLabels,pinePlotMarks}.test.ts`,
  `tests/browser/replayPause.spec.ts` (looks at every frame of three steps of ten bars).
- Measured on Binance's history with the new backend run locally (BTCUSDT, ETHUSDT): labels, marks, lines, boxes, polylines, fills, tables and plots
  with an offset have the same answer live and in Replay. Production before the fix: labels and marks differ.
- Checked after the redeploy: production's API gives the same answer live and in Replay for all eleven kinds of output (EURUSDm, XAUUSDm, BTCUSDT 5m);
  50 Replay steps and charts of 300 to 950 bars change no label's number. The live chart on the page, signed out, has the label and the marks after
  the last bar. Replay on the page was tried with this commit's page and backend run locally on real EURUSDm bars, the Replay session mocked: three
  single steps and six steps of ten bars, 372 frames, none without the label or the marks. Repeated signed in on production: section at the top.

## Pine labels: another number after a reload (2026-12-23)

Found while the fix below was checked on production. On production since 2026-12-23 (backend redeployed by the user). The page did not change.

- A new bar no longer moves a label, but a reload or a longer chart could: `bar_index` of the same bar was 5280 with 300 chart bars and 5880
  with 900 (EURUSDm 5m). A window needs up to 6000 bars, a history read returns at most 5000 (`MaxHistoryLimit`), and only 1500 to 2500 on
  timeframes the MT5 feed builds from smaller bars. A window that stayed short of the step of the time grid opened where the chart's bars said.
- `feedSecurityHistory.SecurityBars` (`cmd/api/pine_security_history.go`) now reads page after page (at most six) up to the count.
  It also says whether the read was complete: bars of a read that failed half way are used for that run, but not kept for ten minutes.
- Tests: `cmd/api/pine_security_history_test.go`, `TestHistoryContextUsesAPartialReadOnce`. Both fail without the fix.
- Measured with 300, 870, 900 and 950 chart bars. Deployed version on production: 4 of 6 MT5 series gave different numbers. Run locally on
  Binance's history: deployed version 4 of 6 different, fixed version 0 of 13. The first read of a series takes longer by its second page (same
  six series: 0.83 s before, 1.00 s after, on average); a chart starts that read before its indicators ask.
- Checked on production after the redeploy: 8 MT5 and 4 Binance series give one number with 300, 870, 900 and 950 chart bars; 50 new bars (EURUSDm 5m, 2h)
  and 50 Replay steps over the API (EURUSDm 2h, BTCUSDT 15m) change none. On the page, signed out: five loads with 1m, 5m and 15m, dragged back
  to older bars on two of them: 198 runs, no bar with another number, no page error.

## Pine labels that moved, script errors, the drawing layer after a chart is gone (2026-12-23)

Three faults found while Replay was checked on production. On production since 2026-12-23 (backend redeployed by the user). The new page works
with an older backend (it keeps the 5000-bar limit and labels still move there), and the old page with the new backend.

- Labels moved with every new bar. `bar_index` counts from the first bar of the window, and three places kept "the newest 5000 bars", so
  each new bar gave every bar another index: the server's warm-up (`history_context.go`), the browser's series when full
  (`candleRepository.ts`, `candleSeries.ts`) and the bars of a request (`runtimeCandles`).
  Now a window opens at a step of a fixed time grid and holds up to a fifth more bars. No state is kept: a restart or a second instance gives
  the same first bar. The index changes once per 1000 bars instead of with each one.
- `maxCompileCandles` is 6000. The catalog tells the page (`maxCandles`); without it the page stays at 5000 (`indicatorCandleWindow.ts`).
- A script that fails shows TradingView's sign behind its title: red disc with "!", tooltip "Runtime error", a click opens a card with the
  message. The message stays through the 15 s retries until a run succeeds. A lost connection or a full queue is not shown as a script error; a run over the
  time limit is. Measured on TradingView's public Advanced Charts demo, light and dark.
- Drawing layer: `destroy()` stopped the paint loop, but `markDirtyRef` still pointed to it, so a late redraw started it again, and a
  viewport change just before kept it going for 450 ms: about 27 frames, 26 errors were seen. A destroyed loop does not start again,
  and the layer never reads a chart that was removed (`isChartRemoved`). What asked for the late redraw on production is not known: about 90 charts were
  removed with a probe in place (browser tests, layout changes, an account layout arriving during a pan or a drag) and none did it.
- Tests: `history_context_test.go`, `tests/chart/{indicatorCandleWindow,candleRepository,indicatorRuntimePrepare,chartLifecycle}.test.ts`,
  `tests/drawing/canvasRendererCache.test.ts`, `tests/browser/pineErrors.spec.ts`.
- Measured with the real servers, 900 chart bars and 5000 of context, 50 new bars one at a time: the old backend (production) gave a label's
  bar another number 1770 times (BTCUSDT 1m, EURUSDm 5m), the new one never (BTCUSDT 1m, ETHUSDT 5m; Binance's history, run locally).
  A batch of 9 indicators costs the same CPU on both (174-199 ms before, 179 ms after). On the page (build + new backend, BTCUSDT 1m, 3.5 minutes
  live): 67 runs, no label moved; the error of a real broken script shows. Render benchmark before and after: `PriceChart` 376-381 and 370-386
  renders, frames p95 18.1 ms both.
- Browser: all suites but the three opt-in ones for stress, switching and pictures ran on this code, the ones for Pine, drawings, layouts and Replay again after the merge with the day's other changes.
- Two tests of `dateRangeSymbol.spec.ts` (opt-in, needs a build) fail, on production without this change too: see NEXT_TASKS.
- Checked on production after the redeploy: 50 new bars one at a time gave no bar another number (EURUSDm 5m, BTCUSDT 1m; before: 1770), nor did
  50 Replay steps over the API. On the page, signed out, 3.3 minutes live: 540 runs, no label moved, no page error; the sign and the card of a
  broken script show. Replay on the page, signed in (USDCADm 5m, five single steps and 30 s at 1x): 74 runs, no label got another number, and the numbers
  are those of the live chart.

## Shapes of plotshape, plotchar and plotarrow, filled and curved polylines, fillgaps (2026-12-23)

The last visuals of the v6 reference besides strategies. On production since 2026-12-23 (backend redeployed by the user).
The page still draws the text marks (`labels[].mark`), the polyline lines and the bands of an older backend.

- Contract: `plotshape()` and its like are series of type `marks`, one per call: a point per mark, the look in `mark`, marks of bars to come
  in `mark.ahead` (`plot_marks.go`). `polyline.new()` is one series with a `path` (it was a line per polyline, without fill and curve). A band
  has `secondEdge` (points of the second plot only, with `fillgaps`) and its gradient `bandEnd` (the bar after the run).
- Browser: `pineMarkPrimitive.ts` with the geometry in `pineMarkShapes.ts`; the icons moved to `pineIcons.ts`, which labels use too.
  `pineDrawingPrimitive.ts` paints polylines, `pineBandFillPrimitive.ts` follows TradingView's fill step by step.
- Rules measured there are in the lesson "Measured plotshape, plotchar, plotarrow and polyline.new" (`tradingview-parity.md`).
- Compared with TradingView's own painters on two canvases, random inputs at 100, 125, 150 and 200 %: 1200 cases of the twelve shapes, 160 of
  characters, 160 of arrows, 240 of polylines and 720 of fills (one colour, a colour per bar, gradient; with and without `fillgaps`) are
  equal. The fills were compared with all runs of a `fill()` painted together. The chart paints each run by itself: then one random fill in five
  differs, in the smoothing of an edge or by a quarter of a bar where areas of different colours meet at an na bar (KNOWN_ISSUES).
- Three scripts with all of it ran through the real Go handler onto the page: no error, and a tick wrote no indicator series and changed no option.
- Speed: a tick paints a pane once with and without the marks; `PriceChart` renders equally often. Render benchmark, new and old in turns
  on a busy computer: 371 / 374 against 370 / 371 renders for 240 ticks, frames while panning 17 ms (p95) in all four. Go: the answers of the
  benchmark indicators have the same sha256, no benchmark is slower, and FVG allocates 13,900 times instead of 23,900 (points of one colour share it).
- Not built: values in the status line and Style tab rows for the marks (NEXT_TASKS).
- Tests: `pine_marks_test.go`, `pine_drawing_test.go`, `fill_band_test.go`; `tests/chart/{pinePlotMarks,pineDrawing,pineBandFill,
  indicatorDrawingBatch}.test.ts`; `tests/browser/pinePlotShapes.spec.ts` (helpers of the Pine specs are in `pineFixture.ts`).
- Checked on production after the redeploy, signed out, EURUSDm: a script with every kind of mark, one with a filled curve and an arrow line, one
  with `fillgaps` and a gradient, on 15m dark and 5m light. The API answers with `marks`, `path` and `secondEdge`, no page error. Replay there:
  marks stand on their bars; those after the last bar were missing (section at the top).
- Next: strategies.

## Lines, Channels, Pitchforks and Fibonacci like TradingView (2026-12-23)

User: do these two tool groups with the same steps as the earlier ones. All 28 tools of the two menus were compared.

- A level's own text: `fibLevelTexts.ts` places label and text, cuts the line and offers "+ Add text"; the level's row travels as
  `HitResult.level` through `textPrompt.ts`, `SelectionSession` and `TextEditSession` (`FibLevelConfig.text`).
- Handles: `moveAnchor` of each tool. `placePoints` (new, optional in `DrawingAdapter`) lays the last point of a new drawing where the tool
  keeps it: Parallel channel on the first point's bar, Fib wedge on the arc. Channels drawn before keep their picture and are
  brought into that form by their first drag.
- Shift: manifest `angleAnchors`, pairs of "this point turns around that one", for drawing and dragging.
- Click reach: `HitResult.reach`, for the parts that are not hit from 3 px past the edge of the line.
- Settings: rows, checkboxes and colour boxes of every drawing dialog come from `DrawingSettingsFields.tsx` and `.tv-check`.
- Left as it is: TradingView's Fib wedge drifts by a bar while a side is dragged slowly, ours does not; the click area of the Info
  line's card is ~6 px narrower on the right.
- Tests: `tests/drawing/{levelTexts,anchorDrag}.test.ts`, `tests/browser/drawingSettingsUi.spec.ts`. Measured numbers: lessons,
  `tradingview-parity.md`, "Measured Lines, Channels, Pitchforks and Fibonacci in use".
- Checked on production after the deploy (`b7825ad3`): all 28 tools (draw, hover, select, move, settings, delete), channel corner and middle,
  Shift, undo, a level text over a reload. 60 frames per second in every phase; no chart render while drawing, dragging or hovering.

## Twelve browser tests repaired (2026-12-23)

They failed on the user's Windows PC. Only specs changed, the app was right in every case. No assertion was removed or loosened.

- With a local Go API (no database, no MT5 sidecar) six of them passed and six failed: it changed when the data came and what it was,
  not the cause. MT5 itself was not running in that check.
- `settingsDialogs` (5), `studyTools`, `drawingInteractions` "rectangle resize": the phase2 indicators arrive about 0.1 s after the page is
  ready and halve the price pane, so the clicks landed on another pane. The first two use the plain fixture now, the last waits for the panes.
- `multiChartDrawings` (3): only MT5's catalog was routed, the search found production's `FXCM:GBPUSD` first.
- `priceScaleFollow`: the label follows the live quote, which is outside the fixture's scale.
- `drawingIndicatorPane`: the extra compute requests are the read-ahead for other intervals and symbols, not the ticks.
- New: `tests/browser/ownMarket.ts` (`ownMarket`, `ownPhase2Indicators`, `phase2PanesSettled`).
- Checked: the twelve three times each, all six files once in full, and the twelve with an API that does not answer. Moving the dialogs by
  9 px, not storing the tab and cutting the label from the price scale each make the matching test fail.
- KNOWN_ISSUES: the entry about `chartLayoutWorkspace` "dragging a watchlist symbol" is gone. Its cause was the same FXCM GBPUSD; `b3253708` had
  repaired it by choosing the row marked MT5. The whole file passed three times (30 of 30).

### The other eight specs with phase2 (2026-12-23)

- `drawingSettingsUi`, `patternTools`, `mobileDrawing`, `mobileOverlayResponsive`, `mobileReplay`, `desktopOverlayRegression`: own indicators,
  and a wait for their panes, also after each reload.
- `replayFirstDay` (was in KNOWN_ISSUES as intermittent): its wait for 60 candles was already true before the action, and it read the range
  once. It waits for the Replay view now and lets it settle; the three limits are the same. The old failure ("starts at 51") could not be
  reproduced, on today's code or on that of 2026-12-02, so its cause is not proven. The lesson says what to do if it comes back.
- `drawingSnapshotMatrix` (runs only with `DRAWING_VISUAL_MATRIX`) failed at its first picture: the pictures were taken without an API and had
  its error toasts in them; with production's API they got indicators and a live price. It has its own market and no indicators now. All 73
  pictures were taken again and compared with the old ones side by side: same geometry. Besides the new look of the chart since 2026-12-04, the
  arrow marks are visible, Path and Polyline end without a menu, and Pitchfan's fill is one layer of 20 % (the old picture had two).
- Checked: all eight files three times (the matrix with all 73 tools) and once with a dead API; typecheck, lint, build. Three faults put into the
  app on purpose (Replay view not set, 59 bars off, one candle too wide) each make `replayFirstDay` fail.

## Pine tables, labels, gradients, force_overlay and the timeframe field (2026-12-22)

Last visuals of the v6 reference except strategies. On production since 2026-12-22 (backend redeployed by the user). The page still reads
the `dashboard` of an old backend (`legacyIndicatorDashboard.ts`).

- Contract: `result.tables` holds every table with its cells (`table_output.go`; both engines). `dashboard` is gone. Labels carry `size`,
  `align`, `font`, `bold`, `italic`, `yloc` and `mark` (from `plotshape` and its like). A series of type `gradient` follows the band it colours:
  value = price of the top colour, base = price of the bottom colour. `forceOverlay` stands on series, labels and tables. Defaults are not sent.
- Browser: labels and tables are painted on the chart's canvas now, no HTML. `withTextLayer` adds one output per indicator, last, whose
  series carries `PineTextLayer` (labels, then tables). `pineText.ts` has the one table of sizes; `pineLabelShapes.ts` and `pineTableLayout.ts`
  are plain geometry. A table is kept as a picture and painted again only when it or its pane's size changes.
- `indicatorDrawnParts` splits a result: outputs with `force_overlay` are a part `<id>#price` on the price chart and its scale. The legend keeps
  all values. They stay when the script's own pane is collapsed.
- Timeframe: `declaration_inputs.go` adds "Timeframe" and "Wait for timeframe closes" (group "Calculation") when `indicator()` has those
  arguments; keys `indicator.timeframe` and `indicator.timeframe_gaps`. `runtimeMeta` puts the user's values in the declaration.
  The list in the dialog is the chart's own interval menu (`pineTimeframeOptions.ts`).
- Compared with TradingView's own painters on one canvas: 420 random tables are equal to the pixel at 100 % and
  200 %; at odd ratios 158 of 2535 lines of text stand one device pixel off (order of rounding). 1822 of 1846 labels are equal over all styles
  and four ratios; the other 24 are `size.auto` boxes a few pixels wide.
- Text of a cell without `text_color` is Pine's black now, as in the reference (it was white).
- A script with everything in it ran through the real Go handler onto the page. That showed a fault no fixture had: labels at a price
  vanished when the first label of the script was out of view to the left.
- Speed on the same machine, five runs of each version: `PriceChart` renders 370-376 times in 240 ticks before and 372-375 after, frames p95
  16.8 ms both, history pages 50-67 ms both. Go benchmarks: within about 5 % both ways, one batch 13 % faster. A tick or a zoom paints no table again.
- Checked on production after the redeploy, signed out, EURUSDm: a script with two tables, labels, gradient, marks and a forced line on 5m, 15m
  and 4H, hidden and shown; the tooltip of a cell; all 8 built-ins without an error (light theme). 40 s of live ticks, a zoom and a pan made no
  new table picture (frames p95 16.8 ms). With "Timeframe" 1 hour and "Wait for timeframe closes" on a 15m chart, 224 of 225 values equal those
  of the 1h chart; the other one is the forming hour.
- Replay checked on production too, signed in by the user (USDCADm 5m, 2026-12-23): start, three single steps, autoplay and exit with a table,
  labels, a gradient and a forced line. The table shows the Replay bar's time and close and the RSI of the built-in, no label stands
  after the last bar, and the live bar is back after the exit. The test script and its indicator were removed from the account again.
- Found there: labels that move with every new bar, and a page that never says that a script failed. Both fixed, see above.
- The table of ADR 50 SR Pro has the script's own colours now (black at 75 % transparency): pale text on grey on the light theme.
- Not checked on TradingView: the settings dialog itself (guests cannot add an indicator there); it follows the Pine manual.
- Tests: `pine_tables_test.go`, `declaration_inputs_test.go`, `tests/chart/{pineTables,pineLabels,pineBandFill,indicatorOutputMerge}.test.ts`,
  `tests/ui/pineTimeframeOptions.test.ts`, `tests/browser/{pineVisuals,indicatorPaneOrder,indicatorStyleSettings}.spec.ts`.
- Next: see the section above.

## Replay checked on production, five faults fixed (2026-12-22)

User: check what the last report had not, signed in; then "fix hết". The backend part is on production (redeployed by the user).

- Bars of a real session equal the normal chart's, every one of them: AAPLm 1D/4H/1W, EURUSDm 4H, FXCM EURUSD 4H and 1m
  (983, 1252, 364, 1107, 1110 and 2000 compared). Select bar, Random bar, Go to, Next, Previous, Rewind, Restart, Play, speed, Exit work.
- Backend, `numeric()` in `replay/repo.go`: it wrote 1,000,000 as `1e+06`, which pgtype cannot read; the error was dropped, the column
  got NULL and the start failed with 500.
- Backend, `walkReplaySteps` in `replay/runtime_repo.go`: a command of N steps is walked one step at a time, and each step that finds no
  bar jumps to the next one. It added N intervals to the clock before, so every gap cost bars.
- Frontend: Pause draws the running burst to its end in one frame (`finishCandleAnimationRef`). It used to freeze the frame, on purpose,
  since 2026-07-11; the chart then disagreed with the panel, the price of simulated fills and the next step. At 10x a pause can
  therefore show up to nine bars at once: the backend had revealed them already.
- Frontend: a date or a random bar chosen while "Select bar" waits for a click ends the picker (`ReplayTimingMenu`, `ReplayDashboard`).
- Frontend: `ChartArea` asks for the ticker of a replayed chart's symbol. `useMarketData` is off during Replay, so a symbol picked then
  and in no watchlist had no current price in the tab title.
- Checked on production after the redeploy: FXCM EURUSD 1D starts; Forward 10 moves ten bars (Sep 15, Sep 29, Oct 13, Oct 27; AAPLm
  Nov 18 to Dec 3 over Thanksgiving); 10x plays ten daily bars a second; Pause shows the backend's price at 1x and 10x.
- Checked there after the frontend deploy too: Random bar, Go to (forward and back) and "Select date" end the picker; the reason of a
  failed start goes away with the interval and with the symbol (the 500 was faked in the browser, the backend no longer gives one).
- Next: nothing open here.

## Settings dialogs open in the middle (2026-12-22)

User: open the settings dialog in the middle like TradingView.

- Measured there: centred by the tab it opens with, at every opening; over the tabs the upper left corner stays; a tab that would
  leave the window moves it up or left just enough; at most the window's height less 40 px.
- All of it is in `hooks/useDraggableDialog.ts`, so every dialog that can be dragged does the same. `dialogRef` is a callback ref
  now: it places the dialog when it appears and forgets the place when it goes. For focus use `dialogElementRef`.
- Fixed with it: a dialog dragged once opened there again for every other drawing, and a tall tab (Fibonacci) reached 44 px below
  the window with its Ok button.
- Second request, "remember the tab": `hooks/useSettingsTab.ts` keeps the tab clicked last, one for all drawings (Long/Short
  included) and one for all indicators, in localStorage (`tv:settingsTab:drawing`, `:indicator`). Measured: it counts however the
  dialog was closed; a tool without that tab shows its first one and does not change it. The reload was measured with an indicator
  on tradingview.com (key `properties_dialog.active_tab.study`), drawings need a signed-in user there.
- Tests: `tests/ui/draggableDialog.test.ts`, `tests/browser/settingsDialogs.spec.ts`, `tests/browser/indicatorStyleSettings.spec.ts`.
  Next: nothing open here.

## Bars, clock and calendar like TradingView (2026-12-22)

User: fix everything the last report still listed. Frontend and backend are on production (`63c131b1`, redeployed by the user) and
checked there at 15:10 UTC; Replay later the same day, see above.

- `marketfeed.BarClock` (`bar_clock.go`) is the one rule for "which bar holds this price", per feed and class. History
  (`Service.BarClock`, `sessionBarsOf`) and Replay (`replay/aggregation.go`) both use it, so a replayed chart has the bars of the normal
  one. A Replay session stores its clock; one stored without keeps UTC and Monday bars.
- US stocks: 2H/4H and session breaks start at 20:00 New York. FXCM: bars that open during the weekend are not served
  (`weekend.go`, crypto excepted), 1W is built from the days and opens on Sunday 17:00 New York.
- `serverClock.ts`: countdown, bottom clock, market phases and Replay heartbeats use `serverNow()`, from `received_at` of live
  ticks. The PC this was built on runs 50 s slow; before, the market opened 50 s late on screen.
- A US stock's 1D/1W/1M bar is opened by the first regular price (`openingSessionBar`), not by the next history read.
- FXCM forex rests on 25 December (`closedOn` of its session): countdown and "Market closed". OANDA and other FXCM markets do not.
- Two questions, two functions: `tradingSessionFor` (when does it trade) and `sessionBreakSessionFor` (where are the lines).
- Compared with TradingView: AAPL 2H/4H opens and breaks, FX:EURUSD 1H/4H/1D/1W (every bar at the same time, prices a constant
  0.6 pip apart), S&P 500 and AAPL panels with the market open, countdowns to the second.
- Not compared: the panel after 16:00 New York. Next: that one, see NEXT_TASKS.

## Cypher pattern, Sine line, and hits between two bars (2026-12-22)

User: add the two tools of TradingView's Patterns menu that were missing. The group has all 14 now.

- Cypher pattern is one row in `PATTERN_SPECS` (`patternGeometry.ts`) and one manifest line: XABCD's picture, but A-C is |X-C| / |X-A|
  and X-D is |C-D| / |X-C|. Sine line is `tools/plugins/SineLineTool.ts`: the points are its extremes, half a period apart.
- Fixed on the way, for every drawing: the pointer was moved to the nearest bar before the search for a drawing under it, so a
  steep line on wide bars could be missed with the pointer right on it. `hitAt` in `DrawingInteractionManager.ts` is the one
  lookup for hover, press, eraser and right click, and keeps the place between two bars.
- The eraser took a drawing up to 20 px away; now 3 px past its edge like TradingView. `EraseSession.ts` is gone.
- Vietnamese names of the group are the ones of vn.tradingview.com.
- Tests: `tests/drawing/patternTools.test.ts`, "on wide bars a steep line is hit where it is painted" in
  `tests/browser/drawingInteractions.spec.ts`.
- Checked on production after the deploy: all 72 tools of the menus, a steep line found within 8-9 px across on wide bars
  (TradingView 8), the eraser, cursors, reload. No frame over 23 ms while drawing, dragging or hovering.
- Next: nothing open here.

## Rows without a price when a feed's socket does not open (2026-12-22)

User: fix the browser spec that failed in the full suite (`watchlistLateQuoteSort`). It was two faults, neither from the price scale work.

- App: `BackendFeedProvider.readCachedQuotes` ran only for a feed that waited behind another handshake, and dropped its answer when the
  socket had closed meanwhile. With refused sockets all ten rows stayed at "—" although `/<feed>/ticks` had answered. It now also runs when
  a socket closes without having opened, once per socket, and the answer counts unless the feed was disconnected.
- Measured on the dev server with production's API, which refuses sockets from that port: 0 of 10 rows had a price before, 10 of 10 after,
  three runs each. A page whose sockets open sends the same requests as before.
- Checked on production with a stream address the API refuses: 10 of 10 rows after 5 s, read again at every attempt (1, 2, 5, 10, 30 s
  apart).
- Spec: it brings its own catalog, quotes and bars. It passes at a weekend, on Monday 00:10 UTC and at Christmas, and still fails when the
  sort stops following the quotes.
- Next: nothing open here.

## Drawings follow a price scale that moves by itself (2026-12-22)

User: fix the fault found in the production check. Frontend only, no backend change.

- Fault: a price scale also moves without input: a tick makes a new high or low, an overlay is hidden or shown, a result arrives. The
  drawing canvas listened to input, time range and size only, so every drawing (in indicator panes too) stayed at its old pixels, at a wrong
  price, until the next pan, zoom or click. The current price label waited for the next tick when an overlay was hidden.
- Fix: `priceScaleEvents.ts`. A primitive without a picture in every pane compares the pane's scales in each chart paint and
  `subscribeChartViewportEvents` reports "scale" to every overlay. It runs after the chart's paint in the same frame, so nothing trails.
- `projectOverlays` in `PriceChart.tsx` and the render loop of the drawings skip it when they are on that scale already (after a pan).
- Measured before and after: same renders and paints at rest, for ticks on the same scale, 40-step pan and 10 wheel zooms.
  Ten ticks with new highs paint the drawings 20 times (price pane, then the indicator's pane) instead of never.
- Tests: `tests/browser/priceScaleFollow.spec.ts`, `tests/drawing/{viewportEvents,canvasRendererCache}.test.ts`.
- Checked on production with live EURUSD, every painted frame, a line drawn on a plot at a fixed price: hide, show and hide an overlay
  (row 287, 359, 287, 359, line and plot together, the label with them); 19 moves of an indicator pane's scale by real ticks
  in 24 s, the line never more than the 1-2 px off that it had when drawn. No page error.
- Next: nothing open here.

## Pine backgrounds, bar colours, candles and bars (2026-12-22)

Second part of the request below. On production since 2026-12-22 (backend rebuilt by the user) and checked there.

- Contract: `bgcolor` is a series of type `background` and `barcolor` one of type `barcolor` (a point with a colour per bar, value 0).
  `plotcandle` / `plotbar` are four series that follow each other (`part`: open, high, low, close) of type `candles` / `bars`, because
  TradingView makes four plots of them too: column packing, window trimming, Replay and prefix reuse needed no change.
  The open has the border's colour, the high the wick's, the close the body's.
- Go: `colorBars` and `plotBars` in `builtins_plot.go`, `markSeries` in `stateful_output.go`. They are recorded like plots, so offset,
  show_last, display and Style overrides are the same code.
- Browser: `renderedIndicatorSeries` joins the four parts into one native candle or bar series and leaves `barcolor` out.
  `barColors.ts` finds a bar's colour and which bars changed. `timeStrips.ts` paints strips for `bgcolor` and the US sessions.
- The results memos in `PriceChart` stand above the candle write now, so a switch writes the candles once, in their colours.
- Checked with the real runtime on live EURUSD (interval switches, ticks), a mocked Replay stream, both themes. Render benchmark
  three runs each before and after: equal within noise.
- Not checked on TradingView: that `barcolor` also colours wick and border, which script wins when two colour the same bar.
- Tests: `pine_marks_test.go`, `tests/chart/pineMarks.test.ts`, `tests/browser/pineMarks.spec.ts`.
- Production check on 900 live EURUSD 15m bars: `plotcandle` equals Heikin Ashi worked out by hand (0 wrong of 3600), `barcolor` has the
  right colour on every bar, `bgcolor` the right number of bars, `plotbar` its last 50; Replay cutoff, v4 transparency, arguments read
  once per bar; 170-350 ms per request. On the page: both themes, 1m/5m/15m, ticks, hide and
  show, all 8 built-in indicators, no page error. The text cursor of a line is right there too (hand on the line, text on rows 1-23).
- Found there, older than this change: drawings stayed at a wrong price when the scale moved by itself. Fixed, see the section above.
- Pending by the user's decision: strategies, libraries, other symbols, lower timeframes, rollback per tick (NEXT_TASKS).
- Tables with cells and label sizes: done, see the first section.

## Every drawing tool on production, renders and frame times (2026-12-22)

User: when all is done, try every tool on production and measure performance and renders. Signed out, separate browser, everything deleted.

- 71 tools of the toolbar's menus: created, hovered, selected, dragged, every settings tab opened, deleted; also the cursors, Image,
  Emoji, "+ Add text", the 1m detail of the volume profiles and a reload. All work.
- Found and fixed: a right click that ended a Path or Polyline also opened the chart's menu, and Escape threw the points away.
  Now as on TradingView: with a tool in hand a right click never opens a menu; both keep a Path or Polyline of two
  points or more (selected after a right click, not after Escape). `endCreation` in `DrawingInteractionManager.ts`.
- Renders: `DrawingLayer` renders 3 times for a new line and never for a drag, hover, pan or tick. `ChartArea` and
  `PriceChart` render about once a second because the last bar changes, with or without drawings. The catalog is read once;
  the renders every 4 s on the local page came from its retries without a backend.
- Processor time of the whole page: 1.2 % at rest, 1.7 % with 30 drawings, 3-4 % while dragging or hovering, 7 % while panning.
- Frames: none over 18.4 ms and no long task for 7 tools; at a quarter of the CPU speed p95 18 ms, single frames up to 72 ms.

## Text on lines and shapes, "+ Add text" (2026-12-22)

User: fix every remaining difference of the drawing tools. This was the last one of the list.

- One module, `tools/plugins/attachedText.ts`: place, wrap and paint the text of every line, channel and shape. A tool only says
  where its text goes (`TextPlacement`). `shapeTextLayout.ts`, `drawingOverlayTargets.ts` and the DOM buttons are gone.
- "+ Add text" is painted on the canvas for a hovered, selected drawing without text (`renderer/textPrompt.ts`; manifest
  `chartText`): Trend line, Ray, Extended line, Arrow, Info line, Horizontal and Vertical line, Rectangle, Circle, Ellipse.
- A click on the text of a selected drawing opens the editor on the same pixels as the painted text, a drag moves the drawing.
  Enter is a new line; Escape or a click elsewhere keeps the text. That click also does its normal work (deselect, pan,
  drag); only a new Text tool still swallows it. The floating toolbar stays while typing.
- The edge of a text's click area belongs to what is under it (`isOnText`): measured with one pixel steps on level and sloping lines.
- Not copied: after a click on another drawing TradingView leaves the first one selected, ours selects the clicked one.
- The text of price labels is edited in Settings only, like TradingView.
- Compared with TradingView's library: 386 text positions, prompt and editor for six tools, editor against canvas text for
  ten font sizes.
- Tests: `tests/drawing/{attachedText,chartText}.test.ts`, three specs in `tests/browser/drawingInteractions.spec.ts`.

## Pine runtime follows the v6 reference (2026-12-22)

User: read the whole v6 reference and extend the runtime, in shared code, without rules per indicator, keep it fast, test it
well. On production since 2026-12-22 and checked there: v6 scripts on 240 live bars, and self-calling functions, endless loops and
huge arrays end with a message while the API goes on.

- Built-ins: `pineBuiltins` is built from the tables in `builtins_*.go`. An entry is the parameter list as in the reference
  (`"source length?"`) and one function; arguments, names, defaults and overloads are matched once per call site
  (`stateful_builtins.go`). A new function is one entry.
- Engine: `needsVirtualMachine` (`engine_choice.go`) walks the syntax tree and names the first thing the vector evaluator does not
  calculate like Pine; everything else runs there, and what it cannot read falls back to the VM. When the vector evaluator
  learns something, extend its tables there and compare both engines (`onVirtualMachine` in the tests).
- Limits: `limits.go`. 100,000 elements per collection (TradingView's), 40,960 characters per string, 100,000 loop turns, 100 nested calls,
  500 nested parentheses. Code that can take long inside one function asks `vm.late()`.
- Checked: values of the 8 built-ins equal the released version's (3,000 bars; only MACD's width default differs, 2 -> 1); speed
  equal within noise (900 and 5,000 bars); all 407 example scripts of the reference without a panic or a run over 300 ms.
- Not checked on TradingView: windows with fewer bars than their length, functions called on some bars only, the default
  colours of plots without `color`, `bar_index` with `calc_bars_count`. They follow the text of the reference.
- Tests: `pine_reference_test.go` (names of the reference), `pine_language_test.go`, `pine_library_test.go`, `pine_drawing_test.go`, `pine_inputs_test.go`,
  `engine_choice_test.go`, `limits_test.go`.

## US stock candles, session colours, FXCM warm-up (2026-12-22)

User: fix what the last report still listed as different from TradingView. **Backend changed: redeploy needed.**

- Go: `brokerfeed/stock_days.go` folds the feed's 30m bars of 09:30-16:00 New York into 1D/1W/1M for US stocks (NYSE calendar in
  `us_sessions.go`). Bar times stay the broker's, so drawings keep their dates. All history hooks go through it. Newest sessions
  answer at once, older ones fill in behind (`refreshPending`), 2019 to now is ~7 pages.
- Checked against tradingview.com with production's bars, 300 days: AAPL's open differs by 0.05% on average (broker D1 0.41%), TSLA
  0.04% (0.67%). KO only trades the regular session, so nothing changed there. Closes stay 0.2-0.3% off: the broker's price.
- Go: the warmer also runs for FXCM (`FXCM_HISTORY_WARM_ENABLED`, default true). `waitMs` on forex 2H/4H now really waits (it looked
  at the 4H key while the 1H bars were being read).
- Browser: `extendedHours.ts` + `extendedHoursPrimitive.ts` paint the backgrounds; `panePrimitives.ts` is the per-pane bookkeeping
  shared with session breaks. `barWithTick` keeps off-hours ticks out of a stock's 1D/1W/1M bar. `lastMarketClose` ends the
  countdown. `preferredStreamSymbol` picks the first symbol of a new profile.
- Before the redeploy the page works with the old API: today's stock candle still starts in pre-market, no longer moves with it.
- Tests: `stock_days_test.go`, `warmer_test.go`, `tests/chart/{extendedHours,countdown,feedLiveCandles,marketSymbols}.test.ts`,
  `tests/browser/symbolDetails.spec.ts`.

## Anchored VWAP, volume profiles and Regression trend (2026-12-22)

User: the Volume-based group should be TradingView's. Measured on the charting library demo; it has no Anchored volume
profile, so that tool follows its published options and the Fixed range one.

- One table per tool in `types/studyTools.ts`: defaults, limits, dialog rows. The drawing stores only changed values in
  `study`. `StudyFields.tsx` draws both tabs from the table; codec, templates and defaults read the same one.
- The tools read the chart's bars live (`data/drawingBars.ts`, bound to the chart's time projector on each paint), so
  they follow new bars, a moved anchor and the timeframe. `dataSnapshot` only fills in while the anchor is not loaded.
- Regression trend was never calculated again after a drag; it is now, and its handles sit on the base line.
- Profile volume comes from the finest timeframe with fewer than 5000 bars (`data/profileDetail.ts`, memory only). A chart bar
  whose detail does not add up to its volume within 1% keeps its own. The tick ring in `marketDataStore` is gone.
- Fixed range starts with 24 rows / 70%. The old 1000 / 100% were one account's saved settings; drawings with exactly
  that pair move too (`legacyProfileValues`).
- Moving: `bodyDrag: false` for VWAP lines (they scroll the chart), profiles move in time only.
- Tests: `tests/drawing/{studyTools,studyDrawings,volumeProfile,drawingBars,profileDetail}.test.ts`, `tests/browser/studyTools.spec.ts`.

## US stocks outside the regular session, and what else still differed (2026-12-22)

User: fix the four differences listed in the last report. Measured on TradingView signed out during pre-market.

- One quote, two prices: `quote.last` stays live, `quote.regular` is the finished session. Lists read `listedQuote`, never
  `last` directly; alerts, orders and intraday charts must keep `last`. A reference read during the session is asked for
  again after the close (`referenceMissesClose`) and keeps its base meanwhile.
- The intraday price label was right already: TradingView has no second label when its chart shows extended hours, and
  Exness bars run through the night. Only 1D and longer changed.
- Panel days: one source per feed (`detailPlan`: 4H or 30m pages for MT5, 1D for FXCM/Binance). A page is published as soon as it
  is there; `complete` tells the sections whether the oldest day may be missing.
- Checked: panel against TradingView for 4 symbols (performance within 0.12 points), seasonals of 3 years for AAPL, XAUUSD
  and USDJPY, phases by moving the page's clock, both themes, Vietnamese. Post-market itself was not on screen.
- Tests: `tests/watchlist/{dailyChange,symbolDetails}.test.ts`, `tests/browser/symbolDetails.spec.ts` (own stream and catalog).
- Next: nothing open here; optional follow-ups are in NEXT_TASKS. No backend change, no redeploy.

## First click after opening the page (2026-12-22)

User: fix what the last report left open (slow first click, one failure of `indicatorAdd`, Google sign-in untested).

- First click: reading ahead began 1.2-4 s after the chart, and each step waited 250 ms again. Now the symbol the page opens on
  starts when its own plots are drawn (`readAheadDelay` returns 0 for it, `whenChartAtRest`); symbols opened later still rest
  first, so walking a watchlist does not load the server. `whenIdle` remembers the last input of the page.
- Older bars under way survive a click on another range (`keepPages` in `prepareRangeHistory`).
- `rangeResolutions.ts` keeps one start per range and exchange day. One per range let a neighbour on another day (closed market,
  no quote) replace the start of the chart's own symbol.
- Cost: 46 instead of 24 requests in the first 2 s, 48-50 instead of 58-59 after 12 s; long frames at a quarter of the CPU speed did not increase.
- `indicatorAdd`: a fault of the spec. The chart keeps the old plots for at most 700 ms (`SWITCH_HOLD_MS`), the spec looked for
  them after that on a busy machine. It fails every time with an 800 ms pause and now looks at 200 ms of the page's clock.
- Production, 1 s after opening: All 230 to 26 ms, 6M 406 to 35, a new symbol 275 to 30. A click in the very first moment
  still needs the server (All 130-226 ms, new symbols ~0.3 s).
- Google sign-in with Firebase 13.5.1 works on production: the user signed out and in again (2026-12-22), the account's layout
  and drawings came back, the session survived a reload, and no account request failed. The console lines "Cross-Origin-Opener-Policy
  policy would block the window.closed call" come from Google's own page, which only reports; ours is `same-origin-allow-popups`.
- At 11:56 UTC production answered 502 for about 5 s (most likely a backend restart) and failed two spec runs.

## Settings dialog of drawings was too narrow (2026-12-22)

User report from production: the settings of Trendline were broken. Caused by `6629b045` (Patterns), which let a long
title widen the dialog with `width: max-content` and a `min-w-[…]`; the unlayered `.platform-dialog { min-width: 0 }` beat it.

- Fix: `md:min-w-[…]!` in `ObjectSettingsDialog.tsx`. Phones keep the sheet layout.
- Checked: every tab of the 69 tools in the six tool menus on screen, none narrower than 380 px; both themes for Trendline.
  Not opened: Image and Emoji.
- The toolbar's Templates, Font size and More menus share a `relative` box with their button now.

## Symbol details: the differences left to TradingView (2026-12-22)

User: fix what still differs from TradingView. Measured there signed out, then compared side by side with live prices.

- Stock sessions: `stockPhase.ts` + `OffHours` in `SymbolDetails.tsx`. All six states were checked by moving the page's clock.
- Trading days: `detailPlan` picks the intraday bars, `historyDays` joins broker days < last year < newest days. The panel
  shows no numbers until the first year read ends (~1 s), so wrong ones never flash.
- Notes: per note id with null for a deleted one; see ARCHITECTURE.md. Tested with two browsers, a fake Firebase user and
  a temporary Go server around `settings.ApplyPatch`: add on both, delete, reload, old list format. Not with a real account.
- FXCM volume left alone on purpose: TradingView counts every Thursday (and a few other days) exactly twice; ours equals
  the sum of FXCM's own 1H and 15m bars. See KNOWN_ISSUES.
- Tests: `tests/watchlist/symbolDetails.test.ts`, `tests/browser/symbolDetails.spec.ts`, `settings/model_test.go`. The panel also
  reads `4H limit=1249` or `30m` on MT5 symbols; specs that count history reads must skip them.

## Pine scripts with two timeframes, FVG on a higher timeframe (2026-12-22)

Two faults in the Go Pine runtime, reproduced with failing tests first. Redeployed and checked on production (2026-12-22).

- Vector engine: `securityTimeframe.contextFor` computes only the assignments an expression needs (`assignmentsNeededBy`,
  walked backwards from the call) and keeps each result by its position in the script, so later calls reuse it even
  when the variable was reassigned in between. The stateful VM had `statefulStatementsFor` for this already.
- Stateful VM: `missingSecurityValue` gives chart bars before the timeframe's first complete bar na, or false for a
  bool in Pine v6 (v5 keeps na). Also per item of a tuple.
- Checked: old and new engine give the same bytes for the 8 built-ins and for scripts with several calls,
  reassigned variables, nested calls and self references; benchmarks unchanged within noise, ADR allocates less.
- Then, on the user's word: request.security inside expressions (`withSecurityValues` swaps each call for a variable that
  holds its value; `failed` keeps an error until the value is used), v6 bool history (`valueBack`) and
  `timeframe.period` (`pineTimeframePeriod`, one function for both engines).
- Tests: `runtime_reuse_test.go`, `request_security_causality_test.go`, `builtin_runtime_test.go`.

## Magnet and the mode buttons of the drawing toolbar (2026-12-22)

User: the Magnet menu should be TradingView's too. Measured on the charting library demo (snapping, crosshair) and on
tradingview.com signed out (menus, icons, both themes).

- Rule in one function, `snapPointToMagnet` (`OhlcMagnetSnap.ts`): values of the bar under the pointer, nearest straight up or
  down, weak within 50 px. The chart hands out `indicatorValuesAt(time)`, a stable reader that searches one bar.
- Snapped: every click of a creation (brush: the first point only) and every dragged point; not a whole drawing moved.
- Crosshair on the caught point: a bubbling `mousemove` on `window`, after the chart placed it. With a button pressed
  the chart gets no mouse moves, so `leadsCrosshair` moves it (it stood still during strokes before).
- Toolbar: `RailIcons.tsx` (28px grid), `tv-inset-toggle` (inverted plate), `tv-rail-arrow`, `ToolbarFlyoutMenu`.
- Not copied: TradingView's blue hint card the first time the magnet is switched on; Remove's own menu.

## Arrows, and how every drawing is hovered, dragged and clicked (2026-12-22)

User: the Arrows section did not look like TradingView; then "fix all the errors" seen on the way. Measured on the
charting library demo (its canvas calls, pixels and cursors), then rebuilt in the shared code, not per tool.

- Arrows: Arrow marker is TradingView's filled wedge again with its label; Arrow marks have own glyph, small ring and
  label places; four own icons. Arrow heads of lines, Path, Brush and curves share one size rule (`pathEnds`).
- Hover: any drawing shows its own handles with a 1 px ring, nothing else changes; the handle under the pointer gets
  a halo and can be dragged at once. `collectHandles` reads them from the tool's own painter.
- Creation: which handles show after each click is adapter data (`previewHandles`, `previewPoints`).
- Ellipse and Rotated rectangle are one tool with two outlines (`plugins/axisShape.ts`): two clicks for the middle axis,
  a third for half the width. Stored ellipses are migrated by shape; stored rotated rectangles keep their old meaning
  (`widthOrigin` absent).
- Click zones (`HitTestEngine`): a mouse hits a line 3 px past its edge and a handle within 7 px; a finger keeps 20 px.
  A fill is not clickable, so the chart can be panned under a shape. Exception, as on TradingView: once a Rectangle,
  Circle or Ellipse is selected its whole inside drags it (`isInside`), over anything else drawn there.
- Adapters must return the true distance to what they paint (0 inside a box): the engine applies the reach.
- Not copied: labels of Fib and Gann levels are clickable on TradingView.
- Tests: `tests/drawing/{arrowTools,axisShapes,clickZones,hoverHandles}.test.ts` on `canvasRecorder.ts`; 5 matrix images.

## Symbol details under the watchlist (2026-12-22)

User: clone TradingView's details panel below the watchlist, without "Browse community posts" and without anything that
has no real data. Measured on tradingview.com, then built from our own quotes and bars.

- `components/symbolDetails` draws, `services/symbolDetails` computes (pure, unit tested), `SidebarSplit` holds the
  two halves. Data flow and storage: ARCHITECTURE.md, "Desktop UI shell". Measured rules: lessons, `tradingview-parity.md`.
- Left out, also in the "…" menu: news, key stats, earnings, dividends, financials, analysts, bonds, profile and
  the other company data. No feed has them.
- The watchlist is half as high now, so it scrolls to the chart's symbol and to a row just added
  (`watchlist/revealRow.ts`; the first rule is measured, the second is ours: the add needs an account there).
- Fixed on the way: the document localizer stopped at the first opted-out last child, so labels after it stayed English.
- Tests: `tests/watchlist/symbolDetails.test.ts`, `tests/browser/symbolDetails.spec.ts`. The panel reads 120 hourly bars by
  itself; specs that count 1H reads must skip `limit=120`.

## Patterns group like TradingView (2026-12-22)

User: check each of the 12 Patterns tools against TradingView, stop needless re-renders, share the code,
check the icons too. Measured on the charting library demo by recording its canvas calls, then rebuilt.

- One table (`tools/plugins/patternGeometry.ts`, `PATTERN_SPECS`) says which legs, connectors, fills, names
  and ratios a tool has; `LabeledPatternTools.ts` registers all ten from one factory. Cycles share
  `repeatingGeometry.ts`; labels are `patternLabels.ts`. Defaults, menu order and names, dialog rows
  (`patternSettings`) and toolbar buttons are manifest data. Nothing asks for a tool id.
- Wrong before: colours, no fills on XABCD / Head and shoulders / Triangle, no ratio connectors, plain names
  instead of boxes, an own "AB=CD" badge, one Elliott label style (TradingView: 15 degrees), Time cycles only
  to the right and without fill, one icon for all tools.
- Creation: the picture is complete from the second point, the point under the pointer has no handle, and
  Elliott names it only after the click (`previewPoints`, `previewHidesLiveHandle`, `_creation`).
- Stored drawings: patterns saved before keep their unfilled look (Background off, colour ready). New
  optional fields `elliottDegree` and `elliottShowWave`; no schema bump.
- Renders: creating, dragging and hovering never re-render `DrawingLayer`; only the OHLC line (`ChartHud`)
  follows the bar. Unchanged by this work; paint stays below 1 ms on average with the added fills and labels.
- Kept on purpose: parallel Triangle lines keep their legs (TradingView draws nothing), a flat leg shows no
  ratio (TradingView: NaN).
- Tests: `tests/drawing/patternTools.test.ts` holds the measured numbers, `tests/browser/patternTools.spec.ts`
  the menu and dialogs; 12 matrix images regenerated.

## Position labels, price badges, crosshair while dragging (2026-12-22)

User screenshot (USDCADm 1W, two tiny Long positions, "Always show stats"): labels and price badges on
top of each other. Measured on TradingView's charting library demo, then copied.

- Stats labels: gap 0 to the box (ours had 12 px, 26 px when narrow), 14 px only on a narrow box, height
  by font size, painted middle, stop, target. On a box of a few pixels they still cover each other partly;
  TradingView's do the same.
- Price badges: drawings queue them with `drawPriceBadge`; `CanvasRenderer` places all of a frame at once
  (`renderer/priceAxisBadges.ts`). The last-price label is fixed; its position comes from `priceMarkerStore`
  in the chart context. A selected drawing's badge keeps its price.
- Three browser tests failed before this work and are fixed ("fix" from the user):
  - "all cursor tools": a real fault. `setCrosshairPosition` fires no event, so the OHLC line and the
    legends kept the old bar during every drawing drag. All gestures now use `moveCrosshair`
    (`crosshairSynchronization.ts`).
  - The two alert menu tests: the fixture page has no symbol without an API. The spec now routes a catalog.
- Dragging into the empty space right of the last candle left the vertical line on the last candle.
  `moveCrosshair` now hands the pointer to the pane there (synthetic `mouseenter`); measured on the dev
  server for mouse, touch, the Demonstration stroke and an indicator pane: within 2 px of the pointer.
- Checks: unit tests (drawing 411, chart 496, ui + architecture + position 176), 80 browser tests of the
  drawing, alert, layout, multi-chart and mobile specs without a backend, lint, typecheck, build.
- Production after 48f3726c (guest, USDCADm 1W, two tiny Longs with stats): all six price badges readable side
  by side above the last price, Target and Stop of both positions readable; a dragged line keeps the
  crosshair within 2 px of the pointer over the bars and right of the last one, and the OHLC line follows.
  Also measured there (AUDJPYm 15m): the Demonstration stroke, a line dragged in the Better RSI pane and a
  touch drag at phone size. All within 3 px (the line snaps to the bar), over the bars and right of them.

## Newest packages, Rust React Compiler, everything a click needs read ahead (2026-12-22)

User: backend redeployed; remove the `time-navigation/resolve` wait; fix the 1m/5m read-ahead; upgrade
the frontend packages; switch the React Compiler to the Rust version and drop Babel ("chậm lắm"); then
"reproduce and fix" for symbols that were read ahead and still took 81-131 ms.

- Outage: the first push of the upgrade (761fa314, ee90d956) broke production for about 11 minutes
  (09:08-09:20 UTC, "This page couldn't load"): two copies of `@firebase/app` in the lockfile, and no local build
  has Firebase configured. Reverted in 51df4f32, back with the fix in 27f42626. `tools/check-firebase-app.mjs`
  (`prebuild`) now stops such a build, on Vercel too.
- Symbols (f3afef6c), two causes. The view can show more bars than a first window (900); the click asked for the
  older ones, the read-ahead did not: both now use `prepareWideWindow`. And `pruneFlatCandleSeries` threw away the
  short series (under 900 bars) of other symbols at every write of a 900-bar series; they now stay within 48
  series / 20,000 bars. Not the cause: the 24-series limit, which evicted nothing here.
- `whenIdle` keeps listening until the main thread is free: a hand that moves again cancels the read.
- Ranges (13094c44): `ChartTimeToolbar` reads every range start when the chart opens (`resolveStarts`), so a
  click asks for candles at once. `newestSeen` keeps "today" when the chart sits on weekly bars.
- Favourites (13094c44): one effect in `useMarketData` reads the favourite intervals nearest first, only
  while pointer, wheel and keys are quiet (`services/whenIdle.ts`); a click joins the running read.
- Packages (27f42626): Next 16.5.3, lightweight-charts 5.4.0, Firebase 13.5.1 / Admin 14.7.0, ky 2.3.0,
  Playwright 1.66.1, ESLint 10.17.0, TypeScript native 7.1.2, PostCSS 8.5.35, React types 19.3.4.
  `@types/node` is 24.x, not 26: it follows the Node major that runs the app. 0 audit findings.
  `tools/chart-time-scale-loader.cjs` was ported to 5.4.0 (all 50 dev and 46 production replacements).
- React Compiler (27f42626): `experimental.turbopackRustReactCompiler`, `babel-plugin-react-compiler` removed.
  Compile step 22.6 s to 5.2-8.5 s, whole build 48 s to 27-37 s, same bundle size. The Rust port skipped
  `DrawingLayer` without a word; `positionCreationOptions` is now a module function and it compiles again,
  as does `RowActions` in `ObjectTreePanel`, which Babel skipped too. 435 of 435 functions compile.
  `react-compiler-report.cjs` now reads the build itself.
- The option is experimental in Next: run the report after every Next upgrade.
- `playwright.config.ts`: with `CHART_SWITCH_BENCHMARK=live`, `goto("/")` opens production, not port 3000.
- Checks: 1,452 unit tests, typecheck, lint, CI; 39 browser runs on the build (13 specs three times). `indicatorAdd` failed once in
  a long mixed run and passed the next 57 times; cause: see "First click after opening the page".
- Production: opened 3 of 3 after f3afef6c, 14 live specs passed; numbers in CHART_SWITCH_BENCHMARK.md. Google sign-in with
  the new Firebase was tried later the same day and works.

## Exact zoom back, faster indicators, fewer round trips (2026-12-22)

User: zooming out and back in did not return to the same view; fix every limitation of the stress-test
report; the server spends ~110 ms reading warm-up bars and 200-250 ms running 8 indicators.
Backend redeployed by the user on 2026-12-22: 8 indicators of a new symbol answer in 197-261 ms
(67-123 ms of it running scripts, 1-2 ms preparing bars; without `contextBars` 303-526 ms).

- Zoom: a wheel step multiplied the bar spacing by 1.1 and the step back by 0.9 (5 steps out and in:
  6 px became 5.71). `tools/chart-time-scale-loader.cjs` patches it to `1.1 ** step` in the dev and the
  minified build of the library.
- Pine runtime: names, operators, calls and regular expressions are resolved once per program, not per
  bar; `request.security` runs only the statements its expression depends on (`stateful_slice.go`) and
  shares one context per timeframe (`securityTimeframe`); trading periods are found once per bar list
  (`periodStarts`). 531 recorded results are identical to the old engine's.
- Reads ahead on the server: `/history?contextBars=N` makes the server read the bars indicators need
  before the answer, and the higher timeframes scripts asked for lately, while the answer travels
  (`Handler.PrepareHistoryContext`). A computation joins a read that is running. The warmer also loads
  800 daily bars per symbol, and an older page that touches the latest window extends its coverage.
- Browser: a range picked cold asks for its older bars beside the latest window
  (`pageBesideLatestWindow`), another symbol's range uses its live quote as "now", a chart at rest for
  4 s reads every range, and all 8 neighbour rows get their plots. Reading ahead waits until pointer,
  wheel and keys have been quiet for 250 ms.
- Rapid symbol / interval clicks: when the page cannot follow (picks within 125 ms, or the last switch
  took over 33 ms) a click only marks the row; the newest pick redraws the chart after that paint.
- The 838 ms stall did not come back in about 20 runs. No task of the app used more than ~30 ms of
  processor time, and the old build showed frames of 929 and 3,615 ms with under 170 ms of script in
  them: the test computer was busy. Nothing in the app was changed for it.
- Found, not fixed: Pine scripts that ask a lower and then a higher timeframe in separate
  `request.security` calls fail (see KNOWN_ISSUES).
- Numbers: `CHART_SWITCH_BENCHMARK.md`. Checks: 1,397 unit tests, all Go tests, 45 + 30 range and burst
  runs, 42 zoom runs, 132 other browser specs, `watchlistLateQuoteSort` 8/8 on port 3000.

## Two pages no longer overwrite each other's layouts (2026-12-22)

A page left open on another device saved its old copy of a layout over a newer one when it switched
layouts, saved or set a default, and opened old copies (which also deleted newer indicators).

- Opening, saving and "set default" first read `GET /layouts`. The open layout is saved as a three-way
  merge (`store/layoutMerge.ts`): base = the version the chart was loaded from (`layoutBasesAtom`),
  local = the chart, server = the stored version. Indicators merge by id and panes by slot; the rest
  key by key. The same item changed on both pages keeps the version of the page that saves last.
- `PUT /layouts/:id` takes `baseUpdatedAt` and answers 409 when the layout was saved since; the page then
  reads again and merges again. No migration. Backend redeployed by the user on 2026-12-22.
- Reads and writes of the list run one after another (`queueLayoutRequest`). A failed autosave stays in
  `unsavedLayoutsAtom` and is sent again the next time a layout is opened; F5 loses it, as before.
- Picking a layout that is open in another chart tab no longer drops that tab's unsaved changes.
- A layout deleted elsewhere cannot be opened or saved back; the message says so.
- Switching layouts without a change writes nothing. Opening now waits for one request.
- Tests: `tests/chart/savedLayoutReload.test.ts` (two pages on one fake server), `layouts/handler_test.go`.
  The SQL runs in CI only (no Postgres here): `ci.yml` now sets `LAYOUTS_INTEGRATION_DATABASE_URL`; passed.
- Production after 986ae14f, signed in, two pages with temporary layouts: an outdated write got 409 and
  changed nothing; RSI saved on one page and MACD on the stale one were both kept and shown; an interval
  change survived the other page leaving the layout. Temporary layouts, lists and indicators were removed.

## Render stress test, read-ahead, drawing cost (2026-12-22)

User: the chart still hitches when picking symbols, intervals and All/5Y/1Y quickly; asked whether the
drawing layer can be split from the chart library, and to speed up the first pick of a symbol.

- Test: `tests/browser/chartStress.spec.ts` (opt-in, 87 drawings, 8 indicators, optional CPU throttle).
  How to run and all numbers: `CHART_SWITCH_BENCHMARK.md`.
- Hover: `CanvasRenderer` keeps a `StillScene`. When only the highlight changes, the drawings come from
  one cached layer. Hit tests reuse the bounding boxes of the painted scene (`hitBounds`).
- Paint: `renderer/frameGeometry.ts` (`withGeometryFrame`, `oncePerFrame`) projects a drawing once per
  paint. `readGannConfig`, regression, volume profile, VWAP and label texts are cached.
- Bug fixed: the candle subscriber in `DrawingLayer` used the drawings of the last render. On a symbol
  switch it checked the old symbol's positions against the new candles and saved every drawing again.
- Date ranges: `rangeWarmup.ts` reads the range under the pointer first, then its neighbours, one at a
  time. A click joins the running read (`prepareRangeHistory` is serial per series).
- Symbols / intervals: `useChartPickWarmup` (hover, touch) and `useNeighbourWarmup` (1.2 s at rest: the
  8 nearest watchlist rows with their plots, one after the other, aborted on any switch).
- Backend: `waitMs` on `/history` (`AwaitHistoryFill`). Go tests only; not measured on production yet.
- Splitting the layer was measured and rejected: without any drawings, dragging on a CPU four times slower
  still loses 0.8-1.6 s of frames, and coordinates come from the library on the main thread, so a
  worker would paint drawings a frame behind the candles.
- One 838 ms stall in the first range picks at a quarter of the CPU speed: see the section above.
- Production after 320dc82d (guest): `dateRangeHover.spec.ts` passes and symbols read ahead show in 14-20 ms.
  A range clicked at once, without resting the pointer, still takes 84-402 ms there.
- Checks: unit tests, Go tests of the two packages, 33 date range runs, 86 drawing / layout / history
  specs, screenshots of cached and full paints equal within 2/255 per channel.

## Signed-in drawings on every chart of a layout (2026-12-22)

The load race below was tested on production with the user's account: a temporary chart tab with two
AUDJPYm charts, the real drawing list delayed by 5 s in the page. Lines drawn, moved, deleted and undone
while the list loaded were kept, also after F5 right after drawing. Three other faults came out:

- Only the active chart's symbol was read from the server. With an empty browser cache a chart that is
  not selected showed no drawings until it was clicked. `ChartLayoutWorkspace` now loads the symbols of
  all visible charts once the workspace is ready.
- `acknowledgeDrawingBatch` updated the active chart only. After switching charts during the 0.8 s save
  delay the drawing kept no (or an old) server revision: the next edit got a 409, and a drawing without
  one is uploaded again after being deleted on another device. It now updates each symbol's cache.
- A list that arrived after signing out was written into the cleared cache (found by a unit test).
- `DrawingLoadGuard` is per symbol and each list request tracks its own unlisted edits, because several
  symbols now load at once.
- Tests: `tests/drawing/{drawingLoadRace,drawingLoadGuard}.test.ts`. There is no signed-in browser fixture,
  so the effect in `ChartLayoutWorkspace` is checked on production only.
- Production after 188e73fd, signed in, charts AUDJPYm (not selected) and EURUSDm: with the AUDJPYm cache
  removed the chart shows its lines after F5 without a click, and a line drawn just before switching
  charts has its server revision. Test lines and the test tab were removed.
- Sign-out on production, same build: 8 drawing lists (USDCADm 30 rows, CHFJPYm 22, EURAUDm 22, BTCUSDT.P 1)
  delivered 12 s after signing out. None was written to the cache, also not after F5 as a guest.
- Signed in again: the server has the same drawings, tabs and the 4-chart layout came back, also after F5.
  A chart tab without a saved layout keeps the watchlist of the tab shown before it (by design).
- Frontend only.

## Drawings stay with their chart (2026-12-22)

User asked for a stress test of drawing and selecting across charts, tabs and layouts. Selecting,
dragging and deleting never hit the wrong chart. Undo, paste and loading did:

- Undo / redo had one global history that did not know the owner. On another chart, undoing a create or
  move did nothing useful, and undoing a delete put the drawing on the active chart; with another
  symbol there it was saved under that symbol and lost from its own. `CommandManager` now keeps one
  history per layout scope (chart tab) and records each step's symbol, layout and chart. `chartStore`
  runs the step on that chart (`editedChartAtom`, `editedDrawings`, `commitDrawings`).
- Delete, Eraser, Ctrl+D and Ctrl+V recorded two steps, so after draw, move, delete the second Ctrl+Z
  removed the drawing. They now use `insertDrawing` (no history of its own).
- A pasted copy kept the source's chart and symbol. `addDrawingAtom({ drawing, copy: true })` binds it to
  the chart it is pasted on.
- Signed in, every chart switch reloads drawings from the server. The merge used the cache from before
  the request, so a line drawn meanwhile vanished and a deleted one came back. The cache is now read
  after the answer, and edits the list may not include yet win (`unlistedDrawingEdits`).
- Tests: `tests/browser/multiChartDrawings.spec.ts` (random run: `STRESS_SEED`, `STRESS_STEPS`),
  `tests/drawing/{commandHistory,drawingLoadRace}.test.ts`.
- Production after 31a86a2a, as a guest with two AUDJPYm charts: a line deleted on chart 1 and undone
  from chart 2 came back on chart 1, and a paste on chart 2 stayed there. The signed-in load race was
  checked later with the real account (section above).
- Undo after changing the symbol of a chart edits the drawing on the old symbol, which is not on screen.
- Frontend only.

## Inactive panes print prices with the symbol's digits (2026-12-22)

- In a multi-chart layout the panes that are not selected printed raw numbers
  ("O 1.6481400000000002"). `ChartPreviewPane` now uses `fmtPrice` with the symbol's
  `pricePrecision`, like the rest of the chart. Frontend only.

## Replay draws its last bars when it completes (2026-12-22)

- User (AUDJPYm 1m, 10x, played to the live edge): the panel said Completed at 10:29, the chart
  stopped at the 10:20 candle. The bars had arrived; the chart did not draw them.
- Cause: the backend completes the session in the tick that reveals the last batch. `PriceChart`
  treated every status other than `playing` as a pause and froze the running burst. Reproduced with a
  mocked session: 330 of 340 bars drawn.
- Fix: `replayAnimates` lets the running burst finish on `completed`. A pause draws it to its end at once (see the top).
  All bars are drawn at 1x, 3x and 10x, also with a short last batch.
- Production after 2b54d161 (EURAUDm 15m, 10x, 36 bars to the end): Completed at 10:15 with price
  1.64814 in the panel, and the last drawn candle closes at 1.64814.
- Frontend only.

## Replay at 1x: candles no longer ripple (2026-12-22)

- User: the chart is jerky in Replay, clearest at 1x. Reproduced locally at a steady 60 fps, so not a
  slow frame: Lightweight Charts rounds every bar to a device pixel by itself, and with 7.92 px per
  bar the slow follow scroll moved some bars and not others in 480 of 480 frames.
- Fix: `snapReplayEdge` puts the followed right edge on whole device pixels (canvas width from
  `plotPixelWidth`), so all bars move together. 0 uneven frames at 1x with device ratios 1, 1.25 and
  2, and at 10x. The scroll at 1x is now about eight 1 px steps per second.
- Production, signed in, AUDJPYm 5m at 1x, same start bar, 60 fps: uneven frames 359 of 359 before the
  deploy, 0 of 359 and 0 of 717 after b9df9356 (one 1 px step every ~150 ms, never backwards).
  That chart had no indicators; RSI and MACD were not measured.
- Frontend only.

## Each saved layout has its own watchlist (2026-12-22)

- User asked for it ("Có, nhớ riêng"), then showed that renaming the list in "Duong 1" renamed it in
  "test": the account had one list. So a layout without a list gets a copy of the one on screen when
  that list belongs to another layout (`rememberLayoutWatchlistAtom`, `copyWatchlistForLayoutAtom`).
  The original stays with the layout it is named after; the copy takes the layout's name.
- The choice is a map layout id -> watchlist id in the chart settings
  (`layoutWatchlists`), saved as soon as the list on screen changes (`rememberLayoutWatchlistAtom`,
  effect in `useChartLayoutPersistence`). It is not in the layout row: a page with an older copy of
  the layout would write that copy back with every pick.
- Restored when a layout opens, a chart tab is shown, or the page loads (`restoreLayoutWatchlistAtom`).
  A list picked from the watchlist menu is used as it is, so two layouts can still share one on purpose.
- With a layout open, the cross-device watchlist refresh updates the lists but not which one is shown.
- Frontend only. `watchlistLateQuoteSort.spec.ts` needs a live backend and was not run to the end.

## Every saved layout is independent, and has its own delete button (2026-12-22)

- User: layout "test" showed the same setup as "Duong 1" without being touched, and there was no way
  to delete one. On the account all three layouts had the same `drawingContextId`: "Save current
  as..." kept the scope (choice made in 5c30eb87), so every drawing showed in all of them.
- Save as from a chart that already belongs to a layout copies the scope (`store/layoutScopeCopy.ts`):
  indicators and drawings of every symbol get new ids, with pane, owner-indicator and group links
  kept. The first save of an unnamed chart still keeps the chart's scope.
- Layouts that already share a scope are separated when one is opened (`separateLayoutAtom`). They
  start with the same drawings; which layout an old drawing was meant for is not known.
- Opening another layout saves the one left behind (`keepActiveLayoutAtom`), as its saved indicators
  replace the chart's. Opening a layout on another symbol now also loads that symbol's drawings.
- Layout menu (desktop and mobile): a delete button on every row instead of "Delete selected".
- Backend: `GET /drawings?layoutId=` lists a layout's drawings for every symbol. **Needs a backend
  redeploy**: done by the user, checked on production (200). An older API is read symbol by symbol.
- Production after the redeploy: the user opened "Duong 1" and "test"; each got its own scope with
  44 of the 45 drawings on 8 symbols. The missing one is a text on an RSI pane removed long before.
- Chart colours and the time zone belong to the account, not to a layout.
- Checked signed in on production before this change: an EMA was stored, was back after F5 with the
  local cache cleared, and was removed again (`GET /indicators` = []).

## Drawing templates carry the label text (2026-12-22)

- User: a template saved from a line with text gave a new line no text. `text` was excluded from
  templates on purpose. `pickDrawingTemplateStyle` / `applyDrawingTemplateStyle` now carry it for lines
  and shapes; Text, Note, Callout and the other annotations keep their own words.
- Templates saved before this have no text and must be saved again. An empty label is not saved, so
  such a template leaves the drawing's own label. Not compared with tradingview.com.

## Saved setup lost after sign-out / on another device (2026-12-22)

- User: "tôi lưu cài đặt nhưng khi signout => login => mất hết setup", also after F5 on another
  computer.
- Three defects, reproduced in `tests/chart/savedLayoutReload.test.ts` (5 of 6 fail on 9fac5827):
  1. "Save current as..." moved the indicators and the open symbol's drawings to a new scope, but
     the chart tab document kept the old `drawingContextId`, so the next load showed none of them.
     Now a layout keeps the chart's scope, and `captureActiveTask` stores the scope of an opened one.
  2. One `DELETE /indicators/:id` answered 404 stopped the whole indicator queue until reload; the
     error only went to the in-app log. 404 now counts as deleted, each write fails on its own and
     is retried (up to 60 s apart).
  3. Sign-out dropped indicator/UI edits still in their debounce. `signOutFromTerminal` flushes them.
- Read on production for the user's account: `GET /indicators` returned [] and the saved layout held
  0 indicators, while drawings and chart tabs were stored in the right scope. What emptied the
  list is not proven (defect 2 fits); rows that never reached the server cannot be recovered.
- Recommended next action: signed in on production, add an indicator, Save, sign out and in, F5 on
  another device, and check `GET /indicators` lists it.

## Mobile sign-in button shows its label (2026-12-22)

- `SignInButton` (only used in the mobile Account panel) hid its text below the `xl` breakpoint,
  left over from the old toolbar, so phones showed a bare Google "G". It now always reads
  "Sign in with Google" / "Signing in..."; a failed sign-in is explained by the message below it.

## Signing in no longer looks like a page reload (2026-12-22)

- User: "đã thử sign in, nến vẫn còn nhưng khi login thành công => page reload". There is no real
  reload (production: same document, login at 50 s, `/auth/session` 0.6 s + `/sync/bootstrap`).
  `workspaceReady` went false for that time and every chart painted no candles.
- `authStore.workspaceVisibleAtom` now gates painting and market data (`ChartArea`,
  `ChartLayoutWorkspace`); `workspaceReadyAtom` keeps gating every save. Visible stays true from
  anonymous to signed in, false on a cold load and when an account is left.
- The bootstrap reads the account's chart first (`store/accountChartSelection.ts` +
  `whenChartWindowReady`, at most 1.5 s) and only then applies the workspace.
- Measured with a simulated sign-in (local dev, Chrome): blank 933 ms -> 0 (other symbol),
  773 ms -> 67 ms (same symbol; the pane remounts because the account's pane id differs).
- Confirmed on production (c31752ea) with a real Google sign-out and sign-in by the user: candle
  pixels sampled every 50 ms never went blank; XAUUSDm changed to the account's NZDUSDm in one step,
  0.7 s after the login (`/auth/session` 0.52 s, `/sync/bootstrap` 0.07 s, history 0.07 s).

## Sign-in keeps the chart; starter watchlist (2026-12-22)

- User: "tôi bấm sigin thì chart mất hiển thị nến, watchlist rỗng thì bạn hiển thị các mã như ảnh 2".
- Chart blank during sign-in: `useWorkspaceBootstrap` set `workspaceReady` false on
  `authenticating` (Google popup open), and `ChartArea` / `ChartLayoutWorkspace` render no candles
  while not ready. Now `authenticating` leaves readiness alone; the bootstrap still swaps the
  workspace once the user is known. Not reproduced live: the local dev server has no Firebase
  config, so the popup cannot open there. Production (c08ac956 deployed, bundle has the new
  `authenticating` early return): signed out, the starter list shows all 10 symbols live; an agent
  click on Sign in gets the popup blocked by the Browser pane, the candles stayed. The open-popup
  case still needs a real user click.
- Starter watchlist: `store/watchlistDefaults.ts` (NZDUSDm, EURAUDm, CHFJPYm, XAUUSDm, USDCADm,
  USDJPYm, EURUSDm, AUDUSDm, AUDJPYm, BINANCE:BTCUSDT.P). `seedStarterWatchlistAtom` fills the
  only, empty list once: anonymous visitors (in memory) and the list the bootstrap creates for a new
  account (synced to the server). A list the user empties is never refilled. Checked on the local
  dev server (prod API), signed out: all 10 rows with live prices.
- Also reworded a `PriceChart.tsx` comment from ccdb235f that named indicators and failed
  `pineIndicatorBoundary` (architecture 17/17 again).

## Date range buttons (2026-12-21)

- For the eight-indicator test compare the 240 ms and 90 ms sweeps separately. The observer logs each gap over 50 ms, the most recent click and the selected range. Earlier runs counted gaps over 50.1 ms. Check selection delays too because a multi-indicator switch now gives the input frame a chance to paint first.
- `dateRangeSymbol.spec.ts` exercises All → 1D → 5D → 1M and a watchlist sweep at 65 ms spacing. The last pick must show 30-minute bars. A monthly request for the destination also fails the test, even if the viewport looks right. A second case drags the time axis and holds older history through ten paints.
- With eight indicators, watch the first refresh after returning to 1D. An exact hit must protect the live fallback from eviction. The cache pressure regression in `indicatorRuntimePrepare.test.ts` and delayed calculation in `dateRangeSlow.spec.ts` cover this path and the initial wait separately. Ordinary interval switches still use 700 ms. A range allows up to one 8 s computation timeout, with cancellation on new input.
- All uses the catalog directly. Hovering starts the latest window only. The click still waits for older pages. The indicator test switches from a 240 ms sweep ending on 1D to a 90 ms sweep ending on All. The first click starts immediately. Only repeated picks under 125 ms apart share a settling period while the latest window and date lookup load.
- When checking 5Y with indicators, count older weekly reads. A fitted range should not load a second page until the user navigates. The browser test checks both conditions.
- Follow-up to a0db5064. The time axis still changed several times on one click despite steady frame intervals. `dateRangeViewport.spec.ts` holds the first older monthly request to detect that intermediate view. `prepareRangeHistory` batches older pages before the selection commits.
- Live guest Edge, AUDJPYm. Only 6 of 9 clicks reached the buttons at 240 ms intervals. All → 1D used December 1 on December 21. `useChartRangeSwitch` now prepares history and the calendar boundary together, and the toolbar fits after candle writes in the same commit.
- From `frontend` in PowerShell, set `$env:NEXT_PUBLIC_CHART_BENCHMARK='true'` and run `npm run build`. Set `$env:CHART_SWITCH_BENCHMARK='build'` and run `npm run test:chart-browser -- dateRange --repeat-each=3 --workers=1 --retries=0 --trace=off`. This uses the loopback proxy with live data. Timing ends on the selected button, matching HUD and current price marker. Older pages can continue loading.

## Latest session (2026-12-21, backend CI fix)

- CI run 50752013603 (commit 7cec60e) failed in `backend` `go test ./...`: `undefined:
  batchWindows`. Cause: `pineruntime/batch_windows.go` (from 9926348) had a `_windows` suffix,
  which Go treats as a GOOS build constraint, so Linux skipped it. Renamed to
  `batch_window_cache.go`. Checked `GOOS=linux go vet ./...`, Windows vet and the affected
  package tests. Lesson added in `marketlens-lessons/references/tooling.md`.
- Recommended next action: after a Go edit, run `GOOS=linux go vet ./...` with
  `C:\Users\Duong\sdk\go1.26.5\go\bin\go.exe` before pushing.

## Previous session (2026-12-21, Settings dialog, Session breaks style, session 4H)

- User: do the three Session breaks limitations (indicator panes, configurable style, 4H aligned
  to the session) and "setting này chuyển sang ui như tradingview" (screenshot of the gear menu).
  The user signed in on tradingview.com in the built-in pane; RSI was added and removed, the
  setting turned back off, Cancel used for style probes, layout not saved.
- Measured: the dashed line crosses the RSI pane; dashed 5w/6w, dotted 1w/3w (w = 1..4), solid;
  Settings dialog 750×548, tabs column 206 px from x=20, section title y=94, first checkbox y=132,
  style button 158 px right of the checkbox; FX:USDJPY 4H bars open at 22:00 UTC (crosshair).
- Built: `ChartSettingsDialog` (Canvas: Grid lines; Events: Session breaks + style), opened from
  the gear menu, the chart context menu and mobile; `sessionBreaksStyle` UI setting; backend
  `brokerfeed/session_bars.go` builds forex/metal/index/commodity 2H/4H from H1 anchored at 17:00
  New York inside `History` / `CachedHistory` / `HistoryAround`; `formingBar` opens the next bar
  for any anchor. Decision: build in the backend (one place for chart, Pine, replay history)
  instead of the browser; MT5's own H4 is no longer read for those classes.
- Checks: typecheck, lint, unit chart 438 / ui+architecture 110, `go test ./...`, build. Browser
  (dev server + production API, USDJPYm 15m): dialog geometry matches, dotted 2 px = 2/6 on the
  canvas, Cancel restores, Ok keeps, right-click Settings… opens it. The 4H change is only unit
  tested at first; after the user's backend rebuild it was checked on production:
  - API: USDJPYm 4H opens 2/6/10/14/18/22 UTC, the last 11 closed bars equal their H1 sums
    (OHLC + volume); a `before` page joins without gaps or duplicates across the Nov 1 DST change
    (summer bars 1/5/9/...); `/history/around` resolves 13:30 to the 10:00 bar; XAUUSDm, US30m,
    USOILm, EURUSDm aligned, BTCUSDm kept 0/4/8; 2H on even hours in winter. The first cold read
    of 300 bars returned 150 (H1 seed) and the full 300 on the next poll.
  - Site (signed in, XAUUSDm 4H, set back to 1m after): crosshair bar Fri 18 Dec 13:00 UTC+7,
    countdown 02:22:57 at 03:37 UTC (bar closes 06:00 UTC), Settings… opens the dialog, session
    breaks every 36 px = 6 bars a day; Cancel turned them back off.

## Earlier session (2026-12-21, Session breaks)

- User (screenshot USDJPYm 5m): is the empty gap the backend's data? Yes: `/mt5/history` (cached
  and `refresh=true`) has Friday's last bar 21:55 UTC and Sunday's first 22:05 UTC (no 22:00 bar:
  MT5 has none); the chart compresses the weekend like TradingView. Then "Làm Session breaks".
- Measured on tradingview.com (built-in pane, setting turned back off, layout not saved): Chart
  settings → Events → Session breaks, off by default, #4985E7, 1 px, dashed 5/6; FX:USDJPY 5m and
  4H lines at 17:00 New York incl. the Sunday reopen, BTCUSDT at 00:00 UTC, none on 1D; the line
  sits between the two days' bars.
- Built: `sessionBreaks.ts` + `dailyChange.tradingDayBounds`, `SessionBreaksPrimitive` on every
  pane, menu rows (desktop + mobile), `sessionBreaksVisible` UI setting (frontend + backend
  default). Trap found: `logicalToCoordinate` of a fractional index returned 0, so x is the
  midpoint of two whole-index coordinates (lesson in series-and-drawings.md).
- Checks: typecheck, lint (changed files), unit chart 435, ui 93, watchlist 76, architecture 17,
  backend `go test ./internal/settings`, build. Browser (dev server + production API): AUDJPYm 15m
  lines at 05:00 UTC+7 on Dec 18 and the Dec 21 reopen; USDJPYm 5m line in the weekend gap and
  through a Better RSI pane; toggles persist to localStorage; mobile toggle shares the state.

## Earlier session (2026-12-21, bottom panel Replay / Pine Editor / Analytics)

- User (3 screenshots): "viết lại ui bottom replay, pine editor, ngoài ra Analytics tôi bấm không
  hiển thị". Production, signed in (app Browser pane): Journal listed 10 closed trades, Analytics
  said "No closed trades yet" and the app had called `/sim/accounts/<id>/analytics`. Cause: the
  server report always replaced the journal report, even with 0 trades. Fix:
  `services/analyticsReportSource.ts` (`pickAnalyticsReport`), test
  `tests/trade/analyticsReportSource.test.ts`. Why `sim_positions` has no closed rows for that
  account is open (NEXT_TASKS).
- Rewrites (behaviour kept: every handler, auth guard `canUsePrivatePineWorkspace`, aria labels
  "Pine source code", "Publish script", "Save and add to chart"):
  - Analytics = Strategy Tester layout: Overview / Performance summary / List of trades.
  - Replay = `SummaryStrip` rows (new shared `components/ui/SummaryStrip.tsx`, also
    `PanelEmptyState`), "Go to" date form, replay trading account row from `snapshot.trading`,
    tracks table; transport has a labelled Play/Pause and a speed dropdown (`ReplaySpeedMenu`).
  - Pine Editor = toolbar + script menu (`Dropdown`), highlight layer (`pineSyntax.ts`,
    `.pine-editor*` / `.pine-tok-*` + `--pine-*` colours in globals.css), status bar.
- Checks: typecheck, lint, unit ui 92/92, trade 86/86, replay 54/54, architecture 17/17, build.
  Visual check in a temporary local page that rendered the three panels with sample data (deleted,
  not committed): editor caret on the coloured text, Tab/Enter indent, speed menu, all three
  Analytics views. Not yet seen on production in the real panel height (NEXT_TASKS P0).

## Earlier session (2026-12-18, Replay 1x/3x candle motion)

- Local harness result: a mocked dev run (phase2 fixture, five indicators, 1x and 3x) held 60 fps
  and did not reproduce the production 3x jerkiness. The harness lives in the scratchpad, not the
  repo. Next step is production measurement with real indicator latency (see NEXT_TASKS P0).

- Production measurement (desktop layout, EURAUDm 1m, signed in): 1x steady; 3x jerky (page
  frames ~95 ms, scroll steps up to 4 bars). Cause not found yet; next step is a profile of
  the 3x burst (see NEXT_TASKS). Measuring: a temporary `window.__replayTrace` hook was used
  (removed afterwards). Pixel probes on the canvas were too heavy to measure with, and
  `React fiber` keys are not present on production, so the chart cannot be reached from JS.

- User: at 1x and 3x the candle animation is not smooth. Cause found in
  `replayCandlePresentation.ts`: the candle body used a quadratic ease-out, while the follow
  scroll is linear on the same burst clock, so each bar's body stopped halfway. Fix: linear
  interpolation. Tests: `npm run test:chart` 409/409, typecheck clean. Not yet checked in a
  visible browser tab at 1x/3x; that check is the next step.
- Replaced the 2026-12-18 notes below as the newest state; the Replay tail checks still hold.

## Earlier session (2026-12-18, production check of Replay at the tail)

- The backend was redeployed (commit 633e1160). On production: the catalog MACD matches
  TradingView; in dark theme MACD draws 4-colour columns; in light theme the RSI is dark; the
  Better RSI and MACD legends stay in place in Replay (0 px offset).
- Replay at the tail (EURAUDm 5m and M1, signed in): the dataset now grows to the new bar.
  Two bugs were found and fixed in this commit (backend + frontend):
  1. The first Next after a new bar showed "replay: bad request: step requires a paused
     session". The cached feed window did not have the bar yet, so nothing was appended and the
     completed session refused the step. Fix: read through with `refresh=true` when the cached
     window lacks it. A Play or Next on a completed session is now a silent no-op.
  2. The forming bar (11:47 at 11:47:10 on M1) was stored as a complete row and froze with its
     partial OHLC. Fix: datasets store closed bars only (`closedReplayBars`), both when created
     and when extended. Next is enabled at `last + 2 * interval`.
  **Needs another backend redeploy** for both fixes.
  3. Live check after the redeploy (M1, 13:50): a start on the last closed bar would begin at
     the dataset tail, because the forming bar was trimmed after `replayHistoryWindow` had
     counted it as the required future row. Fix: the trim now happens inside
     `replayHistoryWindow` (cached and deep-history windows), before that check. Needs one more
     backend redeploy.
  4. Live check after ee36717 (M1, 13:54). Correct behaviour: the dataset ended at the last closed
     bar, the extension appended the new bar, and there was no error. But the appended 13:54
     row came from the cache (close 1.65787, volume 34), while MT5 had 1.65784 / 38. Fix:
     appends always read through (`refresh=true`), and new datasets leave out bars that closed
     less than 60 s ago (`settledReplayBars`, appended later from MT5). The 13:52 bar that
     looked "forming" in an earlier run had in fact closed: the server/MT5 clock is about 45 s
     ahead of this machine.
  5. Live check after 14ca695 (M1, 13:59-14:00):
     - The dataset ended at 13:58: 13:59 had closed 15 s earlier and 14:00 was forming.
     - Stepping appended 13:59 and then 14:00 from MT5, with no error. The last four rows match
       `/mt5/history?refresh=true` exactly (OHLC and volume).
     - Remaining bug: the panel showed "Source row 4109/4108", because the client kept the
       creation-time dataset size. Fix: `cursor.advanced` carries `rowCount` and
       `lastAvailableTime`, and the client store updates the dataset (backend redeploy needed for
       the payload; the frontend deploys through Vercel).
  6. Verified after a843274 (M1, 14:05): the start at 13:57 showed 4991/4998. The first Next
     appended 14:04-14:05 and showed 4992/5000, then 14:05 reached 4999/5000 COMPLETED with
     Next disabled. There were no errors.
- Saved MACD styles (user: "Chuyển đi"): `migrateIndicatorStyleDefaults` rewrites saved values
  that still equal the old defaults (Signal #ff9800 to #ff6d00, MACD/Signal width 2 to 1, legacy
  `color2`), once per instance (`styleRevision: 1`), on every load path, and saves migrated
  presets again. A plot without `linewidth` is drawn 2 px by our runtime (Pine default is 1),
  so `macd.pine` now sets `linewidth = 1` (backend redeploy). The migration works without the
  backend redeploy, because the saved width overrides the default.

## Earlier session (2026-12-18, Replay to the current bar, RSI legend in Replay, light-theme indicator colours)

- User (3 screenshots, USDCADm 5m, Long position, Better RSI): Replay ended at 09:45 while live
  was at 10:45; opening Replay broke the RSI UI; then "light theme thì ui rsi bị mất màu" and
  "macd tương tự tham khảo tradingview fix chung màu sắc cho light theme". Reproduced on
  production signed in (app Browser pane) and measured on the user's tradingview.com layout
  (theme set back to dark and the added MACD/Better RSI removed afterwards).
- Replay: the dataset was read once at session creation, so an older session ended at its
  creation time ("Source row 4999/5000", COMPLETED). Now the engine appends newer bars near the
  tail (`internal/replay/extend.go`, append-only, checksum prefix kept) and reopens a completed
  session; the client allows Play/Next while a newer bar can exist (`replayForward.ts`).
  **Needs a backend redeploy** (user's step) to take effect on production.
- RSI legend: Replay shrank the bounds before the pane top moved, `useDraggableSurface`
  clamped the legend (-83 px on production) and kept it. The hook now keeps the user's offset
  apart from the clamped one and re-clamps on anchor style changes.
- Light theme: near-white indicator colours are drawn in the light text colour with their
  opacity (`components/chart/indicators/indicatorThemeColors.ts`, applied to results in
  `PriceChart.indicatorResultEntries`: series, legend, labels, dashboards). TradingView itself
  keeps white (deliberate deviation, user's request). MACD source now equals TradingView's
  built-in: histogram first as 4-colour columns, MACD #2962ff / Signal #ff6d00 width 1, dashed
  zero line; saved style keys kept through `styleAliases` (backend redeploy needed too).
- Checks: go vet + go test ./... clean; typecheck, lint, unit chart/replay/ui/architecture/
  indicator-catalog 550/550; Playwright chartPopupClamp (fails on the old hook),
  indicatorLightTheme (fails without the colour mapping), drawingIndicatorPane,
  indicatorPaneOrder, mobileReplay, replayFirstDay 20/20; build. Local new API (no DB) +
  fixture chart: light MACD/RSI as in TradingView's colours, dark unchanged.
- Not verified on production: the Replay extension and the MACD source (backend not deployed
  yet); the 140 px canvas offset in the user's third screenshot was not reproduced.

## Earlier session (2026-12-17, production check of the React Compiler commits)

- User: "kiểm tra trên production sau khi Vercel deploy". Vercel status success for aa7ecd8,
  7178461 and 01b3dfa (Production). Fresh anonymous Edge (Playwright scripts outside the
  repo, no sign-in, no account data); tradingterminal.io.vn chunks contain the compiler cache
  sentinel, the 15 s wall clock and the Watchlist rank sort.
- AUDJPYm 15m, 1400x850: context menu "Add alert on AUDJPYm at 103.963" (catalog precision and
  broker name); Vertical line on a past bar: no Add Alert, right of the last bar (21:45
  today): Add Alert; settings dialog colour #2962ff -> #ffeb3b while editing -> #2962ff after
  Escape (read from the stored drawing); Watchlist "Sort by Last" chosen first, then BTCUSD,
  EURUSD, XAUUSD, GBPUSD, USDJPY added: ascending by last (1.07 .. 45753). Console: no errors
  besides the known `/api/v1/oanda/symbols` 404 (OANDA feed not live).
- Anonymous watchlists are in memory only, by design (`persist` in `watchlistStore.ts`), so
  the F5 case was checked signed in (user: "Đăng nhập trong pane"; app Browser pane, Claude in
  Chrome was not connected), desktop 1400x850, the user's own "Chg%, sorted descending" (not
  changed): after F5 the XAU MT5, FOREX (8 rows) and CRYPTO sections were in descending Chg%
  order in every sample from 300 ms to 15 s; no React errors. Quotes came from the boot cache
  within 300 ms, so this account would not have shown the old snapshot bug either.
- Proof of the fix (user: "Kết quả này chưa chứng minh được bản sửa => check"): A/B with the
  Chg% history held while symbols were added, then released. Old `Watchlist.tsx` (7178461):
  rows kept insertion order (EURUSD 0.32, GBPUSD -0.06, USDJPY -0.24, XAUUSD 0.8, ...); fixed:
  re-sorted (XAUUSD 0.78, EURUSD 0.32, GBPUSD -0.05, ...). Kept as
  `tests/browser/watchlistLateQuoteSort.spec.ts` (flat bars give each symbol a set Chg%):
  fails on the old Watchlist, passes 3/3 on master.

## Earlier session (2026-12-17, last React Compiler stale reads)

- User: "Sửa luôn", "fix hết nhé" (the three useMemo reads left by the chart-host session, and
  the scanner gap).
- Done: `marketTimeAtom` / `wallClockAtom` (market time without render-time `Date.now()`),
  pure `defaultMt5SymbolInfo` for OrderTicket, live desktop Watchlist quote sort through a
  derived order-key atom, scanner reads useMemo bodies and render callbacks (self-tested on a
  probe component: flags `.sort`/`.map` callbacks and memo `Date.now()`, not a returned
  function or `re.test`). Scanner: 0 hits; compiler report 432 compiled, 0 skipped, 0 opt-outs.
- Checks: typecheck, lint 0 warnings; unit chart 396, drawing 378, watchlist 76, alerts 109,
  trade 84, ui 88, architecture 17; build. Playwright (production API upstream) alertLineMenu,
  drawingInteractions, platformUi, drawingIndicatorPane, chartLayoutWorkspace: 58/59, the
  failure is the known watchlist-drag test on the production API (KNOWN_ISSUES), which passed
  on the default config.
- Not checked in a browser: the live Watchlist sort needs a signed-in list with symbols (the
  anonymous list is empty); unit tests cover the order logic.

## Earlier session (2026-12-17, React Compiler on the chart hosts)

- Task (from the React Compiler session): drop the `"use no memo"` opt-outs of `PriceChart`,
  `DrawingLayer` and `AlertOverlay` without stale coordinates.
- Done: all three compile. Compiler report: 431 compiled, 0 skipped, no opt-outs left;
  hazard scanner: no render hits in the chart hosts (it now skips literal-argument render
  counters, which the compiled output still runs every render).
- AlertOverlay: hit strips and the pill's delete cell come from `geometryStore` (value store),
  filled by `draw` from a layout effect, from the viewport version store (inside PriceChart's
  `flushSync` bump) and one frame after a candle update (price-axis rescale). No more
  `marketDataTickAtom` subscription; precision via `useMarketSymbol`.
- DrawingLayer: "Add text" buttons and attached text editors come from `overlayStore`
  (`measureOverlays` -> `resolveSelectionOverlays`), keyed by the selection/edit state they
  were measured for; latest-value refs written in layout effects; the render loop starts from
  an effect event; the pre-chart candles come from the legacy atom through `useAtomValue`.
- PriceChart: chart and candle series in state (`chartHandles`, `ready` derived), the context
  built by `useChartBaseContext` (`ChartContext.tsx`); "keep the previous result" memos use
  `createPreviousValueCell` (`chartValueStore.ts`); indicator results read the runtime cache
  and the runtime scopes at `pineRuntimeVersion` passed as an argument (live scope keys read
  the history version, module state); chart creation is an effect event.
- Two regressions the first Playwright run caught, fixed: `useDrawingInteractionManager` read
  `getState().activeTool` in render (stable `getState` once DrawingLayer compiles; now an
  `activeTool` option), and the scopes memo above (indicator panes stayed empty after a live
  history invalidation).
- Checks: typecheck, lint 0 warnings, unit chart 395, drawing 378, alerts 109; `npm run build`.
  Playwright (dev server on the production API upstream): drawingIndicatorPane, drawingInteractions, alertLineMenu, chartViewportSync, indicatorPaneOrder, chartZoomAnchor: 54/54 (the two regressions above failed 2/2 before the fixes, then passed 2/2).
- Note: `AlertOverlay.tsx` was committed with CRLF and one stray CR; git normalized it to LF
  in this commit, so its diff shows every line.

## Earlier session (2026-12-17, React Compiler)

- User: "bật react compiler", "fix hết warning", "bao nhiêu bị bỏ qua => tìm cách để được
  compiler optimize", "Tôi phát hiện một rủi ro => fix" (stale values from render-time reads
  of state outside React).
- Done: `reactCompiler` in `frontend/next.config.mjs` with `babel-plugin-react-compiler`
  1.0.0. Compiler report: 427 compiled, 0 skipped (start: 375 compiled, ~55 skipped);
  `PriceChart`, `DrawingLayer`, `AlertOverlay` opt out with `"use no memo"` (render-time chart
  API/ref reads; see NEXT_TASKS to bring them in). All `react-hooks` eslint-disables gone.
- Stale-render fixes: catalog lookups through `useMarketSymbol` / `useDisplaySymbol` /
  `findMarketSymbol(catalog, id)` / `displaySymbolIn` in ~30 components; Vertical line "Add
  alert" via `useDrawingAlertAvailable` (quote clock, re-renders only on a changed answer);
  replay date field reads the clock on open; `ChartPerformanceOverlay` snapshot in state;
  `PositionsTable` time from `timeAtom`; pane drawings keyed on the revision argument.
- Tools: `node .claude/skills/marketlens-lessons/scripts/react-compiler-report.cjs` (skips and
  opt-outs) and `react-compiler-hazards.cjs` (render-time impure calls; remaining 32 hits are
  route handlers, atom factories, pure helpers or the opt-out files). Lesson
  `references/react-compiler.md`.
- Checks: typecheck, lint 0 warnings, unit architecture 17, replay 51, position 63, trade 84,
  drawing 378, drawing-persistence 31, indicator-catalog 3, watchlist 74, alerts 109, chart 395,
  ui 88; `npm run build` (10 chunks carry compiler caches). Playwright 19 specs: 104/108 with
  the local Go API down; the 4 failures (alertLineMenu x2: empty symbol without a catalog,
  chartViewportSync indicator step, the known-flaky cursor tools test) passed 4/4 against the
  production API upstream. Browser (dev, prod API): context menu precision and broker name,
  Vertical line "Add Alert" only for a future time, colour picker anchored, settings Escape
  reverts colour and time label, no React errors.
- Note: `frontend/.env.development.local` points the dev server at a local Go API
  (`localhost:8080`); without it running, fresh-profile Playwright specs that need a symbol fail.

## Earlier session (2026-12-17, production check of indicator panes + re-render)

- User: "kiểm tra trên production sau khi Vercel deploy". Vercel status for a18d0d8: success
  (Production). Fresh anonymous Edge (Playwright script outside the repo), so no account data:
  production chunks contain `--drawing-canvas-above` and `tv:drawingPaneScales`.
- tradingterminal.io.vn, AUDJPYm 15m, 1400x850: Better RSI added, Move pane up -> RSI above the
  price pane; trendline drawn there (owner = RSI id, prices 35.5 / 64.2); kept when RSI hidden
  and after F5 (pane and line stay, legend dimmed); RSI + price line selected with Ctrl and
  dragged 40 px: price moved 39 px, RSI 40 px; one Ctrl+Z put both back; Maximize RSI pane:
  the line is drawn on the full-height pane.
- Re-render on production (fake React DevTools hook counting renders by first host element):
  idle 15 s -> PriceChart 9 (one per tick), drawing layer 0; 3 s of hover -> PriceChart 2,
  the header OHLC (crosshair values) per move, drawing layer 0.

## Earlier session (2026-12-17, tick re-renders with indicators)

- User: "Làm tiếp đi" (move the per-tick work out of PriceChart's render).
- Profiled every ChartArea child over 20 fixture ticks with indicators
  (`chartBenchmarkProfile=phase2`): DrawingLayer still rendered per tick (ctx
  `getIndicatorPoints` changed with overlay values) and ChartTimeToolbar cost the most
  (1.6 ms p95). Fixed both (stable reader; memoized toolbar with times-stable candles).
- PriceChart still renders per tick, about 1.7 times with Pine indicators: the tick itself,
  then `pineRuntimeVersion` when the indicator runtime answers. That render is the series
  update and the indicator recompute, which must run on every tick wherever they live.
  Moving them out of React would save only reconciliation (~0.5 ms dev). It would also mean
  rewriting the 500-line series/replay effect, so it was not done (NEXT_TASKS).
- Checks: unit chart 395, drawing 378, ui 88, architecture 17, replay 42, alerts 109;
  Playwright 10 related specs (the known-flaky cursor tools and one rectangle drag-release
  failure each passed on rerun); typecheck, lint, build.

## Earlier session (2026-12-17, candle ticks out of ChartContext + PriceChart split)

- User: "phần price chart code đang tụ lại quá nhiều tôi nghĩ nên tách ra để hạn chế re-render".
- Done: `ChartContext` value is stable across ticks (`ctx.candles` live getter,
  `ctx.candlesStore`, `useChartCandles(selector)`, `selectAllCandles`/`selectNoCandles`);
  consumers moved to it (DrawingLayer via `drawingMarketCandles` selector, AlertOverlay last
  close, DrawingPreviewLayer, LongPressValuesTooltip, ReplaySelectionLayer without the
  `candidates` prop). PriceChart split into `IndicatorPaneChrome`, `IndicatorPaneOverlays`,
  `CurrentPriceMarker`.
- Measured (dev, AUDJPYm live, idle 10 s): DrawingLayer renders 5 -> 0; PriceChart subtree commit
  p95 2 -> 1 ms. PriceChart still renders once per tick: it owns series updates and indicator
  recomputation; moving that out of React is a larger refactor (NEXT_TASKS).
- Checks: unit chart 395, drawing 378, ui 88, architecture 17, replay 42, alerts 109, position
  63, trade 84; Playwright 9 related specs 56 passed / 1 skipped (perf test now drives 10
  fixture ticks and expects 0 DrawingLayer renders); typecheck, lint, build.
- Gotcha: `__replaySelectionTest.snapshot().candidateCount` reads the chart's bars while idle
  (the layer holds none then).

## Earlier session (2026-12-17, indicator panes part 2 + re-render)

- User: "Còn khác TradingView => làm hết đi", then measure re-renders, then "fix hết bugs
  liên quan đến performance, re-render" and split PriceChart to limit re-renders.
- Measured on tradingview.com (user's layout BTCUSDT.P 5m, Better RSI above price, price pane
  maximized; two test lines added and removed, layout restored and saved as before): hidden
  Better RSI keeps its pane, scale (14.1-87.4) and drawing; a cross-pane selection dragged
  40 screenshot px moved both lines ~70 px on their own scales; a maximized RSI pane shows its
  drawing. After F5 TV restored the saved layout (study visible), so "hidden + reload" was not
  measurable there.
- Done: canvas over panes above the price pane (`getDrawingOriginRect`, `drawingCanvasAbove`,
  `Projector.top`, CSS var `--drawing-canvas-above` on the price pane frame); hidden indicator
  scale (`chartPaneResolver` keeps it, `keepDrawingPaneScale` on hide,
  `ctx.indicatorPaneIndex`); cross-pane move (`TransformSession.otherPanes`); maximized pane
  (canvas `visibility: visible`, price drawings skipped when the price row is hidden).
- Re-render findings (probe `?chartPerf=1`): hovering re-rendered PriceChart whenever the
  pointer crossed into another pane (`hoveredPaneId` state) -> moved to
  `createHoveredPaneStore`; every candle update re-renders PriceChart (prop `candles`) and
  every ChartContext consumer (`ctx` memo depends on `candles`), ~4 ms p95 per tick. That is
  the next step (split PriceChart / take candles out of ctx).
- Checks: unit drawing 378, chart 395, ui 88, architecture 17, alerts 109; Playwright
  drawingIndicatorPane (6 tests, x5), indicatorPaneOrder + drawingInteractions + mobileDrawing
  47/47; typecheck, lint, build. Dev build: Better RSI moved above the price pane, trendline
  drawn there (RSI values, RSI axis badge), stayed in place when RSI was hidden, removed with
  RSI.

## Earlier session (2026-12-17, drawing on indicator panes)

- User: on TradingView drawing tools work on indicator panes (screenshot: Better RSI + VSA
  volume panes), MarketLens could not draw there; compare with TradingView and fix.
- Measured on tradingview.com (signed in, Browser pane, AAPL 1D + RSI, through TradingViewApi;
  all test drawings/RSI removed afterwards): a drawing made in the RSI pane has
  `ownerSource` = the RSI study and stores RSI values; dragging its point into the price pane
  clamps at the RSI pane top; a line started in the price pane and finished in RSI stays on the
  price series, end clamped at the price pane bottom; removing RSI removes its drawings (one
  undo restores both); hiding RSI keeps them visible; merging RSI into the price pane keeps
  them on RSI's (left) scale; Long position can be owned by RSI.
- Model: `Drawing.ownerIndicatorId` (absent = price series, so old drawings are unchanged).
  `coordinates/drawingPanes.ts` (pane space: top, height, local y <-> value; helpers
  `drawingCanvasToY`, `isInDrawingPane`, `clampToPane`) and `coordinates/chartPaneResolver.ts`
  (measures LWC pane rows, indicator scale from `ctx.indicatorScaleSeries`, row -> owner from
  `ctx.drawingPaneOwners` built in PriceChart from the pane layout).
- Render: `drawingRenderer.withDrawingPane` translates the canvas to the pane top and swaps
  `toY` to the pane scale, so every tool plugin works unchanged (hover, selection markers and
  axis labels too). Hit test and SpatialIndex project per drawing and skip drawings whose pane
  is missing; hit test ignores points outside the drawing's pane (vertical lines span panes).
  Creation: the pane under the first click owns the drawing; later clicks/drags clamp to it;
  transform drags use the drawing's own pane. Magnet off in indicator panes. Alerts on
  indicator drawings offer only time targets. Removing an indicator (legend or Delete pane)
  removes its drawings in the same undo command (`paneLayoutHistory.runUndoablePaneAction`).
- Checks: unit drawing 369 + new drawingIndicatorPanes 5, chart 395, ui 88, architecture 17,
  alerts 109; Playwright new `drawingIndicatorPane.spec.ts` (x4), indicatorPaneOrder,
  drawingInteractions (one failure, also failing on the unchanged code, see KNOWN_ISSUES),
  mobileDrawing; typecheck, lint, build. Dev build in the Browser pane (AUDJPYm 15m, Better
  RSI): trendline in RSI shows RSI axis badges, drag into price pane clamped, kept after F5,
  "Delete pane" removed it.

## Previous session (2026-12-16, favorite drawing tools toolbar)

- User: favorites toolbar tools "không thể drag&drop như tradingview"; moving the toolbar then
  F5 put it back at the old place; then "ui phần thanh yêu thích chưa giống tradingview luôn".
- Measured on tradingview.com (signed in, Browser pane; 4 tools starred for the measurement and
  removed again): `.tv-floating-toolbar` 38 px high, popup bg + shadow, 6 px radius; 24 px grab
  handle #555 with an 8x12 six-dot svg; 38 px tools, 28 px icons, #b8b8b8; hover = #222 box
  inset 2 px with 2 px radius; active tool #2962ff (hover #1e53e5). Right-click anywhere on it:
  one-row menu "Hide Favorite Drawing Tools Toolbar" (it does not remove the tool). Left rail:
  "Show Favorite Drawing Tools Toolbar" star pinned at the bottom while favorites exist. A tool
  dragged 86 px right from slot 0 lands in slot 2 (jQuery sortable).
- Changes: `useDraggableDialog` got `onDragEnd`; position kept in localStorage
  `tv:favToolsPosition` and restored on mount (the toolbar only mounts with tools, so the hook
  measures the real element). Reorder: pointer drag on a tool slides the others with
  transforms (no DOM move, so pointer capture holds), drop -> `useDrawingToolFavorites` third
  value `reorder` -> local cache + `PUT drawing-tool-favorites` (backend keeps the array order,
  no backend change). Hidden state in `tv:favToolsHidden`. Pure math + storage in
  `components/toolbar/favoriteToolsToolbarModel.ts`.
- Checks: test:ui 88 (5 new), architecture 17, drawing 369, typecheck, lint, build. Dev build in
  the Browser pane at 1400x850 (signed out, so favorites were starred through the menu): sizes
  match TV (176x38 with 4 tools), the same drag gives the same order as TV, dragging does not
  select the tool, moved toolbar is at the same spot after F5, menu hides it, star shows it.
- Production (2026-12-16 ~11:15 UTC+7, signed in, 1400x850, 10 favorites): dragging Trendline
  two slots right saved the new order on the server (GET drawing-tool-favorites); the toolbar
  moved to (339, 559); after F5 (local cache set back to the old order first) it came back at
  (339, 559) with the server order. Right-click Hide and the rail star worked. Restored after:
  original order on the server, position/hidden keys removed (default 64, 76).
- Light theme (user: "đo màu tay nắm ở giao diện sáng"): read from TradingView's stylesheets
  without changing the account theme. Handle `--_0-7Llf` = cold-gray-300 #b8b8b8 (dark
  cold-gray-650 #555, matches the dark measurement); tools #000; hover #f2f2f2; bg #fff;
  shadow `0 0 2px #dbdbdb, 0 3px 9px #ebebeb`. Our light theme had the handle on
  `--text-faint`, tools #3d3d3d and the shared rgba shadow; now per-theme vars
  `--favorites-drag-handle`, `--favorites-tool-text`, `--favorites-toolbar-shadow` (the shared
  `--floating-shadow` of other popups is unchanged). Dev build: computed colours equal TV's in
  both themes.

## Earlier session (2026-12-16, 409 when creating an alert)

- User: "Console có một lỗi 409 lúc tạo alert => dò bug fix".
- The 409 is `PUT /api/v1/settings/chart/task-tabs` ("chart task tabs revision conflict"), not
  the alert request. Creating/deleting an alert changes `alertChartOwners`, which is captured
  into the active task, so the task tabs are saved.
- Ruled out: backend (PATCH /settings and the task-tabs PUT both lock the row; PATCH never sends
  `taskTabs`), page load (writes nothing), one tab alone (revisions 3024 -> 3025 -> 3026 clean).
- Reproduced on production with two tabs of the same account: tab B switched 1m -> 5m -> 1m
  (revision 3026 -> 3028); tab A's next save sent `expectedRevision 3026` -> 409 -> GET -> PUT
  3028 -> 200. The queue learned other clients' saves only from a 409.
- Fix: `ChartTaskTabsSyncQueue.refresh()` (GET when nothing is in flight; newer revision ->
  `refreshed` event merges with `rebaseChartTaskTabs`, an edit queued meanwhile is rebased),
  run by `useChartLayoutPersistence` on focus, visibilitychange and every 30 s while visible.
  The merge is not marked dirty (no save ping-pong between two open pages).
- Checks: test:chart 392 (3 new queue tests), ui 83, architecture 17, typecheck, lint, build.
  Frontend only; deploys via Vercel on push.
- Production after deploy (70ef9e4): same two-tab steps -> tab A focus GET rev 3032, PUT
  expectedRevision 3032 -> 200 (no 409); 35 s idle with both tabs open: revision unchanged, no
  extra PUT. Timeframe left at 1m, probe tab closed.

## Earlier session (2026-12-16, Trend tools vs TradingView + Vertical line time alert)

- User: Trend tools "chưa giống tradingview" (signed in on tradingview.com in the Browser pane),
  then "có lỗi ui" (Geometric shapes flyout: Curve/Double curve outside the card), then
  "Alert theo thời gian (Vertical line) cần backend mới => làm luôn đi".
- Measured TV menu, every Trend tool's floating toolbar, settings dialog and factory
  properties; fixed in data (manifest `strokeControls`, `toolbarColors`,
  `dynamicAlertProjection`, defaults, `officialDocs`, `iconKey`) plus icons, menu hotkeys,
  flyout scroll/placement, Vertical line Extend (`extendLine`, `drawingSpansPanes`).
- Time alerts: `TechnicalAlertTarget` kind `time` (TS + Go, no DB migration: jsonb). Fires once
  on the first market observation at or after the line's time, at that price. Offered only for a
  line after the current market time. TV's own alert dialog for it was not readable (TV said
  "offline"), so the condition text is ours ("Time reached").
- Checks: test:drawing 369, alerts 109, ui 83, architecture 17, chart 389, persistence 31; Go
  `go vet` + `go test ./internal/alerts`; typecheck, lint, build. Browser: flyout at 640 px,
  Add Alert dialog on a future Vertical line (cancelled; no real alert created).
- Deploy: frontend via Vercel on push; the user restarted the production backend.
- Production check (2026-12-16 02:42-02:48 UTC, signed in, NZDUSDm 1m): Vertical line at
  09:47 (UTC+7), dialog "Time reached", backend stored `{kind:"time", time:1797389220}`; it
  fired at 09:47:01.278 at 0.53504, one Log entry, status triggered. Follow-up fix: the Alert
  Center Log row now reads "Time" (it showed "↗ 0.53504"). Test alert and line deleted.
  User confirmed the Discord message at 09:47 ("Đã đến thời điểm của đường thẳng đứng",
  source "Ứng dụng web đang mở"); the closed-browser path was not exercised live. A 409 appeared in the console while
  creating it (not the alert request; the alert saved fine) - fixed in the session above.
- `frontend/tests/browser/zzReplayJoltProbe.spec.ts` (untracked) belongs to another session.

## Latest session (2026-12-16, RSI background missing in Replay)

- User: "ở mode replay thì background indicator rsi mất" (USDCADm 1m, Better RSI).
- Reproduced with a headless Playwright probe (fixture chart + mocked Replay session, Better
  RSI): the compute-batch response with `replayCutoff` had the 6 hlines and the fill with
  `extendToVisibleRange: false` and one point (the last bar), the live response had the flag
  and two points.
- Cause: `clampIndicatorResultToReplay` (backend, d25c6b9) cleared the flag on every series;
  `chartBarsOnly` then dropped the guides' warm-up point. Frontend was fine.
- Fix: the clamp only clips points. Tests: `go vet` + `go test ./internal/pineruntime`
  (new `TestReplayKeepsReferenceGuidesThroughChartBarsOnly`, old assertions updated: the FVG
  zone must not extend, a guide keeps its flag). Checked with the patched API: Replay shows the
  band and all guides.
- Deploy: backend only, deployed by the user 2026-12-16. Production check: compute-batch on
  api.tradingterminal.io.vn (USDCADm 1m, Better RSI, history context on) with and without
  `replayCutoff`: the fill and all 6 hlines keep `extendToVisibleRange: true` and two points
  (warm-up + last bar) in Replay too. Chart not opened in Replay on production: it needs the
  user's sign-in (Claude in Chrome was not connected).
- Follow-up report: "khi replay lại thấy hiện tượng giật khung hình trên chart". Not caused by
  the RSI fix (same numbers with and without RSI). A playback probe on the dev build (real
  AUDJPYm 1m bars, mocked session streaming `track.bars.batch` + `cursor.advanced` at 10 bars/s,
  pixel shift per frame) scrolled steadily with no bounce. Not reproduced yet: needs the
  user's timeframe, speed, layout and when it jolts (each second, at start, after Select time).
- User then: BTCUSDT.P 5m + Long position + Better RSI, Replay 10x "thấy lag => khả năng do long
  position", "test trực tiếp trên production". Production in the Browser pane (signed in): the
  session window was not on screen, so the pane ran ~0.7 fps and timing was unusable; RSI and
  the Replay session added there were removed/exited again. Headless probe (dev build, real
  Binance Futures BTCUSDT 5m bars, mocked session, 2 bars/s, an open Long position at the live
  bar): 58-60 fps either way; the position adds ~0.5 ms per frame and ~13% busy CPU (Intl time
  formatting for axis labels, `axisLabel`, `getBoundingClientRect`/`getContext` in
  `CanvasRenderer.paint`, O(bars) hit/fill scans per paint). The 0.6 s freezes seen with CDP
  profiling are the profiler's own. Next: measure on the user's machine with the pane visible.
- With the pane visible ("đã mở, đo đi") the user saw the chart shake and said the screenshots
  missed it. Found by reading the chart model (React fiber) and the drawing canvas per frame:
  the left edge of the Long position box jumped 6 px back on every appended bar (28 times in
  3 s at 10x); the candle canvas was smooth. Cause: `shiftVisibleRangeOnNewBar` moved the view
  one bar on each append while the burst's `setLogicalRangeIfRevision` only lands at the next
  library paint, and the drawing layer painted in between. With the option off in the page: 0
  jumps. Fix in `PriceChart.tsx`: `appendRendered` appends with the shift off while following;
  `ReplayFollow.edge` keeps the edge last written so an interrupted step does not start from a
  stale range (that left 1-2 px back jumps). Local probe (real BTCUSDT 5m bars, mocked session,
  1 bar / 100 ms, position placed): 61 backward jumps (max 7 px) before, 1 (1 px, before
  playback) after. Production test state cleaned (Replay exited, Better RSI removed, drawings
  shown). Gates: typecheck, eslint, test:replay 51, test:chart 392, replay browser specs 7,
  build.
- Production after the Vercel deploy of bdd3d79 (PriceChart chunk with the fix confirmed):
  same setup (BTCUSDT.P 5m, Better RSI, Replay from Dec 15 16:30 at 10x, user's Long
  position), box edge per frame: 0 backward jumps in 3 runs (60 fps run: 1 px per frame, a
  few 2-3 frame stalls). User: "vẫn thấy hơi giật". Remaining, not fixed yet: (1) long
  animation frames on batch arrival (50-80 ms, worst 83 ms; 24 frames > 25 ms in 6 s), (2)
  uneven follow speed (newest bar 7.1-9.9 bars from the right edge: each 100 ms batch
  interrupts a 480 ms step, so the follow chases). The pane then went to ~2 fps (window not in
  front), so no further timing. Replay exited, RSI removed.
- "Xử lý tiếp ở đây": the stutter is a stand-still once per batch. The backend sends one
  batch of 10 bars per second at 10x (`replayClockCadence`/`replayClockStepCount`), the burst
  animated them in 960 ms and then waited. Fix in `replayCandlePresentation.ts` +
  `PriceChart.tsx`: `replayBurstMs` (1.1 x smoothed batch gap, `replayBatchClockRef`),
  `replayBurstStepWeights` with a weighted `replayBurstClock`, burst clock started from
  `document.timeline.currentTime`. Local probe (scratchpad `replayCadenceProbe.spec.ts`, real
  BTCUSDT 5m bars, mocked session, 10 bars per batch, +-80 ms jitter, Long position): still
  frames 34-37 -> 0-1, speed SD 3.3 -> 0.7-0.95 bars/s, no long frames, 0 backward jumps of
  the position box. The 50-80 ms long frames on production came with the probe itself
  (`series.data()` per frame). Gates: typecheck, eslint, test:replay 51, test:chart 395,
  replay browser specs 7, build.
- Production after the Vercel deploy of 49b9cde (chunk with `document.timeline` confirmed),
  pane on screen, BTCUSDT.P 5m + Better RSI + Long position, Replay 10x from Dec 15 16:30,
  6 s, only `getVisibleLogicalRange()` per rAF: 60.1 fps, 0 still frames, 0 backward, 0
  frames > 25 ms, 9-10 bars/s (SD 0.74). With a per-frame `getImageData` probe the pane
  dropped 37 frames: pixel reads distort timing, use them only for jumps. Replay exited, RSI
  removed.
- Other uncommitted drawing files in the tree belong to another session; this commit staged
  only its own paths.

## Latest session (2026-12-14, OANDA feed)

- User: app.turtletrading.vn shows OANDA data (their own backend relays it), "marketlens lấy data
  oanda như vậy được không", "đã có tài khoản demo làm luôn", "tham khảo fxcm vừa mới làm".
- Built like FXCM: `backend/bridge/oanda_stream/oanda_server.py` (v20 REST candles/pricing +
  pricing stream, bid OHLC, 17:00 NY daily alignment, 3m from M1, S5 candles for tick backfill,
  freshness from the newest price), the shared `bridge/feed_server.py` (FXCM refactored onto
  it), `brokerfeed.NewService(Feed "oanda")` + `OANDA:` route in `cmd/api/main.go`, config
  `OANDA_FEED_ENABLED/OANDA_BRIDGE_WS_URL/OANDA_HISTORY_WORKERS`, `run-backend-production.ps1`
  starts the sidecar on port 8767 with the MT5 venv, frontend `backendFeeds.ts` entry "oanda".
- Removed the browser OandaProvider and every `NEXT_PUBLIC_OANDA_*` (token leaked into the bundle).
- Note: another session's commit c71aaeb already carried the first OANDA backend files.
- Not live-tested: backend/.env has empty `OANDA_API_KEY`/`OANDA_ACCOUNT_ID` lines for the user;
  their OANDA demo turned out to be MT5 (OANDA Global Markets). See NEXT_TASKS.

## Latest session (2026-12-14, one-bar jolt after a quick 1m switch)

- User: "khi tôi chuyển symbol/timeframe m1 nhanh thì vẫn có hiện khựng/giật khung hình 1 lượt
  rất nhanh".
- Measured with a headless Playwright probe (Edge, dev server + production API, AUDJPYm):
  per-rAF `__chartInteractionTest` snapshots + CDP screencast. After a switch to 1m the
  latest-bars refresh closed the forming bar and added one (900 -> 901): LWC painted 758..910,
  the next frame our rAF restored 757..909 (one bar back) and left right offset 9, so the next
  switch painted at 9 then reset to 10 (second jolt).
- Fix: `viewportAfterDataReplacement` (`chartDataWindowPolicy.ts`) replaces
  `logicalRangeAfterDataReplacement` in PriceChart: newest bar visible or pure prepend -> right
  offset, scrolled back -> same bars. `resolveRealtimeSeriesUpdatePlan` appends when only the
  closed bar changed. After: 48 switches across minute boundaries, no range bounce.
- Gates: typecheck, lint, test:chart 386, Playwright chartViewportSync, chartZoomAnchor,
  lwcTimeframeSwitchDataLayer, timeframeHotkey, desktopOverlayRegression, mt5HistoryPublication,
  replayFirstDay, chartLayoutWorkspace (one pre-existing failure, see KNOWN_ISSUES), build.
- Second cause (found on production, commit c71aaeb): `selectMarketAtom` released the old kline
  before subscribing the new one, so a symbol without a watchlist row dropped to zero
  subscriptions: `liveTicks` was deleted (`catchUpCachedSeries` always saw no tick) and the feed
  sent unsubscribe + subscribe per switch. The cached 1m window then showed the new minute's bar
  only ~130 ms later (one-bar shift). Now subscribe first; the provider sends nothing for another
  interval of a streamed symbol.
- Production check after deploy (tradingterminal.io.vn, headless Edge, AUDJPYm, EMA + MACD +
  Better RSI, pixel probe of the candle canvas per rAF): 100 interval switches 1m/5m/15m across
  minute boundaries -> 0 shifted, 0 blank frames (before: 3 of 60 shifted); timing run 60
  switches -> 0 long animation frames, worst frames 26-41 ms (the 50-70 ms was the dev build);
  watchlist symbol switches EURUSDm/XAUUSDm/GBPUSDm on 1m, 15 clicks -> one content change per
  click (cold ~300 ms held, cached 55-70 ms), 0 blank. Console: only the 404 of
  `/api/v1/oanda/symbols` (OANDA feed off on the production API).
- Note: c71aaeb also carried the OANDA session's uncommitted backend files (my `git add .`);
  that session confirmed they are fine on master. Stage explicit paths when another session
  works in the same folder.

## Previous session (2026-12-14, indicator pane Maximize fix)

- User: pane buttons "lỗi phóng to", "lỗi khi indicator để ở trên => phóng to/thu nhỏ lỗi"
  (XAUUSDm MT5, Better RSI above the price pane: collapsed, then Maximize showed an empty pane
  with squashed candles at the bottom).
- Causes: collapsed panes have no series and Maximize only changed stretch factors; Lightweight
  Charts keeps every pane >= 2 px plus 1 px separators, so maximized panes always had strips.
- Fix: `drawnCollapsedPanes` (`indicatorPaneLayout.ts`) drives the series filter; new
  `chartMaximizedPane.ts` hides the other pane/separator rows (table height auto) and grows the
  chart by `maximizedPaneExtraHeight`; PriceChart re-applies it after every resize/measure.
- Checked in the browser (dev + production API, BTCUSDT.P): indicator above and below, price pane
  maximized, collapse -> maximize -> restore. Gates: typecheck, lint, test:chart 382,
  architecture 17, ui 83, Playwright indicatorPaneOrder 5/5, build.
- Commit c1d5ccf; the user confirmed the fix ("đã fix dc rồi").

## Previous session (2026-12-14, Geometric shapes vs tradingview.com)

- Follow-up of the Fib review: "xong thì rà soát lại nhóm tools này (Brushes/Arrows/Shapes) so với
  tradingview rồi fix tương tự". All 16 tools measured on tradingview.com (getProperties,
  toolbars, dialogs, `TradingViewApi.takeClientScreenshot()` pixels) and on ours with the same
  dump script.
- Arrow joined `LineFamilyTools.ts` (manifest defaults `lineEnd: "arrow"`, LINE_FAMILY_FEATURES);
  the family now resolves `lineStart/lineEnd` so old arrows keep their head.
- `ArrowTools.ts` rewritten: `arrowMarkGeometry` (21 px glyph, tip 1.5 px from the anchor) and
  `arrowMarkerGeometry` (wedge scaled by length), labels beside the tail.
- Manifest: `strokeControls.width: false` + `label` (colour-only Style row "Arrow color" /
  "Color"), `textAlignment`, toolbarColors field `color` + icon `line`; arrow marks/marker use
  toolbarColors; circle/ellipse/rotatedRect/triangle/arc `strokeControls.lineStyle: false`.
  Schema: `strokeWidthEditable`, `strokeLabel`, `textAlignment`; shape Border row honours
  `lineStyleEditable`.
- Tests: `tests/drawing/shapesTradingViewParity.test.ts`. Gates: typecheck, lint, drawing 362,
  chart 379, ui 83, architecture 17, Playwright drawingInteractions, build.
- Follow-up (same day): `arrowMarkerSize` (fixed 19/23/11 px head below 92 px, scaled above);
  `drawingAlertCapabilities.ts` `continuationTarget`: a trend line / arrow whose drawn segment
  is not active now alerts on the infinite line through A, B, so "Add Alert" always shows
  (alert tests updated to that TradingView behaviour).
- Open: Double curve creation (see NEXT_TASKS).

## Previous session (2026-12-14, Fibonacci tools vs tradingview.com)

- User: "cùng 1 setting nhưng fib của marketlens đang khác hoàn toàn so với tradingview, bạn
  hãy rà soát toàn bộ ui + chức năng của nhóm tool fib" (+ "khác về độ cao"), then "xong thì
  rà soát lại nhóm tools này (Brushes/Arrows/Shapes) ... fix tương tự".
- Measured on tradingview.com (user logged in, BINANCE:BTCUSDT.P): factory defaults of all 11
  tools already matched; differences were in the dialog, the toolbar and Pitchfan. Details and
  the toolbar-defaults trap are in lessons (`tradingview-parity.md`, Fibonacci section).
- `fibGeometry.ts`: `fibAllLinesColor/ColorPatch`, `fibAllLinesWidth/WidthPatch`,
  `fibAllLinesStyle/StylePatch`, `effectiveFibLevels`; `fibUseOneColor` is legacy (read only
  for old drawings). `settings/toolbarStroke.ts` maps toolbar colour/width/style per drawing
  (fib, text, plain stroke). Schema gained `toolbarWidth` / `toolbarStyle`, fed by manifest
  `fibSettings.toolbarWidth/toolbarStyle`; fib tools have no toolbar background button.
- `FibStyleFields.tsx`: rows "median", "extend" (channel), Use one color without checkbox,
  Levels line as two `TvSelect` line-sample lists, Text checkbox (`fibShowText`), faded
  swatches on disabled rows. `LineWidget` removed.
- `PitchfanTool.ts` (new) replaces the old pitchfan in `LevelFanTools.ts` (Gann fan only now);
  `DEFAULT_PITCHFAN_LEVELS` in `fibLevels.ts`; Pitchfan is listed in the flyout.
- `axisLabels.ts`: `formatAxisPrice` groups thousands (en-US), `formatAxisTime` adds the
  apostrophe before the year.
- Checked in the browser: flyout, Alt+F, retracement/pitchfan dialogs (Use one color, Levels
  line 4px, Cancel reverts), toolbar colour on retracement, time zone toolbar buttons.
  typecheck, lint, test:drawing 357, chart 379, ui 83, architecture 17, build.
- Recommended next: the geometric shapes group review the user asked for.



- User: "phần ui trade này xấu quá bạn hãy re-design và code lại ui cho nó" (screenshot of
  `?workspace=trade`: tiny 9-10px text, empty centre, crowded header, blue Market fill).
- Presentation only; stores, order flow, hotkeys (B/S/X), prefill, live confirmation, account
  drag/reorder, copier logic and every `aria-*`/data attribute kept.
- `TradeWorkspace.tsx`: header is the selected account (name, Paper/Live/Replay badge, broker
  · server · currency, status + Sim/MT5 switch); KPI strip Balance / Equity / Open P/L / Return
  (sim) or + Free margin / Margin level / Leverage (MT5), 2x2 or 3x2 below 1360/1500 px; tabs
  with counts (positions incl. pending/replay, activity for the account). Simulator
  `equityAtom` books only realized P/L, so it is shown as Balance and Equity = balance + open
  P/L (the old header called the balance "Equity"). Account rail: flat rows, accent bar,
  status dot, grip on hover. Fonts 11-15px across the workspace and copier panels.
- `OrderTicket.tsx` (also mobile): symbol header with name/exchange, price and change; neutral
  segmented order type; inputs with suffix and SL/TP colour dots; risk presets 0.25/0.5/1/2%;
  MT5 sizing section (Risk basis and Lot mode as segmented buttons); 2x2 summary; Sell (bid) /
  Buy (ask) buttons with prices and a spread chip; hotkey hint. Shown price falls back to the
  shared quote when the chart has not painted `priceAtom` yet.
- `PositionsTable.tsx`: 12px rows 40px high, Long/Short pills, quiet icon actions, empty state
  with B/S hints. `Mt5CommandLog` compact strip and `ExecutionModeSwitch` restyled.
- Vietnamese copy for the new labels in `documentLocalization.ts` (text nodes match whole, so
  "Paper trading" is its own node).
- Checked in the browser (dev + production API): 1600x900 and 1100x768 (no overflow), limit
  tab, risk preset, SL/TP + Buy opens a simulator position (badge 1, R:R 2.33), close, MT5
  Copier tab, Vietnamese, mobile ticket at 375px. typecheck, lint, build, test:trade 84,
  ui 83, architecture 17, platformUi.spec 5/5.
- Not checked: MT5 live mode (no connected account locally); open the Trade tab with an MT5
  account selected to confirm the six KPIs and the sizing section.
- Recommended next: look at the Trade tab with a live MT5 account.

## Earlier session (2026-12-14, FXCM feed + broker feed shared by every broker)

- User: "tôi muốn tích hợp data của fxcm" (full feed: realtime + history, own exchange), then
  "xem cả phần mt5 có rất nhiều optimize => tách ra dùng chung cho tất cả các broker". The user
  opened an FXCM demo (Trading Station) and put the login in `backend/.env` (gitignored).
- FXCM's REST API is retired (deprecated, support ended Q1 2023); the working path is the
  ForexConnect SDK, Windows wheels only for CPython 3.5-3.7. Installed (with the user's OK) an
  embeddable Python 3.7.9 at `C:\Users\Duong\sdk\python37` with forexconnect 1.6.43, numpy
  1.21.6, pandas 1.3.5, websockets 11.0.3.
- Go: `internal/mt5stream` -> `internal/brokerfeed` (git mv), broker-neutral
  (`Config.Feed/Label/MarketStatusSource`, default MT5; `NewFeedHandler`). Every MT5
  optimisation now serves any broker sidecar. Replay uses `marketfeed` types. FXCM is a second
  `brokerfeed.Service` (`FXCM_FEED_ENABLED`, `FXCM_BRIDGE_WS_URL`, route `FXCM:`) in
  `cmd/api/main.go`; warmer stays MT5-only.
- Python: `bridge/feed_protocol.py` (shared protocol: freshness proof, cursor probe, Go-to
  shaping, message builders; 3.7-safe); `mt5_server.py` uses it (37 tests green);
  `bridge/fxcm_stream/fxcm_server.py` (ForexConnect login, offers listener -> ticks, history
  per timeframe, 3m from 1m, t1 tick backfill, reconnect loop, reads `backend/.env` itself).
- Frontend: `backendFeeds.ts` data-driven (`fxcm` feed, `FXCM:` prefix, exchange, broker/crypto
  catalog); `marketSymbolFromBroker` maps MT5 and FXCM catalogs; commodity paths win over
  base + quote (FXCM USOil USD/USD). Placeholder `providers/FxcmProvider.ts` removed.
- Production scripts: opt-in on `FXCM_FEED_ENABLED=true` with `FXCM_STREAM_PYTHON` (a 64-bit
  Python 3.7 python.exe): build installs requirements, runner starts the sidecar on 8766.
- Checked live (demo, local Go API + dev server): 20 subscribed instruments (Forex 9, Indices
  6, Commodities 2, Metals, Crypto, Baskets); EURUSD 1m..1M history, before page with
  `has_more`, Go-to, t1 backfill; the chart opens "EUR/USD · 15 · FXCM" from Symbol Search,
  price label and title move with FXCM ticks, 1m switch works, no console errors besides the
  known dev CSP warnings.
- Checks: go vet + go test ./... green; Python sidecar tests MT5 37 (3.14) / FXCM 13 (3.7);
  frontend typecheck, lint, chart 379 / watchlist 74 / alerts 109 / architecture 17 / ui 83.
- Not deployed: production needs the user to install Python 3.7 + requirements on the backend
  machine, set `FXCM_FEED_ENABLED=true`, `FXCM_STREAM_PYTHON`, `FXCM_USERNAME`,
  `FXCM_PASSWORD` in its `backend/.env`, then run `run-backend-production.ps1`. The
  frontend (Vercel) already lists FXCM once the API serves it; a 404 means the feed is off.
- Deployed by the user on production (2026-12-14) and checked: `/api/v1/fxcm/symbols`
  connected, 20 symbols; EURUSD 15m history HTTP 200 in 1.9 s; ticks and market-status HTTP 200
  (`fxcm-session`, no sessions); tradingterminal.io.vn Symbol Search "FXCM:EURUSD" opens
  "EUR/USD · 15 · FXCM", the title price moved 1.07805 -> 1.07807 in 20 s, no console errors.
- Fixed after the production check: history prices came out unrounded
  (`1.0887200000000001`); `fxcm_server.py` now rounds bars and backfill ticks to the
  offer's digits (`round_prices`, 3 new tests, 16/16). Production picks it up on the next
  `run-backend-production.ps1` (it pulls master).
- User: "sửa sidecar tự đăng ký tất cả mã khi đăng nhập". `FXCM_SUBSCRIBE_ALL` (default true):
  after login the sidecar subscribes every disabled offer (`SetSubscriptionStatus` T, batches
  of 50, stored on the FXCM account), then logs in once more because the open session never
  lists most of them. Run locally against the demo: the account now has all 517 offers
  subscribed (509 T, 8 V: forex 48, indices 14, commodities 19, bonds 10, metals 3, baskets 3,
  crypto 27, share CFDs 393); a re-login test (5 offers set back to D) went 512 -> 517; new
  symbols CADJPY, GOOG.US, GALA.HK return history and ETHUSD/GALA.HK stream ticks. Frontend:
  same-currency CFDs (Bund EUR/EUR) are no longer read as forex. Python tests 22/22.
- Production after the user's rerun: 517 symbols, history rounded (no float noise on EURUSD,
  CADJPY, GOOG.US, GALA.HK, BUND, ETHUSD). But FXCM:GOOG.US hung on "Loading market data" with
  title 1,928.63 (+628%): its offer is a Saturday quote (last bar Friday 264.76), so every
  latest window is stale + refreshPending and the frontend refetches forever. A scan of the
  demo: all 124 non-share offers match their history; share CFDs are broken (closed ones
  carry weekend quotes 24-40 h after the last bar, often far off; Asian ones have history 67 h
  behind; `.ext` have no history). The user chose to hide them: `FXCM_INCLUDE_SHARES`
  (default false) keeps share CFDs (InstrumentType 8) out of the catalog; locally 124 listed.
- Production checked after the user's rerun (2026-12-14 03:30 UTC): `/api/v1/fxcm/symbols`
  124, no shares; EURUSD, CADJPY, XAUUSD, US30, BUND, ETHUSD, USOIL 15m windows fresh (900 bars,
  not stale, not pending). Requesting all 124 at once left many pending for minutes: the
  sidecar reads history on one thread (~1 s each), so one key at a time settles in ~10 s.
  tradingterminal.io.vn: a saved FXCM:GOOG.US chart fell back to AUDJPYm; FXCM:CADJPY and
  FXCM:BUND (closed) open with full charts, no console errors.
- User: "cho sidecar đọc lịch sử song song nhiều luồng", "code chung để tất cả cùng hưởng lợi".
  `bridge/feed_workers.py` (`PriorityWorkerPool`, N workers, tick > control > history) replaces
  MT5's own executor (MT5 keeps 1 worker) and FXCM's ThreadPoolExecutor (FXCM
  `FXCM_HISTORY_WORKERS`, default 4, one communicator + cache folder per worker; tick
  backfill at control priority). Go `brokerfeed.Config.HistoryConcurrency` (FXCM reads the same
  env var) lets the API send that many reads at once; it was fixed at 1. Parallel reads exposed
  clock-based bridge request ids colliding on Windows (one request waited 60 s); ids now come
  from an atomic counter. Measured locally (sidecar + API, 30 instruments at once, 2H): 1 worker
  all fresh in 30.2 s, 4 workers 16.5 s. Tests: Python FXCM 23, shared pool 6, MT5 43; Go
  brokerfeed/config/api green.
- Production checked after the user's rerun (2026-12-14 03:50 UTC): FXCM 124 + MT5 358 symbols
  connected; MT5 EURUSDm/XAUUSDm/AUDJPYm 15m fresh (the shared pool did not change MT5). 30
  FXCM symbols requested together through the production API: all fresh in 19.7 s (30m) and
  17.3 s (2H), no 60 s tails. Charts FXCM:XAUUSD and XAUUSDm (MT5) open, the MT5 title price
  moves, no console errors.
- Recommended next: continue the TradingView UI review.

## Earlier session (2026-12-14, weekend gap check, stale tick taken as freshness proof)

- User: "kiểm tra 1 số symbol/timeframe xem hôm nay đầu tuần có gap khoảng trống giá thì data
  hiển thị đúng không?" (USDCHFm 5m screenshot), then "Sửa luôn".
- Checked (production API, 15 symbols x 1m/5m/15m/1H/4H/1D, ordering/alignment/OHLC and the
  Fri -> Sun join): every weekend gap correct (USDCHFm 5m Fri 21:55 C 0.86263 -> Sun 22:05
  O 0.86052, gap -0.00211, as on the user's chart); XAUUSDm's 1 h daily break is the broker's.
  On the production chart EURUSDm 15m matched the API bar by bar across the gap (Fri 21:45 ->
  Sun 22:00), crosshair legend read with real hover.
- Found: EURUSDm 1m/15m/1H/4H answered Friday-ending windows as `freshnessKnown: true,
  stale: false` without a refresh (the browser healed them by its `refresh=true` poll). Cause:
  `historyFreshness` trusted the last tick held for a symbol nobody streams any more.
- Fixed: `liveTickLocked` + `streamedSince` in `backend/internal/mt5stream/service.go` (tick
  counts only while the symbol streams and it arrived after it joined); unstreamed symbols use
  the bridge proof or report unknown and refresh in the background.
- Checks: gofmt, `go vet`, `go test` mt5stream/marketfeed/replay 3x, `go build ./...`,
  `go test ./...`. New test fails on the old logic (`known=true` for Friday's tick).
- Production after b6db234 (backend redeployed by the user 2026-12-14): NZDCADm 1m streamed
  6 s over `/mt5/stream`, unsubscribed, read again after the next bar opened: `known=false,
  refreshPending=true` (old code: `known=true, stale=false` on the old bar), the background
  refresh landed ~1 s later with the new bar and the bridge proof. 22 symbols x six timeframes,
  plain read then `refresh=true`: 0 windows claimed fresh while behind, 67 honestly pending.
  Chart GBPAUDm 15m (cold): one pending read, re-polled 190 ms later, painted through Monday
  09:00 UTC+7; no console errors on that load.
- Recommended next: re-run the weekend probe next Monday (symbols nobody opens, no `refresh`);
  otherwise continue the TradingView UI review.

## Earlier session (2026-12-12, one paint per chart update, fewer React renders)

- User: "Phần còn lại trong LWC và render React => fix" (the cost left after 8748d73).
- Found (canvas `clearRect` probe per frame + LWC invalidation stacks on the dev build): in
  lightweight-charts 5.3 every full invalidation repaints all panes twice in two frames
  (`_adjustSizeImpl` -> `setPaneHeight`/`setWidth` -> new light update). Full invalidations
  came from no-op `applyOptions` (indicator scales, `priceLineColor` per viewport bump),
  Pine primitives' `requestUpdate` on every point change and the always-attached markers
  plugin of TradeLevels. Also: a history refresh after a cached switch wrote every candle and
  indicator again (`replace`, new candle objects on the legacy store path); the drawing canvas
  repainted every frame for 450 ms after a viewport event; Better RSI's linebr output made 74
  chart series; PriceChart re-rendered for the countdown (every second), price marker and Pine
  labels on every viewport frame; PaneButtons' memo never held.
- Fixed: `plainDataEqual.ts` (`optionsContain`) guards, primitives repaint only on style/shape
  change, markers plugin only in Replay with markers, `shareUnchangedCandles` in
  `setCandlesAtom`, `viewportSignature` for drawing follow frames, `indicatorOutputMerge.ts`
  (one series per linebr output, `runStart` holes), `chartValueStore.ts` for the price
  marker / Pine labels / tables (marker owns `useCountdown`), `samePaneButtonState` memo.
- Result (dev): one LWC paint per update instead of pairs; Better RSI pane 83 -> 10 series;
  PriceChart renders per switch 15-20 -> 3-7, pane buttons 40-56 -> 0; an idle tick paints
  once. Dev frame numbers are dominated by React dev overhead; production numbers below.
- Checks: typecheck, eslint, unit chart 373 / drawing 347 / ui 83 / watchlist 74 /
  architecture 17 / indicatorCatalog 3 / alerts 109 / replay 42 / position 63, Playwright, build.
- Production after 4d9dc1f (Vercel success, 4 runs x 15 cached keyboard switches, eight
  indicators, mouse on the chart): longest frame per switch median 17-18 ms (was 51-54), p90
  54-71 ms, max 55-71 ms (one 275 ms outlier in one run, not repeated); 0 console errors;
  crosshair kept. Most switches now fit one frame; the ~55 ms ones are the indicator results
  landing.
- Recommended next: continue the TradingView UI review; if a switch still drops a frame, profile
  the frame where the indicator results land (`pineRuntimeVersion` render + series writes).

## Earlier session (2026-12-12, faster interval switch, vertical line across panes)

- User: "tối ưu luôn frame 80-150ms khi đổi TF", then "Thấy nhưng chưa sửa => fix" (vertical
  line across panes, VWAP segment at reset, ADR labels on 1D), "Một rủi ro => fix" (paint
  order of reused series), and "chi phí giờ dồn vào khoảng 70 lần setData ... crosshair và
  hit-test => fix".
- Profiled (CDP CPU profile + `?chartPerf=1` counters, dev server, prod API, eight indicators):
  every switch re-created 84-241 indicator series (`removeSeries` 30 ms/switch) because box
  outputs are renamed per box; after that, `setData` spent most of its time in Lightweight
  Charts' crosshair update (full pane hit test, twice per write) with the mouse resting on the
  chart.
- Fixed: `indicatorSeriesReuse.ts` (`assignIndicatorSeries` by kind, emptied spares,
  `seriesOrderMoves` for Pine paint order) wired in the PriceChart indicator effect;
  `chartCrosshairBatch.ts` (`trackChartPointer` + `holdCrosshairDuringWrites`: clear, then one
  synthetic mousemove after the commit). Result per 10 switches (profiled): `setData` 577 -> 272 ms,
  `hitTestPane` 248 -> 68 ms, indicator effect 597 -> 328 ms. Per switch, no profiler: longest
  frame median 120 -> 96 ms, p90 174 -> 128 ms, max 195 -> 132 ms; crosshair never lost.
- TradingView (signed-in, built-in browser pane, AUDJPY; every probe undone): Vertical line runs
  through the RSI pane to the time scale, Crossline does not -> manifest `spansPanes` on
  Vertical line (clip and stroke to `timeScaleTop`; selectable from the lower pane). VWAP draws
  a vertical segment at session reset and ADR 50 SR Pro labels overlap on 1D on TradingView
  too: left as they are.
- Checks: typecheck, eslint, unit chart 359 / drawing 346 / ui 83 / watchlist 74 /
  architecture 17 / indicatorCatalog 3, Playwright 108 passed / 2 skipped (prod API; the
  viewport spec 3x green), build. The crosshair check uses a history prepend with the harness
  `crosshairMoves` counter (the chart fixture ignores the interval); it fails if the restore is
  removed.
- Production after 8748d73 (Vercel success, 2 runs x 15 cached keyboard switches, eight
  indicators, mouse resting on the chart): longest frame per switch median 51-54 ms, p90 62 ms,
  max 64-67 ms (was one 80-150 ms frame); 0 console errors; the crosshair stays under the mouse
  after the switch (screenshot).
- Recommended next: if switches still feel slow, the remaining cost is inside Lightweight
  Charts (each `setData` recalculates the time scale and every pane) and the React render of
  PriceChart; otherwise continue the TradingView UI review.

## Earlier session (2026-12-12, live stress test: all indicators, quick switches, many drawings)

- User: "test live: bật hết tất cả indicator, chuyển đổi nhiều timeframe/symbol liên tục, draw
  nhiều tool ... tìm bugs hiển thị, hiệu năng để fix bugs". Headless Edge probes (scratch scripts,
  not committed) on the dev server with the production API, 1400x900, anonymous: all eight
  catalog indicators, 10 interval switches by the typed-interval prompt, 8 symbol switches by
  Symbol Search, 6 mixed, 32 drawings (trend line, Fib, rectangle, long position), hover, pan,
  wheel zoom; per-frame state from `__chartInteractionTest`, rAF frame times, LoAF entries,
  console, network and WebSocket counts.
- Found and fixed:
  1. Feed socket reopened on every switch (31 MT5 sockets in 20 switches locally, 29 on
     production): with an empty watchlist the old chart kline unsubscribed first and the
     provider closed the socket. Now closes only 10 s after its last symbol left
     (`FEED_IDLE_CLOSE_MS`). After: 1 socket.
  2. First visit of an interval (1H/4H/1D) blanked the candles 13-16 frames (~200-250 ms): the
     interval pickers set `setTimeframeAtom` directly. Toolbar menu, typed interval and mobile
     bar now use `useChartTimeframeSwitch` (same held switch as symbols). After: 0 bad frames
     in 1501 sampled. Multi-chart: the pending switch is keyed by the active chart and committed
     to its chart when another chart is activated (the full suite caught a 1H pick landing on
     the wrong chart).
  3. Drawings of the price pane were drawn over the indicator panes below (Fib levels, position
     zones over VSA): the drawing canvas covers every pane below the price pane; the clip used
     the time scale's top. Now `proj.paneHeight` (price pane) clips the body; time-axis badges
     use `timeScaleTop`.
- Measured, not changed: drawing/hover/pan with 32 drawings + 8 indicators at 60 fps, 0 long
  frames (dev). Production switch commit with 8 indicators: one 40-90 ms frame, none over 100 ms.
  Heap 56-62 MB, DOM ~680 nodes and 22 canvases stable over all switches (no leak). Dev-only:
  35 CSP "inline style" console errors on load (production has none).
- Checks: typecheck, eslint, unit chart 350 / drawing 345 / ui 83 / watchlist 74 /
  architecture 17, Playwright 108 passed / 2 skipped (prod API), related specs 3x green, build.
- Files: `frontend/src/services/market-data/providers/BackendFeedProvider.ts`,
  `frontend/src/hooks/useChartSymbolSwitch.ts`, `frontend/src/components/{toolbar/TopToolbar.tsx,toolbar/QuickTimeframeSwitcher.tsx,mobile/MobileTimeframeBar.tsx,chart/ChartLayoutWorkspace.tsx,chart/DrawingLayer.tsx}`,
  `frontend/src/components/chart/drawing/{drawingRenderer.ts,renderer/CanvasRenderer.ts,renderer/renderMemo.ts,tools/plugins/axisLabels.ts}`,
  `frontend/tests/chart/backendFeedIdleClose.test.ts`, `frontend/tests/drawing/{drawingPaneClip,renderCulling}.test.ts`.
- Production after c220d82 (Vercel success, same probes, 3 runs): 1 mt5/stream socket over 24
  switches (was 29), 0 console errors; 32 drawings + 8 indicators: draw/hover/pan p95 16.9 ms,
  0 long frames. Interval switch: the held commit swaps candles + 8 indicators in one 80-150 ms
  frame (before: 40-80 ms frames around a blank chart); symbol switch max 50-73 ms.
- Recommended next: profile that one-frame interval commit with a production build if the user
  feels it (NEXT_TASKS); otherwise continue the TradingView UI review.

## Earlier session (2026-12-12, drawing smoothness re-check)

- User: "Kiểm tra lại draw trên chart còn giật không". Production probe (hover, create trend
  line, drag drawing, brush, pan; live ticks): p95 16.8 ms everywhere, one 50 ms frame while
  creating a trend line: the alert `AudioContext` (75 ms) was created in an idle gap between
  moves. Fix: `sound.ts` waits for 1 s without input as well as a long idle slice (no 10 s
  give-up). Local after the fix: 0 frames over 20 ms in every phase; the context is created
  ~1 s after the last move, running.
  Production after 37ae4cc (3 runs x 5 phases, profiler off): 0 frames over 20 ms, 0 long
  animation frames.
- Files: `frontend/src/services/notifications/sound.ts`, `frontend/tests/ui/alertSoundUnlock.test.ts`.

## Earlier session (2026-12-12, switch without blank chart/panes, stale cold close, maximized pane legend)

- User: fix the remaining no-hover blank, the stale close of a cold window, switching with
  indicators ("fix hết"), then "lỗi indicator rsi" (screenshot: AUDJPYm 1M, price pane full
  height, Better RSI legend floating mid-pane), "code common để mọi indicator được hưởng lợi".
- Every symbol picker (watchlist, Symbol Search, mobile Markets and symbol sheet) goes through
  `useChartSymbolSwitch`: picked row highlighted at once, chart keeps the old symbol until
  `whenChartWindowReady` resolves (window read + `prepareIndicatorRuntimeResults` for every
  shown indicator, generic; budget `SWITCH_HOLD_MS` 700), then one `flushSync` commit.
  Local (prod API, 10 switches, EMA + RSI): 0 blank candle frames, 0 empty RSI frames (was
  4-26), switch ~330 ms after the click cold, ~185 ms cached; rows clicked faster than that are skipped (last pick wins).
  Production after f54f235 (Vercel, EMA + RSI, press without hover, 10 switches): 0 blank
  candle frames, 0 empty RSI frames, ~300 ms cold, ~110 ms cached.
- Stale close: API folds the newest streamed tick into a cached forming bar (`forming_bar.go`,
  redeployed by the user 2026-12-12: on production the cached 15m forming bar closed at the
  API's newest tick in 13/16 reads, the rest only a tick that landed between the two calls);
  browser applies the streamed price on every cold-window
  publish (`applyStreamedPrice`), so it is fixed before the backend redeploy too.
- RSI report: could not reproduce the exact state; the full-height price pane matches "Maximize
  pane" (other panes get factor 0). Legends, Pine labels and pane buttons of maximized-away panes
  are now hidden from the state (`paneHiddenByMaximize`), not only from measured tops. Ask the
  user for steps if a pane disappears without a maximize.
- Checks: typecheck, eslint, unit 865/865, `go vet` + `go test ./internal/mt5stream`, Playwright
  108 passed / 2 skipped (prod API) + 53 symbol-switch specs rerun after the picker hook, build.
- Files: `frontend/src/hooks/useChartSymbolSwitch.ts`, `frontend/src/components/{toolbar/SymbolSearch.tsx,mobile/MobileMarkets.tsx,mobile/MobileSymbolPicker.tsx}`, `frontend/src/components/watchlist/Watchlist.tsx`, `frontend/src/services/market-data/{chartHistoryPrefetch.ts,MarketDataService.ts}`, `frontend/src/services/{indicatorRuntimeCache.ts,indicatorRuntimePolicy.ts}`, `frontend/src/hooks/useMarketData.ts`, `frontend/src/components/chart/{PriceChart.tsx,ChartLayoutWorkspace.tsx}`, `frontend/tests/chart/{indicatorRuntimePrepare,feedLiveCandles}.test.ts`, `frontend/tests/browser/indicatorPaneOrder.spec.ts`, `backend/internal/mt5stream/{forming_bar.go,forming_bar_test.go,service.go}`.

## Earlier session (2026-12-11, smooth symbol switching + drawing hitch)

- User: "khi tôi chọn liên tục nhanh giữa các mã có hiện tượng giật nhẹ ... draw trên chart
  cảm giác vẫn chưa mượt". Measured with Playwright (msedge headless) CDP screencasts, frame by
  frame, plus long-animation-frame and rAF timing, on the dev server with the production API.
- Cold switch blank (fixed): first visit of a symbol showed 0 bars for ~200-300 ms (75 ms
  debounce + request). Watchlist rows now prefetch the chart history on hover (80 ms), on
  primary pointerdown and for the next-but-one row on arrow keys (`prefetchChartSelection`; hover is
  `useChartPickWarmup` since 2026-12-22).
  150 ms dwell: no blank frame; 70 ms press: one 17 ms blank in 10 switches (was 5 x ~300 ms).
- One wrong frame after a switch (fixed): new bars painted at the old logical range, price
  label clamped, "»" flashed. Market-change/auto-fit write now runs in a microtask after
  commit (`afterCommit.ts`), not a rAF registered after LWC's paint rAF.
- HTML price label one frame behind the canvas on pan/zoom (fixed): `flushSync` around
  `viewportVersion.bump()` in `scheduleVersionBump`'s rAF.
- Cached switch showed the old close, jumping ~80-110 ms later (fixed): `MarketDataService`
  records when a kline was detached (`noteSeriesDetached`); the cache-hit path calls
  `catchUpCachedSeries` (replays watchlist ticks received since).
- Drawing: without the profiler hover/create/drag/brush/pan ran at 60 fps (p95 16.9 ms, 0 long
  frames, also with 80 drawings); canvas, crosshair and endpoints are in sync. Fixed: ~82 ms
  hitch on the first click (AudioContext construction now in an idle slice >= 40 ms where
  sticky activation exists), and the legend change text built an Intl formatter on every
  crosshair move (cached `fixed`).
- Not fixed (noted in KNOWN_ISSUES): cold server window can carry a stale last close fixed by
  the refresh ~30 ms later; indicator series are re-added on a switch (not measured with
  indicators).
- Checks: typecheck, eslint, unit tests (chart 345, watchlist/architecture/drawing/ui 517),
  full Playwright suite on `frontend-dev-prod-api` 108 passed / 2 skipped (on plain
  `frontend-dev` without a backend the alert specs time out, as the testing lesson says), build.
- Production check (2026-12-11, Vercel success for 4498324, headless Edge 1400x900, anonymous,
  watchlist EURUSDm/XAUUSDm/BTCUSDm/USDJPYm/US30m; candle canvas pixels + DOM per frame and CDP
  screencasts): 10 switches with a 150 ms hover: 0 blank frames, history request sent before
  the click; press with no hover at all on a first visit: ~200 ms blank (fetch starts at the
  press); pan back then switch: first painted frame already at the newest bar, label on the
  price line, no "»"; price-axis drag: label 8 px above the line in all 42 moving frames (no
  lag); first chart click: no long frame, AudioContext (76-80 ms) built 0.5 s later when idle,
  3.3 s later while the mouse kept moving.
- Files: `frontend/src/components/chart/{afterCommit.ts,PriceChart.tsx,chartLegendFormat.ts}`, `frontend/src/hooks/useMarketData.ts`, `frontend/src/services/market-data/{MarketDataService.ts,chartHistoryPrefetch.ts}`, `frontend/src/components/watchlist/Watchlist.tsx`, `frontend/src/services/notifications/sound.ts`, `frontend/tests/chart/afterCommit.test.ts`; lessons in chart-viewport, data-and-backend, testing, series-and-drawings.

## Earlier session (2026-12-11, watchlist deleted on another device dropped on 404)

- User: "làm luôn phần xử lý 404 khi list bị xoá". Frontend only (31f9798).
- `isListGoneError` (status 404) in `watchlistLayoutVersion.ts`. `writeListAtVersion` and the new
  `setRemoteActiveOrDrop` (all three active-list switches) call `dropListDeletedElsewhere`:
  conflict counter bumped (queued writes dropped), version forgotten, list removed, the first
  list made active if it was active (server falls back to the first list by position), sort
  atoms updated, warn toast "Watchlist deleted on another device". No toast when this page had
  already removed it (its own delete answering 404).
- Checks: typecheck, eslint, `test:watchlist` 74 pass, build. Production (Vercel success for
  31f9798, built-in browser, 1400x900): throwaway "ZZ 404 test" made over the API, page reloaded,
  selected in Open list... (PUT /active 200), deleted over the API, then Rename in the page ->
  PATCH 404 -> list gone, "Watchlist" active again with its 3 sections, toast shown, no "sync
  failed"; server: only "Watchlist" (active, v13).

## Earlier session (2026-12-11, deleting a watchlist changed elsewhere refused with 409)

- User: "làm luôn phần chặn xoá list".
- Backend (needs the user's rebuild; no migration): `Store.Delete(ctx, userID, id, baseVersion)`,
  one DELETE with `AND ($3 IS NULL OR layout_version = $3)`; 0 rows with a baseVersion -> load ->
  `ConflictError` (or 404). Handler reads `?baseVersion=` (DELETE has no body), 400 when not
  an integer, 409 via `conflictResponse`.
- Frontend: `deleteWatchlist(id, baseVersion)` puts the query in the path (the node test build,
  tsc6 + tsconfig.test.json, rejects ky's `searchParams` option although `tsc` accepts it).
  `removeWatchlistAtom` deletes through `writeListAtVersion` (now returns whether the write
  applied, `send` may return null); on 409 `showStoredListAfterConflict(..., restoreAt)` puts
  the stored list back at its old index with "... was changed there, so it was not deleted.";
  the active-list switch is sent only after a successful delete.
- Checks: go build/vet/test (`TestDeleteRefusesStaleBaseVersion`), gofmt; integration test
  extended (skipped, no Postgres). Frontend typecheck, eslint, `test:watchlist` 73 pass, build.
- Production check after the user's rebuild (2026-12-11, built-in browser, signed in, 1400x900,
  throwaway list "ZZ delete test" made over the API): `DELETE ?baseVersion=0` -> 409
  `watchlist_layout_conflict` with the stored list, list kept; `?baseVersion=x` -> 400. Page
  reloaded (bundle has the delete toast). After a no-op PATCH from outside the store (v1 -> v2),
  Open list... -> Delete "ZZ delete test" -> Delete sent `DELETE ?baseVersion=1` -> 409; the list
  stayed in the dialog, toast "... was changed there, so it was not deleted.", server kept it at
  v2. Deleting again sent `?baseVersion=2` -> 200 (version taken from the 409 body), then
  `PUT /active` 200; only "Watchlist" left (v13, 9 symbols, 3 sections, unchanged).

## Earlier session (2026-12-11, watchlist rename/sort/sharing refused when stale)

- User: "làm luôn phần chặn ghi đè cho rename/sort".
- Backend (needs the user's rebuild; no migration): `WatchlistPatch` (PATCH body + `baseVersion`),
  `Store.Update(ctx, userID, id, patch)`. `Repo.Update` is one UPDATE with
  `AND ($8 IS NULL OR layout_version = $8)` and `layout_version + CASE WHEN $8 IS NULL THEN 0
  ELSE 1 END`; 0 rows with a baseVersion -> load -> `ConflictError` (or 404). Handler helper
  `conflictResponse` answers both PUT layout and PATCH. Without baseVersion PATCH neither checks
  nor bumps, so pages still on the previous bundle (PATCH unqueued, no baseVersion) do not 409
  their own next layout write.
- Frontend: `writeListAtVersion` (queue + baseVersion + 409 -> `showStoredListAfterConflict`)
  shared by `replaceRemoteLayoutFromLocal` and `updateRemoteListFromLocal`; rename, sharing,
  sort and the post-create sort use it.
- Checks: go build/vet/test (`TestUpdateRefusesStaleBaseVersion`), gofmt; integration test
  extended (skipped, no Postgres here). Frontend typecheck, eslint, `test:watchlist` 73 pass,
  build.
- Production check after the user's rebuild (2026-12-11, built-in browser, signed in,
  1400x900, list at v8): API PATCH `{name: same, baseVersion: 7}` -> 409
  `watchlist_layout_conflict` with the stored list (v8, unchanged); `{sortKey: same,
  baseVersion: 8}` -> 200 v9; `{name: same}` without baseVersion -> 200, still v9. Page (new
  bundle): three quick clicks on "Sort by Symbol" (manual -> asc -> desc -> manual) sent three
  PATCH 200 (59-134 ms), v9 -> v12, no self-conflict, no toast, back to manual. After a no-op
  PATCH from outside the store (v13) one sort click sent PATCH -> 409, the page kept manual
  order and showed the "Watchlist changed on another device" toast; server stayed manual v13.

## Earlier session (2026-12-11, watchlist stale writes refused with 409)

- User: "làm luôn phần chặn ghi đè 409 ở backend" (follow-up of the cross-device refresh below).
- Backend (needs the user's rebuild; `run-backend-production.ps1` runs migration 0045):
  `watchlists.layout_version`, `Watchlist.LayoutVersion` (`layoutVersion` in JSON, also in
  `/sync/bootstrap`), `WatchlistLayout.BaseVersion`. `ReplaceLayout` locks the row, compares,
  returns `*ConflictError{Current}` -> handler 409 `{error, code: watchlist_layout_conflict,
  details: {watchlist}}`; every accepted replace and every add/remove that changes a row bumps the
  version. PATCH (rename/sort/shared) does not bump it (a sort click and a layout write from the
  same page are not serialized and would conflict with each other).
- Frontend: `store/watchlistLayoutVersion.ts` (versions per list, conflict counter, 409
  parser). `replaceRemoteLayoutFromLocal(get, set, list)` sends `baseVersion` when known; on
  409 `showStoredListAfterConflict` swaps in the stored list + warn toast, and writes queued
  before the conflict are dropped. Both directions are backward compatible.
- Checks: go build/vet, `go test ./internal/watchlists ./internal/workspace ./internal/httpserver`
  (new `TestReplaceLayoutRefusesStaleBaseVersion`); `repo_integration_test.go` needs
  `WATCHLISTS_INTEGRATION_DATABASE_URL` (no Postgres here, skipped). Frontend typecheck,
  eslint, `npm run test:watchlist` (73 pass), `npm run build`. Not checked in a browser.
- Production check after the user's backend rebuild (2026-12-11, built-in browser, signed in,
  1400x900): `GET /watchlists` returns `layoutVersion` (migration applied) and the user's two
  sections were still stored; the deployed bundle has the 409 handling. A layout PUT with
  `baseVersion` = stored - 1 answered 409 `watchlist_layout_conflict` with the stored list
  (2 sections) and changed nothing. UI: after bumping the version from outside the store, a
  section rename in the page sent PUT -> 409, the page kept "Cyrpto", showed the "Watchlist
  changed on another device" toast, server unchanged (v5). Cross-device refresh: while
  testing, a section "aâ" made on the user's other device appeared in the page after focus
  (GET /watchlists), without F5. Not run: a successful write right after a 409 (would change
  the user's data; covered by the version being remembered from the 409 body).

## Earlier session (2026-12-11, watchlist sections not synced to another computer)

- User: sections made in the watchlist on one computer do not show on another.
- Cause (from code; production DB/Chrome not reachable from this session): the frontend read
  watchlists only in `/sync/bootstrap` (F5) and every edit PUTs the whole layout
  (`/watchlists/:id/layout`). A tab open on the other computer never saw the sections, and
  any edit there (move/add/remove symbol, sanitize) wrote its section-less layout back, so
  the server could lose sections that the first computer still shows from memory.
- Fix (frontend only): `refreshRemoteWatchlistsAtom` + `useWatchlistRemoteRefresh` re-read
  `GET /watchlists` on focus/visible and every 30 s while visible; compare with
  `watchlistsSignature` (section ids ignored) through the same pipeline as the bootstrap
  (`readRemoteWatchlists`) and apply only on a difference; dropped when a local write ran
  during the read (`localWriteGeneration` / `localWritesInFlight` in `runRemoteSync`).
- Checks: typecheck, eslint, `npm run test:watchlist` (69 pass), `npm run build`. Not
  checked in a browser: needs two signed-in sessions.
- If the server already lost the sections: on the computer that still shows them, do not F5;
  rename or move any section there once, which PUTs the full layout with every section.

## Earlier session (2026-12-11, chart after F5 + the history limit=5000 request)


- User: "Chart cũng load chậm sau F5 => optimize luôn" and "có một request limit=5000 không
  rõ từ đâu => điều tra FIX". Production (signed in, EURAUDm 1m, EMA + RSI): catalog ~590,
  `/sync/bootstrap` 937-1021, chart `1m limit=900` 1110-1179, indicator values ~1.5 s.
- limit=5000 = indicator warm-up downloaded by the browser
  (`indicatorRuntimeCache.loadHistoryContext`, 1m target 5000 bars), merged in front of the
  chart and posted with every `compute-batch`: 503 KB up, 733 KB down, 320-435 ms, ~1/s.
- Backend ce42b7e (needs the user's rebuild): `historyContextBars` on compute requests, the
  runtime prepends feed bars itself (`pineruntime/history_context.go`). Old requests unchanged.
  ce42b7e also deleted two frontend files by mistake; 4e7cd6f restored them.
- The user rebuilt the backend. Checked on production before the frontend push (XAUUSDm 5m,
  EMA 200 + RSI 14 posted from the page): 900 bars + `historyContextBars: 5000` = the 5000
  posted bars value for value (max diff 0), 88 KB up / 84 KB down / 281 ms (first read of the
  feed) instead of 487 / 454 KB / 889 ms.
- Frontend switch pushed: `indicatorRuntimeCache.withHistoryContext` adds
  `historyContextBars` (target bars per interval) and posts only the chart bars; the browser
  no longer downloads `history limit=5000`. Removed `services/indicatorWarmupCandles.ts` and
  its test.
- Production after 71ee53a (XAUUSDm 5m, EMA 21 + RSI): no `limit=5000` read; each
  compute-batch posts 89 KB with `historyContextBars: 5000` (was ~503 KB), 190-300 ms; EMA
  drawn from the chart's left edge. Body size measured by wrapping `window.Request` (ky
  builds a Request per call; wrapping `window.fetch` sees nothing).
- Chart prefetch (frontend, pushed): `chartBootSelection.ts` + `useChartHistoryPrefetch` +
  `claimChartHistoryPrefetch` in `useMarketData`. Not testable locally signed out (the
  workspace is ready before the catalog), check the `marketlens:chart:prefetch-*` marks on
  production.
- Production after a32c203 (second F5, the first one writes the selection): prefetch 603-675
  (`1m limit=900` 604-673, was 1110-1179), `/sync/bootstrap` 854-916, the chart paints from
  the store at bootstrap and revalidates (`limit=20&refresh` 939); no second 900 read.
  Indicators: definition + `limit=5000` 939-1056, first compute-batch 1064-1307 (values at
  ~1.3 s, was ~1.5 s); the server warm-up removes the 5000 read and shrinks each batch.

## Earlier session (2026-12-11, BTCUSDT.P price as early as MT5 after F5)

- User: "làm luôn cho BTCUSDT.P hiện giá sớm như MT5". Added User Timing marks per feed
  stage (5424fcf) and measured production: both sockets start together (~640 ms), MT5 opens
  at 771 and quotes at 824, Binance Futures opens at 921 and quotes at 969. A probe showed
  why: one WebSocket handshake per host at a time (alone 120-130 ms, second one 270-340 ms);
  REST `/binance-futures/ticks` answers in 63 ms. The earlier "waits for /sync/bootstrap"
  guess was wrong.
- Fix (frontend only, no backend rebuild): a queued socket reads its cached quotes over REST
  once (`streamHandshakes.ts`, `BackendFeedProvider.readCachedQuotes`).
- Checks: typecheck, eslint, `npm run test:watchlist` (65 pass). The local `next build` was
  not run because another session's dev server holds `.next`; Vercel builds on push.
- Another session is editing drawing/toolbar/localization files in this tree; commit only
  your own files.
- Production after the dd7715c deploy (signed in, 1400x900, times from navigation): both
  sockets start at ~604; `/binance-futures/ticks` 607-669; BTC quote 670 (runs: 670, 758,
  2662 vs start 2585), MT5 quote 837-907. BTC now paints ~150 ms before MT5 instead of
  ~150 ms after; BTC's daily-change read starts at 670 and Chg shows with the price.

## Earlier session (2026-12-11, left toolbar Cursors + Forecasting menus)

- User: Cursors menu and the Forecasting/measurement group "chưa khớp với tradingview"
  (function + UI). Measured on tradingview.com anonymously (OANDA:XAUUSD 15m, 1400x900, dark);
  numbers are in `marketlens-lessons/references/tradingview-parity.md`.
- Data-driven: manifest `pointer` (lines/labels/image/spot), `section`,
  `menuDividerBefore`; `cursorPointer.ts` turns it into crosshair options and CSS cursors.
  `CursorModeOverlay` writes `--chart-pane-cursor` on the chart root (globals.css applies it
  to the LWC pane cells). `LongPressValuesTooltip` + `valuesTooltip.ts` (preference
  `valuesTooltipOnLongPress`, default on). The "positions" group is gone (Long/Short live in
  "measurements"); stored favourites/tool ids are unchanged.
- Specs: group arrows are named by TV group label; tool rows are picked with `.last()`
  (rail button and row share the tool name, as in TV).
- Checks: typecheck, eslint, unit drawing/chart/ui/architecture, Playwright toolbar specs,
  build.
- Production check (a277475, tradingterminal.io.vn, anonymous, headless Edge 1400x900 dark,
  real mouse/keyboard): Cursors menu 262x390 at 53,42 with TV rows/dividers/switch on;
  pane cursors per tool (Horizontal/Vertical svg "14 14", Dot "11 11", Arrow default, Magic
  svg, Eraser "5 5", Cross crosshair); long press: nothing at 300 ms, card at 700 ms at x+12
  (#131313, OHLC/Change/Vol), follows the pointer, gone on release; Demonstration spot,
  stroke gone after 4.5 s, no drawing created, hint 238x45 at 434,787; Forecasting menu
  293x590 with FORECASTING / VOLUME-BASED / MEASURERS, ? and star on hover; no console errors.
- Found there: during an Alt+drag stroke the crosshair stayed where the drag began (TV keeps it
  on the pointer). Fixed: `CursorModeOverlay` `onStrokePointerMove` ->
  DrawingLayer `followStrokePointer` (fromEvent + followPointer); spec asserts the crosshair
  moves and the chart does not pan (fails without the fix).

## Earlier session (2026-12-11, production check: watchlist boot copy + /auth/session)

- User: "đã build lại be". Vercel deployed b98b931; the user rebuilt the backend.
- First F5 wrote the boot copy (1 list, 9 symbols). Next loads (signed in, 1400x900, times
  from navigation, JS start = `mt5/symbols` request): run A JS 565, `accounts:lookup`
  602-858, `/auth/session` 876-1007 (131 ms, was ~466), bootstrap 1018-1127, the MT5
  daily-change 1H reads (sent on each symbol's first stream quote) 950-1057, i.e. prices
  on screen before `/auth/session` answered. Run B: JS 491, session 768-916 (148 ms),
  bootstrap 923-993, first MT5 quote 811, all MT5 Chg references 915.
- From JS start: prices +320 ms and every MT5 Chg +424 ms (before: rows +950 ms, prices
  ~+1110 ms). BTCUSDT.P (Binance futures stream) filled after the bootstrap (1155 ms).
- The account's chart was BINANCE:BTCUSDT.P 1m with MA + RSI on the server before these
  loads (read-only GET /settings); nothing in this work writes chart settings.

## Earlier session (2026-12-11, watchlist rows before sign-in finishes)

- User: "Phần còn chậm => làm hết" (rows still waited for auth + bootstrap).
- Measured on production from JS start (~1250 ms): Firebase `accounts:lookup` 1258-1619,
  `/auth/session` 1622-2088, `/sync/bootstrap` 2091-2171, rows ~2200. All serial.
- Backend (`internal/auth`): `EnsureGoogleSession` first tries `reuseAccessCookie`: valid
  access JWT + local ID-token verification (`VerifyGoogleTokenSignature` ->
  `VerifyIDToken`, no Firebase RPC) + same user -> answer from the cookie, no new tokens.
  Rationale: that cookie already authorizes every API call and refresh never consults
  Firebase, so the revocation RPC there protected nothing. Every other path is unchanged.
  Tests: `...ValidAccessCookieSkipsRevocationRoundTrip`, `...WithoutValidAccessCookie...`,
  `...AnotherUsersAccessCookie...`, `TestVerifyGoogleTokenSignature_...`; go vet/test/build.
  **Needs the user's backend deploy.**
- Frontend: `store/watchlistBootCache.ts` (localStorage `marketlens.watchlistBootCache.v1`:
  uid, activeId, lists, savedAt; 30-day max age). `hydrateWatchlistAtom` paints it and
  sets `watchlistBootCacheOwnerAtom`; `isRemoteSyncEnabled` is false while that is set;
  `applyRemoteWatchlistsAtom` clears it; `useWorkspaceBootstrap` calls
  `markWatchlistsServerOwnedAtom(user.uid)` after applying the server lists (writes the copy;
  `subscribeWatchlistBootCache` keeps it current) and `discardWatchlistBootCacheAtom` on
  anonymous, another uid or sign-out. `useMarketDataBootstrap` also depends on
  `marketSymbolsAtom` so rows painted before the catalog subscribe once it answers.
- Verified locally (another session's dev server on :3000, guest): a seeded copy of another
  uid was gone from screen and storage by the first sample (1116 ms). The signed-in paint
  needs production (no local sign-in). test:watchlist 62/62, tsc, eslint, build.

## Earlier session (2026-12-11, production check: watchlist prices after F5)

- User: "Có, đo lại". Vercel deployed 74ab635 (status success 75 s after the wait began).
- On tradingterminal.io.vn (signed in, 1400x900, built-in pane, same 15 ms DOM sampler), two
  reloads: rows 2694 ms -> MT5 prices 2887 ms (+193) -> every price and Chg 3067 ms (+373,
  BTCUSDT.P last); rows 1322 ms -> first price 1483 ms (+161) -> all filled 1569 ms (+247).
  Before the fix: rows 1574 ms -> values 2549 ms (+975). Ticks after that: XAUUSDm row
  steps 1004 / 991 / 1007 / 1017 / 1006 ms, still TradingView's once-a-second pace.
- Rows still wait for `/auth/session` (511 ms in the first run) + `/sync/bootstrap`
  (NEXT_TASKS, Medium).

## Earlier session (2026-12-11, watchlist prices right after F5)

- User: "khi tôi f5 thì phần watchlist này đang load chậm mặc dù data ít => optimize".
- Measured on tradingterminal.io.vn (signed in, 1400x900, built-in pane, DOM sampled every
  15 ms from right after navigate + resource timings): rows at 1574 ms all "—", every price
  and Chg at 2549 ms, then row changes every ~1 s. A separate WebSocket to `/mt5/stream`
  got its `snapshot` (cached ticks) 52 ms after `set_symbols`; the 1H daily-change reads
  finished at ~1810 ms. So the backend was not the delay.
- Cause: `WatchRow`'s 1 s leading + trailing throttle (TradingView's row refresh pace)
  treated the empty first render as a shown value and opened its window; the snapshot price
  ~100 ms later waited ~900 ms. Same for newly added symbols.
- Fix: `components/watchlist/quoteRefresh.ts` (`quoteRefreshDelay`, `showsQuoteAtOnce`)
  and `useThrottledQuote` in `Watchlist.tsx`: only a shown price opens the window; the
  first price, a cleared quote, another symbol and the daily change filling in show at
  once; ticks keep the 1 s pace.
- Verified on the local dev server (production API, guest; a guest watchlist is not kept
  across reloads, so measured by adding symbols, same empty-mount path): NZDUSDm row 109 ms,
  price 122 ms, Chg% 191 ms, then 1192 / 2197 ms steps. Tests 60/60 (test:watchlist, new
  quoteRefresh.test.ts), tsc, eslint, build. Not yet checked on production (needs deploy).
- Rows still appear only after `/auth/session` (~425 ms) + `/sync/bootstrap`; see
  NEXT_TASKS for a local watchlist copy.

## Earlier session (2026-12-11, US market holidays in stock daily change)

- User: "làm luôn phần ngày nghỉ lễ Mỹ". Before: stock Chg rolled at 09:30 New York on every
  weekday, so on a holiday it read ~0% all day, and after an early-close day it measured
  from 16:00 (Exness keeps quoting) instead of the 13:00 close.
- Fix (26858ea): `usMarketCalendar.ts` (rule-based NYSE calendar: ten holidays with
  Saturday -> Friday / Sunday -> Monday observance, New Year on a Saturday not observed,
  Good Friday via Easter, 13:00 early closes on the day after Thanksgiving and on July 3 /
  December 24 when Monday-Thursday). `DailySession.tradingDay` replaces the weekday-only
  `openMinutes`; `sessionCloseBounds` takes the close of the trading day before the newest
  open, valid until the next open; `sessionChangeReference` returns null if no trading day
  is found within 14 days.
- Verified: `usMarketCalendar.test.ts` equals the NYSE 2026-2028 holiday and early-closing
  calendar (announced 2025-12-23); session tests for Thanksgiving, the 2026-11-27 early
  close and Good Friday; test:watchlist 56/56, test:architecture 17/17, tsc, eslint, build.
  Production: calendar code in the bundle, AAPLm -3.31% (unchanged), chart returned to
  EURAUDm. Holiday behaviour cannot be seen live today (not a US holiday).
- Not modelled: unscheduled closures (national days of mourning, weather).

## Earlier session (2026-12-11, US stock daily change from the 16:00 New York close)

- User: "Làm cổ phiếu luôn". All 103 Exness stocks are USD listings; most trade extended
  hours, so the D1 bar closes ~19:00 New York. TradingView scanner (`america/scan`,
  `close, change, premarket_change`) vs Exness bars on Friday pre-market: old D1 Chg% was
  AAPLm -0.10 / NVDAm +0.68 against TradingView -3.08 / -5.46.
- Fix (e8dc270): `NEW_YORK_STOCK_SESSION` (close 16:00, `openMinutes` 09:30, weekdays) for
  `assetClass === "stock"` with quote USD. The reference is the 16:00 close before the last
  weekday 09:30 open, so before the open Chg keeps the previous session (like TradingView);
  `sessionCloseBounds` handles both session kinds. Simulated with the compiled module on
  real bars: AAPLm -3.40 (TradingView -3.08 plus pre-market -0.38), NVDAm -5.52 (-5.46).
  JPM/KO/XOM/BABA (regular hours only) are unchanged: their Exness data stops at ~15:45 New
  York, so they differ from TradingView's official close.
- Production (built-in pane, new bundle confirmed): AAPLm title -3.30% at 340.50; against
  TradingView's Wednesday close (341.43 / 0.9692 = 352.28) that price is -3.34%. Chart
  returned to EURAUDm (+0.28%). Tests 50/50 (test:watchlist), tsc, eslint, build.
- Not modelled: US holidays/half days (Chg rolls at 09:30 on a holiday).

## Earlier session (2026-12-11, index/commodity daily change + crypto check)

- User: "làm luôn cho chỉ số và hàng hóa, Crypto chưa kiểm tra trên giao diện => làm hết đi".
- Measured TradingView's Chg with its public scanner (`scanner.tradingview.com/<market>/scan`)
  against Exness H1 bars per candidate boundary hour (the chart WebSocket probe was not
  allowed, so no session strings). OANDA US30USD, Pepperstone NAS100, TVC:USOIL, OANDA
  XAUUSD/EURAUD end their day at 17:00 New York; crypto feeds use Etc/UTC. Exness pauses
  every index/energy/metal CFD 22:00-23:00 UTC (UKOIL 22:00-01:00), so the last bar before
  the pause is that close.
- Fix (bb71a53): `dailySessionFor` also gives index and commodity the 17:00 New York
  session (`NEW_YORK_CLOSE_CLASSES`); stocks and crypto keep D1. USOIL/UKOIL/XNGUSD are
  classified "forex" by `inferAssetClass` (base/quote USD), which already used it.
- Production (built-in pane, new bundle confirmed): BTCUSDm title -0.64% / -0.60% (D1 UTC
  -0.66%; TradingView Coinbase -0.62, Bitstamp -0.67, Binance -0.71); US30m -0.40% (OANDA
  US30USD -0.40/-0.41; old D1 -0.44); USOILm -4.24% (TVC:USOIL -4.17 at that tick, same
  calculation -4.17; old D1 -3.79); USTECm -0.46 vs Pepperstone -0.42 (old -0.09). Chart
  returned to EURAUDm (+0.27%). Not matched by either rule: OANDA DE30EUR/AU200AUD/HK33HKD
  (their day ends at the futures break) and natural gas (Exness 3.60, OANDA 3.79, NYMEX
  4.03 are different contracts; Exness gapped -1% at the 23:00 UTC reopen). A 409 on a
  symbol switch was the known multi-tab layout save conflict, unrelated.

## Earlier session (2026-12-11, production check: Indicators browser)

- User: "đã deploy, test trên production đi". The e9db449 Vercel build was cancelled as
  stale; e9d1b50 (which contains it) deployed. A first check right after the deploy still
  got the old bundle (StoreRow without `transition-[background-color,opacity]`); after a
  reload the new chunk was served.
- On tradingterminal.io.vn (signed in, 1400x900, built-in pane, DOM sampled every 15 ms):
  first open Loading catalog -> 8 rows at 64 ms, no "No indicators found." flash and no
  "Loading public indicators..."; reopen paints 8 rows in its first frame; typing "rsi",
  clearing and retyping change rows with no Loading line; 2-9 ms per key. Requests: one
  `/indicator-store` per open, one `?query=rsi` per typed query (backend still filters).
  Real input: "ma" -> SMA/EMA/MACD, Backspace -> 7 rows, Escape closes and refocuses the
  Indicators button. Nothing was added to the chart. The Store has no public scripts on
  production, so the dimmed-stale-rows path is covered only by the routed Playwright spec.

## Earlier session (2026-12-11, Indicators browser without flicker)

- User: "optimize luôn popup Indicators cho mượt như vậy", then "lọc vẫn để be nhé" (the
  Store stays filtered by the backend). Measured on tradingterminal.io.vn: rendering was
  already cheap (8 rows, 2-3 ms per key); the jank was state flicker. First open painted
  "No indicators found." then "Loading indicator catalog..."; every open and every query
  inserted "Loading public indicators..." and hid the Store rows until
  `/indicator-store?query=` answered (200 ms debounce + ~50 ms).
- Fix (`IndicatorMenu.tsx`, desktop and mobile): Store answers are cached per trimmed
  query (50 entries) and painted at once, then refreshed from the backend; while a new
  query is answered the previous rows stay, dimmed with `aria-busy`; the Loading line only
  shows when nothing else is on screen and "No indicators found." only after the backend
  answered the current query; the first request of an open is not debounced, typing still
  is. `peekIndicatorCatalog()` lets a reopened browser paint the catalog in its first frame.
- Verified on the local dev server (production API): first open Loading -> 8 rows, reopen
  rows at once, typing/clearing no Loading line; requests: one per open, one per typed
  query. New spec "indicator Store keeps its rows on screen while the backend answers a
  query" (routed slow Store) passes 3/3 and fails on the old code; desktopOverlayRegression,
  mobileFeatureParity, chartLayoutWorkspace 22/22; test:indicator-catalog, tsc, eslint, build.

## Earlier session (2026-12-11, production check: forex daily change)

- User: "Kiểm tra production". Vercel deployed 7088b68 at 09:36 UTC; Claude in Chrome was
  not connected, so the built-in browser pane was used (signed in, mobile-width layout). An
  already-open tab still ran the old bundle (title +0.12%); after a reload the title read
  "EURAUDm 1.65919 ▲ +0.27%" (TradingView +0.27%). Markets list, each row recomputed from
  production `/mt5/history` (close of the H1 bar ending 2026-12-10 22:00 UTC; old D1 close in
  brackets): EURAUDm +0.26 (+0.09), XAUUSDm +1.06 (+1.54), AUDJPYm -0.02 (+0.20), NZDUSDm
  +0.73 (+0.85), USDCADm -0.35 (-0.41), USDCHFm -0.96 (-0.93), USDJPYm -0.32 (-0.29),
  CHFJPYm +0.65 (+0.65): every row equals the 17:00 New York value. Crypto (D1) was not
  opened on the chart, to leave the user's layout unchanged; its path is untouched and
  unit-tested.

## Earlier session (2026-12-11, forex daily change from 17:00 New York)

- User (screenshot of both tabs): "EURAUD trên tradingview +0.27% còn marketlens +0.10%,
  sao chênh khác vậy", then "fix luôn". Production `/mt5/history` EURAUDm: the D1 bar
  2026-12-10 closed 1.65744 (00:00 UTC, Exness server time) -> +0.11%. TradingView's forex
  day ends 17:00 New York = 22:00 UTC in winter; the H1 bar 21:00 UTC closed 1.65467 ->
  +0.28% (TradingView +0.27%, its own feed).
- Fix: `dailySessionFor` picks the 17:00 New York session for MT5 forex/metal symbols;
  `sessionChangeReference` reads the close of the H1 bar ending at the newest session close
  before the quote (weekend -> Thursday's close, first Sunday tick -> Friday's) and returns
  null when the H1 window cannot prove that close, so `MarketDataService` retries after
  30 s instead of caching a wrong close. Other asset classes keep the D1 reference.
- Verified: unit tests with the real EURAUDm bars, DST switch, weekend, Sunday open, stale
  window (test:watchlist 45/45); tsc, eslint, build. Frontend only: Vercel deploys on push.

## Earlier session (2026-12-11, production check: Symbol Search performance)

- User: "đã deploy, test trên production đi". On tradingterminal.io.vn (signed in, 1400x900,
  built-in browser pane; Claude in Chrome was not connected): the deployed dialog mounts 16
  of 2035 rows (`aria-setsize` 2035, 170 nodes). Open 7-15 ms, each keystroke / delete 2-6 ms
  (MessageChannel tick + forced layout). Real typing ("xau", "eur") filters and highlights;
  wheel scroll shows rows 34-44 with 22 mounted; scrolled to the end shows the last row
  (ZTOm, 12 px bottom padding); a new query returns to the top; ArrowUp wraps to the last
  of 24 results in view, ArrowDown wraps to the top; hover highlights; Escape closes and
  focus returns to the symbol pill. No symbol was picked, so the user's chart is unchanged.

## Earlier session (2026-12-11, Symbol Search performance)

- User: "input search tôi cảm thấy chậm khi nhập/xoá text, lúc bật popup lên cũng lag =.
  optimize". Measured on the dev server (`frontend-dev-prod-api`, 2035 symbols): the dialog
  mounted every row (18.6k DOM nodes); open 390-556 ms, a keystroke 216-488 ms, and only
  6-14 ms once a query left ~20 rows.
- Fix (`SymbolSearchDialog`, shared with the watchlist "Add symbol"): virtual list with fixed
  58 px rows + overscan, `memo` rows with stable handlers (hover re-renders two rows),
  search keys built once per catalog, keyboard scroll by row maths. Now open 13-20 ms, a
  keystroke 7-11 ms, 170 nodes. Behaviour unchanged: ranking, highlight, arrows with wrap,
  Enter, click, Escape, focus return.
- Verified: wheel scroll / scroll to the end / hover + click in the pane; the 3 specs using
  the dialog (18 tests) pass; new assertion in `desktopOverlayRegression` (<= 30 mounted
  options, last row reachable) passes 3/3; test:ui 82, tsc, eslint, build.
- Frontend only: Vercel deploys on push.

## Earlier session (2026-12-11, production check: Pine paint order)

- User: "test nốt thứ tự vẽ trên production đi". Probe saved through the Pine editor on
  tradingterminal.io.vn (AUDJPYm 15m, 1400x900), written in the opposite order of the paint
  order: `hline(70, red, solid, 3)`, then `plot(70, white, 8)`, then
  `fill(hline(60), hline(80), color.blue)`. Pixel column in the pane: green 1 px (hline
  80), blue fill, white 2 / red 3 / white 2 (plus 1 px edges), blue, green 1 px (hline 60):
  the hline is over the plot and the plot over the fill - TradingView's fills < plots <
  hlines.
- Cleanup: probe removed from the chart and deleted from My scripts (EMA kept), viewport
  reset. Every live check from the 2026-12-11 Pine work is now done.

## Earlier session (2026-12-11, production check after the per-bar fill colour deploy)

- User: "Đã deploy, kiểm tra đi". Band probe saved through the Pine editor on
  tradingterminal.io.vn (AUDJPYm 15m, 1400x900, bar spacing about 7.5 px after a wheel zoom):
  pixel rows read cyan, magenta, yellow segments (bars 6, 5, 4), a 2 px grey stub (the na
  bar k=3's colour), the gap, then green and red (bars 1, 0); blue (k=2) and orange (k=7)
  do not show because the bar left of them is na - TradingView's rule. Per-bar
  `color.rgb()` colours survive the saved `fill:1.color`.
- Cleanup: probe removed from the chart and deleted from My scripts (EMA kept), wheel zoom
  scrolled back, viewport reset.
- Still open from the list: the live check of the fills < plots < hlines paint order.

## Earlier session (2026-12-11, production check of fills/display; per-bar fill colours)

- User: "đã deploy backend, test trên production đi". On tradingterminal.io.vn (signed in,
  AUDJPYm 15m, 1400x900), probes saved through the Pine editor ("Save and add to chart"),
  then removed from the chart and deleted from My scripts (EMA kept, viewport reset):
  - Display probe (A 60/50, B 10 `display.all - display.pane`, C -20 `display.none`,
    D -40 `display.status_line`): scale 10-60, B label 10.000 and no line, C/D not in the
    scale, status line 50 / 10 / -40 - same as tradingview.com.
  - `fill(a, b)` with b `display.none` at 10: blue band down to 10, scale follows it.
  - Band probe (per-bar `color.rgb()`, na at k = 3, 8, 9): gaps right, but the whole band
    was red. Cause: a saved script stores bar 0's fill colour as `fill:1.color`, and both
    engines put the Style colour over every bar. Fixed like plots: the Style colour only
    replaces a one-colour fill (`uniformColor`); `TestFillStyleColourKeepsPerBarColours`
    fails without the change. Needs another backend deploy, then recheck the band colours.

## Earlier session (2026-12-11, plot display flags like TradingView)

- User: "Một điểm cần biết => fix" (a `display.none` plot still moved the scale). Measured on
  tradingview.com (signed in, unsaved probe on layout VLB1YHMd, removed after, nothing saved),
  plot A 50/60, plot B 10:
  - `display.none`: B not drawn, no label, scale 50-61 (B ignored).
  - `display.none` + `fill(a, b)`: fill drawn down to 10, scale 10-65.
  - `display.all - display.pane`: not drawn, label 10.000, status line 10, scale reaches 10.
  - `display.pane`: drawn, no label, scale reaches 10; `display.status_line +
    display.data_window` (-20): status line only, scale ignores it.
- Before: only the status-line flag was applied; the plot was drawn, labelled and scaled.
- Now: `applyPlotDisplay` (`pine_display.go`, both engines) sets `paneVisible`,
  `lastValueVisible`, `autoscale`; the chart skips the plot renderer, crosshair marker and
  autoscale (null) accordingly; columns without pane are sent as a hidden line.
- Verified: `TestPlotDisplayFlagsOnBothEngines`, full Go suite, vet; test:chart 337, tsc,
  eslint, build. Local app with the same four scripts: scale ranges 50-60 / 10-60 / 10-60 /
  10-60, labels and status line as on TV. Needs the backend deploy for production.

## Earlier session (2026-12-11, band fill autoscale)

- User: "sửa luôn phần autoscale plot thứ hai". `PineBandFillPrimitive.autoscaleInfo`
  (`pineBandFillPriceRange`: binary search by `timeToIndex`, both edges of the visible
  bars) adds plot2 to the pane autoscale; LWC merges a series primitive's range into the
  series' own.
- Verified on the local stack (API with CORS for 127.0.0.1:3000, probe in localStorage):
  plot B (10) hidden in the Style tab (`plot:2.visible: false`, the backend then drops it)
  scale 50-70 without the change (band past the bottom), 10-70 with it. A `display.none` plot
  still sets the scale through its own series, so it does not show the bug. test:chart 337,
  tsc, eslint, build.

## Earlier session (2026-12-11, fill(plot, plot) bands and color.rgb() like TradingView)

- User: "Sửa luôn" (vector-engine gaps), then "fix" for the na stub. Measured on
  tradingview.com (signed in, unsaved probes on the user's layout VLB1YHMd, removed after,
  bar spacing restored to 6, nothing saved), bar spacing 20, one colour per bar via
  `k = last_bar_index - bar_index`:
  - fill(plot1, plot2) is a polygon with straight edges from bar centre to bar centre; the
    segment from bar i-1 to bar i has the colour of bar i.
  - No area across a bar where either plot is na.
  - A valid bar followed by an na bar gets a stub from its centre to centre + spacing / 4
    (5 px at 20), between its own two values, in the na bar's colour; nothing on the far
    side of the gap. Same with flat and zigzag edges.
- Found: the stateful VM's plot fills only worked for flat edges (a base per segment: one
  point per bar for varying plots, so nothing showed); the vector engine refused them.
- Now: `fill_band.go` `pineBandFillSeries` for both engines (one series per run, point
  `base`, `band`, `bandEndColor`); frontend `PineBandFillPrimitive`
  (`pineBandFillShapes`, same-colour segments merged, nonzero fill for crossing edges) on
  an invisible LineSeries; write plan compares `base`. Vector `color.rgb()` (series
  components give per-bar colours; `resolveColor` handles literal ones for input defaults).
- Verified: Go tests (`fill_band_test.go` both engines, `TestVectorColorRGB`), full Go
  suite, vet; test:chart 336 incl. `pineBandFill.test.ts`; tsc, eslint, build. Browser: local
  API (CORS for 127.0.0.1:3000) + dev frontend, probe as a localStorage indicator with
  `sourceCode`: pixel columns equal TradingView's (20 px segments in the right bar's
  colour, 5 px stub in the na bar's colour, 35 px gap). Local probe removed, servers stopped.
- Live check needs the backend deploy.

## Earlier session (2026-12-11, Pine layer order: fills, plots, hlines)

- User: "Đo và sửa" (fill vs plot draw order). Measured on tradingview.com, signed in as the
  user, with an unsaved Pine probe (removed afterwards, the layout was not saved):
  - An opaque area plot declared before `fill(h1, h2)` covers the fill.
  - A 3 px hline covers 8 px plots declared before and after it.
  - A plot declared before `fill(p1, p2)` stays over that fill; later fills cover earlier ones.
  - So the order is fills, then plots, then hlines, whatever the call order. TV's built-in
    RSI is a legacy study (`bandsBackground`) that paints its band over the plot; Pine
    scripts don't.
- Ours: the vector engine emitted fills, hlines, plots (hlines under plots); the stateful VM
  emitted plots and hlines in call order, then fills (fills over plots). Both now emit fills,
  plots, hlines; objects keep their place (stateful first, vector last). The frontend paints
  series in result order: a series' 'normal' primitives (plot line, hline guide) paint with
  it (LWC `_internal_paneViews`), so nothing changed there.
- Test: `pineruntime/layer_order_test.go` (both engines; fails on the old order).
- Found, not fixed: the vector engine ignores `color.rgb()` (plots fall back to the default
  palette) and refuses `fill(plot, plot)` ("fill() currently supports hline variables
  only"); the stateful VM handles both. See KNOWN_ISSUES.
- Live check needs the backend deploy (the user builds it).

## Earlier session (2026-12-11, live check: the last five plot types)

- User: "test nốt 5 kiểu plot còn lại đi". Better RSI probe on the user's BTCUSDT.P chart
  (their EMA kept), 1400x900, bar spacing 6, primary plot white w=2:
  - Cross: arms 6x2 / 2x6 centred on the bar (TV rule 3w x w).
  - Columns: 5 px wide every 6 px from the 0 base, 0 in autoscale. tradingview.com (anonymous
    chart, RSI plottype 5, bar spacing 6) measured the same: 5 px columns, 1 px gaps, range
    -6.9..78.6.
  - Area with breaks: opaque plot-colour fill to 0 (TV plottype 8 also opaque).
  - Step line with breaks: crisp 2 px verticals and horizontals; Line with breaks: 2 px line.
    The script has no na values, so the breaks themselves are only covered by
    `linebr_segments_test.go` on both engines.
  - TV plottype enum: 5 columns, 8 area with breaks (with 0 line, 9/11 step line, 10 diamonds).
  - Pine fill() layering: measured and fixed in the next session (above).
  - Cleanup: probe removed (EMA kept), TV probe RSI removed, viewport reset.

## Earlier session (2026-12-11, live check: indicator Style + drawing number boxes)

- User: "đã build backend, test live đi" (backend with 2760fe6 deployed; frontend be231c2 on
  Vercel). Checked on tradingterminal.io.vn in the built-in browser (Chrome extension was not
  connected), 1400x900:
  - Backend: `/pine-runtime/compile` with an array-using script (stateful VM) on real AUDJPYm
    15m bars: overrides gave plot:1 circles / #ff0000 / width 3 / priceLineVisible, plot:2
    histogram keeping its per-bar colours, Upper at 75 #00ffff, Lower hidden, fill #00ff00 75-30.
  - Better RSI Style tab: level box 100x34 (input 70, chevrons at 75), hover #707070, Increase
    and ArrowUp 30 -> 31 -> 32 with focus kept, 2px #2962ff ring; Price line switch off
    #636363 / knob #222, on #f2f2f2 knob at 18px; Step line with diamonds drew 14-row diamonds
    (w=2, top 2px) with the price-line label; the low hline moved to 32.
  - Trendline dialog: Coordinates price "105.330" steps one tick (105.332 after click +
    ArrowUp, focus kept), boxes at 152 / 260; Visibility 380 -> 453 px, rows 20 / 116 / 225 /
    333, track #303030, span #dbdbdb, typed 2 / 58 stay.
  - Cleanup: Better RSI removed, probe trendline removed with Cancel + Remove, viewport reset.

## Earlier session (2026-12-11, drawing dialog number boxes like TradingView)

- User: "làm luôn ô số dialog drawing giống TV".
- Measured on tradingview.com (trendline probe removed, dialogs cancelled): Coordinates and
  Visibility boxes are the same ui-lib number field as the indicator level box (100x34, input
  70, chevrons at x=75); price "104.900" steps 0.001 (one tick), bar steps 1. The dialog is 380
  px on Style/Text/Coordinates and 452.9 px on Visibility (shrinks back). Visibility row:
  checkbox x=20, label 46, from box 116, slider track 225 (100x10 r5 #303030), selected span
  #dbdbdb pointer centre to centre, pointers 12px #000 with 2px #fff border, to box 333.
- Done: `ExactNumberField` wraps `TvNumberInput` (decimals, step, min/max, unchanged text
  commits nothing); Visibility rows use it; dialog width per tab in both ObjectSettingsDialog
  branches and PositionSettingsDialog; `intervalVisibility.ranges` keeps typed rows.
- Verified on localhost: geometry equals the TV numbers above, chevron steps with focus kept,
  typed 2 / 58 stay. Gates: tsc, lint, test:ui 82, test:chart 331, test:architecture 17,
  test:drawing 344, Playwright drawingInteractions + mobileOverlayResponsive + indicator style
  (46 pass), build.
- Note: the MT5 sidecar and the Go API started in this session stopped (exit 4) when the
  shell was reset; restart them for local checks.

## Earlier session (2026-12-11, Binance Futures: USDⓈ-M perpetuals)

- User: "mới chỉ thấy binance spot chứ chưa có data binance futures". Added Binance USDⓈ-M
  perpetuals as a third backend feed, `/api/v1/binance-futures/*`, app ids
  `BINANCE:<PAIR>.P` (TradingView naming), shown `BTCUSDT.P`, exchange BINANCE, tag Perpetual.
- Backend: no second implementation. `binancestream.Market` (`market.go`: `Spot`,
  `USDMFutures`) holds what differs (feed/label, REST base + `/api/v3` vs `/fapi/v1`, stream
  URL, exchangeInfo filter, `.P` suffix, catalog path); `Config.Market` picks it and main.go
  starts one Service per market. Futures catalog = TRADING `PERPETUAL` + `TRADIFI_PERPETUAL`
  of `BINANCE_FUTURES_QUOTE_ASSETS` (USDT,USDC): 816 contracts on 2026-12-11.
  `marketfeed.Route` gained `Suffix`; the router sorts routes most specific first, so `.P` ids
  reach futures and the alert watcher / Replay / Pine work on perpetuals. Env:
  `BINANCE_FUTURES_ENABLED` (default true), `_REST_URL`, `_STREAM_URL`, `_QUOTE_ASSETS`.
- Futures stream URL is `wss://fstream.binance.com/market/stream`: the legacy `/stream` acks
  SUBSCRIBE and sends nothing (measured: 0 trades vs 94 trades + 26 klines in 15 s).
- Frontend: `backendFeeds.ts` adds feed `binance-futures` (prefix `BINANCE:`, suffix `.P`;
  `feedTicker` for display); provider `binance-futures` everywhere the provider maps list feeds.
  Fixed before release: `symbolAliases.ts` treated `.P` as a broker suffix, so a perpetual
  could take the spot quote / alert ticks or reopen as spot; broker-variant matching is now
  MT5-only. Notification deep links now accept `BINANCE:` ids (the `:` was rejected, so a
  Binance alert push opened no chart, spot included).
- Verified: Go vet + tests (binancestream incl. a futures test, marketfeed router suffix test,
  config, cmd/api, alertworker); my own API on :8091 (no DB/MT5) against live Binance:
  `/binance-futures/symbols` 816, history BTCUSDT.P (≠ spot price), WS ticks with source
  binance-futures; unit chart 331 / watchlist 39 / alerts 109 / architecture 17 / ui 82 /
  replay 42 / trade 84; `chartDataUnavailable.spec.ts` 2/2; tsc, eslint, `npm run build`.
- Live on production after the backend deploy (2026-12-11): `/binance-futures/symbols` 816
  contracts, connected; closed BTCUSDT.P bars equal `fapi.binance.com` klines exactly on 1m /
  15m / 1h / 1D / 1W / 1M (199/199, monthly 87/87 back to the 2019-09 listing); weeks open
  Monday. Web (desktop 1440x900): search "BTCUSDT" lists BTCUSDT (SPOT) and BTCUSDT.P "BTC /
  USDT Perpetual Contract" (PERPETUAL, BINANCE); the chart legend says "BTC / USDT Perpetual
  Contract · 15 · BINANCE", 1-decimal prices; every request goes to `/binance-futures/*`; no
  console errors; the page price equalled the futures tick 5/5 times, ~27 USD from spot; Chg%
  −0.22% = last vs Binance futures previous daily close. `/market-status` answers "not
  configured" for futures like spot (crypto has no sessions). Chart put back on AUDJPYm.
- Open-page alert on production (browser signed out): BINANCE:BTCUSDT.P "Crossing up 46,800,
  Only once" fired with evidence 46,799.0 -> 46,802.7 at 07:18:10.501/.523 UTC; Binance futures
  aggTrades: 46,799.00 at 10.501 and the first trade >= 46,800 at 07:18:10.505. Spot traded
  46,812-46,830 the whole time, so the trigger came from futures prices. Test alert and its log
  entry cleared (the signed-out log held only it). This machine's clock runs 43.5 s behind
  Binance: alert times follow the tick's market time, not the PC clock.
- Closed-page alert on production (user signed in, Discord on): BINANCE:BTCUSDT.P "Crossing up
  46,850, Only once" stored server-side, page left at 07:21:02 UTC; the server marked it
  triggered at 07:24:16.232 UTC, triggerPrice 46,850 = Binance futures first trade >= 46,850
  (46,850.00 at 07:24:16.232); spot was 46,867-46,875 then. The user confirmed the Discord and
  push notifications. On reload: Triggered with a log entry, no chart line. Test alert deleted
  (one row, "Delete alert"); its log entry kept (Log has only Clear all, the user's history is
  there). Binance Futures is fully checked on production.

## Earlier session (2026-12-11, indicator Style parity: stateful VM, chevrons, markers)

- User: "Những chỗ còn khác TV => làm hết đi" (the three limitations left by the plot-type
  menu commit: stateful VM ignored Style, estimated diamond/switch, native level spinner).
- Measured on tradingview.com (signed-in tab; probe study removed, layout not saved):
  ui-lib number field 100x34 r8, input 3,3 70x28 (padding 0 2 0 5), stepper at x=75 two
  22x14 buttons with an 18px chevron (#8c8c8c, hover #b8b8b8 on #303030), only while hovered or
  focused, ±1 per click/Arrow, focus stays in the input; border #303030 / hover #707070 / focus
  2px #2962ff ring. Switch 38x20 r20, thumb 14 at x 3 / 21; dark off #636363 (hover #707070),
  on #f2f2f2 (hover #dbdbdb, pressed #8c8c8c), knob #222. Plot type 10 = step line with
  diamonds. Markers at bar spacing 6: diamond 9/14/17/20 px tall at w=1..4 (top row 3 at w=1,
  else w, rows +2 to a flat middle), cross arms 3w x w, circles 2w+1; step line crisp.
- Done: `stateful_style.go` (call seq ordinals → style keys, overrides in plotSeries /
  hlineSeries / fillSeries, hline level replaces values before fills), `TvNumberInput`,
  switch tokens, marker rects and `pinePlotCrispOffset` in `pinePlotLinePrimitive.ts`.
- Verified: localhost Better RSI dialog (box geometry, hover #707070, chevron 30→31 with focus,
  ring), canvas pixels of step line + diamonds at w=3 equal the TradingView dump; Go build/vet/
  test, tsc, lint, test:ui 82, test:chart 329, test:architecture 17, test:drawing 343,
  Playwright indicator + drawing specs (one trendline test flaky, passes alone), build.
- Next: production check after deploy (NEXT_TASKS P0); drawing dialogs still use native number
  spinners (KNOWN_ISSUES).

## Earlier session (2026-12-11, Binance live check on production)

- User: "tôi build xong rồi, test đi" (backend with 47ecf55 deployed; test it live).
- Production checks (api.tradingterminal.io.vn + tradingterminal.io.vn, built-in browser):
  `/binance/symbols` 861 pairs; closed 1m bars and 1D/1W/1M bars equal Binance klines
  exactly (O/H/L/C/volume); weeks open Monday 00:00 UTC (countdown matched), months on the 1st;
  live price ticks every second; watchlist ETHUSDT Chg −4.74 (−0.33%) = last − Binance previous
  daily close; older-page load (5m `before=`) 225 ms; the browser no longer calls Binance (CSP
  blocks it); MT5 XAUUSDm/AUDJPYm still live beside it. Test watchlist row removed, chart back
  to AUDJPYm 15m. Alert on a Binance symbol not created on production (backend
  `/binance/ticks` answers with trades, which the worker uses).
- Fixed: Binance pairs were tagged "Perpetual" (now "Spot", `services/exchange.ts`
  `contractTagOf(symbol)`); MT5 catalog down while Binance answers showed no outage notice and
  a new profile opened `BINANCE:0GUSDC` (now `symbolCatalogDown` per feed, empty symbol waits
  for MT5, fallback `BINANCE:BTCUSDT`, toast "<feed> symbol catalog failed" once per feed).
- Verified: `chartDataUnavailable.spec.ts` 6/6 (repeat 3), unit chart 326 / watchlist 39 /
  alerts 109 / architecture 17 / ui 79, tsc, lint, `npm run build`.
- After the Vercel deploy (8c57733): production symbol search tags BINANCE pairs "SPOT" and
  the MT5 pair "PERPETUAL"; the new-profile wait for MT5 is covered by the Playwright spec only
  (not reproduced on production, MT5 was up).
- Alert on production: BINANCE:BTCUSDT "Crossing up 46,749, Only once" fired 9 s later at
  13:33:57 UTC+7 (popup, market 46,750.38); Binance aggTrades show the first trade >= 46,749
  (46,749.13) at 06:33:57.962 UTC. Source was the open web app; push/Telegram not tested (this
  browser is not signed in, notifications blocked). Test alert and its log entry cleared.
- Closed-page alert (signed in, Discord on): BINANCE:BTCUSDT "Crossing up 46,836" created, page
  left at 06:38:52 UTC; Discord + Edge push "Nguồn xử lý: Bộ xử lý nền" at 13:42:42 UTC+7,
  market 46,837.47; Binance first trade >= 46,836 was 46,836.12 at 06:42:42.036 UTC. On reload
  the alert was Triggered with its log entry and no chart line. Test alert deleted (its log
  entry kept: the Log only has Clear all, and the user's MT5 entries are there).

## Earlier session (2026-12-11, indicator plot-type menu and hline level box)

- User: "Làm luôn" (build the TV plot-type menu and hline level box, backend data included).
- Measured on tradingview.com (RSI probe, removed, layout not saved): plot-type button 34x34 at
  x=305, menu 203x409 (#131313, r6) with "Price line" switch header (switch 38x20 at 155,12,
  keeps the menu open), 11 rows 32px from y=51 (Line, Line with breaks, Step line, Step line
  with breaks, Step line with diamonds, Histogram, Cross, Area, Area with breaks, Columns,
  Circles), a pick closes it; hline level box 100x34 at x=305. Chart: circles disc 2w+1,
  cross 3w, histogram w wide to 0, area filled to 0 (0 in autoscale), price line 1px dotted
  [1,3] at the last value.
- Built: backend `plot_style.go` (style ids, overrides, `plotRendering`), schema
  `defaultPlotType/supportsPlotType/defaultPrice/supportsPrice`, series `plotStyle` /
  `priceLineVisible`, compiler applies `plotType`, `priceLine`, hline `price` (fills follow);
  frontend `IndicatorPlotTypeSelect.tsx` (TvSelect gained `iconTrigger` / `header` / icons),
  level box in StyleRow, `pinePlotLinePrimitive.ts` paints every type + price line,
  PriceChart autoscale with 0 for histogram / area.
- Verified on localhost:3000 (Go API restarted with the new code): numbers above equal; Area
  and Price line on Better RSI, Low level 30 -> 25 moved the line and its fill.
- Limits: stateful VM ignores style overrides; diamond size at w>1 and switch colours guessed;
  level box uses the native spinner.

## Earlier session (2026-12-11, indicator settings Style tab like TradingView)

- User: "làm luôn dialog indicator giống TradingView".
- Measured on tradingview.com (RSI added as a probe, dialog cancelled, RSI removed, layout not
  saved): dialog Style tab rows 50px apart, controls at x=222; plot / hline "Color" button
  75x34 (`color-with-thickness-select`) whose picker (250x436) has Opacity, Thickness 1-4px and
  Line style Line / Dashed line / Dotted line, stays open after a pick; fill "Color" 34x34,
  picker 248x318 with palette + Opacity only; plot rows also have a plot-type menu, hline rows
  a numeric level box; no Plots / Fills headings; Precision select at x=222.
- Built: `StyleRow` uses `ColorPickerControl line=...` (Pine style 0-4 mapped by
  `components/toolbar/indicatorStyleLine.ts`), plots coloured by the script keep the width /
  style selects, `.tv-style-rows` / `.tv-style-row` CSS, headings removed, input colour
  buttons named "Color". MarketLens re-measured: x=222, 50px pitch, 75x34 / 34x34.
- Plot-type menu and hline level box: built in the next session.
- Checks: typecheck, lint, test:ui 79, test:architecture 17, new
  `indicatorStyleSettings.spec.ts` + `indicatorPaneOrder` + `drawingInteractions` (40 passed),
  build OK.

## Earlier session (2026-12-11, colour picker labels and behaviour like TradingView)

- User: "Một số nhãn và hành vi đã đổi theo TV, => fix" (finish every label / behaviour of the
  colour flow that still differed from TradingView).
- CI: e962af9 had swept 16 staged backend files of unrelated in-progress market-feed work
  (they import uncommitted `internal/marketfeed`, `internal/binancestream`), so CI `go test`
  failed. c8f61c0 put those files back to 29ef4e1 on master (go vet + go test pass in a clean
  worktree, CI green); its own session then committed the full work as 47ecf55.
- Measured on tradingview.com (signed in; probe rectangles, custom colours and the Rectangle
  defaults the toolbar changed were all restored): toolbar picker closes on a pick / Add,
  dialog picker stays open and Add returns to the palette, Enter in hex does nothing, Add is
  never disabled, % box is a text field applied live, custom swatches "Custom color N, #hex"
  with a right-click glass "Remove color" menu (140.6x44), dialog colour buttons all "Color",
  toolbar labels "Line tool colors / backgrounds / text colors / width", "Style", "Add Alert",
  "Remove"; width menu 78x140 and style menu 128x108 glass cards, current row #f2f2f2;
  Escape on a toolbar menu keeps the drawing selected.
- Built: all of the above in the shared picker / toolbar; MarketLens numbers re-measured equal.
- Not measured: indicator settings dialog colour buttons keep their "<title> color" names.
- Checks: typecheck, lint, test:ui 78, test:drawing 343, test:chart 322, test:architecture 17,
  full Playwright 104 passed / 2 skipped after the "Add Alert" spec fix, except
  `chartDataUnavailable.spec.ts` "mobile: symbol catalog down, then back", which also fails on
  the code without these changes (it came with 47ecf55, Binance feed); left to that work.

## Earlier session (2026-12-11, Binance feed through the Go API, shared with MT5)

- User: "hãy tích hợp api binance vào marketlens, tận dụng những optimize có sẵn từ mt5 áp dụng
  sang, phần nào code cần shared thì tách ra common không để duplicate code". Then: "đẩy code
  lên be tôi build bạn test" (push; the user builds/deploys the backend, then we test live).
- Backend: new `internal/marketfeed` (shared types, `Hub` tick fan-out, HTTP/WS handler,
  candle/tick/coverage helpers, `PageCoverages`, `MergeBackfill`, `NewRouter`); `mt5stream`
  now uses it (type aliases, `NewHandler` wraps `marketfeed.NewHandler`). New
  `internal/binancestream`: catalog from exchangeInfo (`BINANCE_QUOTE_ASSETS`), one combined
  stream (aggTrade + kline, ≤ 5 control msgs/s), 100 ms trade coalescing, kline-kept latest
  windows, REST klines single-flight with 429/418 back-off, older-page cursor cache, aggTrades
  reconnect backfill. `/api/v1/binance/*` mirrors `/api/v1/mt5/*`. `cmd/api/main.go` builds a
  `marketfeed.NewRouter(mt5, BINANCE:→binance)` for alerts, replay and Pine `request.security`.
  Config: `BINANCE_FEED_ENABLED` (default true), `BINANCE_REST_URL`, `BINANCE_STREAM_URL`,
  `BINANCE_QUOTE_ASSETS`.
- Frontend: MT5 modules renamed to feed-neutral shared ones (`marketFeedApi.ts`,
  `providers/BackendFeedProvider.ts`, `formingBar.ts`, `latestBars.ts`, `latestWindowLoader.ts`,
  `historyFreshness.ts`, `tickPrice.ts`, `alertTicks.ts`, `useMarketSymbolCatalog.ts`); new
  `backendFeeds.ts` (feed list, `BINANCE:` prefix, `feedSymbol`/`appSymbolId`). Browser-direct
  `BinanceProvider.ts` and `HistoricalDataService.loadBinance` deleted; Binance hosts removed
  from the CSP. `provider === "mt5"` gates became `isBackendFeed(...)` (sessions stay MT5-only).
  Catalog store loads MT5 + Binance in parallel (failed feed keeps its symbols; 404 = feed off).
  Push alert evaluator reads `/api/v1/<feed>/ticks` by symbol prefix.
- Checks: Go `vet` + tests (marketfeed, binancestream, mt5stream, alertworker, httpserver,
  replay, config, cmd/api), `go build ./...`; live Binance probe against a local API (catalog
  861 pairs, 1m latest 241 ms cold then 3-7 ms from the kline cache, older pages, 1W/1M,
  history/around, ticks with volume). Frontend typecheck, lint, test:chart 322, alerts 109,
  watchlist 39, ui 78, architecture 17, `npm run build`. Not yet checked in a browser with
  Binance data: the only free dev server belonged to another session and a production bundle
  on loopback always calls :8080 (lesson in tooling.md).
- Next: after the user deploys the backend, open `BINANCE:BTCUSDT` on tradingterminal.io.vn
  (symbol search, chart 1m/1D/1W, live forming bar volume, watchlist Chg%, an alert) and
  compare with tradingview.com BINANCE:BTCUSDT.

## Earlier session (2026-12-11, whole colour-picking flow like TradingView)

- User (screenshot of our Rectangle dialog + picker): "hãy fix toàn bộ luồng chọn màu,
  background màu cũng có giống tradingview đâu? bạn lại chỉ fix mỗi màu tool?". The user
  logged in to tradingview.com in the built-in browser and allowed free testing there.
- Measured on tradingview.com (dark, signed in, rectangle probe deleted, layout not saved):
  toolbar picker, dialog Border / Middle line / Background / Text colour buttons, the Border
  picker (Thickness + Line style), the "+" custom view, hover/selected rings, CSS rules from
  `document.styleSheets`; on the charting library: custom colours sit before "+", Add closes.
- Built (shared code only): `ColorPickerPopover` rewritten to TradingView's layout (17px
  swatches with a 2px r6 ring instead of a check, TV swatch names, #464646 separator, custom
  colours then a drawn "+", Opacity slider with colour-bordered gradient and black pointer,
  47px % input, glass card from the toolbar / solid flush card from dialogs, optional
  Thickness + Line style via `line`), `ColorSwatchButton` = TV colour button (34px frame,
  24px checker swatch, 30px line sample, open/disabled states), `ColorLineField` replaces
  every "Swatch + LineWidget" pair (shape Border/Middle line, Gann, channel/pitchfork levels,
  line tools, Fib, Measure, Long/Short Lines), Middle line / Background / Text background +
  border buttons disabled while unticked, picker Escape no longer cancels the dialog, palette
  grey 9 = #000000 as on tradingview.com.
- Checks: typecheck, lint, test:ui 78, test:drawing 343, test:chart 318, test:architecture 17,
  drawing + mobile Playwright specs 44/44, full suite 104 passed / 2 skipped, build; browser numbers compared one by one with TV (see
  lesson "Colour picker and colour buttons are one shared TradingView implementation").
- Light theme picker colours are not measured (dark only); see KNOWN_ISSUES.

## Earlier session (2026-12-11, "No fill" like TradingView)

- User: "No Fill cũng làm giống TradingView luôn".
- Measured on the charting library (headless Edge, real mouse): no "No fill" in the toolbar or
  dialog picker; the dialog's Background checkbox sets `fillBackground: false` and keeps
  `backgroundColor`; with it off the floating toolbar has no fill button; the next rectangle
  is drawn with Background off; clicking an open colour button again closes its picker.
- Built: "No fill" removed from `ColorPickerPopover` (allowNone/noneLabel/onClear gone) and
  the dialog/toolbar; `shapeBackground` / `shapeBackgroundPatch` (plugins/shared.ts) used by
  the shape dialog checkbox, the toolbar (fill button hidden when off) and the renderers
  (callout, table, patterns now respect Background off); codec `legacyClearedShapeFill`
  turns old "No fill" shapes (no `fillColor`) into Background off + default colour (same
  picture); toolbar menu buttons get `aria-expanded` and a second click closes the picker
  (pointerdown used to close it and React re-rendered before the click reopened it).
- Backend: Go API (`PORT=8080 go run ./cmd/api`) + MT5 sidecar started locally for the
  browser suite (alert and mobile specs need symbols/indicators from an API).
- Checks: typecheck, lint, test:drawing 343, test:ui 77, test:chart 318, test:architecture 17,
  build; full Playwright suite on the local backend 104 passed / 2 skipped; picker spec 3x,
  mobile + alert specs 3x.

## Earlier session (2026-12-11, drawing colours like TradingView)

- User: rectangle colours "chưa giống tradingview" (screens: MarketLens fill dark brown,
  TradingView bright orange, both #FFA726).
- Pixels: MarketLens fill = #FFA726 at 20%, TradingView = #FFA726 at ~75%; the colours and
  the alpha maths are the same.
- Measured on the charting library (headless Edge, real mouse): rectangle default
  rgba(156,39,176,0.2); toolbar picker opens at 20%, a swatch keeps 20% and closes the picker
  (same as ours); line colour does not touch the fill; a NEW rectangle is drawn with the last
  toolbar style (orange line + 75% fill). MarketLens saved tool defaults only on the settings
  dialog's OK, so the next rectangle went back to purple 20% - that was the difference.
- Built: `DrawingSettingsToolbar` saves `saveDrawingToolDefaultsAtom` on every toolbar style
  change (`rememberStyle`, single and bulk). After the fix a 75% fill is (191,125,29) vs
  TradingView (190,124,28).
- Fixed three specs that already failed on master: drawing toolbar "More" now scoped to
  `[data-drawing-toolbar]` (indicator legend rows have "More" too); mobile Rectangle taps
  below the legend (fixture price pane has three 44px legend rows).
- Checks: typecheck, lint, test:drawing 340, test:ui 77, test:architecture 17, Playwright
  drawingInteractions + snapshot matrix + mobile 35 passed / 1 skipped, picker spec 3x, build.
- Not copied: "No fill" (ours only) sets `fillColor` undefined, which is not saved as a
  default, so the next shape gets the manifest fill again.

## Earlier session (2026-12-11, Short position check against TradingView)

- User: "Short position cũng kiểm tra giống TradingView luôn".
- Measured short_position on the charting library demo (AAPL 1h, account 1000000, risk 1%):
  stop label above the box, target label below, middle label centred on the entry; labels
  wider than the box move the middle label into the larger zone (stop 80 / target 39 -> into
  the stop zone), "Qty: 12499", "Risk/reward ratio: 0.49", "Amount: 1004875".
- MarketLens (dev server, USDCHFm) matched on every point; Short shares the Long renderer, no
  code change. Locked with a Short layout test in `tests/drawing/drawingPaneClip.test.ts`.
- Live check on https://tradingterminal.io.vn after the Vercel deploy (USDCHFm 1h, default
  boxes, 375-tick target and stop): Long "Closed PnL: 10.00000, Qty: 2666", grey entry line,
  middle label off the entry (box narrower than the labels); Short stop label above, target
  below, same numbers. Probe drawings deleted, chart put back on AUDJPYm 15m.

## Earlier session (2026-12-11, Long/Short Qty like TradingView)

- User: "Qty cũng làm giống TradingView luôn".
- Read TradingView's own rule in the charting library chunk `line-tool-risk-reward.*.js`
  (saved by headless Edge from charting-library.tradingview-widget.com): `_roundQty` =
  qtyPrecision "default" -> futures/crypto `Math.round(q*1000)/1000`, else `Math.floor(q)`;
  a number n -> round to n decimals; qty = qty / lotSize, printed with toString(). PnL uses the
  series price formatter; ratio `Math.round(100*r)/100`; percent formatter(3). When
  box width - widest label - anchor radius (6) <= 8, target/stop labels get offsetY += 14 and
  the middle label shifts 0.5h + 14 into the larger zone.
- Measured to confirm: AAPL 35.71 -> "35", 0.71 -> "0", EURUSD 14285.71 -> "14285",
  BTCUSD 0.142857 -> "0.143"; ticks grouped ("7,000"); forex ticks are pips there ("7.0") -
  not copied, MT5 symbols count points.
- Built: `roundPositionQty` (positionMetrics), `DrawingMarketContext.assetClass`, renderer
  narrow-box layout, PnL via `formatPrice`, grouped tick offsets.
- Checks: typecheck, lint, chart/ui/architecture/drawing/position 814, trade 84, Playwright
  Long/Short 3/3, build; dev server USDCHFm: "Qty: 25641025", middle label above the entry.

## Earlier session (2026-12-11, Long/Short labels and line colour)

- User: Long position on USDCHFm 1h "đang lỗi" - blue entry line, PnL label hiding the red
  stop zone; asked to fix both ("hiển thị cho phù hợp").
- Measured on the TradingView charting library demo (headless Edge, AAPL 1h, account
  1000000, risk 1%, stop 39 / target 80 ticks): the middle label is centred on the entry line
  at every box size (labels may overlap on a tiny box, TradingView does not move them);
  "Target: 0.80 (0.232%) 80, Amount: 1020512.82", "Open PnL: -4.00, Qty: 25641",
  "Stop: 0.39 (0.113%) 39, Amount: 990000".
- Built: `drawStats` centres the middle label; `formatNumber` without grouping, min/max digits;
  `formatPriceFixedByTick` (full precision) for level offsets and axis badges (symbol
  precision when there is no tick); codec `legacyPositionLineColor` (long/short, #2962ff,
  `positionStats` array, no `positionInfoBlocks`) -> #808080, counted as migrated.
- Root cause of the blue line: before 2026-12-03 positions were created with the global draw
  colour; the renderer ignored `color` then and uses it as "Lines" since 6c13deb.
- Kept: qty precision default 2 (TradingView's "default" showed whole numbers for AAPL; not
  measured for forex).
- Checks: typecheck, lint, drawing + position (400), chart + ui + architecture (412), trade
  (84), Playwright Long/Short specs 3/3, build; dev server: legacy blue Long reloaded grey and
  re-saved, labels read "Target: 0.00080 (0.093%) 80, Amount: 1020512.82".

## Earlier session (2026-12-11, alert line menu like TradingView)

- User: alert menu (title "USDCHFM alert", Edit/Clone/Disable/Delete Alert, coloured icons)
  "chưa giống tradingview".
- Measured on tradingview.com (user signed in in the built-in browser and agreed to one probe
  alert, deleted afterwards): chart alert line menu = Pause (Restart in the list when paused),
  Edit…, Delete, separator, Alert lines (checkbox), Change alerts color…. Glass card r10,
  6px inset list, 32px rows, r6 hover, 28px icon + label text 36px from the row edge, 13px
  separator block, menu 187.72px wide. Dark tokens: bg rgba(19,19,19,.75) +
  blur(11px) saturate(25%), ring rgba(140,140,140,.1), shadows 0 0 2px/0 3px 9px #000, text
  and icons #b8b8b8, hover #222, separator #303030; light: #fff, text #000, hover #f2f2f2,
  separator #ebebeb, shadows #dbdbdb/#ebebeb. Alert list menu: Restart/Pause, Edit…, Clone,
  Delete, then the "... all" actions. Paused alerts disappear from TradingView's chart (we
  keep them faded, unchanged).
- Built: `AlertContextMenu.tsx` rewritten (keeps Clone after Edit…, the list menu's place);
  `tv-menu-glass` in `globals.css`; `alertLineDisplayAtom` / `setAlertLineDisplayAtom`
  (local + chart settings `alertLineDisplay`, no backend change: chart settings merge any key);
  the primitive skips the pane line when lines are off and uses the chosen colour for line,
  axis mark and pill border; hit strip shrinks to the last 40px of the pane + axis when lines
  are off; `ColorPickerPopover` gained `anchorPoint`.
- Checks: typecheck, lint, test:alerts/ui/chart/architecture, build, new
  `alertLineMenu.spec.ts` 3x green; manual run on the dev server (prod API): toggle, colour,
  Pause/Restart, Delete confirm.
- Next: user reported the Long position UI broken (fixed in the session above).

## Earlier session (2026-12-10, left price axis like TradingView)

- User: "làm luôn trục giá bên trái như TradingView". Measured on tradingview.com: once one
  pane has a left scale, every pane gets a ~52 px left axis column (empty where unused);
  legends move right by it (x 60 -> 112); the indicator's last value and the crosshair are
  labelled on the left axis.
- Lightweight Charts matches: `leftPriceScale.visible` is chart-wide (read from pane 0),
  every pane gets a left axis cell. `indicatorPriceScaleIds` gives "left" to the second
  member of an indicator pane and to the first separate-pane indicator in the price pane.
- x coordinates of LWC start after the left axis. `chartPlotLeft(chart)` (chartRegistry)
  gives its width; PriceChart measures it as `paneLegendLayout.leftInset` (re-measured on
  `timeScale().subscribeSizeChange`), offsets `[data-price-pane-frame]`,
  `[data-indicator-pane-overlay]` and pane legends by it and sets `--chart-plot-left` on
  the pane host for the series legend / workspace legend card.
- Checks: typecheck, lint, test:chart 318, build, indicatorPaneOrder (5 tests, incl. left
  axis drag), full Playwright suite.

## Earlier session (2026-12-10, Pine labels/tables in every pane)

- User: labels and tables of an overlay moved to its own pane were not drawn -> fix.
- PriceChart projects labels/tables of every chart indicator (not only price-pane overlays),
  per pane key: `[data-indicator-pane-overlay=<pane>]` frames sized from the measured pane
  rects (`paneLegendLayout.paneTops/paneHeights`), labels on the candle series for price
  overlays, else on the indicator's first series. Collapsed panes draw none.
- Checks: typecheck, lint, test:chart 317, build, indicatorPaneOrder (4 tests) + neighbours
  x3 (66 passed).

## Earlier session (2026-12-10, legend More > Move to)

- User: "làm luôn Move to > Existing pane above". Measured on tradingview.com (RSI + MACD):
  menu items Existing pane above / New pane above / Existing pane below / New pane below;
  existing = neighbouring pane (price pane included), new = only from a pane with more than
  one source. Merge 395/197/197 -> 527/263; the newcomer is listed last and gets a left axis.
- Design: `IndicatorConfig.pane` (pane key; absent = own pane for separate-pane indicators,
  price pane for overlays), `indicatorPaneKey`, `chartPaneGroups`, `moveIndicatorToPane`,
  `paneMoveTargets`, `indicatorPriceScaleIds` in `indicatorPaneLayout.ts`. Pane flags are
  kept on every member. PriceChart builds one LWC pane per key.
- Second scale: an overlay price scale (`indicator:<id>`) without an axis, because a visible
  LWC left scale shifts every overlay's x. Pine labels / magnets only for price-scale overlays.
- Checks: typecheck, lint, test:chart (314), test:ui, build, indicatorPaneOrder (3 tests) and
  neighbours x3 (66 passed).

## Earlier session (2026-12-10, chart usable while the backend is down)

## Earlier session (2026-12-10, live check of Pine drawing extend / arrows / box text)

- User rebuilt the backend: "đã build backend test live full".
- Production API, both engines: `extendLeft`, `arrow` (reversed line → "right"), `boxText`
  (Zone: yellow/large/left/top/wrap/monospace/bold; default "Auto": #ffffff/auto/centre), VM
  box.set_top + b.set_text(str.tostring(box.get_top(b))) = "Zone 3.5", line.copy/set_y2/delete.
- tradingterminal.io.vn (Vercel build with the new primitive, AUDJPYm 15m, probe on the vector
  engine and the same probe on the VM, removed afterwards, local storage restored): both
  panes pixel-equal; w8 arrowhead rows equal to the local/TradingView measurement; extend.left
  x 0..x2, extend.both full width; box text, extend.left box without its left side.
- Found and fixed (81e748e): the VM gave extend.right line.new a price-scale label
  (TradingView shows none; vector already had none); vector line.new without width was 2 px
  (Pine default and VM: 1). Both checked on the TradingView probe screenshot.
- After the next rebuild, verified on production: both engines return identical drawing
  fields (`lastValueVisible: false`, default width 1); the site shows only the 12.000 / 0.000
  plot labels on both probe panes and the no-width lines are 1 px.

## Latest session (2026-12-10, Pine drawings: extend, arrows, box text, VM setters)

- User: "Chưa hỗ trợ, => làm hết" (the "not yet supported" drawing items).
- Measured on tradingview.com (probe studies removed, bar spacing 6): arrows are open 45°
  chevrons, arms (5w + 0.5) px along and across the line (w1 5.5, w4 20.5, w8 40.5), stroked
  w wide, tip cut flush with the line end; line extend.left = x 0..x2, both = full width; box
  extend.left = fill + top/bottom from x 0, right side kept, no left side; extend.both = no
  sides. Box text: sizes 8/10/14/20/36, padding 0.35·size, line height = size, default white,
  centred, size.auto = min((h-1)/1.5, 0.9·W/text width), wrap_auto at spaces, never clipped.
- Backend (both engines): `extendLeft`, `arrow`, `boxText` in the runtime contract
  (`drawing_style.go`); extend.both now also extends right; box.new text args 10-18; VM gets
  all box.*/line.* setters, getters, copy and delete in function and method form
  (`stateful_drawing_calls.go`), and text./font. enums; box.new/line.new without a colour use
  color.blue (was a palette colour by series index).
- Frontend: `pineDrawingPrimitive.ts` draws extend.left, arrowheads (`pineArrowArms`), the
  left fill of extend.left boxes, borders without sides on the pane edge, box text
  (`pineBoxTextLayout`). Local check (local API + MT5): w8 arrowhead within 1 px per row of
  TradingView, extend and text padding as measured.
- **Needs a backend rebuild.**

## Latest session (2026-12-10, full TradingView pane bar)

## Latest session (2026-12-10, chart usable while the backend is down)

- User: "Go API local không chạy nên trang thiếu dữ liệu live và overlay chặn click => fix
  triệt để" (platformUi.spec failed: the loading overlay intercepted the time zone click).
- Root cause: the MT5 cold loader retries forever, so `loadingAtom` stayed true and the
  full-area loading overlay took input; the catalog was not retried once symbols were cached.
- Fix: overlays `pointer-events-none`; `historyLoadErrorAtom` + `chartDataNotice` show
  "Market data unavailable / Retrying automatically"; catalog polled while failed, one toast.
- Checks: typecheck, lint, test:chart / test:ui / test:architecture, build, new
  `chartDataUnavailable.spec.ts` + platformUi + mt5ColdHistoryLoad + mt5HistoryPublication +
  chartLayoutWorkspace x3 (66 passed) with no local API running.

## Earlier session (2026-12-10, full TradingView pane bar)

- User: "Chưa giống TradingView => làm hết" after the move up/down round: copy the rest of the
  pane bar. Measured on tradingview.com (anonymous XAUUSD 4h, RSI + MACD, 395/197/197 px):
  price pane buttons = up (if not top), down (if not last), Maximize; indicator pane = up,
  down, Delete, Collapse|Restore, Maximize; maximized pane = up, down, Restore. Collapse =
  33 px, others keep proportions (504/33/252); maximize = only that pane (791 px). Ctrl+Z
  undoes move/collapse/delete, Ctrl+Y redoes.
- Design: the pane order is `chartPaneOrder` (`indicatorPaneLayout.ts`): indicators flagged
  `paneAbovePrice`, then `PRICE_PANE_ID` ("price"), then the rest in registry order.
  `paneCollapsed` on the indicator. Maximize is PriceChart state only. Heights:
  `paneStretchFactors` (shares kept on reorder) + `paneHeightFactors` (collapsed in px,
  maximize) applied by `syncPaneHeights` in PriceChart, re-applied on resize.
- PriceChart rebuild moves the price pane with `chart.swapPanes` (not `IPaneApi.moveTo`,
  which throws right after `addPane`). Overlays of the price pane are in
  `[data-price-pane-frame]`; ChartHud / preview legend read `--chart-price-pane-top` /
  `--chart-price-pane-visibility` from `[data-chart-pane-host]`.
- Undo: `runUndoablePaneAction` (`paneLayoutHistory.ts`) records the chart's indicators
  before/after and restores with `restoreIndicatorPanesAtom` (deleted panes come back).
- Checks: typecheck, lint, test:chart (306), build, full Playwright suite.

## Earlier session (2026-12-10, Move pane up / down)

## Latest session (2026-12-10, live check of the Pine renderer after the backend rebuild)

- User rebuilt the backend: "đã build backend test live full".
- Production API (AUDJPYm 15m, 400 MT5 bars), probe script on both engines: `%` = -1,
  `bar_index % 4` gives 100 isolated linebr values with `plot: true` and width 8,
  math.round(1.005, 2) = 1.01 (+ floor/sign), plot linestyle dashed, hline dashed w2,
  line.new width 8 / dashed / dotted with `drawing: "line"`, boxes with `border` (purple
  dashed w2; default #2962ff w1 solid). Vector and VM outputs equal.
- tradingterminal.io.vn (Vercel build of 1dfa551, anonymous local layout, probe + Better RSI +
  ADR + FVG, removed afterwards): isolated dash 10 px every 24 px at w8, plot dashes 10/22,
  hline 10/22 from x = 0, line.new dashed 10/22 and dotted 2/6, box border 10/22, Better RSI
  hlines 5/11 from x = 0, legend "1.010 -1.000"; all equal to the TradingView measurements.

## Latest session (2026-12-10, line.new / box dashes like TradingView)

- User: "fix luôn nét đứt của line.new và box".
- Measured on tradingview.com (probe study removed, bar spacing 6): line.new solid w2 spans
  exactly x1..x2 (butt); dashed 5w/6w (w1 5/6, w2 10/12, w8 40/48) from x1; dotted w/2w
  (1/2, 2/4, 8/16), unlike plot/hline dots [w, 3w]; box border = closed path clockwise from
  top-left, dash continuing round the corners; box.new with no border args = 1 px color.blue.
- Found: box borders were never drawn (fill only). Added `drawing`/`border` to the runtime
  contract (both engines) and `PineDrawingPrimitive`. Local check with the same probe:
  every period and end offset equal to TradingView. Backend rebuild needed for borders.

## Latest session (2026-12-10, Move pane up / down)

- Task (from the pane-layout session): the user saw VSA above Better RSI in MarketLens and
  RSI above VSA on TradingView; the order is the add order in both, but TradingView can move
  a pane. Added TradingView's "Move pane up / Move pane down".
- Measured on tradingview.com (Playwright, Edge headless, anonymous chart): pane buttons on
  hover at the pane's top right (24x24, 4px below the top), a move swaps panes with their
  heights. Details in `tradingview-parity.md`.
- Code: `moveIndicatorPane` (`indicatorChartScope.ts`) swaps the indicator with its
  neighbouring separate-pane indicator of the same chart in the registry;
  `moveIndicatorPaneAtom` commits it (local storage + preset positions = saved order).
  `IndicatorPaneButtons` (`IndicatorLegend.tsx`) rendered by `PriceChart.tsx` for the pane
  under the pointer; `paneStretchFactors` keeps each pane's share on a reorder.
- Also fixed: pane legends did not follow a dragged separator (rows observed too early).
- Moving the price pane, Delete/Collapse/Maximize pane and Ctrl+Z followed in the next session.
- Checks: typecheck, lint, test:chart (300 pass), build, new spec
  `tests/browser/indicatorPaneOrder.spec.ts` plus chartViewportSync / chartLayoutWorkspace.

## Latest session (2026-12-10, Pine leftovers: hline dashes, line.new width, math.round)

- User: "fix luôn mấy tồn đọng còn lại" (the three leftovers of the plot-line task).
- Measured on tradingview.com (probe study, removed): hline dashed w2 = 10 on / 12 off,
  dotted w2 = 2 / 6, dashed w8 = 40 / 48, butt caps, pattern starts at the pane's left edge;
  math.round(-2.5) = -3, (2.5) = 3, (-0.5) = -1, (-1.25, 1) = -1.3, (1.005, 2) = 1.01;
  precision outside 0..100 or non-integer is a compile error on TradingView.
- Fixed: `ReferenceExtensionPrimitive` strokes hlines across the pane (`paintsWholeGuideLine`
  hides the series line); `objectLineWidth` uncapped; `pineRound` (pine_math.go) on both
  engines. Local check: Better RSI hlines 5 on / 6 off from x = 0. Backend rebuild needed for
  line.new width and math.round.

## Latest session (2026-12-10, Pine plot line ends like TradingView)

- Task (from session "Indicator testing và bug fixes"): draw Pine plot() lines like
  TradingView at every zoom. User also asked: "Engine vector của mình chưa hỗ trợ toán tử %".
- Read TradingView's line renderer (bundle, PaneRendererLine) and measured tradingview.com
  and localhost at bar spacing 3/6/14/30, widths 2 and 8: isolated linebr value 8/10/14/22
  (w8) and 2/4/8/16 (w2) px, runs s·n + w, dashes period 22 / dots 8 at w2 — equal in both
  apps after the fix; only AA fractions of width-2 caps differ (sub-pixel y).
- Frontend: `chart/pinePlotLinePrimitive.ts` paints series with `plot: true`; the LineSeries
  keeps data/autoscale/crosshair/last value with `lineVisible: false`. hlines, fills and
  drawings stay on lightweight-charts.
- Backend: `plot` flag, plot linestyle, uncapped width, `%` and math.* in the vector engine
  (`pine_math.go`, shared with the VM). **Needs a backend rebuild**; until then production
  plots keep the old butt-capped lines (no `plot` flag) and `%` scripts fall back to errors.

## Latest session (2026-12-10, pane layout / scale / time labels vs TradingView)

- Live check after the user rebuilt the backend (tradingterminal.io.vn, XAUUSDm 4h, viewport
  1410x865, Better RSI then VSA added and removed again, chart returned to BTCUSDm 15m):
  - API: every hline `lastValueVisible: false`; only the newest "Oversold color" segment
    keeps its label (4h and 1m).
  - Chart: RSI scale 80.000 / 60.000 / 54.040 / 50.000 / 40.000 and a red 23.149 label, no
    hline labels; panes 377 / 1 / 189 / 1 / 188 px = TradingView's 377/189/188 at the same
    size; crosshair "Wed 02 Dec '26 15:00"; time axis "26, Dec, 4, 9"; Move pane up/down
    buttons present.

- User (screenshots XAUUSD, Better RSI + VSA): "bố cục view của marketlens không khớp với
  tradingview", then "cả trục time cũng chưa khớp".
- Measured on tradingview.com with Playwright (anonymous chart, OANDA:XAUUSD): panes 2:1:1
  (503/252 px with one indicator pane, 377/189/188 with two); crosshair label
  "Thu 10 Dec '26  05:49" / "Tue 08 Sep '26"; day marks "9", "10"; hlines have no scale label;
  indicator values in symbol precision; a linebr plot keeps a label at its last value.
- Fixed (shared code): `mainPaneStretch(n, desktop)`, `indicatorSeriesPriceFormatOptions(s,
  precision)`, `formatTradingViewDate` (crosshair + Go to chip), DayOfMonth tick = day only;
  backend hline `LastValueVisible: false` on both engines, newest linebr segment keeps its
  label. Checked on localhost (fixture, headless): 2:1:1 panes, "Mon 01 Jan '24 20:49", RSI
  scale 53.25127 in the symbol's 5 decimals. The hline/linebr labels need a backend rebuild.
- Pane order is add order in both apps (new pane at the bottom); both can move an indicator
  pane up/down since the next session.
- Another session ("Vẽ đường plot Pine theo cách của TradingView") had uncommitted edits in
  `PriceChart.tsx`, `compiler.go`, `stateful_runtime.go` and other files at the same time; this
  commit staged only this session's hunks.

## Latest session (2026-12-10, live check Better RSI)

- Production API vs an independent Wilder RSI (SMA-seeded RMA) on AUDJPYm 15m, BTCUSDm 15m,
  XAUUSDm 5m: RSI difference 0, first value on bar 14 (TradingView: na on bar 13, equal to
  the same Wilder recursion on bars 14 and 300); cycler colours right on every bar.
- Rebuilt and checked live the same day: Oversold color has every extreme bar (85/85 AUDJPYm,
  132/132 BTCUSDm, single bars as one-point segments); the chart draws them as dashes and the
  legend shows the value there (e.g. 71.01 71.01 50.00, cycler lime); Period 14 -> 21 recomputes
  equal to an independent RSI 21. Remaining pixel difference of line ends: KNOWN_ISSUES.
- Fixed: plot.style_linebr dropped isolated values
  (Oversold color missed 23/152 bars) and the stateful VM did not split linebr at all.
  Shared `lineBreakSegments` now serves both engines; see the lesson in
  series-and-drawings.md.

## Latest session (2026-12-10, live check SMA / EMA / VWAP / VSA)

- Live (production, AUDJPYm 15m and 5m): SMA 50 and VWAP equal an independent computation on
  the same MT5 bars (0 difference, VWAP per broker day, hlc3 x tick volume); VSA volume equals
  MT5 volume and the class of every bar is right; legend values equal the API at the crosshair
  bar; SMA length 50 -> 20 in Settings and 15m -> 5m recompute correctly. Probes removed.
- Two real differences found and fixed (backend rebuilt and checked live the same day:
  EMA 21 and MACD 12/26/9 equal an SMA-seeded recomputation on 2000 AUDJPYm 15m bars,
  difference 0; VSA colours right on 900/900 bars; ADR lines #f23645; the chart canvas on
  BTCUSDm shows the new VSA palette and none of the old hexes; legends follow):
  - Pine colour constants: measured on tradingview.com (probe study plot defaults, matches the
    v6 reference): red #F23645, blue #2962FF, black #363A45, teal #089981 (we had Material
    #f44336 / #2196f3 / #000000 / #00897b). ADR H50/L50 style defaults now read `namedColors`.
  - ta.ema / ta.rma seed with the SMA of the first length values (measured on TradingView);
    we seeded with the first value, up to 0.0085 off on the first EMA bars. One helper
    (`seededAverage`) serves both engines and MACD/RSI in the VM.
- Tests whose expectations used the old colours / first-value EMA were updated to the
  measured values.

## Latest session (2026-12-10, indicator parity round 2)

- User: keep the MT5 broker day (not TradingView's 17:00 New York forex day); then "Vẫn còn
  khác TradingView => làm hết => xong push tôi build be test live".
- Fixed every remaining difference from round 1:
  - Newest FVG box (and any line/box ending after the last bar or with extend.right): data
    stops at the last bar, `futureExtension` tells `ReferenceExtensionPrimitive` how far to
    paint. The old 12 synthetic future points for extend.right are gone (they made time slots).
  - ADR oldest days: request.security loads older bars of its timeframe from MT5
    (`SecurityHistory`, adapter in `cmd/api`, 3 s timeout, 500 bars, cached by mt5stream).
  - Stateful VM: `hline()` (+ fill between hlines), `expr[n]` on call/arith expressions
    (was always na: a daily `ta.sma(...)[1]` in the VM never produced a value), line/box
    `extend` argument.
  - Vector engine: string series (`kindStringSeries`) so labels built from string variables
    show their own bar's text; `str.format` added to the vector engine.
- Two tests that expected future points were changed to the new contract (data at the last
  bar + futureExtension), see comments in `builtin_runtime_test.go` / `label_metadata_test.go`.
- Gates: go vet/test, frontend typecheck, lint, chart 288, architecture 17, build.
- Verified live after the user rebuilt the backend (tradingterminal.io.vn, AUDJPYm 15m):
  API returns `futureExtension` (newest FVG box 6 bars past the last bar, drawn on the
  chart) and hides hline/drawing series from the status line; all 25 ADR days on the chart,
  oldest included, equal the 10-day D1 average recomputed from MT5 1D history (0 pip
  difference); legends: FVG and ADR show no values, Better RSI "RSI ∅ 50.000" (82.241 twice
  on an RSI peak), MACD three values, all following the crosshair. Probe indicators removed.

## Latest session (2026-12-10, indicator parity with TradingView)

- User: "mở web live test từng chức năng của indicator, research pinescript v5/6 => đối chiếu
  indicator đó với tradingview => fix bugs, code common không hard code"; TradingView free
  account (max 2 studies), signed in by the user in the browser pane.
- Method: catalog sources pasted into the TradingView Pine editor on OANDA:AUDJPY 15m, study
  rows/graphics dumped (technique in `tradingview-parity.md`), our runtime run on the same
  bars with `tvparity_harness_test.go`. SMA/EMA/MACD/RSI/VSA matched; VWAP (0.52 off) and ADR
  (8 extra days) were off because every day bucket was a UTC day.
- Fixes (all shared, both Pine engines):
  - `trading_calendar.go`: one calendar for request.security aggregation, time(tf), ta.vwap;
    request fields `timezone`/`session`/`weekStart` (empty = MT5 broker calendar). VWAP and ADR
    then matched TradingView exactly (ADR differs only on the oldest days without a full window).
  - `pine_format.go`: str.tostring / str.format text measured on TradingView ("#.#" 70 -> "70",
    volume, percent, mintick, DecimalFormat patterns, rounding). ADR table "70 pips" matches.
  - `pine_display.go` + status-line contract (`statusLineVisible`, `statusLineKey`): hlines,
    drawings and display-hidden plots out; linebr plots one value.
  - Frontend legend: values at the crosshair bar, symbol precision with separators, ∅ for na,
    plot colours; legend reads `crosshairAtom` itself. The chart display zone is no longer sent
    as `syminfo.timezone`.
  - `sources/rsi.pine`: `int cycler = na` (TradingView v6 rejected `cycler = na`).
- Live check (localhost frontend + production API, which the user rebuilt mid-session with the
  calendar/format changes): 8 catalog indicators added; hide/show, settings (RSI 14 -> 21),
  15m/5m, remove, reload persistence work; legend follows the crosshair. The hline/drawing
  status-line flags need the next backend rebuild (until then ADR shows ∅ per drawing line and
  RSI shows its hline levels).
- TradingView: layout "Vô danh" left with 0 studies / 0 shapes, never saved. The clipboard
  export overwrote the user's clipboard.
- Gates: go vet + go test ./...; frontend typecheck, lint, unit chart 285 / ui 77 /
  architecture 17 / indicatorCatalog 3, build; Playwright chartLayoutWorkspace (indicator
  ownership) + mobileDrawing passed.
- Next: rebuild backend and recheck legends (NEXT_TASKS P0).

## Latest session (2026-12-09, history paging + pan performance)

- User: "kéo chart về bên trái để kiểm tra phân trang ... có lag/bugs không", then "kiểm tra
  phần hiển thị time, price", "dừng cứng ở 5000 nến => bug?", "optimize thêm được không?".
- Production check (tradingterminal.io.vn, BTCUSDm 15m, 1440x900, frame-spaced synthetic
  drags): pages of 1000 bars load ~80 ms after the view is within 120 bars of the first bar;
  the view stays on the same bar across every prepend; drag frames p50 16.7 ms, none > 40 ms
  over 3 runs at 5000 bars (one 431 ms frame once, not reproduced). Legend OHLC/change,
  crosshair time (UTC+7), time-axis marks (day mark at local midnight), price-axis labels on
  the grid lines and the last-price marker all match the series data.
- 5000 bars is the series cap (store, indicator runtime FE, Go Pine runtime), not a paging
  bug; documented in KNOWN_ISSUES. Fixed the waste at the cap (`olderHistoryPageBars`):
  verified on localhost against the production API (AUDJPYm 15m: 1000 x4 then `limit=100`,
  no further request).
- Pan performance: `useChartCtx({ viewport })` / `useChartViewportVersion(enabled)`; see the
  lesson in `chart-viewport.md`. Dev probe 678 -> 140 commits per 336 drag frames.
- Decision (user, 2026-12-10): keep the 5000-bar cap; do not raise it unless asked.
- Commit: e33cb15 (fix), pushed to master; Vercel deploys on push.
- Verified on production after the e33cb15 deploy (2026-12-10, BTCUSDm 15m, pane visible):
  four 1000-bar pages, then `limit=100`, then no request at 5000 bars; drag frames at 5000
  bars p50 16.7 / max 17.0 ms over 3 runs; a selected rectangle's Add text button sat on the
  shape centre in 63 of 64 frames of a wheel zoom (one frame late on the first zoom step,
  same update path as before); legend OHLC/change, time marks, price labels and last-price
  marker match the data. A pointerdown on empty chart deselects a drawing (existing
  behaviour). Test rectangle deleted; chart returned to 1M as it was.
- Follow-up (2026-12-10): user asked to stop the pan deselect and to check drawing
  coordinates. Measured TradingView (Advanced Charts demo, real mouse): mousedown on empty plot
  deselects too. User decided (2026-12-10) to keep the TradingView behaviour: no change
  (lesson in `tradingview-parity.md`). Coordinates on production (BTCUSDm 1M, magnet off, a rectangle
  created by pointer events at off-centre positions): points = the bar under the cursor and the
  exact price at the click; drawn borders within 0.5 px of the projected time/price at
  creation, after a 15-bar pan and after a 6 -> 9 px zoom (pixels read from the drawing
  canvas). Probe rectangle deleted, view restored (6 px, offset 10).
- Gates: typecheck, lint, unit (chart 283, drawing 337, ui 77, architecture 17, alerts 108,
  replay 42), Playwright drawingInteractions + chartViewportSync + desktopOverlayRegression +
  chartLayoutWorkspace + mobileDrawing + mt5ColdHistoryLoad (55 passed), drawingInteractions +
  chartZoomAnchor again (38 passed), the new "Add text button follows" spec 3/3 (fails with
  the DrawingLayer subscription disabled: 271 px off), build.

## Session (2026-12-09, multi-chart production check)

- Verified f599586 on production (2 Horizontal, signed in): new tabs, Replay on chart 1, play +
  pane switches (no crash), Replay moved to chart 2 from the top button, exit. Combined cases
  also fine: interval change on the Replay chart and the other one, Single -> 2 Horizontal while
  Replay runs, chart tab switch (Replay exits) and back, All charts: start, play, step, Jump,
  pane switch, back to Current chart.
- Fixed (root causes, see lessons): after Replay left a pane, that pane's live preview could
  show ~2 bars at the left (lazy `setVisibleLogicalRange` from the burst landing on live data;
  `ChartViewportController.scrollToPosition` + `plottedReplayRef` in `PriceChart`); a pane
  selected while Replay was paused showed the live quote in the price marker (candle effect
  missing `ready`).
- Fixed: every `/api/push/*` route and `/api/notifications/send|test` returned an empty 500 on
  production since the dependency upgrade. The Vercel runtime log (user signed in to Vercel in
  the browser pane) showed `ERR_REQUIRE_ESM`: jwks-rsa 4 (from firebase-admin 14) requires
  ESM-only jose 6, and Vercel functions run Node 24 (project setting) with require(esm) off.
  Override `"jwks-rsa": { "jose": "5.10.0" }` (CommonJS build, same API);
  `tests/architecture/serverModulesWithoutRequireEsm.test.ts` loads firebase-admin with
  `--no-experimental-require-module`. `engines.node` 24.x (2ebb14e) stays; it did not matter.
- Verified 2ebb14e on production: Replay moved between the two panes 3 times, the pane it left
  stays at the live edge (scroll position 10); a pane selected while Replay is paused shows
  the Replay price (3,752.727 vs live 3,764). Replay exited, 2 Horizontal kept.
- "Chart task tabs were saved elsewhere; merged" in Logs during the test was another browser of
  the same account saving tabs (inactive USDCHFm tab took that copy's 5m): sync by design.
- Gates: typecheck, lint, unit (chart 282, replay 42, architecture 16, ui 77, drawing 337,
  alerts 108), Playwright layout/tabs/Replay/viewport/mobile Replay/hotkey specs (29 passed), build.

## Session (2026-12-09, multi-chart review)

- User: test every multi-view case ("replay 2 Horizontal chọn 1 screen thì ảnh hưởng screen
  còn lại"), first click on a chart should also act, chart tabs too small. Tested on localhost
  (2 Horizontal, live MT5 data, not signed in).
- Fixed: Replay crash on pane switch during playback (`presentedReplayCandles` in the repaint
  effect); Replay UI gated on `replaySessionOwnsSlot`; `replayActiveChartAt` moves or replaces
  the session (`replaceReplaySession` + "replace" confirm); dashboard focus track and per-symbol
  precision; chart time zone in Replay labels/inputs (`formatDateInput`/`parseDateInput`).
- First press on an inactive pane: the overlay records the press (`capturePaneGesture`) and
  `handOffPaneGesture` replays it on the mounted interactive chart, frame by frame (see lesson
  "three frame-spaced moves"). Verified live: drag pans (range 910 -> 885 / 928), Trend line
  first point, right-click menu. Two layout specs now assert the new behaviour; the "cold
  inactive timeframe" spec expected "15m" in the legend, which shows "·15·" (fixed assert).
- Chart task tabs restyled TradingView-way (`ChartTaskTabs.tsx`).
- Gates: typecheck, lint, unit (chart 281, replay 42, architecture 16, ui 77, drawing 337),
  Playwright chartLayoutWorkspace + chartTaskTabs + replayMultiChartAvailability +
  drawingInteractions x3 (144 passed), build.

## Latest session (2026-12-09, UI review batch 4): select popups

- User: "ui select chưa giống tradingview" (screenshot: native list of the Long/Short currency
  select). Measured TradingView's listbox on chart Settings (opened and cancelled, nothing saved)
  and added `TvSelect`; every dialog select now uses it (drawing, Long/Short, indicator, drawing
  alert, Alert Center). Trade panels and mobile keep native selects (own design / native picker).
- Verified with a Playwright probe (geometry and colours equal the TradingView numbers, keyboard,
  Escape keeps the dialog, outside click) and specs drawingInteractions + mobileFeatureParity +
  desktopOverlayRegression (44 passed), unit suites, lint, typecheck, build.

## Latest session (2026-12-09, UI review batch 3): Long/Short, dialog controls, Indicators

- User: Long/Short stats did not hide when the mouse left, dragging handles felt laggy. Fixed:
  hover cleared on window leave/blur, `hoverHandles` adapters make hovered handles resize, Intl
  formatters cached (position labels, `zonedTimeParts`). Verified with a Playwright probe
  (screenshots, resize of an unselected position, CPU profile).
- "select, B, I chưa giống": measured TradingView's Text dialog on the user's signed-in account
  (probe drawings deleted, layout not saved); `.tv-select` 97px, `.tv-toggle` B/I, shared
  `FontStyleToggles`.
- Indicators dialog measured and restyled (`.tv-glass` shared with Symbol Search); legend
  market-status pill from the MT5 session status. Verified locally (DOM measurements match).
- Gates: typecheck, lint, unit (drawing 337, position 61, chart 269, ui 77, architecture 16),
  build, drawingInteractions spec 33/33 after switching two stale class asserts to
  aria-pressed. desktopOverlayRegression 6/6 (x3) after the date-range bar stopped reading the
  global `loadingAtom`: ChartArea passes `loading` only while live candles own the chart, so a
  live history load that never ends (spec catalog = EURUSD, broker = suffixed names) no longer
  locks Go to / range buttons over fixture or Replay bars.
- The checkout is shared with another session: stage only your own files.
- Next: menus, remaining settings dialogs, bottom panels, light theme (NEXT_TASKS).

## Latest session (2026-12-09, deps): every frontend and Go dependency on its latest release

- Frontend: Next/eslint-config-next 16.5.1, React 19.3.1, jotai 3.1.0, firebase 13.4.0,
  firebase-admin 14.6.0, ESLint 10.16.0, Playwright 1.65.2, Tailwind 4.3.5, ky 2.2.0 (full
  old -> new table in CHANGELOG). lightweight-charts 5.3.0, TS6 6.0.2 (`typescript` alias) and
  TS7 7.0.2 (`@typescript/native`) were already the latest. `@types/node` stays on 22.x (Node 22
  is the oldest runtime the deps allow; jotai 3 needs >= 22.12). Removed unused `@tanstack/react-query` (only an empty `QueryClientProvider` in
  `src/app/providers.tsx`) and `framer-motion` (no imports), on the user's request.
- `npm audit` (full and `--omit=dev`): 0. New override `@firebase/firestore > @grpc/grpc-js
  1.14.7` (firebase pins ~1.9, advisory <=1.13.5); `uuid` override dropped (not in the tree).
- No code changes were needed for jotai 3 (ESM only, Node >= 22.12; the CommonJS unit build
  loads it through Node's require(esm)), firebase 13 / firebase-admin 14 (FCM errors still
  carry `messaging/...` codes, `pushSendErrors.ts` unchanged) or ESLint 10 (0 findings).
  `tests/architecture/frameworkToolchainUpgrade.test.ts` pins the new Next/Tailwind versions.
- Backend: `go 1.27.5` (was 1.26.5), `go get -u ./...` + `go mod tidy`; gorilla/websocket moved
  to the latest commit (pseudo-version) because govulncheck reported GO-2026-6278 on v1.5.3 and
  no tag has the fix. The local Go 1.26.5 binary downloads go1.27.5 by itself (GOTOOLCHAIN auto).
  The production backend needs a rebuild (`run-backend-production.ps1`) to pick these up.
- Next.js 16.5 performance review (user asked): the app is one client-only page
  (`page.tsx` -> `dynamic(Terminal, { ssr: false })`, root layout dynamic for the CSP nonce),
  so PPR / Cache Components / partial prefetching / `staleTimes` do not apply. Turbopack build +
  dev file-system cache (default since 16.3) and Turbopack GC (default in 16.5) come with the
  upgrade. React Compiler was evaluated and left **pending** by the user: enabling the
  `react-hooks` compiler rules reports 173 findings in 49 files (refs 116, set-state-in-effect
  51, purity 6). See NEXT_TASKS.
- Rust gateway (`backend/execution`, 6 crates) and the Python sidecars
  (`backend/bridge/mt5_stream`, `backend/bridge/tv_stream` requirements.txt) were not upgraded:
  the user scoped this to FE + Go; asked whether to do them next.
- Checks: typecheck, lint, all 11 `npm run test:*` suites (1074 pass), build; Playwright
  `lwcTimeframeSwitchDataLayer`, `chartViewportSync`, `chartZoomAnchor` 3/3 runs green;
  `go build`, `go vet`, `go test ./...`, govulncheck clean.
- CI fix after 2883719 (CI run 48228813419, job replay-client-boundary): `npm ci` failed on Node 22 /
  npm 10 with "Missing: @typescript/typescript-*@7.1.0-dev... from lock file". typescript-eslint
  >= 8.73 declares an optional peer `@typescript/native: npm:typescript@>=7.1.0-dev...`; our
  TS7 alias is 7.0.2, so npm 10 wants nested TS 7.1 nightlies while npm 11/12 accept the
  lockfile. The frontend CI job now runs Node 24 (npm 11). Vercel deployed 2883719 fine. Do not
  regenerate the lockfile with npm 10 (it nests four TS 7.1 dev builds under typescript-eslint).
- Full Playwright suite: 90 pass, 2 skipped, 4 fail, none caused by the upgrade. Three still
  expect the UI before d0f97e4 (legend "15m" is now "15"; drawing-toolbar buttons use
  `tv-inset-*` instead of `text-brand`): `chartLayoutWorkspace.spec.ts:442`,
  `drawingInteractions.spec.ts:711` and `:782`. "Go to" (`desktopOverlayRegression.spec.ts:269`)
  is disabled because the chart had no candles: no local Go API was running.
- Lesson not recorded: `.claude/skills/marketlens-lessons/references/tooling.md` still says
  "Go 1.26.5" for the local toolchain; this session could not edit `.claude/`. The binary is
  still the right one (it fetches 1.27.5 itself).

## Latest session (2026-12-09, later): chart palette and TradingView UI review

- User: "nến bé tí bên trái, kéo sang phải lại phóng to" = price auto-scale (spike at 08:00 in
  view), same as TradingView; no change. The A/L (auto/log) toggles were offered, then declined.
- "View mặc định chưa giống / TradingView zoom lớn hơn": measured anonymous TradingView with
  Playwright: fresh chart 6px / 10 bars right offset on 1m and 15m, and the anonymous chart does
  not remember zoom across reloads. The user's bigger bars (~13.6px) are their signed-in layout's
  saved zoom. Default view left as is.
- "Màu nến, lưới đậm hơn": pane #000000 + grid #303030 (light #ffffff + #d3d3d3), no scale
  borders, time-axis text = axis colour. Measured on TradingView canvas and the user's
  screenshot; MarketLens had #0f0f0f / #1c1c1c / #2e2e2e borders. Fixed in chartTheme /
  chartVisualProfile; lesson in `tradingview-parity.md`.
- Next: user asked to review the whole UI (watchlist first) against TradingView, 1:1.
- Watchlist measured (Playwright DOM dump, `theme=dark` anonymous chart): rows, fonts,
  colours, pip superscript already match. Fixed: default sort manual (TradingView shows no
  sorted column). Not done: "Advanced view" header button, market-status dot / data-mode badge
  after the symbol, symbol details widget under the list.
- Tab title like TradingView (`DocumentTitle`), verified locally: "AUDJPYm 106.022 ▲ +0.29%".
- Dependency upgrade (FE packages + Go modules) runs in its own session (user request).
- "Tiếp tục rà UI": toolbars (#b8b8b8 text, Trade pill), drawing toolbar / right rail inset
  hover-active boxes (`IconButton variant="inset"`, `.tv-inset-*`), legend (description title,
  "15"/"1h" interval, change vs previous close, `chartLegendFormat.ts`) and Symbol Search
  (`.tv-search-dialog`, `--search-*` tokens) now match measured TradingView. Not matched yet:
  the Indicators dialog (TradingView's did not open in the headless probe), the legend's
  market-status / data badges, TradingView's calculator button in search (no feature behind it).

## Latest session (2026-12-09): Replay review ("không mượt, nhiều bug")

- Replay gaps (user screenshot, USDCHFm 15m): API bars == live bars (796/796, same OHLC), but
  after 10x playback the chart series had jumps of 9 intervals with a flat bar before each.
  Cause and fix in the chart-viewport lesson "An interrupted Replay burst must resume"
  (`replayPendingCandles`). Verify on production after deploy: play 10x for `1 min and check
  `series.data()` has 900 s steps except the weekend.
- Then "replay 10x ở m5 thì có hiện tượng rung chart mạnh": the re-runs that cut the burst came
  from `useChartSeries` rebuilding the Replay array on every live tick; now memoized on the
  Replay bars. Animation length per bar = 960 ms / chart bars in the tick (M5 at 10x: 480 ms).
  The Browser pane was hidden, so smoothness itself still needs the user's eyes.
- User still saw shaking after 676aef7: bursts ran past the 1 s tick (per-step clocks), so each
  new batch cut them. Now one shared burst clock; a mid-burst batch continues from the screen.
- Root cause of the shaking (user clip + pixel diffs, user confirmed "đúng là do ema"): EMA/SMA
  computed from the whole batch run ahead of the candles, so offset-based scrolling fought the
  time scale. Fixed by following the newest candle by logical index (see chart-viewport lesson).
  Indicators now also stop at the newest drawn candle during a burst (`replayPresentedThrough`
  state -> `replayIndicatorCutoff` in the indicator effect), so EMA/SMA grow with the candles.
  Smoothness on production still needs the user's eyes (Browser pane runs ~1 fps when hidden).

- Tested live on production (signed in, XAUUSDm 1m): start, Play 1x/10x, Pause, Next/Previous
  bar, Select bar (fork backwards), Random bar, Select date + First day, simulated Buy, Restart,
  Exit. Frame timing during playback was 60 fps (p95 16.9 ms, no long animation frames) at 1x
  and 10x, so the lag was presentation, not CPU.
- Fixed: whole-bar jump per update -> `glideToPosition` in `ChartViewportController`
  (`PriceChart` `appendReplayCandle`); per-second `setData(prev)` in the burst path; cubic
  ease that stalled; optimistic status override never cleared (`settleControls`); Restart 409
  and silent trade wipe on Previous bar (confirmation via `setReplayTradeResetConfirm`, then
  fork); disabled states; duplicate bar downloads on stream snapshot and trading events.
- Decision (updated same day): the backend reset now clears orders, fills, positions and
  equity points, and a rewind needs `resetTrading` whenever any order/position exists.
  Restart / Previous bar in a traded session reset in place (`rewindTradedReplay`); if the
  reply still holds trading state (production backend not rebuilt yet) they fork instead.
  Select bar backwards still forks, now after the same confirmation. Backend tests:
  `TestReplayTradingResetClearsPositionsAndEquityPoints`,
  `TestReplayRewindWithOpenOrdersRequiresTradingReset`. The production backend must be rebuilt
  by the user (`run-backend-production.ps1` on the production host).
- Pushed 20ecc13; the user rebuilt the production backend. Verified on production (USDCHFm
  5m, session ca214dc5): Buy -> Next -> Previous bar -> "Go back" kept the same session id, sent
  one `/commands` request (no fork), position gone, equity $10,000; Buy again -> Restart ->
  confirm: same session, row 821 (first bar), PAUSED, position gone. Replay exited.
- Clipboard note from the Browser pane on Chart/Trade switches: checked, not an app bug. With
  `navigator.clipboard`/`execCommand`/`copy` instrumented, repeated switches (desktop and
  mobile) wrote nothing; the note also fired on a script call with no click. Lesson in
  `tooling.md`.
- Checks: typecheck, eslint, unit replay 51, chart 262, architecture 16, ui 75, trade 84, build.
- Pushed: 1800bbe (fixes), 64c59c0 (glide starts at most 2 bars behind its target: a hidden
  tab runs no frames and the lag piled up until new bars left the right edge).
- Verified on production after deploy (USDCADm 5m): play 10x to the end -> COMPLETED, Next and
  Forward disabled; Previous bar then Next bar -> back to COMPLETED (was stuck PAUSED);
  simulated Buy shows the LONG position at once; Previous bar and Restart show "Go back in
  Replay?" / "Restart Replay?", Cancel keeps the bar, Restart forks and clears the position
  (equity $10,000). The Browser pane was hidden, so frame timing there is not meaningful; the
  glide itself was seen moving `scrollPosition()` continuously (8.089 -> 9.849).
- Browser note: the Browser pane screenshot is 800 px wide; computer-tool click coordinates
  are in that frame, not CSS px (a 1440 px layout click at x=571 CSS needs x=318).

## Session (2026-12-08): alert popups did not close by themselves

- User screenshot: three "Cảnh báo đã kích hoạt" toasts stacked and stayed. `presentAlertLocally`
  (`services/notifications/notify.ts`, used by `deliverAlert` and the foreground FCM hook) set
  `duration: 0` (sticky). Now `ALERT_TOAST_DURATION_MS` = 20 s; `Toaster` already auto-dismisses
  any toast with `duration > 0`. Change the constant if a longer/shorter time is wanted.
- Pushed straight to `master` (93713e6; the user wants fixes on master, no feature branch/PR).
  Checks: typecheck, eslint, `npm run test:alerts` (108 pass), build.
- Verified on production 2026-12-08 (tradingterminal.io.vn, anonymous, 1440x900): AUDJPYm
  "Price above 105.40" fired at 105.498; a MutationObserver on `[data-toast]` measured the
  popup on screen for exactly 20 000 ms, then removed. Test alert, triggered list and log cleared.

## Current project state

- Branch: `master` (canonical repo `https://github.com/DEVfancybear/MarketLens`).
- Frontend, Go API, Rust execution gateway and MT5 market-data sidecar are implemented.
- The managed MT5 worker (`backend/bridge/mt5_vm`) is **temporarily disabled** in
  `run-backend-production.ps1` so the backend can be built and started without the worker
  install/receipt/readiness gates. Toggle: `EXECUTION_MT5_MANAGED_WORKER_ENABLED` in `backend/.env`
  (default false).
- Documentation was cut down to the project-memory set; the old-coder SPEC/EVIDENCE workflow,
  codebase-memory requirement, `tools/`, `.artifacts/`, `.codebase-memory/` and historical
  phase/evidence docs were removed (all recoverable from git history before this change).

## Session (2026-12-04): drawing snapshot matrix baselines

- `DRAWING_VISUAL_MATRIX=1 npx playwright test tests/browser/drawingSnapshotMatrix.spec.ts`
  (dev server, `PLAYWRIGHT_PORT` if not 3000) is green again: 70 tools, baselines regenerated
  2026-12-04 and confirmed by a second run without `--update-snapshots`. Regenerate after a
  deliberate chart-size or drawing-chrome change with `--update-snapshots`, review a few
  images, and delete baselines of tools that left the creation menus.
- CI run 47372580751 (docs commit 90b7859) failed the Go test
  `TestColdMonthlyHistoryPaintsSeedThenBackfillsRequestedWindow` once; the same backend code
  passed before and after (9554dea, 499a0c1) and 300 local runs. A background limit-60 refresh
  was still unanswered at the end of the failed run. Flaky; root cause not found yet.

## Latest session (2026-12-07): /drawings/batch 409 on symbol switch

- Found while verifying the task-tab fix on production with two browser-pane tabs: a symbol
  switch to BTCUSDm sent `/drawings/batch` -> 409; two BTCUSDm drawings (path, horizRay,
  created 11:17/11:19) were rewritten at that second (updated_at 16:03:46 +07). The browser
  pane's localStorage cache was from an earlier session; the user also had the app open in
  their own Chrome (EURAUDm long position saved 16:00:43 before any pane tab opened).
- Cause: `loadDrawingsForSymbolAtom` uploaded cached drawings missing on the server or with a
  higher `clientRevision`, with the cache's stale `serverRevision`; the 409 retry removed the
  precondition (re-create / overwrite). The user confirmed they had not deleted those two
  drawings; they are kept as they are (no data repair needed).
- Fix: `reconcileCachedDrawings` (`drawingConflictPolicy.ts`). Verified: typecheck, lint,
  build, unit drawing 336 (5 new), drawing-persistence 29, chart 260.
- Production after 641635a deployed: created + deleted a test trendline on USDCHFM via the API
  (client id `dw_mxverify_cache_stale`, now a tombstone), wrote its stale copy (serverRevision
  1, clientRevision 2) into `drawings:USDCHFM`, switched the app to USDCHFm: only GET, no
  `/drawings/batch`, nothing re-created, cache cleaned to `[]`, outbox empty.
- Task-tab fix verified on production the same session (two pane tabs, different tasks edited:
  PUT 409 -> GET -> PUT 200, no toast, both edits after reload). The account's task tabs were
  restored afterwards to the single original task (EURAUDm 1m, revision 475).
- Note: with two tabs, the browser console still logs the 409 of a task-tab rebase; the app
  handles it (no toast, no lost edit).

## Latest session (2026-12-07): "Chart tabs changed elsewhere" toast

- User screenshot of the toast. Backend is clean (task-tab PUT and settings PATCH both lock the
  `user_settings` row; PATCH merges only its own keys). Cause: every browser tab/device on one
  account saves the whole task-tab document on any chart change; the older tab's PUT got 409,
  the queue adopted the server copy (`applyTask` switched its visible chart) and toasted.
  Second, rarer cause: after a failed backend login `hydrateChartTaskTabs(null)` builds a
  revision-0 placeholder; once a session appeared it was enqueued (stale `workspaceReady`
  in the same commit) and stored as the pending recovery copy.
- Fix: `ChartTaskTabsSyncQueue.prime(uid, serverDoc)` (called via `primeChartTaskTabsSync`
  right after the bootstrap hydration) holds the merge base; `enqueue` is ignored until then.
  On 409: GET, `rebaseChartTaskTabs(base, local, server)`, `rebased` event
  (`applyRebasedChartTaskTabsAtom`, no `applyTask`), PUT again; after 3 rebases in a row the
  old adopt + toast path runs. Server copies are normalized; content compares use sorted keys.
- Verified: typecheck, lint, build; unit chart 260 (rebase cases + a two-tab test against a
  fake server with the Go revision rule), architecture 16, ui 74; dev server loads without
  console errors. Not verified in a real signed-in two-tab session yet (see NEXT_TASKS).

## Latest session (2026-12-07): 401 burst after the access cookie lapsed

- User: "Lỗi 401 khi tải trang ... => fix" (12 console 401s on the first production load).
- Cause: access cookie Max-Age = `AUTH_ACCESS_TTL` (15 min). A later page load sent every
  request without it; each got 401, then the client refreshed and retried. The 401 recovery's
  `/auth/refresh` and the bootstrap `/auth/session` (`useAuthSession`) could rotate the same
  refresh token concurrently; `SessionService.Rotate` treats the replay as reuse and revokes
  every session of the user.
- Fix: backend returns `accessExpiresAt` (unix ms) from `/auth/google`, `/auth/session` (reused
  cookie: its exp claim), `/auth/refresh`. `client.ts`: `runSessionOp` serializes session calls
  (in-tab chain + `navigator.locks` `marketlens-backend-session`); `ensureFreshSession` refreshes
  30 s before the stored expiry (`marketlens.backendSession.v1`), requests wait only when it is
  stale; `refreshBackendSession(staleBefore)` reuses a refresh done after the failing request
  started. Sign-out (`useAuthSession`), logout and a 401 from refresh clear the expiry.
- Verified: `go build`, `go vet`, `go test ./...`; frontend typecheck, lint, build, test:ui 73
  (5 new in `apiClientSessionTiming.test.ts`), Playwright chartLayoutWorkspace +
  chartViewportSync 11/11.
- Production after deploy + the user's backend rebuild: a stale stored expiry plus an interval
  switch gave `auth/refresh 200` first, then `mt5/history`, `settings`, `compute-batch` (all 200,
  started after the refresh). A reload with a stale expiry: `/auth/session` ran first and the
  authenticated requests waited for it (no 401). The stored expiry read 940 s for a 900 s
  cookie: the browser clock was 40 s behind (Vercel `Date` header). Follow-up fix: backend adds
  `accessExpiresIn` (ms left), client prefers it and caps `accessExpiresAt` at 15 min
  (`accessExpiryFromAuthBody`, unit test).
- After 6b918dc deployed and the user rebuilt the backend again: `/auth/refresh` returns
  `accessExpiresIn: 900000`; the stored expiry read 896 s on the slow client clock (was 940).
  A stale expiry plus an interval switch: `auth/refresh 200` first, then the data requests.
  A following reload: no console errors at all.
- CORS errors (no Access-Control-Allow-Origin, net::ERR_FAILED, also on preflights) appeared
  only on page loads made while the backend was restarting for these rebuilds (the user
  confirmed each rebuild); the next load after it was up had none.

## Latest session (2026-12-07): chart drag kept price scale manual

- User screenshot ("lỗi ui"): XAUUSDm 5m with SMA 50 + VSA; candles cut off at the bottom of the
  price pane, VSA pane showing 0 at its top and -2K..-8K below.
- Cause: `chartPriceScalePan.ts` switched the dragged pane to manual price scale on the first
  1px of any plot drag, so Lightweight Charts panned it vertically and it stopped fitting.
  TradingView (measured in the browser pane, anonymous chart): plot drags keep
  `isAutoScale()` true, even a 180px vertical drag; only a price-axis drag goes manual, after
  which plot drags pan vertically. Fixed: only the `price-scale` gesture calls
  `setAutoScale(false)`.
- User follow-up "chartZoomAnchor fail ... => fix": initial bar spacing 5.987 instead of 6.
  Cause: `lockVisibleTimeRangeOnResize: true` rescaled spacing when the price-axis labels
  widened the axis by 2px. TradingView keeps 6px / 10 bars on resize (1263 -> 923px). Now false.
- `chartViewportSync` failed its first step on old and new code while the dev server proxied
  the production API (new launch config `frontend-dev-prod-api`, used to reproduce with real
  XAUUSDm data). On the default `frontend-dev` server it passes.
- Verified: typecheck, lint, build, unit chart 251; Playwright chartViewportSync +
  chartZoomAnchor 15/15 (3 runs), chartLayoutWorkspace + drawingInteractions + mobileDrawing
  44/44. Browser pane with real XAUUSDm data: vertical plot drags in both panes left
  auto-scale true. Lessons in `chart-viewport.md`, `tradingview-parity.md`, `testing.md`.
- Production 2026-12-07 after 5d02542 deployed (Vercel status success): bundle carries
  `lockVisibleTimeRangeOnResize:!1` and no `!0`. On the user's signed-in BTCUSDm 5m chart
  (SMA 50, VSA, MACD) a 25-step drag right 300px / down 200px scrolled time and the price
  axis re-fitted the new range with all candles inside the pane; a 120px upward drag in the VSA
  pane left it at 0-4K with bars from the bottom. View reset with Alt+R afterwards. The console
  showed some 401 responses at page load (not from the chart; not investigated).

## Latest session (2026-12-07): batch indicator compute endpoint

- User: "làm luôn endpoint batch ở backend đi" ("build the batch endpoint in the backend") after
  the render work below.
- Backend: `POST /api/v1/indicator-runtime/compute-batch` (`handler.go`
  `computeIndicatorBatch`): body = /compute's shared fields + `candles` + `indicators[]`
  (`indicatorType`, `indicatorId`, `sourceCode`, `config`; 1-32 entries, else 400). The candle
  window is normalized, cut and hashed once (`indicatorRuntimeCandleWindow`, binary SHA-256);
  each entry runs through `runIndicator` = the same job group, dedupe and LRU as /compute
  (`/compute` now uses it too; keys use the window digest). Response `{results: [{status,
  result, errors, warnings}]}` in order; one failing indicator does not fail the others.
- Frontend: `IndicatorRuntimeBatcher` (`services/indicatorRuntimeBatcher.ts`) groups runtime
  calls made before a setTimeout(0) flush by candle array + symbol context; 4 HTTP requests in
  flight, max 32 per batch, per-caller abort. Lone call -> /compute. 404/405 on the batch
  route -> remembered, /compute per indicator (production backend until it is rebuilt). The
  scheduler limit is a function: 32 tasks with batches, 4 without.
- Measured (dev benchmark, 240 ticks, 5 indicators, 2 runs each, `CHART_RENDER_BENCHMARK_NO_BATCH=1`
  for the fallback): compute requests 254 / 227 -> 84, bytes posted 69.7 / 62.3 MB -> 23.1 MB,
  React commit 1153-1188 -> 1034-1051 ms; indicator updates applied 227-254 -> 420 (all five
  refresh together). Appends: 57-63 -> 22-23 requests. Pan/prepend unchanged.
- Verified: `go build/vet/test ./...` green (3 new tests: batch == /compute per item incl.
  replay cutoff and an unknown type; 400 cases; window key); typecheck, lint, build; unit
  chart 249 (batcher 6, scheduler +1), drawing 331, position 61, architecture 16, replay 37+9,
  trade 84, alerts 108, ui 68, watchlist 39, indicator-catalog 3; Playwright chartLayoutWorkspace,
  chartViewportSync, mt5ColdHistoryLoad, mt5HistoryPublication 16/16 (routes answer both
  endpoints via `tests/browser/indicatorRuntimeRoute.ts`). End to end with the new Go binary
  on :8080 (no DB, `CORS_ALLOWED_ORIGINS` incl. 127.0.0.1:3000): fixture chart with SMA, EMA,
  MACD -> 10 ticks = 10 `compute-batch` 200, 0 /compute, both panes painted; test indicators
  removed afterwards.
- Production 2026-12-07 after the user's backend rebuild: `compute-batch` answers (curl, 300
  USDCHFm bars, EMA+SMA+RSI: 200 in 0.27 s, 3 results). But the browser sent 0 batches: AUDJPYm
  1m with SMA/EMA/MACD = 12 `/compute` in 40 s. Cause: the chart has fewer bars than the
  warm-up target (1m: 5000), so each indicator merged history into its own new array and the
  batcher (grouped by candle-array identity) saw lone calls. The fixture benchmark (5000 bars)
  never merged. Fix: `services/indicatorWarmupCandles.ts` memoizes the merge per (history,
  chart) array; test `tests/chart/indicatorWarmupCandles.test.ts`.
- Verified on production after 9c7ce9d deployed (AUDJPYm 1m, SMA 50 + EMA 21 + MACD, 40 s):
  `compute-batch` 200 x11 in the window (28 since load), 0 `/compute`, avg 536 ms per batch;
  before the fix the same check gave 12 `/compute` and 0 batches. One request per update now
  instead of three, and all panes refresh together. The test indicators were removed and the
  chart was set back to 15m afterwards. Lesson recorded in
  `.claude/skills/marketlens-lessons/references/data-and-backend.md`.

## Session (2026-12-07): candle and indicator render performance

- Task (from the parent session): audit the earlier agents' render optimisations, keep what
  works, remove dead paths, fix what is still slow, measure before/after. User: "fix everything".
- Measured with the new opt-in benchmark `CHART_RENDER_BENCHMARK=1 npx playwright test
  tests/browser/chartRenderBenchmark.spec.ts` (dev build, fixture 5000 bars / tail 2000,
  5 routed indicators, 10 trend lines; `_OUT` writes the JSON, `_PROFILE` a .cpuprofile per
  phase). Before -> after:
  - 240 ticks: React commit 2890 -> 1342 ms; frames > 16.7 ms 178 -> 97, > 33.4 ms 36 -> 8;
    p50 33.3 -> 16.7 ms; indicator projection 162 -> 44 ms.
  - 60 appends: indicator `setData` 73 calls / 123,887 points -> 0 (70 tail `update`s);
    React 571 -> 274 ms.
  - pan/zoom 361 frames: React 1829 -> 465 ms; ChartArea commits 694 -> 372; max frame
    33.4 -> 16.9 ms; indicator `setData` 5 -> 0.
  - 3 prepends of 500: long tasks 194 ms (3) -> 60-108 ms (1-2); indicator `setData` points
    13.9k -> 27.5k (series are whole now, no longer windowed).
- Removed: indicator viewport windowing (`candleViewport.ts`, `indicatorViewport` state, the
  window shift in `scheduleVersionBump`), `indicatorComputationCache.ts` (dead), the
  `derivedData` rollout flag. lightweight-charts paints only the visible range, and the window
  shifted every bar, forcing a full `setData`. The architecture test keeps them deleted.
- Changed: `resolveIndicatorSeriesWrite` (none / update-latest / append up to 64 bars /
  replace, written with `series.update`); projection reuse when result, type, cutoff and candle
  times are unchanged; stable result-entry arrays; stable PriceChart handlers and memoized
  legend / settings toolbar / navigation controls / price marker / HUD; numeric candle signature
  (FNV over float bits, module function) and per-config hash cache; merge-walk instead of a
  per-tick `Set` in projection; `concat` materialize of candle chunks; cached Intl formatters
  (`fmtPrice`, `formatAxisTime`, `formatClock`, `zonedParts`); AlertOverlay keeps its canvas
  size from a ResizeObserver (no `getBoundingClientRect` per draw, no clear of a blank canvas);
  DrawingLayer measures its canvas only when a drawing is selected or edited. Fixture:
  `chart-benchmark-tick` event replaces the newest bar.
- Kept as is: MT5 tick -> forming bar, replay cutoff, history prepend restore, multi-pane
  refresh; DrawingLayer still repaints on every tick (tools read live candle prices; see
  NEXT_TASKS). Backend indicator recompute posts all candles per tick (by design).
- Verified: typecheck, lint, build, test:build; unit suites chart 239, drawing 329, position 61,
  architecture 16, replay 46, trade 84, alerts 108, ui 68, watchlist 39, drawing-persistence 24,
  indicator-catalog 3; Playwright chartLayoutWorkspace + chartViewportSync + chartZoomAnchor +
  drawingInteractions 48/48 three times. Browser pane (fixture, 1400x850): pan by drag, wheel
  zoom, live ticks (HUD follows), trend line drawn with axis badges, 15m -> 5m keeps bar spacing,
  no page errors. Indicators were not checked by hand (dev API proxy 502); the benchmark routes
  the runtime API and covers them.
- Lessons: this session could not write `.claude/`; the new reference
  `rendering-performance.md` is in the parent session's notes folder, to be moved into
  `.claude/skills/marketlens-lessons/references/` with a SKILL.md row.
- Follow-ups fixed the same day (user: "fix hết"):
  - Drawings: adapters set `readsCandleValues` (anchored VWAP, price/date ranges, Long/Short,
    Forecast). DrawingLayer keeps the previous candle array in `marketContext` while bar times
    are unchanged and no visible drawing (or the active tool) has the flag
    (`drawingMarketCandles`), so forming-bar ticks no longer repaint drawings. Guard test
    renders every tool with same-time, different-value candles and fails for an unflagged
    value reader.
  - Indicator requests: candle JSON is built from per-candle fragments cached by object
    identity and shared by all indicators of a tick; the body is a Blob over one shared
    candles Blob (`indicatorRuntimeRequestBlob`, `postJsonBody`), no per-indicator copies of
    the candle array; results render once per frame. Same JSON payload (unit test), same
    request count per indicator (one in flight per scope).
  - Viewport frames: the version lives in `chartViewportVersion.ts` (store) instead of
    PriceChart state; `useChartCtx()` subscribes, PriceChart's price marker and indicator
    label effects subscribe directly. Pan/zoom PriceChart renders 690 -> 73.
  - Measured (dev, 3 runs): ticks frames > 16.7 ms 64-100 (was 97), pan/zoom React 357-392 ms
    (was 465), request `Request` copies 133 -> 9 ms, candle JSON 137 -> 58 ms, drawing paint
    on ticks 11 -> 0 ms; prepends unchanged (~67 ms max). More indicator results now land per
    tick (fresher values), so PriceChart renders on ticks rose.
  - Verified: typecheck, lint, build, all unit suites (chart 242, drawing 331, ...), the four
    viewport/drawing specs 3x (48/48); 9 more browser specs 29/30 (the failing "Go to" dialog
    test is the known baseline without the local Go API). Browser pane: trend line follows
    drag-pan and wheel zoom, ticks move HUD and price marker, no page errors.

## Session (2026-12-07): off-screen Long/Short stats labels; USDCHFm gap check

- USDCHFm weekend gap (user screenshot, 1m): production `/mt5/history` 1m and 1H agree. Friday
  last bar 05 Dec 04:58 UTC+7 close 0.85261; Monday first bar 07 Dec 05:06 UTC+7 at 0.85042,
  1-12 ticks/min until 06:00 UTC+7 (23:00 UTC), then 0.8507 -> 0.8527. No missing bars
  (only the 2888-min weekend gap). That dip is in Exness's own rates (thin Sunday-open
  quotes); no independent feed was compared (Claude in Chrome was not connected).
- Same screenshot: the axis showed "7 Dec" at 05:06 and again at 07:00 = UTC midnight. Fixed:
  `zonedTimeScaleBehavior.ts` (`createZonedTimeScaleBehavior(defaultHorzScaleBehavior(), zone)`,
  used by `PriceChart` via `createChartEx`) weighs marks on wall-clock time in the chart zone;
  `formatTickmark` re-derives the label type from the zone (the library keeps old weights for
  unchanged times, so a runtime zone change would otherwise keep stale marks);
  `setTimeZone` runs before `applyOptions`. lightweight-charts is ESM-only: the CommonJS
  unit test loads it with a `new Function("return import(...)")` dynamic import.
  Tests: 3 new; `test:chart` 246 green. Browser (fixture, 1400x850): Sydney shows "2 Jan" at
  local 00:00, Bangkok shows no extra date. Verified on production 2026-12-07 after deploy
  (7aed5ee, signed in, 1400x850): USDCHFm 1m axis reads "04:45, 7 Dec, 05:30 ... 06:45, 07:00".
- Bug (production ETHUSDm 1m, user signed in): a closed Long (entry 1560.99, TP 1656.44,
  SL 1523.44, 4-5 Dec, `alwaysShowStats`) far outside the view drew its three stats labels
  at the pane's top-left over the legend. Fix in `positionRenderer.ts`: `sceneInPane` skips
  stats for an out-of-view box; `stackStatsLabels` stacks labels that were pinned. Tests:
  3 new in `drawingPaneClip.test.ts` (fail on the old renderer); `test:drawing` 328,
  `test:position` 61, typecheck, lint green. Browser (dev fixture, 1400x850): off-screen
  box leaves the legend clear; box with entry/target above the pane shows Target then
  PnL/RR stacked. Verified on production 2026-12-07 after deploy (689c324): ETHUSDm 1m legend
  is clear; only the clamped "1523.44" axis badge remained. Follow-up (user asked): position
  `axisLabel` skips a level whose y is outside the pane and the selection band is clamped to
  the pane height; new test fails on the old renderer; `tests/drawing` 329, `tests/position`
  61 green. Line-family badges still clamp (KNOWN_ISSUES).
  Verified on production 2026-12-07 after deploy (0b74274): ETHUSDm 1m shows no "1523.44"
  badge; the Long drawing is still stored (entry 1560.99, TP 1656.44, SL 1523.44). Note: another session (candle render
  perf) had uncommitted edits in this checkout (`ChartArea.tsx`, `DrawingLayer.tsx`,
  `PriceChart.tsx`, `chartPerformanceProbe.ts`); this fix was committed with explicit paths.

## Latest session (2026-12-04, newest): MT5 warmer covers 1H/30m/15m/2H for priority symbols

- User approved ("Có, mở rộng") after the production measurement below: each interval is built
  separately, so 4H-warmed symbols still paid 0.7-1.7 s on their first 1H/30m/15m/2H read.
- `warmStages` now: 1M@72, 4H@400, 1W@100, then priority-only 1H@600, 30m@720, 15m@900,
  2H@500 (one read each, the frontend INITIAL_BARS), then 1M@240 for every symbol.
  `priorityOnly` stages take watchlist symbols, opened symbols and, from the catalog, only
  `warmClassRank == 0` (currencies and metals: 141 of 358 on production). Cost: ~4-5 s of the
  idle history slot per priority symbol, so ~10-12 min for the forex set.
- Tests: `go test ./internal/mt5stream/` green (new `TestHistoryWarmCandidatesForPriorityStages`;
  breadth test expects the four priority stages for the forex symbol only).
- Not live until the backend is rebuilt on the production host. Then: log lines
  `warmed MT5 history timeframe=1H/30m/15m/2H`, and time isolated first reads of untouched
  forex symbols on those intervals (were 0.7-1.7 s; expect ~0.1-0.4 s like warmed 4H).
- Production after the user's rebuild (e0dc432), isolated first reads (`refreshPending` seed,
  then poll) of forex symbols nobody had opened: 16:44 UTC 1H 0.22-0.69 s (30m not reached
  yet: 1.48-1.98 s); 16:53 UTC (~15 min after rebuild, all stages done) 30m 0.22-0.38 s,
  15m 0.21-0.23 s, 2H 0.19-0.23 s. Controls on stocks outside the priority set: 15m 0.81 s,
  2H 0.85 s, 30m 1.40 s. So the whole forex set is warmed on all chart intervals in ~15 min.

## Session (2026-12-04): MT5 warmer covers 4H and 1W

- User approved extending the warmer ("Có, mở rộng warmer") after the interval-switch work.
- Measured on production (symbols warm on 1M, first read per timeframe with 50 ms polls):
  4H 1.2-2.5 s, 1W 0.75-1.4 s, everything else 90-460 ms. With `refresh=true` (bypasses the
  Go cache): the first intraday read of a symbol costs ~1.8 s whatever the interval (2H),
  other unbuilt intervals right after ~250-350 ms, and 10+ minutes later the 4H reads of
  touched symbols took 73-230 ms (no unload seen within that window).
- Change: `warmStages` is a list of {timeframe, bars, step}; state keyed per series
  (`warmSeriesKey`), failures per symbol. Order: 1M@72, 4H@400, 1W@100, 1M@240.
- Verified: `go build ./...`, `go vet`, `go test ./internal/mt5stream/ ./cmd/api/
  ./internal/config/ -count=3` (new test: 4H first load read once, young symbol confirmed and
  left alone; breadth test now expects the 4H and 1W stages before the deep 1M stage).
- Not live yet: the user has to rebuild the backend on the production host. Then: check the
  log line `warmed MT5 history timeframe=4H`, and re-time a symbol late in the order on 4H/1W
  (expect ~100-300 ms instead of 1.2-2.5 s). Unknown: whether MT5 unloads a symbol's intraday
  history after hours idle; if 4H gets slow again on a warmed symbol, re-warm per pass.
- Production after the user's rebuild (499a0c1), ~10 min in, untouched forex symbols:
  4H first read complete in 0.19-0.43 s (was 1.6-1.9 s), 1W 0.07-0.09 s from memory (was
  0.75-1.4 s). Symbols later in the order (indices, energies, crypto, stocks) still 0.6-1.9 s
  on 4H at that time. Each interval is built separately and the build stays: isolated first
  reads on 4H-warmed symbols: 2H 1.1-1.7 s, 1H 0.77-1.72 s, 30m 0.73-1.44 s, 15m ~0.88 s,
  5m 0.53 s, 1m/3m/1D 0.36-0.40 s (cost grows with the M1 span of the first-load window).
  The earlier note "one intraday read makes the others fast" only holds for a few minutes.

## Session (2026-12-04): Text / Image tools and Magnet / Lock / Hide like TradingView

- User requests: keep only Text and Image in the Text group and clone both 1:1; make Magnet
  and the Keep drawing / Lock / Hide group work like TradingView; remove the duplicate globe
  ("New drawings") button. Trend line and Ray stay. Measured on tradingview.com with the user's
  account (no layout saved, probe drawings deleted).
- Text: `TextBoxEditor` (textarea, top-left at the click, 14 px, line height = font size,
  2 px padding, blue 1 px box); Enter = newline, Escape / click away / blur commit. New drawings
  store `textOrigin: "top-left"`; older texts keep the historical baseline layout. Root cause
  of "clicking away deletes the text": the standalone editor never passed its draft to the
  session (`onDraftChangeAction`), so the commit saw empty text. Defaults from the manifest
  (`TEXT_DEFAULTS`): #2962FF, 14, background rgba(41,98,255,.25), border #707070. Tabs: Text,
  Visibility.
- Image: `ImageTool.ts` (one centre point + `imageSize` in CSS px, `pixelSized` manifest flag,
  4 corner handles, aspect-kept resize with the opposite corner fixed, `settleTransform` adapter
  hook turns the live [centre, pointer] into the stored centre + size). `ImageUploadDialog` opens
  when the tool is selected; Ok places the picture at the pane centre (fit to 80 % of the pane)
  and toasts the Ctrl+V hint; a document `paste` listener handles clipboard pictures. Codec
  migrates the legacy 2-corner image box to its midpoint (shape-based) and bounds imageSize.
- Rail: Magnet flyout (Weak / Strong + Snap to indicators switch), Lock = chart-wide
  `lockDrawings`, Hide = chart-wide `hideActive` + `hideScope` (drawings / indicators /
  positions / all; PriceChart hides indicator series, TradeLevels hides positions). Both are
  in the synced drawing preferences. Globe moved to the Object tree header. Rail flyouts are
  portalled (`ToolbarFlyoutMenu`): the rail's overflow-y clipped them.
- Verified in the browser pane (fixture chart): text box size/position, click-away keeps text,
  Image dialog -> Ok -> 1 point 200x100 selected + toast, resize 278x139, settings dialog,
  Transparency live + Cancel reverts, Ctrl+V paste, Strong magnet, Lock blocks a drag, Hide
  hides drawings, Object tree "New drawings" menu. Unit tests 647/647; typecheck, lint, build green; Playwright drawingInteractions +
  chartLayoutWorkspace 43/43, mobileFeatureParity + mobileDrawing 6/6 (dev server on 3005).
  The opt-in snapshot matrix now opens flyouts but its baselines are stale (KNOWN_ISSUES).
- Deployed 5e7145c (Vercel green). Verified on tradingterminal.io.vn 2026-12-04 (1440x900):
  Text flyout lists Text and Image only; the text box opens at the click (14px/14px) and
  "PROD probe" stayed after clicking the chart (the reported bug); Image dialog opens on tool
  selection (380 px, Ok disabled until a picture), Cancel closes it; Lock/Hide toggle with
  TradingView titles; "New drawings" lives in the Object tree. Probe deleted, modes reset.

## Session (2026-12-04): drawings clipped to the pane

- Report: on production (USDCHFm 4H) trend lines with Extend right and rays ran through the
  price-axis column to the canvas edge; TradingView stops drawing bodies at the pane edge
  (measured 2026-12-04). Rays drawn like rays come from the user's saved Extend setting: not
  a bug (see the lesson "trend line drawing as a ray").
- Cause: the drawing canvas covers pane + price scale + time scale and `renderDrawing` did
  not clip.
- Fix (shared path, no per-tool code): `renderDrawing` clips to `paneRight` x `paneBottom`
  when the scale sizes are known; this covers `CanvasRenderer.paintDrawing`, the hover pass
  and the static-layer cache. Scale badges painted from `render` go through
  `paintOnAxis` (`axisLabels.ts`), which queues on `proj.axisPaints`; `renderDrawing`
  paints the queue after `restore()`. Without measured scales (unit tests, the preview layer)
  nothing is clipped and badges draw directly. The position tool's price labels and selection
  band use `paintOnAxis`; its stats labels and the fan level labels clamp to the pane.
- Verified: new `tests/drawing/drawingPaneClip.test.ts` (fails 3/4 on the old code);
  `test:drawing` 315, `test:position` 61, `test:chart` 242, typecheck, lint, build green.
  Browser (`?chartFixture=900&chartFixtureTail=500&chartBenchmarkProfile=phase2`, 1400x850):
  a Ray toward the right edge leaves no pixel past the pane's last column (x=918 of 993,
  74px scale); horizontal/vertical line badges and Long position target/entry/stop labels and
  selection band show on the scales.
- Merged to master via PR 2 (72cb502), Vercel deploy green. Production verified 2026-12-04,
  anonymous headless Edge 1400x850, USDCHFm 4H: a Ray drawn toward the price scale leaves
  4 drawing-layer pixels on the scale side, all in the 1px column at the pane/scale border
  (the old code painted it across the whole 74px scale); horizontal line, vertical line and
  Long position target/entry/stop labels show on the scales; no page errors. The Text/Image tools and drawing toolbar were
  being changed by another session and were not touched.

## Session (2026-12-04): interval-switch crash with an indicator

- User report (production, AUDJPYm + SMA 50): 15m -> 30m showed "Loading market data" for a
  long time, and back to 15m the tab died ("This page couldn't load").
- Backend ruled out: production `/mt5/history` AUDJPYm 15m/30m/1H answers complete in
  80-250 ms. Reproduced in headless Edge on production only with the SMA added: back on 15m,
  `Value is null` from lightweight-charts' `SeriesBarColorer` on every frame.
- Root cause (CDP pause-on-exception + logpoints on `DataLayer._internal_setSeriesData` in
  the dev chunk): lightweight-charts 5.2.0. On an uncached switch PriceChart clears both
  series, sets the candles twice with the same times (only series with data), then the SMA.
  The second candle `setData` rebuilt the time-point map but `_replaceTimeScalePoints`
  returned early and kept the old sorted points; the next candle `setData` removed the
  times shared with the SMA from the map, leaving 450 candle rows with stale indexes.
  Fixed upstream in 5.3.0. User approved the upgrade ("upgrade version lib").
- Change: lightweight-charts 5.3.0 (exact pin). Reviewed the 5.2.1/5.3.0 notes: scroll
  animations now reach their target (controller landing kept as a no-op guard, comments
  updated), price formatter rounds for minMove >= 1, percent precision honoured, Curved line
  interpolation changed, business-day strings must be YYYY-MM-DD (we use timestamps).
- Verified: new spec fails on 5.2.0 and passes 3x on 5.3.0; local dev with production data
  (Playwright route forwarding): no page errors over 15m/30m/1H switches, candles painted in
  80-260 ms, SMA in 80-550 ms. typecheck, lint, test:chart (242), build green. Full Playwright
  in the shared checkout: 86 passed, 7 failed while another session's uncommitted drawing
  edits hot-reloaded the dev server; in a clean worktree (HEAD + this change) the 7 failing
  specs plus the viewport specs: 16 passed, 2 failed = the known baseline (Go to dialog,
  mobile platform UI; they fail on the old code too without the local Go API).
- Probe scripts: scratchpad of this session (not in the repo); recipe in the lesson
  (chart-viewport.md, "Upgrade lightweight-charts when its internals throw").
- Deployed 21bf04b; production then served lightweight-charts 5.3.0: AUDJPYm + SMA 50 over
  30m/15m/30m/1H/15m/4H/30m: 0 page errors, no crash.
- Slow part (user: "did you fix slow mt5?"): per-request probe on production showed the
  first 30m read answered in 232 ms with a pending seed, the next poll only at 992 ms, loader
  off at 1099 ms (4H: 554 -> 1324 -> 1449 ms). Direct API polls every 50 ms on 10
  symbol/intervals: the full window was ready 100-180 ms after the pending seed. Fix: pending
  fills are polled at 100/150/250/500/750 ms (`mt5PendingFillPollDelayMs` in
  `historyPolicy.ts`). New unit test + browser spec (second read < 400 ms after the seed).
  The seed itself can take 1.2-1.8 s on an interval MT5 has not built yet (4H/2H of some
  symbols); the warmer only warms 1M, see NEXT_TASKS.
- Deployed 9554dea and verified on production (anonymous, headless, GBPCHFm + SMA 50,
  intervals not loaded in the browser): pending seed at ~190-200 ms, second poll at ~305 ms,
  complete window at 360-372 ms on 30m/4H/2H/1H; the loader (400 ms delay) never appeared;
  0 page errors. Before: loader 1.1-1.45 s.

## Session (2026-12-04): Reset chart view like TradingView

- User report: "Reset chart view" did not behave like TradingView.
- Measured TradingView (anonymous XAUUSD, 5m and 1H, headless Edge + Playwright): Alt+R sets
  bar spacing 6, right offset 10 bars, autoscale on, instantly; fresh chart identical.
- Ours: 16px / 8 bars, and the reset landed at 7.7-9.2 bars because `reset()` queued a
  `scrollToRealTime()` animation after `resetTimeScale()`; LWC 5.2 drops the final frame
  of every scroll animation. Same root cause made "Scroll to the most recent bar" stop short
  (-0.6 bars after a long pan).
- Fix: `ChartViewportController.reset` = `resetTimeScale()` + autoscale only;
  `scrollToRealTime` sets the end offset 450 ms after the animation (guarded by the
  mutation token). Defaults are now 6px / 10 bars (user chose TradingView's values);
  `chartRegistry` derives its fallback from `timeScaleDefaults`.
- Note: commit 02486b5 (MT5 freshness proof, another session) already contains the
  `chartViewportController.ts` part of this fix; the rest is in the follow-up commit.
- Verified: unit + browser specs fail on the old controller and pass now; probes against the
  dev fixture show reset == first paint (range 350.3-509 on 500 bars). typecheck, lint,
  test:chart (242), build green; full Playwright 90 passed, 2 failed (Go to dialog, mobile
  platform UI) - both fail identically on the pre-change code without the local Go API.
- Production (abebdd8, tradingterminal.io.vn, anonymous AUDJPYm 15m, headless Edge): first
  paint ~6px bars with ~10 empty bars; after wheel zoom + pan + price-axis drag, Alt+R gave
  a screenshot identical to the first paint (same candle x, time labels, autoscaled
  105.5-106.8 axis). After panning ~4 screens back, "Scroll to the most recent bar" landed
  on the same view and the button disappeared (it stayed visible on the old code).

## Session (2026-12-04): MT5 history warmer for slow cold 1M

- User report: on production a cold USDJPYm 1M still showed little at first and the full chart
  only ~10 s later; "loading the M timeframe is a disaster".
- Measured locally (cold CHFZARm 1M, 12-bar steps): every step took 1-4 s, 31 s in total;
  afterwards 1W/1D/4H/1M reads of that symbol took 0-217 ms. MT5 builds every timeframe from
  M1 and downloads it on the first read, then keeps it on disk. A single read instead of
  seed + fill would not help (the cost is the download), so the fix is to warm ahead.
- Added `backend/internal/mt5stream/warmer.go`: `Service.StartHistoryWarmer` reads 1M in
  steps of 24 up to 240 bars per symbol, only while the history slot is idle (no read running
  or queued, no background fill, no user read reaching MT5 in the last 2 s). Order: watchlist
  symbols (`watchlists.Repo.FollowedSymbols`, most followed first), then symbols users opened
  (recorded in `History`/`HistoryAround`), then the rest of the catalog. Failed symbols retry
  after 1 h; the sources are re-read every 15 min. Config `MT5_HISTORY_WARM_ENABLED`
  (default true); wired in `cmd/api/main.go`.
- Verified: `go test ./internal/mt5stream/ ./internal/watchlists/ ./internal/config/
  ./cmd/api/ -count=3`, `go build ./...`, `go vet`.
- Production after the user's rebuild (2a6887a), ~09:55 UTC: the warmer runs (catalog #0-17,
  e.g. 1INCHUSDm/AAPLm, answer 1M in ~80-240 ms from memory) but works through the catalog
  in its order (358 symbols, stocks/crypto first). XAGUSDm (#337) and EURAUDm (#103) were not
  reached: in the browser, 1M took ~13-14 s, painted once and complete. Their 1W read after
  that took ~3 s (M1 already downloaded). Delisted stocks (AMCm, ATVIm) stay `pending` with
  their old last bar, as expected.
- Bug found in that test and fixed (not yet deployed): `1D&limit=300` after the watchlist
  quote's `1D&limit=6` returned 6 bars marked fresh and complete. The Go cache now tracks its
  latest contiguous coverage (`internal/mt5stream/latest_coverage.go`) and serves a cache hit
  only when it holds the requested bars or the series start. New test fails without the fix
  with the production symptom. Full `go test ./...` green.
- Then (user approved) the warmer became breadth-first by asset class: stage 1 warms every
  symbol to 72 monthly bars, stage 2 deepens to 240; order watchlist -> opened -> Market
  Watch -> currencies/metals, indices, commodities, crypto, stocks, indicator-only rates
  (`warmClassRank` on the symbol path, e.g. `Standard\Forex\XAGUSDm`), re-ranked after every
  symbol. Production catalog: XAGUSDm #140, EURAUDm #70, USDJPYm #24 of 358 (later reads
  put symbols into Market Watch, so the live order shifts: EURGBPm #110, NZDUSDm #146).
- Deployed (14d6915 + cd4266e) and verified on production 2026-12-04, anonymous headless:
  EURAUDm `1D&limit=6` then `limit=300` -> 6 bars `pending`, then 300 complete after ~0.9 s;
  GBPUSDm 1D chart painted once with 300 bars ~3.8 s after selection. ~20 min after the
  rebuild: EURGBPm 1M (warmed) first answer 0.2 s from memory, painted complete at ~2.1 s (a
  ~1.6 s freshness refresh because the bridge proof had expired); NZDUSDm 1M (not reached)
  cold, ~4.3 s to the seed and ~10.8 s to one complete paint. Note: MT5 adds every read
  symbol to Market Watch, so `visible` grows as the warmer runs (39 -> 88).
- Then (user approved): `historyFreshness` keeps a 1W/1M bridge proof while the window's
  newest bar meets its minimum and the next bar cannot have opened (`barCurrentUntilNextOpen`
  in `service.go`, 14 h broker-clock margin), so the warmed EURGBPm case no longer waits
  ~1.6 s for a refresh. Go tests green (new test fails without it with `pending=true`).
  Deployed (02486b5) and verified on production: after the rebuild and ~4 min of re-warming
  (MT5 already held the data), EURGBPm 1M answered complete from memory and painted ~0.4 s
  after selection (was ~2.1 s; cold ~11-14 s).

## Session (2026-12-04): cold MT5 symbol blank on 1M

- User report: a symbol never loaded before, switched to 1M, stayed blank (ETHUSDm, signed
  in, Better RSI). The user asked for a root-cause fix and refactor, not another patch on
  earlier commits.
- Reproduced: on production a cold GBPSGDm 1M read answers 24 current bars with
  `refreshPending` and the chart hid them ~9 s until the fill finished; with
  `page.route` any failed read during the cold load left the chart blank until the 5-minute
  1M refresh (`tests/browser/mt5ColdHistoryLoad.spec.ts`, 3 cases, all failed before).
- Fix: `services/market-data/mt5LatestWindowLoader.ts` owns first loads for the active chart
  (`useMarketData`) and panes (`ChartLayoutWorkspace`, through the pane queue).
  `canPublishMt5HistoryPage` requires the current bar and a finished fill (see the follow-up
  below; painting the pending seed was tried and reverted). `historyCompleteKey` gates the
  periodic refresh and the favorite prefetch.
- Verified: typecheck, lint, all node test suites, build, the new spec 3x plus neighbouring
  browser specs; real production data through a local :3005 frontend (cold CHFSGDm 1M).
  The dev proxy on this machine answered 502 for production, so the check forwarded
  `/api/v1/mt5/*` with Playwright `route.fetch`.
- Follow-up the same day: the user saw the chart load in two steps and the EMA flicker
  (EURUSDm, AUDUSDm 1M). Cause: painting the pending seed (EMA on 24 bars, recomputed every
  750 ms poll). The loader now publishes only the complete window; the spec asserts no seed
  frame. Real data: cold SEKPLNm 1M = nothing, then 54 bars at once. Deployed (39326f5) and
  verified on tradingterminal.io.vn: cold NOKSEKm 1M showed no candles during 11 pending
  polls, then all 60 at once (~12 s after selection: ~4 s first answer + ~8 s backend fill
  on the single MT5 history slot).
- Deployed (f47f2fa, Vercel) and verified on tradingterminal.io.vn (anonymous, headless):
  ETHUSDm 1M painted its 24-bar seed and had 60 bars plus older pages within ~1 s; a cold
  NZDSGDm 1M painted the seed ~4 s after selection (the backend's first answer) and filled.
  Not covered: signed in with an indicator (NEXT_TASKS 0000).

## Session (2026-12-04): closed-browser messages still said UTC

- Live check: crossDown 1547.10 fired by the worker on the exact first tick (09:07:48 @1547.05),
  but Discord said "Múi giờ hiển thị: UTC". The open-tab message for the same test said
  Asia/Ho_Chi_Minh.
- Root cause: `push_tokens.notification_time_zone` is `NOT NULL DEFAULT 'UTC'` and Go
  `normalizePushDevice` turned an empty zone into "UTC", so the frontend fix f77c1c7 never saw
  an unknown zone. Fix: migration 0044 (nullable, no default, stored 'UTC' -> NULL), repo reads
  `COALESCE(..., '')` and writes `NULLIF($4, '')`, no UTC default in Go.
- Deployed and verified live 2026-12-04: worker-fired crossDown 1544.10 at 09:14:12.232 UTC
  @1544.02 (exact first tick); Discord showed "2026-12-04 16:14:12 UTC+7", "Asia/Ho_Chi_Minh
  (UTC+7)", "Bộ xử lý nền". Test alerts deleted; the user's 7 alerts kept.
- Note: this PC's clock runs ~37 s behind server/MT5 time. Compare tick times with the
  server, not with local `date`.

## Session (2026-12-04): mobile Rectangle spec regression

- `tests/browser/mobileDrawing.spec.ts` failed every run on master 7a4e5a1 (no drawing
  committed). Bisected: passes at e56d117, fails from 27daefc (indicator legend stacked under
  the symbol legend). On a 390px phone the legend moved from y 146 to 188 and its box
  (374x156, as wide as the widest row) covered the second tap point beside the short VWAP row;
  the box had `pointer-events: auto`, so the empty area swallowed the tap.
- Fix: `IndicatorLegend` box is `pointer-events-none`, rows and
  `.indicator-legend-drag-handle` are `pointer-events: auto` (TradingView passes input through
  legend gaps). The spec now asserts its end tap does not hit `[data-indicator-legend]`.
- Verified: spec 3x green, full Playwright suite with local Go API + MT5 sidecar, typecheck.

## Session (2026-12-04): broker symbol for saved layout panes

- Bug (production): the user's saved 2-pane layout had pane 2 = `EURUSD 15m`; the Exness
  catalog only lists `EURUSDm`, so the pane stayed blank with no message. Only the active
  chart symbol was resolved against the catalog (`refreshMt5SymbolCatalogAtom`).
- Fix: `resolveMarketSymbolId` (`services/market-data/symbols.ts`) maps a saved symbol to
  the broker's only matching spelling with the existing `resolveCatalogMarketSymbolId`
  (exact/alias, then currency or broker affix; ambiguous -> unchanged). Used by
  `normalizeChartPanes` (every layout / chart tab / workspace restore), `setSymbolAtom`, and
  `resolveChartPaneSymbolsAtom`, which the catalog load runs for panes restored before it.
- A symbol the catalog still does not list shows "Invalid symbol / X is not available from
  the broker" (`InvalidSymbolNotice.tsx`) on the main chart and on layout panes, like
  TradingView, instead of a blank chart or a spinner.
- Tests: `tests/chart/paneSymbolResolution.test.ts`.

## Earlier session (2026-12-04): chart snapshot like TradingView

- User report: Download/Copy image looked nothing like TradingView's. Measured TradingView's
  export with Playwright (Ctrl+Alt+S on the anonymous XAUUSD chart, dark + light): 1034x819
  chart -> 1054x906 PNG = 9px sides, 26px header "Created with TradingView.com, Dec 04, 2026
  08:27 UTC" (13px, #b8b8b8 dark / #000 light), 1px frame (#212121 / #f5f5f5) on #131313 /
  #fff, 59px footer with a 20px logo; legend kept at its on-screen spot without buttons; no
  crosshair; file `XAUUSD_2026-12-04_15-26-44.png` (local time).
- New `components/chart/chartSnapshot.ts` (compose) + `chartSnapshotLayout.ts` (pure
  numbers, header text, file name). Every PriceChart registers itself
  (`registerChartInstance`); the snapshot takes each visible chart cell (active surface wins
  over its preview), composites `takeScreenshot()` + overlay canvases inside
  `[data-chart-canvas-scope]` + DOM overlays marked `data-chart-snapshot` (repainted as
  text/boxes; buttons, inputs, SVG and `[data-chart-snapshot-skip]` left out).
  `captureChart` moved from `chartRegistry.ts` to `chartSnapshot.ts` (journal uses it too).
- Tests: `tests/chart/chartSnapshotLayout.test.ts`, `tests/browser/chartSnapshotExport.spec.ts`
  (fails if the legend is not repainted - checked by disabling it).
- Deployed (f5ead82, Vercel production) and verified on tradingterminal.io.vn with headless
  Chromium (anonymous): AUDJPYm 15m with EMA + Better RSI + a trend line exports with header,
  symbol/indicator legends, last-price label with countdown, drawing and logo footer in dark
  and light theme; a 2-chart layout exports both charts side by side.

## Earlier session (2026-12-04): MT5 candle pipeline audit

- Audited sidecar rates -> Go `History` -> `useMarketData` / store -> chart on live XAUUSDm.
  Pagination (no duplicates/holes between pages and the latest window), OHLC sanity, sort order
  and freshness flags were correct on every timeframe (1m..1M).
- Fixed (frontend only, no backend rebuild needed):
  1. The forming candle only moved on each rates poll (15m every ~5 s, 1D 60 s, 1W/1M 5 min).
     Live `tick` messages now move it and open the adjacent intraday bar
     (`services/market-data/mt5FormingBar.ts`, applied in `MarketDataService`); rates stay
     authoritative and overwrite them; `reapplyLatestMt5Tick` after each read.
  2. Inactive MT5 panes of a multi-chart layout never refreshed (1m pane stuck at its load
     bar). They now call the shared `refreshMt5LatestBars` (`mt5LatestBars.ts`) every 2x the
     active cadence (min 10 s) through `enqueuePaneHistory`. Verified in the browser.
  3. Empty `before=` pages at the start of history retried forever on every pan; a cursor is
     exhausted after 2 empty pages (`MAX_EMPTY_OLDER_PAGES`).
- Tests: `tests/chart/mt5FormingBar.test.ts`, `tests/chart/mt5LiveCandles.test.ts` (real
  `MarketDataService` + store).
- Deployed (30310c0, Vercel production) and verified live on tradingterminal.io.vn, ETHUSDm 1m:
  the legend close changed 31 times in 12 s (was one change per 3 s poll) with High following
  new highs, and the next 1m bar opened on the first tick of the broker minute (O = L = first
  bid). The browser clock there ran ~37 s behind the broker tick clock; measure bar opens in
  broker time.
- Re-tested on production after the backend rebuild (2026-12-04): AUDJPYm 1m, 12 tick-driven
  close changes in 15 s and a new bar opened with O = H = L = C = first bid; AUDJPYm 1D, 8
  changes in 15 s (was one per 60 s poll); in a 2-pane layout the inactive AUDJPYm 1m pane
  kept moving and opened its next bar. The user's saved second pane was `EURUSD 15m`, which
  the broker does not list (only `EURUSDm`): fixed in the next session (broker symbol for
  saved layout panes).
- Work was done in the worktree `../MarketLens-candles` (branch `fix/mt5-live-candles`)
  because another session had uncommitted debug edits (`DBG` logs) in `useMarketData.ts`,
  `chartStore.ts` and `marketDataStore.ts` on `master` in the main checkout.
- A dev server on any port but 3000 gets no MT5 ticks: the dev proxy forwards the page
  origin and the API's CORS allows only the :3000 origins.

## Earlier session (2026-12-04): MT5 tick backfill across API restarts

- Ticks printed while the Go API was restarting or reconnecting were lost (measured ~33 s on
  a rebuild), so a level touched and left inside that gap never fired.
- Now: after each bridge connect, `syncStreamSymbols` sends `ticks.backfill` once per symbol
  read through `TicksSince` (the alert watcher and the evaluator; set `replayStream`), with
  `since` = the symbol's last tick when the connection opened (`backfillFrom`) or now-1h,
  never a live tick streamed since (first live check: a chart streamed ETHUSDm before the
  alert read it, so only 1 tick was merged). The sidecar answers `ticks_backfill` chunks from
  `copy_ticks_range` (bid changes only, max 2000 per message, `done` on the last, `error` on
  failure). `applyTickBackfill` merges by (time_msc, bid), sets `ReceivedAt` = market time and
  kicks the evaluator. Until the answer arrives (max 10 s) `TicksSince` hides the symbol, so no
  cursor moves past the gap. Chart/watchlist-only symbols are not backfilled.
- Files: `backend/internal/mt5stream/{backfill.go,backfill_test.go,service.go}`,
  `backend/cmd/api/main.go`, `backend/bridge/mt5_stream/{mt5_server.py,test_mt5_server.py}`.
- Deployed and verified live 2026-12-04 (Go API 7c3af63, sidecar 9381c2b): right after the
  rebuild ETHUSDm is hidden for ~4 s, then `/api/v1/mt5/ticks` returns the last hour
  continuous (6372 ticks, largest gap 7.4 s); 1782 backfilled ticks end at 07:47:34.236 and
  live ticks start at 07:47:34.274; the previous rebuild's 07:26:07-07:26:40 gap is filled.

## Earlier session (2026-12-04): re-test after backend rebuild

- Verified live after the user's rebuild: `GET /execution/accounts` returns 200.
- Found: every recurring ("Every time") `POST /alerts/{id}/trigger` returned 500. Cause: the
  re-arm query used an untyped `$3 - interval` (ambiguous in PostgreSQL). Fixed in
  `repo.go` (bounds computed in Go); CI now runs the alerts integration test on PostgreSQL 16.
  Needs another Go API rebuild (NEXT_TASKS 000).
- The `/api/push/alerts/sync` + `status` bursts seen in the browser pane come from
  `visibilitychange` (hide = flush, visible = reconcile), not from `marketSymbols`; a hide flush
  of an already-delivered snapshot is now skipped.
- After the rebuild with cb10f4d recurring triggers work (events 13:35:22, 13:36:26,
  13:38:25 +07). The uneven gaps were a wall-clock vs market-time re-arm mismatch between
  the evaluator/watcher and `Repo.Trigger`; fixed (`splitAtRecurringRearm`, watcher checks the
  tick's market time). The Go part needs one more rebuild.
- After the rebuild with c5aa5bc (verified live, browser closed): events 13:44:18,
  13:45:19, 13:46:19, 13:47:19 (+07); the 13:47:19.993 event was in the API at 13:47:23.
  Fan-out from the in-app browser (no push permission): `{"ok":true,"sent":2,"devices":3}`.
  CI `backend` job runs the alerts integration test on PostgreSQL 16 and fails if it skips.
  All test alerts were deleted.
- The phone did not receive the fan-out push (Windows and Discord did). `/api/push/send`
  now reports failure codes and prunes unregistered tokens; the SW shows the alert even if
  `getNotifications` fails. The phone is an iPhone: iOS push needs the Home Screen web app,
  which the site could not be installed as (no manifest). Added `app/manifest.ts`,
  `appleWebApp`, and a standalone exception in the Google sign-in webview guard. Verified:
  the user installed it, signed in inside the Home Screen app, turned push on; a test alert
  fanned out `{"sent":3,"devices":4,"failed":["messaging/registration-token-not-registered"],"pruned":1}`
  and the iPhone showed it. Test alerts deleted.

## Session (2026-12-04, latest): MT5 history kept refreshing unstreamed symbols

- Root cause of the long `refreshPending` seen on production: `historyFreshness` needed a
  streamed tick; without one every cached read reported pending and queued a native refresh
  on the single MT5 history slot. Fix: `historyVerified` keeps the sidecar's freshness proof
  for `historyVerificationTTL`. Verified locally (old vs new binary, EURCHFm/GBPCADm 1D) and
  with Go tests; the earlier >90 s EURNZDm case was partly my probe (HTTP to production, WS to
  the local API, so production never streamed that symbol).
- Verified live after the user's Go API rebuild (2026-12-04): NZDCHFm and GBPCADm 1D
  `limit=6`, read 6 times each about 3 s apart, answered `refreshPending: false`,
  `freshnessKnown: true`, not stale on every read. The production range flow (XAUUSDm 1D-All,
  wheel/drag, Go to, far Go to, Custom range, Escape) still passes; 5Y from Dec 2021, All
  from 2014.

## Session (2026-12-04): production re-test after the backend rebuild

- Verified live on `api.tradingterminal.io.vn`: catalog 1Y -> 1D, 4H in
  `specificTimeTimeframes`, resolve starts at 00:00 Asia/Ho_Chi_Minh (1D 04/12, YTD 01/01,
  1Y 2025-12-04); UI: every range highlights and clears on wheel/drag, Go to 09:15 on 1H ->
  chip 09:00, far Go to (2025-03-10) loads history, Custom range, tab memory, Escape.
- Found on production: YTD/5Y/All wrong. Two causes, both reproduced locally with
  `page.route` cold windows (see `data-and-backend.md` "Test cold MT5 windows"):
  1. `commitCandleRepository` pruned the active flat-only series (1D, under 900 bars) when the
     1m prefetch committed -> blank chart. Fixed with `pruneFlatCandleSeries`.
  2. Slow `before=` pages left the old spacing + empty left area. The range now fits the
     loaded bars at once, then the exact range after paging.
- Production MT5 can keep `refreshPending` for >90 s on a cold symbol (EURNZDm 15m); not
  investigated further (backend/MT5 side).
- Verified live after the Vercel deploy of 8a522ef: YTD starts Jan 2026, 5Y late 2021, All
  from 2014, Go to chip 09:00, far Go to, Custom range, tab memory.
- Incident: `git add .` in dbd2e45 also committed `chartSnapshot.ts` / `chartSnapshotLayout.ts`
  from another session's uncommitted work in this checkout (tree did not typecheck). 8a522ef
  untracks them; the files are still on disk for that work. Stage explicit paths here.

## Session (2026-12-04): date-range bar + Go to dialog parity

- Measured TradingView (anonymous chart pages, headless Playwright) and rebuilt the range bar
  and Go to dialog; numbers are in `marketlens-lessons/references/tradingview-parity.md`
  ("Measured date-range bar and Go to dialog").
- New: `GoToDateDialog.tsx` (dialog), `ChartViewportController.subscribeUserIntent` (clears the
  active range on real pan/zoom), `useMarketData().loadHistoryFrom` (pages older history for
  5Y/All/Custom range), helpers `barIndexAtTime`, `dateRangeLogicalRange`,
  `customRangeLogicalRange` in `chartTimeNavigation.ts`.
- Backend part (catalog 1Y -> 1D, 4H time allowed, `ResolveIn` exchange-zone day starts) is in
  `backend/internal/timenavigation`; production serves the old catalog until the user
  rebuilds. The frontend works with both (it reads the catalog and the resolved range).
- Also: Go to lands on the bar containing the time; daily bars are found by calendar date
  (`barLookupTime`); `MIN_BAR_SPACING` 1px; dark `tv-button-primary` is #f2f2f2 (all measured).
- Verified locally against the Go API built from this tree (start it with
  `CORS_ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000`) + MT5 sidecar on XAUUSDm:
  every range start, highlight clearing, Go to chip, Custom range; typecheck, lint, unit suites,
  Playwright 85 passed + 1 skipped (replayFirstDay intermittent, same rate at 1.5px), build.
- Locally the default symbol 1INCHUSDm only has 2024 bars and `refreshPending: true`, so the
  chart stays empty; switch to XAUUSDm for local checks.
- Backend rebuilt by the user and re-tested live (see the session above).

## Session (2026-12-04, later): duplicate events, instant worker, accounts 503

- Live re-test of the first alert fix passed (log times in the chart zone, stable Value,
  off-chart symbol price, one toast per minute for "Every time"). It also showed one
  "Every time" alert producing three Discord messages in 20 s: the open tab plus the worker
  for two push devices, each with its own re-arm state, and UTC times.
- Recurring rule now lives in the backend: `Repo.Trigger` returns the existing event
  (`alreadyTriggered`) when a recurring alert already has an event within
  `RecurringRearmWindow` (60 s) of the new market time. The worker
  (`frontend/src/server/pushAlertEvaluator.ts`) also blocks on the canonical
  `lastTriggeredAt` and same-run commits (`recurringRearmActive`), and on `alreadyTriggered`
  sends only that device's push (`deliveryForCanonicalOutcome`).
- Near-instant closed-browser alerts: `backend/internal/alertworker/watcher.go` polls
  `mt5Service.TicksSince` every 500 ms, evaluates armed alerts
  (`alerts.Repo.ListArmed`, `alerts.ArmedAlertMet` = canonical evaluator) and calls
  `Scheduler.Kick()` (coalesced; the 60 s schedule remains the fallback).
- Push fan-out is keyed by the signed-in Firebase user: `/api/push/send` with `fanOut`
  accepts no token and resolves the backend user via `POST /push/worker-devices/owner`.
- `GET /execution/accounts` 503: the Rust gateway's `list_accounts` failed to decode managed
  (`windows_vm`) account metadata as an EA snapshot; it now filters `connector_kind = 'ea'`
  and skips undecodable rows. The browser backs off while it fails
  (`services/execution/registryRetry.ts`).
- Waiting on the user: rebuild/restart the production backend (Go API + Rust gateway +
  sidecar), then the agent re-tests (NEXT_TASKS 0). Claude in Chrome was not connected and
  the in-app browser blocks notifications, so phone push was not observed.

## Session (2026-12-04): alert delivery ("price touched, no notification")

- Tested every alert case on tradingterminal.io.vn (signed in, in-app browser; notifications
  are blocked there, so push was verified by code/tests only). Root causes fixed, see the
  CHANGELOG entry: `alreadyTriggered` / reconcile / foreground FCM paths were silent;
  browser-fired one-time alerts never reached other devices; the sidecar's 100 ms
  `symbol_info_tick` poll dropped wick ticks; stale snapshot quotes fired and broke the
  recurring re-arm gate; 8 s toast, suspended AudioContext, shared notification tag,
  `new Notification` on Android; UTC alert times beside a UTC+7 chart; Value field
  following ticks.
- Delivery contract: every path calls `deliverAlert`/`presentAlertLocally`
  (`services/notifications/notify.ts`), which claims `alertNotificationKey` (canonical event
  id) in `alertNotificationDedupe.ts` first; only the evaluator that committed the event
  (`remoteChannels`) sends push (fan-out via `/api/push/send` `fanOut: true`) and
  Telegram/Discord. The worker sends the same `eventKey` in FCM data; the service worker
  uses it as the tag.
- `resolvedChartTimeZoneAtom` is read-only (derived); set `chartTimeZoneAtom` or
  `exchangeTimeZoneAtom` instead.
- Not deployed yet: `backend/bridge/mt5_stream/mt5_server.py` tick replay and Go
  `maxRetainedTicksPerSymbol = 16384` (user cannot restart the production backend today).
  The frontend works with the old sidecar.
- Verified: frontend typecheck, lint, unit suites alerts 99, architecture/ui/chart 296,
  `npm run build`; Go `go test` mt5stream/alerts/alertworker; sidecar unittest 32; a read-only
  probe of the local MT5 terminal showed 3 in-between XAUUSD ticks within one second.

## Session (2026-12-03): Watchlist 1:1 with TradingView

- Data: TradingView's Chg = last − previous daily session close. `Mt5Provider` now leaves
  `change`/`changePct` NaN and `MarketDataService.applyDailyChange` fills them from the newest
  finished D1 bar (`services/market-data/dailyChange.ts`, refetch throttled 30 s, refreshed when
  the next D1 bar finishes). Rows show "—" until the reference loads. Remaining gap vs
  TradingView (e.g. XAU +3.3% vs OANDA +2.8%) is broker/session: Exness D1 closes 00:00 server
  time, OANDA 17:00 New York.
- UI: `components/watchlist/Watchlist.tsx` rewritten on `wl-*` classes (`globals.css`
  "Watchlist" block, measured metrics in `tradingview-parity.md`). Title menu, "..." display
  menu (`store/watchlistDisplay.ts`, per-browser localStorage, hydrated after mount), sort cycle
  asc → desc → custom, Shift+W "Open list" dialog, "Upload list…" (`watchlistUpload.ts` +
  `importWatchlistAtom`), keyboard Up/Down/Delete, TradingView context menu
  (`WatchlistContextMenu.tsx`). Tick feedback copies TradingView: row refresh ~1 s
  (`ROW_REFRESH_MS`), whole price flashes 500 ms (`TICK_FLASH_MS`), then changed digits stay
  coloured. Drag/drop, sections and data attributes are unchanged.
- Catalog: `marketSymbolFromMt5` takes a metal base from the XAU/XAG/XPT/XPD prefix (Exness
  `XAUUSD247m` reports base USD); symbol search ranks shorter ticker-prefix hits first.
- Verified: typecheck, lint, unit suites (watchlist 39, ui 66, architecture 16, alerts 94),
  Playwright watchlist-related specs 22/22, `npm run build`, browser checks against the user's
  signed-in TradingView tab (read-only) with a MutationObserver for the flash timing.
- Live on tradingterminal.io.vn: Vercel builds and deploys the frontend automatically on every
  push to `master` (commit `f3d649b`, confirmed by the user 2026-12-03); there is no manual
  frontend deploy step.

## Session (2026-12-03): Forecasting / Measurers parity

- The Ranges flyout (10 tools) follows tradingview.com (measured values in
  `.claude/skills/marketlens-lessons/references/tradingview-parity.md`, "Measured Forecasting").
  Defaults: `RANGE_DEFAULTS`, `FORECAST_DEFAULTS`, `SECTOR_DEFAULTS`,
  `VOLUME_PROFILE_TV_DEFAULTS` in `drawingToolManifest.ts`; properties in `types/measureTools.ts`;
  dialog rows: manifest `measureSettings.rows` rendered by `drawing/settings/MeasureStyleFields.tsx`
  (profile "measure"); label text/boxes: `tools/plugins/measureLabels.ts`; Position forecast:
  `tools/plugins/PositionForecastTool.ts`.
- Verified: typecheck, lint, unit suites (drawing 308), Playwright drawing specs 34 passed /
  1 skipped, `npm run build`, every tool drawn in the browser on live data (probes removed).
- Follow-up the same day: Fixed range volume profile defaults 1000 rows / 100 % value area
  (TradingView inputs); Sector toolbar edits both background colours (`toolbarColors` +
  `toolbarLineWidth`). Drawing unit suite 310.
- Next: Patterns / Elliott group.

## Session (2026-12-03): Fibonacci tools parity

- The 10 Fibonacci flyout tools match tradingview.com (measured contract in
  `.claude/skills/marketlens-lessons/references/tradingview-parity.md`, "Measured Fibonacci").
  Defaults/levels: `types/fibLevels.ts` + `FIB_*_DEFAULTS` in `drawingToolManifest.ts`; dialog
  rows: manifest `fibSettings.rows` rendered by `drawing/settings/FibStyleFields.tsx`;
  shared geometry/labels: `tools/plugins/fibGeometry.ts`.
- Gann Fan/Square/Box and Pitchfan are `preferredForCreation: false` (user decision: add back
  when a user needs them).
- Verified: typecheck, lint, unit suites (drawing 303), Playwright drawing specs 34/34,
  `npm run build`, each tool drawn in the browser on live data.
- Next (done the same day): the Forecasting/Measurers group.

## Latest session (2026-12-01): TradingView 1:1 UI + SMC removal

- Desktop shell/theme now mirror tradingview.com/chart (metrics and palette measured in the
  browser; see `docs/ARCHITECTURE.md` "Desktop UI shell"). Key files: `TerminalLayout.tsx`,
  `RightSidebar.tsx` (`RightWidgetRail`), `TopToolbar.tsx`, `BottomPanel.tsx`, `globals.css`.
- Smart Money Concepts removed end-to-end, including backend `user_settings.smc` (migration 0043).
  "SMC" strings that remain are brand/IDs (`SMC:` EA order comments, `smc-terminal` IndexedDB,
  storage keys) and must not be renamed without a data migration.
- Verified: frontend typecheck, lint, unit suites, `npm run build`; backend `go vet` +
  `go test ./...` with Go 1.26.5 installed at `C:\Users\Duong\sdk\go1.26.5\go\bin` (not on PATH).
- Production API `api.tradingterminal.io.vn` returned Cloudflare 530 (origin down). This dev box
  is not the production host (no PostgreSQL/backend .env). For local data, run the Go API from
  `backend/` (dev mode works without a DB) and the Python MT5 sidecar
  `bridge/mt5_stream/mt5_server.py` against the installed MetaTrader 5 terminal (logged into an
  Exness demo). Python 3.14.10 (embeddable, pip + MetaTrader5 + websockets) lives at
  `C:\Users\Duong\sdk\python314\python.exe` (not on PATH). Local stack verified with live
  XAUUSDm candles: Go API `:8080` (no DB, so watchlists/auth-backed resources are empty) +
  sidecar `:8765`. `frontend/.env.development.local` (untracked) points `npm run dev` at
  `http://localhost:8080`; delete it to use the production upstream again.

## Latest session (2026-12-02): Long/Short Position parity

- Position tool reproduces TradingView (reference captured while signed in to TradingView in the
  built-in browser): see the CHANGELOG entry. Contract: `positionRenderer.ts` header comment;
  handles in `positionGeometry.ts` (`POSITION_ANCHORS.TARGET/ENTRY/STOP/RIGHT_EDGE`).
- Hover affordances use the new optional `DrawingAdapter.renderHoverOverlay`.
- Playwright needs its own dev server: stop any `npm run dev` on :3000 first (Next allows one dev
  server per directory and blocks `127.0.0.1` dev assets when the server was started as localhost).

## Latest session (2026-12-02): TradingView parity — icons, dialogs, panels

- Icons: `frontend/src/components/ui/icons.tsx` is the only general icon source (lucide-react was
  uninstalled); drawing tools use `chart/drawing/DrawingToolIcon.tsx`. Add new glyphs there
  with `createIcon(name, <paths>)` on the 24px grid.
- Dialog/menu/popup chrome: use the `tv-*` classes in `globals.css` (`@layer components`),
  never bespoke rounded-xl/blur shells. `SymbolSearchDialog` (toolbar/SymbolSearch.tsx) is shared
  by the header symbol pill and the watchlist "Add symbol".
- `CommandManager` exposes `subscribe`/`getSnapshot`; React reads it via `useCommandHistoryState`.
- Indicator series must never contain points after the last candle (they extend the time scale
  and break right-scroll limits). Paint whitespace with a series primitive instead, see
  `chart/referenceExtensionPrimitive.ts` for Pine `hline()`/`fill()`.
- Playwright runs with or without the local Go API (fixture/live mixing fixed 2026-12-02).
  Last full run 2026-12-02: 84 passed, 1 skipped.
- Viewport: interval/symbol changes keep bar spacing (TradingView); keyboard/on-chart navigation go
  through `ChartViewportController.zoomBy/scrollByBars/scrollToRealTime` so they count as
  mutations. Favorite intervals are prefetched by `useMarketData`.
- Viewport: deferred restores use `ChartViewportController.mutationToken()`; a pure history
  prepend restores the right offset, never a logical range.
- Unit test build (`tsconfig.test.json`) is CommonJS output with `bundler` resolution, so all
  unit suites pass (architecture 16/16). Do not switch it to Node16/NodeNext: the ESM-only
  lightweight-charts type imports then fail with TS1541/TS1479.

## Latest session (2026-12-02): README rewrite for GitHub stars

- Repo had 1 star; GitHub traffic for the prior 14 days was 95 views / 13 unique visitors, all
  referred from github.com. Comparable repos with hundreds of stars lead with GIFs, a runnable
  quick start (Docker), a community channel and a star-history chart.
- `README.md` and `README.en.md` were rewritten (same structure in both languages). Keep them in
  sync, and keep counts verifiable: "87 drawing tools" = `ALL_DRAWING_TOOL_IDS` in
  `frontend/src/types/drawingToolManifest.ts` minus 5 cursors, eraser and measure.
- README media (2026-12-04) lives in `docs/media/`: `demo.gif` (800x450, ~3 MB, ~10 fps:
  draw Fib Retracement → Long Position → Patterns menu → Alerts panel), `terminal.png`,
  `drawing-tools.png`, `indicators.png`, `alerts.png` (1600x900). All were captured from the live
  site, signed out, with real BTCUSDm data, by a Playwright script driving installed Edge
  (`channel: 'msedge'`; the bundled headless shell is not installed). Swing points for the
  drawings were found by scanning candle pixel colours in a screenshot. Replay needs a signed-in
  session ("Sign in to use backend Replay"), so there is no Replay image yet. To refresh: keep
  the GIF under ~3 MB (subsample to ~10 fps, 160-colour shared palette).
- `docs/SECURITY.md` has no reporting channel, so the README points to GitHub private
  vulnerability reporting, which must be enabled in the repo settings.

## Latest session (2026-12-02): lessons skill

- `.claude/skills/marketlens-lessons/SKILL.md` + `references/*.md` hold verified lessons from
  recent fixes and the format for adding more. Read the reference for your area before
  changing code; add a lesson after every bug/flaky-test fix. Do not mine `CHANGELOG.md` for
  lessons (older entries are stale).
- TradingView wheel zoom was measured with real input (Playwright on the anonymous chart page,
  `TradingViewApi.activeChart().getVisibleRange()`): plain wheel keeps the right edge,
  Ctrl + wheel keeps the bar under the cursor. MarketLens matches.

## Latest session (2026-12-02): Trend tools 1:1 with TradingView

- All 17 tools in the Trend tools flyout were measured on tradingview.com (behaviour + every
  settings tab) and matched; measured values are listed in
  `.claude/skills/marketlens-lessons/references/tradingview-parity.md`.
- Structure: tool differences live in `types/drawingToolManifest.ts` and are read through
  `resolveDrawingProperty`; factories `LineFamilyTools`, `AxisLineTools`, `ChannelTools`,
  `PitchforkTools` replace 12 per-tool plugins. Do not add `if (tool === ...)` branches.
- Canvas render memo now compares drawing identity: never mutate drawings in place.
- Legacy 4-point Disjoint channels migrate to 3 anchors in `drawingCodec.ts`
  (`LEGACY_POINT_MIGRATIONS`).
- For any future "make it like TradingView" request follow `.claude/skills/parity-workflow`.
  The user's TradingView account is also open in their Edge/Chrome; the built-in pane gets
  "Session disconnected" - never press Connect yourself.
- Indicators: provider history is merged only as warm-up before the first chart bar and series
  are clipped to chart bars (`indicatorRuntimeCache.ts`, `indicatorSeriesProjection.ts`); pane
  sizes are stretch factors (`chartVisualProfile.ts` `mainPaneStretch`). This also made the
  drawing Playwright specs pass with the local Go API running: full suite 86 passed, 1 skipped.
- Remaining gaps are in `docs/KNOWN_ISSUES.md` (vertical line Extend across panes, toolbar
  alert button, shared price/text font fields, combined colour-thickness control, intermittent
  Replay first-day spec).

## Latest session (2026-12-03): Brushes 1:1 with TradingView

- Brush and Highlighter measured on tradingview.com (signed-in tab for dialog/toolbar structure)
  and on the anonymous Advanced Charts demo `charting-library.tradingview-widget.com` (factory
  defaults via `tvWidget` API; the account remembers the user's own tool defaults). Values are in
  the manifest comments and `tests/drawing/toolManifest.test.ts`.
- New manifest fields: `strokeControls` (`lineStyle`, preset `widths`, stroke `opacity`),
  `toolbarFill`, `selectionAxisMarkers: "band"`; Extend is a separate `"extend"` settings
  feature. The schema exposes `lineStyleEditable`, `lineWidths`, `presetLineWidths`,
  `strokeOpacity`, `toolbarFill`; dialog + floating toolbar read only those.
- Freehand (`pointer-continuous`) samples keep sub-bar time: `fromEvent(e, creationPointerProjection(def))`
  -> `freehandTimeBetweenBars`. LWC 5 `coordinateToLogical` returns a whole index, so the
  fraction comes from `(x - barX) / barSpacing`. Check freehand tools with curved strokes.
- Lessons for `marketlens-lessons` are written in the side-session notes file
  `brushes-lessons.md` (this session was not allowed to edit `.claude/`); apply them.
- Local stack: start the Go API with
  `CORS_ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000`, otherwise the chart stays
  empty (WebSocket 403). The MT5 sidecar needs the MT5 terminal logged in (`-6 Authorization
  failed` otherwise).

## Latest session (2026-12-03): Shapes, drawing menus and alert line 1:1 with TradingView

- Shapes group measured on tradingview.com (signed-in tab, probes deleted) and the anonymous
  Advanced Charts demo for factory defaults. Manifest now carries each shape's TradingView
  colours/defaults, settings features (no Coordinates tab for Rotated rectangle, Ellipse,
  Polyline, Arc) and `shapeText: { layout: "box" | "inscribed", alignment }`.
- Rectangle text: `plugins/shapeTextLayout.ts` (pixel-measured; Top = above the box, Bottom =
  below, Inside = centred with wrap). Dialog has Top/Inside/Bottom, TV font sizes
  (`DRAWING_FONT_SIZES`) and a middle-line width (`middleLineWidth`).
- Drag: already 60 fps; added TradingView cursors (`drawingCursor.ts`) and a crosshair that
  follows the drag (`followPointer` -> `setCrosshairPosition`; LWC sees no mouse events after a
  cancelled pointerdown). "+ Add text" appears only while the selected shape is hovered.
- Right-click menu and toolbar More rebuilt with TradingView's items/order/submenus
  (`useDrawingActions` + `DrawingActionList`); toolbar has an "Add alert" button; toolbar
  menus close on any outside press. Visual order gained Bring forward / Send backward.
- Price alert line: `AlertLines.tsx` + `alertLineRegistry.ts` (LWC price lines) replaced by
  `alertLinePrimitive.ts` (dashed 5/6 line, axis triangle, hover pill with trash cell).
- Lessons for `marketlens-lessons` are in the side-session notes file `shapes-lessons.md`
  (this session could not edit `.claude/`); apply them together with `brushes-lessons.md`.
- Remaining gaps: see KNOWN_ISSUES ("Shapes" bullets).
- Follow-up (same day): Path/Curve/Double curve ends, extend and Background; Curve two-click
  creation via manifest `creationDerivedPoint` (`interaction/creationDerivedPoints.ts`,
  geometry in `plugins/shapeGeometry.ts` + `plugins/openCurve.ts`); fills go through
  `shapeFill` (honours the Background checkbox); "Apply Defaults" in every Template menu
  (`applyDrawingDefaultsAtom`); alert delete confirmation in `AlertOverlay.tsx`; anchor cursors
  from manifest `anchorCursors`; Long/Short box sized from the pane (`positionDefaultBoxPx`),
  toolbar colours from manifest `toolbarColors`, no Coordinates tab. Measurements: TV demo
  (`charting-library.tradingview-widget.com`) plus read-only checks/probes on the signed-in
  tab (all probes deleted, user objects untouched).
- Third round (same day):
  - Text "Anchor drawing": manifest `screenAnchorable`, fields `anchored`/`anchorPosition`/
    `anchorRef` on `BaseDrawing`, helpers in `drawing/coordinates/screenAnchor.ts`. Every
    projection (renderer, `SpatialIndex`, `hitTest` via `canvasSize`, axis markers, test hooks)
    wraps toX/toY with `screenAnchoredProjectors`; moves re-base the anchor
    (`settleScreenAnchorPatch`); the toolbar toggle (`DrawingLayer.toggleScreenAnchor`) is one
    undoable `PropertyChangeCommand`.
  - Alert line light theme measured on tradingview.com (black line/text/border, white pill).
  - Long/Short: `positionInfoBlocks` (TradingView's 11 `infoBlocks` ids) replaces the grouped
    `positionStats`, read through `resolvePositionInfoBlocks` (legacy arrays migrate by shape);
    label text in `tools/positionStatsText.ts`; "Lines" paints the entry line; dialog uses the
    shared `MultiSelect`/`LineWidget`; toolbar "Create limit order" ->
    `prefillOrderFromPositionAtom` (fills the ticket, switches to the Trade workspace, never
    places an order). Risk default stays 1% (user decision). Double curve / Curve coordinate
    order are pending (user decision).

## Latest session (2026-12-03): interval menu group collapse

- Desktop interval menu group headers are buttons (`aria-expanded`) that collapse/expand their
  group; state lives in `TimeframeSelector` and persists per browser under
  `TIMEFRAME_COLLAPSED_GROUPS_KEY` (helpers in `timeframeSelectorModel.ts`). Not synced to the
  backend. The mobile interval sheet has no collapse affordance.
- Open question: the user reported a horizontal scrollbar in this menu with MINUTES/HOURS/DAYS
  collapsed. No element measured wider than the scroller in any of the 32 collapse states
  (1120x640, 1400x620, 1400x900), so the inner scroller was only made `overflow-x-hidden`.
  If it comes back, get the user's browser, zoom and window size before changing more.

## Latest session (2026-12-04): new logo

- The user rejected a coloured (blue tile) logo and asked to follow TradingView's style: one
  colour, solid geometric shapes. Chosen mark: an eye (solid almond, path on a 64x64 grid) with a
  candlestick cut out via `fill-rule="evenodd"`. Source of truth for the path:
  `docs/media/logo-dark.svg` / `logo-light.svg` (white / black, no tile).
- READMEs use `docs/media/logo.svg` (same tile as `icon.svg`). Do not switch back to a
  `<picture>` with `prefers-color-scheme`: it follows the OS theme, not GitHub's, so a user with
  a light OS and dark GitHub saw a black mark on a black page.
- App icons: `frontend/src/app/icon.svg` (white eye on black `rx=14` tile, mark scaled 0.8125),
  `favicon.ico` (16/32/48/256 PNG frames rendered from `icon.svg`), `apple-icon.png` (180px,
  full-bleed black, mark scaled 0.65625). Regenerate the ICO by rendering `icon.svg` with
  Playwright (`channel: 'msedge'`, `omitBackground`) and packing PNG frames into an ICO header.
- `app/layout.tsx` metadata description was rewritten to match current features (no SMC).

## Session startup

1. `git status`, then read this file, `CURRENT_PROGRESS.md`, `NEXT_TASKS.md`.
2. Read `docs/ARCHITECTURE.md` and the source you will change.
3. Load the `marketlens-lessons` skill and read the reference for the area you touch.

## Verification baselines (same as CI)

```powershell
# frontend/
npm ci; npm run check:replay-client-boundary; npm run test:replay; npm run test:trade; npm run typecheck; npm run build
# backend/
go test ./...; go vet ./...
# backend/execution/
cargo fmt --all -- --check; cargo test --locked --workspace --all-targets
```

## Production

- Build/pull/migrate/restart from source: `.\run-backend-production.ps1` (no switches normally).
- The CI `backend-artifact` job still publishes a checksummed Windows artifact; the former
  `tools/deploy-backend.ps1` deploy script was removed with `tools/`.

## Known decisions

- Browser never receives broker/MT5 secrets or the Rust admin token.
- Go/PostgreSQL own durable state and authorization; Rust owns execution/risk/routing.
- Re-enabling the managed worker requires restoring `tools/Install-ProductionManagedWorker.ps1`
  and `tools/mt5-baremetal/` from git history, then setting the toggle to `true`.

## Important files

- `run-backend-production.ps1`, `build-production.ps1`, `backend/.env.example`
- `docs/ARCHITECTURE.md`, `backend/docs/*`, `frontend/docs/ARCHITECTURE.md`
- `.github/workflows/ci.yml`

## Recommended next action

0. Alerts are verified live (2026-12-04): recurring cadence, iPhone push, wick-only M1
   touches (9/9 levels fired on the first crossing tick), "Price below", trendline ray
   alerts (extended trend lines fixed in 7bf8113). Remaining: foreground FCM in a visible
   desktop Chrome tab (NEXT_TASKS 0b). The tick backfill across API restarts is verified
   live (7c3af63). Closed-
   browser trendline alerts verified; worker messages use the chart time zone (0c, verified
   after migration 0044).
1. Compare the UI with live data against TradingView side by side (watchlist needs a DB-backed
   signed-in session to show rows) and close remaining pixel gaps.
2. Bring production back with `.\run-backend-production.ps1` on the production host.

## Previous recommended action


Run `.\run-backend-production.ps1` on the production host and confirm it reaches
"Backend production is ready" with `Managed MT5 worker: disabled`.
