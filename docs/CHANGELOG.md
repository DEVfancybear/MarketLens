# CHANGELOG

All notable changes to the MarketLens. Dates are UTC.

## [Unreleased]

### Fix - Replay panel in a low window, the emoji list scrolls smoothly (2026-12-23)

- The bottom panel always leaves 380 px to the chart; the favourites toolbar stands above an open panel. Both chosen sizes are kept.
- The floating Replay toolbar no longer covers the indicator pane and the time axis; it goes while the Replay panel is open.
- The floating Replay toolbar can be dragged by its grip and keeps its place (`useDraggableSurface.ts`, `ChartPopupSurface.tsx`, `replayToolbarPosition.ts`).
- The picker's emoji are drawn ahead by a worker: a scroll moves pictures instead of drawing characters.
- Files Modified: `layout/{bottomPanelSize.ts,TerminalLayout.tsx}`, `hooks/{useBottomPanelHeight,useDraggableDialog}.ts`, `toolbar/{DrawingToolbar,EmojiPickerPopover}.tsx`,
  `favoriteToolsToolbarModel.ts`, `MobileDrawingPalette.tsx`, `services/emojiSheets.ts` (was `emojiWarmup.ts`), `public/emoji-sheets-v1.js`, `globals.css`,
  `replay/{ReplayFloatingToolbar,ReplayControls}.tsx`, `ChartNavigationControls.tsx`, tests.

### Feature / Fix - Text, Emoji, Sticker and Icon like TradingView (2026-12-23)

- Text: TradingView's box and wrap, a side handle for the width, typing on the chart with the toolbar open, one undo step; an empty one goes.
- Emoji, Sticker and Icon are three tools with corners that scale and turn; the picker has TradingView's layout and list, on phones too.
- Shift on Rectangle sides, the third point of Rotated rectangle and Highlighter's toolbar follow TradingView. The words of a checkbox row
  switch it in every drawing dialog. Menus of a drawing's toolbar stay at their button and inside the window; sub-menus work on phones. Rail buttons 38 px apart, new icons for Text, Image and Icons.
- Files: `chart/drawing/tools/plugins/{TextTool,IconTools,attachedText,axisShape,axisLabels,shared}.ts` (`EmojiTool.ts` renamed),
  `chart/drawing/tools/{ToolRegistry,boxSelectionHandles}.ts`, `chart/drawing/interaction/{DrawingInteractionManager,SelectionSession,TextEditSession,
  TransformSession,drawingCursor,pointerProjection}.ts`, `HitTestEngine.ts`, `CanvasRenderer.ts`, `TextBoxEditor.tsx`, `DrawingLayer.tsx`,
  `drawingCodec.ts`, `drawingToolPreferences.ts`, `{DrawingSettingsFields,StudyFields,DrawingActionList}.tsx`, `DrawingSettingsToolbar.tsx`, `useFloatingSurface.ts`,
  `toolbar/{EmojiPickerPopover,PickerIcons,FloatingToolbarIcons,DrawingToolbar,RailIcons}.tsx`, `MobileDrawingPalette.tsx`,
  `types/{emojiCatalog,emojiList,drawingToolManifest,drawing}.ts`, `services/emojiWarmup.ts`, tests.

### Fix - Red CI at a bar boundary, two failed requests in the console (2026-12-23)

- A feed that is off answers with an empty catalog (`disabled`) instead of 404. On production since 2026-12-23.
- Quick steps back in Replay are no longer refused with 409 and sent again.
- The Binance history tests share one clock with the client; a bar that opened during the test failed them.
- Files Modified: `backend/cmd/api/main.go`, `backend/internal/{marketfeed/{handler,model},brokerfeed/handler,binancestream/{handler,rest}}.go`,
  `frontend/src/services/replay/replaySocket.ts`, `store/marketSymbolStore.ts`, `services/api/resources/marketFeedApi.ts`, tests.

### Fix - Replay keeps last-bar drawings and indicators in every frame (2026-12-23)

- Labels, marks, lines and boxes that a script puts on its last bar alone stay while the bars of a fast step are drawn.
- A step back and the start of a Replay change bars and indicators in one frame; the indicators were gone for about 0.4 s.
- Quick clicks on Previous bar no longer lose steps; a step forward asks for indicators once, not twice.
- Files Modified: `frontend/src/services/{lastBarDrawings,barTimes}.ts` (new), `indicatorRuntimeCache.ts`, `indicatorRuntimePolicy.ts`,
  `replay/replaySocket.ts`, `store/replayClientStore.ts`, `hooks/useChartSeries.ts`, `types/indicators.ts`,
  `components/chart/{PriceChart,ChartArea,ChartLayoutWorkspace}.tsx`, `barPlace.ts`, `indicatorDrawingBatch.ts`, `pineLabelPrimitive.ts`,
  `pineMarkPrimitive.ts`, tests. No backend redeploy.
- The React Compiler optimises `PriceChart` and `LineControl` (`LineStyleSections.tsx`) again.

### Feature / Fix - Shapes and Brushes like TradingView (2026-12-23)

- Curve and Double curve are drawn with two clicks; Arc, Ellipse, Rectangle and Circle have TradingView's shape, handles and Shift.
- Brush and Highlighter stay in hand after a stroke, leave a dot on a click and are smoothed like TradingView's.
- Escape first deselects and then puts the tool down. Click distances and handle places of all tools follow measured numbers.
- 12 new menu icons. Drawings made before keep their picture.
- Files: `chart/drawing/tools/plugins/{openCurve,CurveTool,DoubleCurveTool,axisShape,ArcTool,EllipseTool,RotatedRectTool,RectangleTool,CircleTool,
  TriangleTool,PathTool,PolylineTool,BrushTool,shapeGeometry,lineGeometry,shared}.ts`, `chart/drawing/tools/{ToolRegistry,boxSelectionHandles}.ts`,
  `chart/drawing/interaction/{DrawingInteractionManager,CreationSession,TransformSession,pointerProjection}.ts` (`creationDerivedPoints` and
  `FreeformSimplification` removed), `HitTestEngine.ts`, `drawingCodec.ts`, `DrawingToolIcon.tsx`, `drawingToolManifest.ts`, `chartStore.ts`,
  `useHotkeys.ts`, `GlobalRuntime.tsx`, tests.

### Fix - Polylines in a fast Replay, candles of a low pane (2026-12-23)

- A polyline that reaches the last bar stays while the bars of a Replay step are drawn; at 2x and more it vanished during every step.
- Labels and marks take at most 70% of a pane between its margins, like on TradingView; in a low pane they left nothing for the candles.
- Files Modified: `frontend/src/components/chart/{indicatorDrawingBatch.ts,PriceChart.tsx}`, `frontend/tools/chart-time-scale-loader.cjs`,
  `tests/browser/{chartTimeScaleLoader,replayPause}.spec.ts`, `tests/chart/indicatorDrawingBatch.test.ts`. No backend redeploy.

### Fix - Binance symbols show their price at once (2026-12-23)

- The last trade of a symbol is read when its stream opens; the details panel and the watchlist showed a dash until the next trade.
- Files Modified: `backend/internal/binancestream/{market,rest,service,stream}.go`, `service_test.go`. **Needs a backend redeploy.**

### Fix - Slow loads: Binance history and page open (2026-12-23)

- Long Binance windows are read with all their pages at once; a request without an answer for 0.8 s is sent again on another connection.
- The page's HTML is made in Hong Kong instead of Washington, and the browser connects to the API while the scripts load.
- Files Modified: `backend/internal/binancestream/{rest,service}.go`, `rest_test.go`. **Needs a backend redeploy.** `frontend/vercel.json`,
  `frontend/src/app/layout.tsx`, `frontend/src/services/api/apiOrigin.ts`, `tests/chart/apiOrigin.test.ts`.

### Fix - Labels and marks after the last bar in Replay (2026-12-23)

- Replay shows labels and marks that a script puts after the last bar (`label.new(bar_index + n)`, `plotshape(offset = n)`), as the live chart does,
  also while the bars of a fast Replay are drawn.
- Files Modified: `backend/internal/pineruntime/{replay_cutoff,compiler,models,plot_marks}.go`;
  `frontend/src/components/chart/{barPlace,pineLabelPrimitive,pineMarkPrimitive,indicatorTextLayer}.ts`, `types/indicators.ts`, tests.
  **Needs a backend redeploy.**

### Fix - Pine `bar_index` that changed with a reload (2026-12-23)

- The bars before the chart are read in pages until a script's window is full (one page holds at most 5000 bars, a window up to 6000).
  A read that failed half way is used once and read again.
- Files Modified: `backend/cmd/api/pine_security_history.go`, `backend/internal/pineruntime/{history_context,security_history}.go`, tests.
  **Needs a backend redeploy.**

### Test - Binance trade stream test no longer depends on the clock (2026-12-23)

- `TestTradesStreamToBrowsersAndAlertHistory` failed when its trades fell on both sides of a 100 ms window. The grouping rule has its own
  test now. No change to the API.
- Files Modified: `backend/internal/binancestream/service_test.go`.

### Fix - Pine labels that moved, silent script errors, drawing layer after a chart is removed (2026-12-23)

- `bar_index` of a bar stays when new bars open, live and in Replay: script windows start at a fixed time grid and hold 5000 to 6000 bars.
- An indicator whose script failed shows a red sign behind its title; a click shows the message.
- A redraw asked for after a chart was removed no longer starts the drawing layer's paint loop again.
- Files Modified: `backend/internal/pineruntime/{history_context,handler,models,batch_window_cache}.go`, `backend/internal/marketfeed/handler.go`;
  `frontend/src/services/{indicatorCandleWindow (new),indicatorRuntimeCache,indicatorRuntimePayload}.ts`,
  `services/api/resources/indicatorRuntimeApi.ts`, `services/market-data/{candleRepository,candleSeries,chartHistoryPrefetch}.ts`,
  `components/chart/{IndicatorLegend,PriceChart,DrawingLayer,ChartPopupSurface}.tsx`, `components/chart/chartLifecycle.ts`,
  `drawing/renderer/CanvasRenderer.ts`, `app/globals.css`, tests. **Needs a backend redeploy.**

### Fix - Browser tests: phase2 specs, replayFirstDay, drawing pictures (2026-12-23)

- Six specs bring their own indicators and wait for the panes. `replayFirstDay` waits for the view that Replay sets instead of a candle count
  that was there before. The drawing picture matrix no longer depends on the API; its 73 pictures are new.
- Files Modified: `frontend/tests/browser/{drawingSettingsUi,patternTools,mobileDrawing,mobileOverlayResponsive,mobileReplay,desktopOverlayRegression,
  replayFirstDay,drawingSnapshotMatrix}.spec.ts`, `drawingSnapshotMatrix.spec.ts-snapshots/*`, `.claude/skills/marketlens-lessons`. The app did not change.

### Feature - Shapes of plotshape, plotchar and plotarrow; filled and curved polylines; fillgaps (2026-12-23)

- `plotshape()`: all twelve shapes in the sizes `size.auto` to `size.huge`, at every `location`, with the text under or over the shape. They were
  text characters among the labels.
- `plotchar()`: the character in its real size. `plotarrow()`: length by value between `minheight` and `maxheight`, among the bars in view.
- Marks with an `offset` past the last bar are drawn there; marks leave room for themselves when the scale fits the data.
- `polyline.new()`: `fill_color`, `curved = true` and arrowheads as on TradingView, one path per polyline.
- `fill(fillgaps = true)` goes on over bars without a value. An area of one bar is a column as wide as half a bar.
- Fewer allocations for `fill()` in the runtime.
- Files Modified: `backend/internal/pineruntime/{plot_marks (new),builtins_plot,compiler,fill_band,models,object_runtime,replay_cutoff,
  stateful_output,stateful_runtime}.go`; `frontend/src/components/chart/{PriceChart.tsx,barPlace (new),pineIcons (new),pineMarkPrimitive (new),
  pineMarkShapes (new),pineBandFillPrimitive,pineDrawingPrimitive,pineLabelPrimitive,pineLabelShapes,indicatorDrawingBatch,indicatorOutputMerge,
  referenceExtensionPrimitive}.ts`, `indicators/indicatorThemeColors.ts`, `services/indicatorSeriesProjection.ts`, `types/indicators.ts`, tests.
  **Needs a backend redeploy.**

### Feature / Fix - Lines, Channels, Pitchforks and Fibonacci like TradingView (2026-12-23)

- Fib retracement and Trend-based fib extension: each level can carry a text, typed on the chart or in the dialog.
- Handles: the corners of Parallel channel move the channel and keep its width, its middle squares move one line; Flat top/bottom,
  Disjoint channel and Fib wedge follow the pointer like TradingView. One of the squares could not be dragged at all.
- Shift turns the three channels too, and stays level with the pointer along an axis.
- Fib spiral follows the Fibonacci numbers, Regression trend uses the sample deviation, Fib channel bands have the lower level's
  colour, the stats card, label places, dashes and click distances follow measured numbers.
- 11 new Fibonacci menu icons. Settings dialogs of all drawings share one set of rows and TradingView's widths.
- Files: `chart/drawing/tools/plugins/{ChannelTools,channelGeometry,channelDataGeometry,fibGeometry,fibLevelTexts (new),
  fibRetracementFamily,FibTimeTools,FibSpeedFanTool,FibSpiralTool,RadialLevelTools,PitchforkTools,PitchfanTool,DataDrivenTools,lineStats,
  lineGeometry,attachedText,shared}.ts`, `chart/drawing/interaction/{DrawingInteractionManager,TextEditSession,SelectionSession,
  drawingCursor,pointerProjection (new)}.ts`, `chart/drawing/settings/*`, `DrawingToolIcon.tsx`, `drawingToolManifest.ts`, tests.

### Fix - Twelve browser tests that failed on one PC (2026-12-23)

- The specs took symbols, quotes and indicators from the live API: a quote moved the fixture's price label, read-ahead added compute requests,
  FXCM's GBPUSD was picked, and the phase2 indicators halved the price pane between measuring and clicking. They bring their own now.
- Files Modified: `frontend/tests/browser/{ownMarket (new)}.ts`, `{settingsDialogs,studyTools,drawingInteractions,multiChartDrawings,
  priceScaleFollow,drawingIndicatorPane}.spec.ts`, `.claude/skills/marketlens-lessons`. The app did not change.

### Feature - Pine tables, label sizes, gradient fills, force_overlay, timeframe field (2026-12-22)

- Tables: all of a script's tables at their nine positions, with background, frame, borders, text size, colour, font, alignment, width and
  height in per cent, merged cells and tooltips. Before, only the first one showed, as rows of a label and a value.
- Labels: `size`, `textalign`, `text_formatting`, font, `yloc`, tooltips and all 21 styles, from one table of sizes.
- `fill()` with `top_color` and `bottom_color` is a gradient between its two prices.
- `force_overlay = true` puts plots, fills, candles, marks, drawings, labels and tables of a pane script on the price chart.
- `indicator(timeframe = …)`: fields "Timeframe" and "Wait for timeframe closes" in the settings dialog. Timeframe inputs list the chart's intervals.
- Fix: text of a table cell without a colour is Pine's black, not white.
- Labels and tables are painted on the chart's canvas; a tick, pan or zoom neither renders React for them nor paints a table again.
- Files Modified: `backend/internal/pineruntime/{table_output (new),declaration_inputs (new),builtins_drawing,builtins_plot,compiler,drawing_style,
  fill_band,forming_bar,handler,models,object_runtime,schema,stateful_output,stateful_runtime}.go`; `frontend/src/components/chart/{PriceChart.tsx,
  indicatorDrawnParts (new),indicatorTextLayer (new),pineLabelPrimitive (new),pineLabelShapes (new),pineTableLayout (new),pineTablePrimitive (new),
  pineText (new),pineTextLayer (new),pineTooltip (new),pineBandFillPrimitive,pineDrawingPrimitive,indicatorOutputMerge}.ts`,
  `components/toolbar/{IndicatorSettingsDialog.tsx,pineTimeframeOptions.ts (new)}`, `services/{legacyIndicatorDashboard (new),indicatorRuntimeCache,
  indicatorSeriesProjection,indicatorSeriesWritePlan}.ts`, tests. Deleted: `IndicatorPaneOverlays.tsx`. **Needs a backend redeploy.**

### Fix - Watchlist rows without a price when a feed's socket does not open (2026-12-22)

- A feed whose WebSocket fails to open now reads its cached quotes once per attempt over REST, and the answer counts although the
  socket is gone. Before, every row stayed at "—" until a socket opened.
- The read of a feed that waits for another feed's handshake asks for every symbol added with the first one, not only for the first.
- `watchlistLateQuoteSort.spec.ts` brings its own catalog, quotes and bars: no API, open market or port 3000 needed.
- Files Modified: `frontend/src/services/market-data/providers/BackendFeedProvider.ts`, `tests/chart/backendFeedIdleClose.test.ts`,
  `tests/browser/watchlistLateQuoteSort.spec.ts`.

### Fix - Replay: failed starts, steps that lost bars, pause at a price that never traded (2026-12-22)

- Replay no longer answers "internal server error" on charts with a bar of 1,000,000 volume or more: FXCM EURUSD, XAUUSD and US30 on
  1D/1W/1M, XAUUSDm on 1D/1W/1M.
- "Forward 10 bars" and 10x playback move ten bars. Nights, weekends and holidays used up steps before: AAPLm 1D moved five bars.
- Pause shows the bars Replay has revealed, at their real prices. It left the last candle half drawn.
- The reason a start failed goes away with the next symbol or interval.
- Random bar and Go to end "Select bar" when it is still waiting for a click.
- A symbol picked during Replay has its current price in the tab title and Symbol details.
- Files Modified: `backend/internal/replay/{repo,runtime_repo}.go`, `frontend/src/components/chart/{PriceChart.tsx,
  replayCandlePresentation.ts}`, `components/replay/{ReplayClientRuntime,ReplayTimingMenu,ReplayDashboard}.tsx`,
  `components/chart/ChartArea.tsx`, `store/replayClientStore.ts`, `tests/browser/replayPause.spec.ts` (new), tests.

### Fix - Drawings at a wrong price after the scale moved by itself (2026-12-22)

- When a tick made a new high or low, or an overlay was hidden or shown, the price scale moved but drawings stayed where they were until the
  next pan, zoom or click. They now move in the same frame, in the price pane and in indicator panes; so does the current price label.
- Pans, zooms and ordinary ticks render and paint as often as before.
- Files Modified: `frontend/src/components/chart/{priceScaleEvents,chartViewportEvents,panePrimitives}.ts`,
  `chart/{PriceChart,DrawingLayer}.tsx`, `chart/drawing/renderer/CanvasRenderer.ts`, tests.

### Feature - Settings dialogs open on the tab used last (2026-12-22)

- One remembered tab for all drawings and one for all indicators, kept over a reload, as on TradingView. It was always the first tab.
- Files: `hooks/useSettingsTab.ts` (new), `ObjectSettingsDialog.tsx`, `PositionSettingsDialog.tsx`, `IndicatorSettingsDialog.tsx`.

### Fix - Settings dialogs open in the middle, as on TradingView (2026-12-22)

- Drawing, position and image dialogs open centred instead of at the top, and every opening starts there again.
- Over the tabs the upper left corner stays; a tab that is too tall or wide moves the dialog just enough to stay in the window.
- Files: `hooks/useDraggableDialog.ts`, `ObjectSettingsDialog.tsx`, `PositionSettingsDialog.tsx`, `ImageUploadDialog.tsx`,
  `GoToDateDialog.tsx`, `IndicatorSettingsDialog.tsx`, `tests/browser/settingsDialogs.spec.ts`.

### Fix - Bars, clock and calendar like TradingView (2026-12-22)

- US stocks: 2H and 4H bars and session breaks start at 20:00 New York. The new day's candle appears with the first price after 09:30.
- Replay builds its bars with the rule of the chart it replays: forex 4H from 17:00 New York, stocks' days from the regular
  session, weeks from Sunday.
- FXCM: no bars from the closed weekend, weeks open on Sunday 17:00 New York, forex is closed on 25 December.
- Countdown, bottom clock, "Market open" and Replay heartbeats use the server's time; a computer clock that is off no longer shifts them.
- Files Modified: `backend/internal/marketfeed/{bar_clock (new),us_sessions (moved),router}.go`, `backend/internal/brokerfeed/{session_bars,
  stock_days,weekend (new),service}.go`, `backend/internal/replay/{aggregation,service,repo,runtime_repo}.go`,
  `frontend/src/services/market-data/{serverClock (new),formingBar,dailyChange,sessionBreaks,mt5SessionStatus,MarketDataService}.ts`,
  `providers/BackendFeedProvider.ts`, `symbolDetails/{historyFeed,marketState}.ts`, `store/{marketDataStore,marketStatusStore}.ts`,
  `hooks/useCountdown.ts`, `components/chart/{countdownModel.ts,CurrentPriceMarker.tsx,ChartTimeToolbar.tsx,PriceChart.tsx}`, tests.

### Feature / Fix - Cypher pattern, Sine line, hits between two bars (2026-12-22)

- New tools in the Patterns group, measured on TradingView: Cypher pattern and Sine line.
- Fix: hovering, clicking and right clicking a drawing looked at the nearest bar instead of the pointer. On wide bars a steep line
  could not be caught where it is painted, and was caught beside it.
- Fix: the eraser removed drawings up to 20 px from the pointer; now 3 px past the line's edge.
- Vietnamese names of the Patterns group follow vn.tradingview.com.
- Files Modified: `drawing/tools/plugins/{SineLineTool (new),patternGeometry,repeatingGeometry,TimeCyclesTool,TimeProjectionTools}.ts`,
  `drawing/tools/adapters.ts`, `drawing/interaction/DrawingInteractionManager.ts`, `drawing/DrawingToolIcon.tsx`,
  `types/drawingToolManifest.ts`, `i18n/localization.ts`, tests. Deleted: `drawing/interaction/EraseSession.ts`.

### Feature - Pine draws backgrounds, bar colours, candles and bars (2026-12-22)

- `bgcolor`: full-height strips behind the bars of the script's pane. `barcolor`: colours the chart's own candles, also from a script in
  another pane; hiding the script gives them their colours back. `plotcandle` and `plotbar`: candles and bars in the script's colours,
  with open, high, low and close in the status line, as on TradingView. All four are in the Style tab and work in Replay.
- Scripts with these calls ran into "unsupported" before; 14 more example scripts of the reference draw now.
- Fix: `time()` calculated its time zone argument twice, so a function of the script in that place ran ahead.
- A tick writes the forming bar only; nothing is restyled or replaced when the colours of the other bars stay the same.
- Files Modified: `backend/internal/pineruntime/{builtins_plot,stateful_output,stateful_style,schema,models,replay_cutoff,compiler,handler}.go`;
  `frontend/src/components/chart/{PriceChart.tsx,barColors,timeStrips,pineBackgroundPrimitive,extendedHoursPrimitive,indicatorOutputMerge}.ts`,
  `services/{indicatorSeriesProjection,indicatorSeriesWritePlan,indicatorStyle}.ts`, tests. On production since 2026-12-22.

### Fix - Right click and Escape while drawing (2026-12-22)

- A right click with a drawing tool in hand puts the tool down and no longer opens the chart's menu. Escape keeps a Path or
  Polyline of two or more points instead of throwing it away.
- Files Modified: `drawing/interaction/DrawingInteractionManager.ts`, `tests/browser/drawingInteractions.spec.ts`,
  `tests/drawing/creationSession.test.ts`.

### Feature / Fix - Text on lines and shapes like TradingView (2026-12-22)

- Fix: on the line under its text the pointer is on the line again, as on TradingView. The cursor no longer flickers between
  "text" and "pointer" along the line, and a click there takes the line (`attachedText.ts`).
- "+ Add text" shows on a selected, hovered line too and stays while the drawing is dragged. The text is typed on the chart where
  it will stand; a click on an existing text edits it. Escape or a click elsewhere keeps it.
- Line breaks, distance to the line, the cut in the line, channels, horizontal and vertical lines and text inside shapes follow
  TradingView's measured numbers. Text that does not fit in the height of a shape is cut row by row.
- A click outside the editor ends it and does its normal work; the floating toolbar stays while typing.
- Files Modified: `drawing/tools/plugins/{attachedText (new),shared,textMetrics,axisLabels,axisShape,LineFamilyTools,AxisLineTools,
  ChannelTools,CircleTool,TriangleTool,RectangleTool,AnnotationTools,TextTool}.ts`, `drawing/renderer/{textPrompt (new),
  CanvasRenderer,renderMemo,priceAxisBadges}.ts`, `drawing/hittest/HitTestEngine.ts`, `drawing/interaction/*`,
  `drawing/{TextBoxEditor,TextEditor}.tsx`, `DrawingLayer.tsx`, `ObjectSettingsDialog.tsx`, `types/{drawing,drawingToolManifest}.ts`,
  tests. Deleted: `shapeTextLayout.ts`, `drawingOverlayTargets.ts`.

### Feature / Fix - Pine runtime covers TradingView's v6 reference, limits for scripts (2026-12-22)

- Fix: a script with a function that calls itself (`f(x) => f(x) + 1`) killed the whole API process, not only its own run.
  Calls, nesting, texts, collections and loops have limits now, and long matrix calculations stop at the run's deadline.
- The functions and variables of `ta`, `math`, `str`, `array`, `map`, `matrix`, `color`, `time`, `chart.point`, `line`, `box`, `label`, `linefill`,
  `polyline`, the plot family and `request.security` follow the v6 reference, with its parameter names, defaults and overloads.
- Language: types with defaults and `copy()`, enums, methods, overloads, default parameters, `switch`, `for … in`, tuples, `varip`
  on closed bars, array slices, compound assignment to fields.
- `request.security` with `gaps_on` and `lookahead_on`, `indicator(timeframe = …)`, `calc_bars_count`.
- Settings of a script: options, ranges and tooltips given by position are read, `input.enum` shows its titles, `input.time`
  a date, `input.price` a number.
- `plot()` without `linewidth` is 1 px like Pine's (was 2 px). A width saved in Style stays.
- Not possible, with a message that says so: strategies, libraries, other symbols, lower timeframes.
- Files Modified: `backend/internal/pineruntime/*` (new: `builtins_*`, `stateful_{builtins,chart,output,statements,walk}`,
  `engine_choice`, `limits`, `call_series`, `pine_time`, `pine_variables`), tests. **Needs a backend redeploy.**

### Feature / Fix - US stock candles of the regular session, session colours, FXCM warm-up (2026-12-22)

- 1D, 1W and 1M candles of US stocks hold 09:30-16:00 New York only, like TradingView. Pre- and post-market prices no longer move
  them. Needs a backend redeploy.
- Intraday charts of US stocks: background for pre-market, post-market and overnight in every pane, both themes.
- Bar countdown: a day and more reads "2d 5h"; days, weeks and months end with the last session they hold, and a week or month
  of a stock counts on outside the session. The row is 75% white.
- FXCM: daily and hourly bars of every symbol are read once after the API starts. Needs a backend redeploy.
- A first read of forex 2H/4H waits for its hourly bars instead of answering short.
- A new visitor starts on EURUSD instead of the first symbol the server streams.
- Files Modified: `backend/internal/brokerfeed/{stock_days,us_sessions (new),service,warmer}.go`, `config.go`, `cmd/api/main.go`,
  `.env.example`, `frontend/src/services/market-data/{extendedHours (new),stockPhase,dailyChange,symbolAliases,
  MarketDataService}.ts`, `frontend/src/components/chart/{extendedHoursPrimitive,panePrimitives (new),sessionBreaksPrimitive,
  countdownModel,countdownPresentation}.ts`, `PriceChart.tsx`, `CurrentPriceMarker.tsx`, `useCountdown.ts`, tests.

### Feature / Fix - Anchored VWAP, volume profiles and Regression trend like TradingView (2026-12-22)

- Anchored VWAP: three bands with multipliers, standard deviation or percentage, seven sources, a style per line, price label
  on the axis. Its lines can be clicked, only the anchor moves it.
- Fixed range and Anchored volume profile: TradingView's rows (number of rows or ticks per row), Up/Down, Total and Delta, value area,
  values in the rows, VAH, VAL, POC and their developing lines, placement, width, Extend Right. Default 24 rows / 70% for both.
- All of them follow new bars, a moved anchor and the chart's timeframe. A Regression trend was not calculated again after a move.
- Volume at price is read from lower timeframe bars where the feed has them.
- Files Modified: `types/{studyTools,drawing,drawingToolManifest}.ts`, `drawing/data/*`, `drawing/tools/plugins/{AnchoredVwapTool,
  VolumeProfileTool,DataDrivenTools,dataTools}.ts`, `StudyFields.tsx`, `ObjectSettingsDialog.tsx`, `DrawingInteractionManager.ts`,
  `DrawingLayer.tsx`, `marketDataStore.ts`, tests.

### Feature / Fix - US stocks outside the regular session, seasonals, cold symbols (2026-12-22)

- Watchlist, both sorts, mobile list and page title keep a US stock's regular close and change until the next open, like
  TradingView; a dot after the name tells pre-market, post-market, overnight or closed. Alerts and orders use the live price.
- Charts of 1D and longer: the price label is the regular close, the live price has its own "Pre", "Post" or "Overnight" label.
- Symbol details: "Last update" of a stock is its last post-market trade. All three years of seasonals come from New York
  trading days (gold and yen within 0.3 points of TradingView's). A symbol new to the server fills as soon as its bars
  arrive instead of on a 2.5 s timer, and a half-filled history is never taken for the whole one.
- Files Modified: `frontend/src/services/market-data/{dailyChange,stockPhase,MarketDataService}.ts`,
  `frontend/src/services/symbolDetails/{historyFeed,dailyBars,performance}.ts`, `frontend/src/store/{marketStatusStore (new),
  symbolDetailsStore,watchlistSort}.ts`, `frontend/src/components/chart/{PriceChart,CurrentPriceMarker}.tsx`,
  `frontend/src/components/chart/{sessionPriceLines (new),priceMarkerSlot}.ts`,
  `frontend/src/components/watchlist/{MarketStatusDot (new),Watchlist,livePrice}.tsx`, `SymbolDetails.tsx`,
  `MobileMarkets.tsx`, `DocumentTitle.tsx`, tests.

### Performance / Fix - First click after opening the page (2026-12-22)

- Ranges, neighbour rows and favourite intervals of the opening symbol are read as soon as its chart is drawn, instead of after
  1.2-4 s. One second after opening: All 230 to 26 ms, 6M 406 to 35 ms, a new symbol 275 to 30 ms (production).
- Older bars that are being read are kept when another range is clicked.
- A date range no longer asks the server again after a neighbour on another trading day was read ahead.
- Tests: hands that move by the page's clock (`restingHands.ts`), `openReadAhead.spec.ts`, `indicatorAdd` no longer depends on the
  speed of the machine.
- Files Modified: `whenIdle.ts`, `readAheadDelay.ts`, `rangeResolutions.ts`, `chartHistoryPrefetch.ts`, `useChartSymbolSwitch.ts`,
  `useMarketData.ts`, `ChartTimeToolbar.tsx`, tests.

### Fix - Settings dialog and floating toolbar menus of drawings (2026-12-22)

- The settings dialog of every drawing except Long/Short position was only as wide as its title (Trendline 197 px), so fields and Ok were
  cut off. It is 380 px again, 453 px on Visibility and 480 px for Fibonacci tools; a long title still widens it.
- Templates, Font size and More open at their own button instead of the middle of the toolbar, where TradingView opens
  them. The font size list shows bare numbers, the current one on the light plate.
- Files Modified: `ObjectSettingsDialog.tsx`, `DrawingSettingsToolbar.tsx`, `globals.css`, `drawingSettingsUi.spec.ts` (new).

### Fix - request.security inside expressions, bool history, timeframe.period (2026-12-22)

- `request.security(…) * 2`, `close - request.security(…)`, calls inside functions, self-referencing assignments and label
  texts read the requested timeframe. Simple scripts silently used the chart's own bars before.
- The timeframe may come from an input or a variable in simple scripts too. A call that fails is an error only when its
  value is used, so a switched off average on a timeframe the chart cannot serve does not stop the script.
- Pine v6: `condition[1]` is false before the first bar instead of the error "expects bool, got na".
- `timeframe.period` works in every script and follows Pine's format in both engines: "60", "240", "1D" (v5: "D").
  Simple scripts got "1H" before.
- Files Modified: `backend/internal/pineruntime/{request_security,expression,compiler,scanner,value,object_runtime,
  stateful_eval,stateful_names,stateful_runtime}.go`, tests. Redeployed and checked on production on 2026-12-22.

### Feature / Fix - Symbol details: stock sessions, New York trading days, notes on two devices (2026-12-22)

- US stocks show Pre-market, Post-market, Overnight and Holiday like TradingView: the regular close stays the main price,
  the live price gets a second line with its own change and time.
- Performance, ranges and average volume of MT5 symbols come from New York trading days instead of the broker's UTC days
  (gold 1M: +0.53% before, -1.26% now, TradingView -1.27%).
- Fix: a note added on one device could be overwritten by another device writing on the same symbol. Notes are merged one
  by one, and other devices' notes appear when the page is looked at again.
- Files Modified: `frontend/src/services/market-data/{stockPhase,dailyChange}.ts`,
  `frontend/src/services/symbolDetails/{dailyBars,historyFeed,marketState,symbolNotes}.ts`,
  `frontend/src/store/{symbolDetailsStore,symbolNotesStore}.ts`, `frontend/src/hooks/useSymbolNotesSync.ts`,
  `frontend/src/components/symbolDetails/SymbolDetails.tsx`, `frontend/src/components/layout/GlobalRuntime.tsx`,
  `frontend/src/i18n/documentLocalization.ts`, `frontend/src/app/globals.css`, tests (also `backend/internal/settings`).

### Fix - Pine scripts with two timeframes, FVG on a higher timeframe (2026-12-22)

- A script may ask for a lower and then a higher timeframe: `request.security` runs only the assignments its
  expression depends on. It failed with "lower-timeframe request.security() is unsupported" before.
- FVG with a higher timeframe input shows nothing until that timeframe has a complete bar, instead of the error
  "expects bool, got na". Holds for every Pine v6 script: a bool from `request.security` without data is false.
- Output of the 8 built-in indicators is byte-identical at their defaults and takes the same time.
- Files Modified: `backend/internal/pineruntime/{request_security,stateful_eval}.go`, tests. Needs a backend redeploy.

### Feature / Fix - Magnet and the modes of the drawing toolbar like TradingView (2026-12-22)

- The magnet takes the nearest OHLC (and indicator value) of the bar under the pointer, straight up or down. The weak
  magnet reaches 50 px (was 12 px in any direction); right of the last bar nothing is caught.
- The crosshair stands on the caught point while a tool is in hand or a point is dragged; it follows a stroke and a
  press-drag creation. A drawing moved as a whole is not caught any more; a brush stroke is caught where it begins.
- Magnet and Hide menus, their arrow, the inverted plate of modes that are on, and own icons for Magnet, Keep drawing, Lock,
  Hide (shows what it hides) and Remove. "Snap to indicators" is available whenever the magnet is on.
- Fix: the Vietnamese menu said "Yếu nam châm".
- Files Modified: `frontend/src/components/chart/drawing/interaction/{OhlcMagnetSnap,DrawingInteractionManager,TransformSession}.ts`,
  `frontend/src/components/chart/{ChartContext,DrawingLayer,PriceChart}.tsx`, `frontend/src/components/toolbar/{DrawingToolbar,RailIcons}.tsx`,
  `frontend/src/components/{mobile/MobileDrawingPalette,ui/icons}.tsx`, `frontend/src/types/drawingToolManifest.ts`,
  `frontend/src/i18n/localization.ts`, `frontend/src/app/globals.css`, tests.

### Feature / Refactor - Arrows and shared drawing behaviour like TradingView (2026-12-22)

- Arrow marker, four Arrow marks and all arrow heads have TradingView's shapes, sizes, labels, handles and icons.
- Hovering shows a drawing's handles as thin rings without repainting it; a handle can be dragged without selecting first.
- The handles and guide lines shown while drawing match TradingView for every tool group.
- Ellipse and Rotated rectangle are drawn from their middle axis with three clicks; text of an ellipse follows the axis.
- Click zones: lines within 3 px, handles within 7 px (touch unchanged), fills let the chart pan; a selected
  Rectangle, Circle or Ellipse is dragged by its whole inside.
- Files Modified: `frontend/src/components/chart/DrawingLayer.tsx`, `frontend/src/components/chart/drawing/{hittest,
  interaction,overlays,persistence,renderer,tools}/*`, `frontend/src/components/toolbar/DrawingToolbar.tsx`,
  `frontend/src/types/{drawing,drawingToolManifest}.ts`, tests.

### Feature - Symbol details under the watchlist (2026-12-22)

- TradingView's details panel for the chart's symbol: live price, market state, bid/ask, volume, ranges, notes, performance,
  seasonals, technical rating. Height by dragging, sections in the "…" menu, both kept with the account's settings.
- The watchlist scrolls to the chart's symbol and to a row that was just added.
- Fix: Vietnamese labels after an untranslated value were skipped.
- Fix: today's volume and range follow the running hour every minute (MT5 and FXCM kept the first read of the hour).
- Files Modified: `frontend/src/components/symbolDetails/*`, `frontend/src/services/symbolDetails/*`,
  `frontend/src/store/{symbolDetailsStore,symbolNotesStore,uiStore}.ts`, `frontend/src/components/layout/{SidebarSplit,RightSidebar}.tsx`,
  `frontend/src/components/watchlist/{Watchlist,livePrice}.tsx`, `frontend/src/components/watchlist/revealRow.ts`,
  `frontend/src/components/ui/Dropdown.tsx`, `frontend/src/hooks/{useStoreHydration,useWorkspaceBootstrap}.ts`,
  `frontend/src/i18n/documentLocalization.ts`, `frontend/src/services/auth/terminalAccount.ts`, `frontend/src/app/globals.css`, tests.

### Feature / Refactor - Patterns group like TradingView (2026-12-22)

- XABCD, ABCD, Triangle, Three drives, Head and shoulders, five Elliott waves, Cyclic lines and Time cycles
  have TradingView's shapes, fills, dotted connectors, ratio and name boxes, colours and creation preview.
- Elliott waves: 15 degrees and a "Wave" switch that hides the line. Head and shoulders: neckline cut by the
  outer legs. Time cycles: both directions, filled, line style.
- Settings dialog rows, floating toolbar buttons, menu sections, order, names and 12 own icons as on
  TradingView. A long tool name widens the dialog instead of wrapping.
- One table of specs and shared label, fill and repetition helpers replace the code per tool.
- Files Modified: `frontend/src/components/chart/drawing/tools/plugins/{patternGeometry,patternLabels,
  repeatingGeometry,LabeledPatternTools,TimeCyclesTool,TimeProjectionTools,shapeGeometry,shared}.ts`,
  `frontend/src/components/chart/drawing/{DrawingToolIcon.tsx,tools/ToolRegistry.ts,renderer/CanvasRenderer.ts,
  persistence/drawingCodec.ts}`, `frontend/src/components/chart/drawing/interaction/{machine,CreationSession,
  DrawingInteractionManager}.ts`, `frontend/src/components/chart/drawing/settings/{PatternStyleFields,
  DrawingSettingsFields,FibStyleFields}.tsx`, `frontend/src/components/chart/drawing/settings/drawingSettingsSchema.ts`,
  `frontend/src/components/chart/{DrawingSettingsToolbar,ObjectSettingsDialog}.tsx`,
  `frontend/src/components/chart/{dashPattern,pinePlotLinePrimitive,referenceExtensionPrimitive}.ts`,
  `frontend/src/types/{patternTools,drawing,drawingToolManifest}.ts`, `frontend/src/{app/globals.css,
  i18n/localization.ts}`, tests.

### Fix - Position labels, price badges, crosshair while dragging (2026-12-22)

- Long/Short stats labels stand where TradingView puts them (measured): touching the box, 14 px off only
  when the box is narrow, and target/stop on top of the PnL label.
- Price badges of drawings no longer cover each other or the last price: they stack above and below it.
- The OHLC line and the indicator legends follow the crosshair while a drawing is dragged, during a
  Demonstration stroke and while the values card is held.
- The vertical crosshair line stays on the pointer in the empty space right of the last candle during a drag.
- `alertLineMenu.spec.ts` brings its own symbol and no longer needs a running API.
- Files Modified: `frontend/src/components/chart/{ChartContext,CurrentPriceMarker,DrawingLayer,DrawingPreviewLayer,LongPressValuesTooltip,PriceChart}.tsx`,
  `frontend/src/components/chart/{crosshairSynchronization,priceMarkerSlot}.ts`,
  `frontend/src/components/chart/drawing/{drawingRenderer,interaction/DrawingInteractionManager,overlays/drawingOverlayTargets,renderer/CanvasRenderer,renderer/priceAxisBadges,tools/positionRenderer,tools/plugins/axisLabels,tools/plugins/LineFamilyTools}.ts`, tests.

### Build - Newest frontend packages, React Compiler in Rust (2026-12-22)

- Next 16.5.3, lightweight-charts 5.4.0 (build-time patch ported), Firebase 13.5.1, Firebase Admin 14.7.0,
  ky 2.3.0, Playwright 1.66.1, ESLint 10.17.0, TypeScript native 7.1.2, PostCSS 8.5.35.
- Fix: one copy of `@firebase/app`; two of them took production down for 11 minutes. `tools/check-firebase-app.mjs`
  stops such a build.
- The React Compiler runs inside Turbopack; `babel-plugin-react-compiler` is removed. `DrawingLayer` and
  `ObjectTreePanel` were adjusted so that every component compiles.
- Files Modified: `frontend/{package.json,package-lock.json,next.config.mjs,tsconfig.test.json}`,
  `frontend/tools/chart-time-scale-loader.cjs`, `frontend/src/components/chart/DrawingLayer.tsx`,
  `frontend/src/components/chart/drawing/objectTree/ObjectTreePanel.tsx`, tests,
  `.claude/skills/marketlens-lessons/scripts/react-compiler-report.cjs`.

### Performance / Fix - Symbols read ahead are ready when clicked (2026-12-22)

- The read-ahead of a watchlist row loads the same older bars as the click; short series of other symbols are no
  longer dropped by a write of another series. 81-131 ms to 14-33 ms on production.
- A moving hand cancels a read-ahead that still waits for the main thread.
- Files Modified: `frontend/src/hooks/useChartSymbolSwitch.ts`, `frontend/src/services/market-data/candleRepository.ts`,
  `frontend/src/services/whenIdle.ts`, `frontend/playwright.config.ts`, tests.

### Performance - Range starts and favourite intervals read ahead (2026-12-22)

- Range starts are read when the chart opens, so the first pick saves two round trips to the server.
- Favourite intervals are read nearest first while the user's hands are still; a click joins that read.
- Files Modified: `frontend/src/components/chart/ChartTimeToolbar.tsx`, `frontend/src/hooks/useMarketData.ts`,
  `frontend/src/services/whenIdle.ts`, `frontend/src/components/toolbar/timeframeSelectorModel.ts`, tests.

### Fix / Performance - Exact zoom back, faster indicators, fewer round trips (2026-12-22)

- Zooming out and back in by the same wheel steps returns to exactly the same view.
- Backend (deployed): the 8 built-in indicators run about four times faster on 5,000 bars with
  identical results. `/history?contextBars=` lets the server read warm-up bars and higher timeframes
  before the indicator request arrives; daily bars of every symbol are warmed.
- A range picked for the first time loads its window and older bars at once. A resting chart reads all
  ranges and the plots of 8 neighbour rows ahead, only while the user's hands are still.
- When clicks come faster than the chart can follow, only the newest symbol or interval is drawn.
- Files Modified: `frontend/tools/chart-time-scale-loader.cjs`, `frontend/src/hooks/{useChartSymbolSwitch,
  useMarketData,useChartHistoryPrefetch}.ts`, `frontend/src/components/chart/{ChartTimeToolbar.tsx,
  rangeWarmup.ts}`, `frontend/src/components/watchlist/Watchlist.tsx`, `frontend/src/services/market-data/
  {historyPolicy,chartHistoryPrefetch,latestWindowLoader,HistoricalDataService,symbols,symbolAliases}.ts`,
  `frontend/src/services/{indicatorRuntimeCache,indicatorRuntimePolicy,api/resources/marketFeedApi}.ts`,
  `backend/internal/{pineruntime,marketfeed,brokerfeed,binancestream}/*`, `backend/cmd/api/main.go`, tests.

### Fix - Two pages no longer overwrite each other's layouts (2026-12-22)

- Layouts are read again before opening, saving or setting a default; changes of both pages are merged.
- `PUT /layouts/:id` accepts `baseUpdatedAt` and answers 409 for an outdated write.
- Picking a layout that is open in another chart tab keeps that tab's unsaved changes.
- Files Modified: `frontend/src/store/{layoutStore,layoutMerge,chartTaskTabsRuntimeStore,chartTaskTabsStore}.ts`,
  `frontend/src/utils/canonicalJson.ts`, `frontend/src/services/api/resources/layoutsApi.ts`,
  `frontend/tests/chart/savedLayoutReload.test.ts`, `backend/internal/layouts/*`, `.github/workflows/ci.yml`.

### Performance - Drawings, first picks of ranges and symbols (2026-12-22)

- Hovering a chart with many drawings copies the unchanged drawings instead of painting them all again.
  Projections, regression / volume profile / VWAP data and label formatters are computed once.
- Date ranges are read ahead while the pointer is on the bar; symbols and intervals while it is on
  their button or row. At rest the chart also reads the watchlist rows next to the current symbol.
- Fixed: a symbol switch checked the old symbol's position drawings against the new symbol's candles and
  rewrote every drawing of the new symbol to localStorage during the click.
- Backend (needs a redeploy): `/history?waitMs=` waits up to 500 ms for a running first fill, so a symbol
  the server has not loaded yet needs one request instead of two.
- Files Modified: `frontend/src/components/chart/{ChartTimeToolbar,DrawingLayer}.tsx`,
  `frontend/src/components/chart/rangeWarmup.ts`,
  `frontend/src/components/chart/drawing/{renderer,hittest,interaction,tools/plugins}/*`,
  `frontend/src/components/{watchlist/Watchlist,toolbar/TimeframeSelector,mobile/MobileTimeframeBar}.tsx`,
  `frontend/src/hooks/useChartSymbolSwitch.ts`, `frontend/src/types/gann.ts`,
  `frontend/src/services/market-data/{chartHistoryPrefetch,HistoricalDataService,latestWindowLoader}.ts`,
  `frontend/src/services/{indicatorRuntimeCache,api/client,api/resources/marketFeedApi}.ts`,
  `frontend/src/store/marketDataStore.ts`,
  `backend/internal/{brokerfeed/service,marketfeed/handler}.go`, tests.

### Fix - Signed-in drawings on every chart of a layout (2026-12-22)

- Charts that are not selected load their drawings from the server too, not only this browser's copy.
- A save confirmed after moving to another chart records its revision on the drawing.
- Signing out while drawings load no longer writes them back into the cleared browser cache.
- Files Modified: `frontend/src/store/chartStore.ts`,
  `frontend/src/components/chart/{ChartLayoutWorkspace.tsx,drawing/persistence/DrawingLoadGuard.ts}`,
  `frontend/tests/drawing/{drawingLoadRace,drawingLoadGuard}.test.ts`.

### Fix - Drawings stay with their chart (2026-12-22)

- Undo / redo act on the chart and symbol the step was made on; each chart tab has its own history.
- Delete, Eraser, Ctrl+D and Ctrl+V are one undo step. A pasted drawing belongs to the chart it is
  pasted on.
- Signed in, drawing or deleting right after switching charts is no longer undone by the server list.
- Files Modified: `frontend/src/store/chartStore.ts`,
  `frontend/src/components/chart/{DrawingLayer.tsx,indicators/paneLayoutHistory.ts}`,
  `frontend/src/components/chart/drawing/{history/CommandManager.ts,interaction/DrawingInteractionManager.ts,persistence/drawingConflictPolicy.ts}`,
  `frontend/tests/browser/multiChartDrawings.spec.ts`,
  `frontend/tests/drawing/{commandHistory,drawingLoadRace}.test.ts`.

### Fix - Inactive panes print prices with the symbol's digits (2026-12-22)

- "O 1.6481400000000002" is now "O 1.64814" in the panes of a multi-chart layout.
- Files Modified: `frontend/src/components/chart/ChartLayoutWorkspace.tsx`,
  `frontend/tests/browser/chartLayoutWorkspace.spec.ts`.

### Fix - Replay draws its last candles when it completes (2026-12-22)

- At 10x the chart stopped up to 9 bars before the end shown in the Replay panel.
- Files Modified: `frontend/src/components/chart/{PriceChart.tsx,replayCandlePresentation.ts}`,
  `frontend/tests/chart/replayCandlePresentation.test.ts`.

### Fix - Replay candles no longer ripple at slow speeds (2026-12-22)

- The follow scroll moves by whole device pixels, so every bar moves in the same frame.
- Files Modified: `frontend/src/components/chart/{PriceChart.tsx,replayCandlePresentation.ts,chartPaneMetrics.ts}`,
  `frontend/tests/chart/replayCandlePresentation.test.ts`.

### Feature - Each saved layout has its own watchlist (2026-12-22)

- A layout without a watchlist gets a copy when the one on screen belongs to another layout; the last
  list used in a layout comes back with it.

- Files Modified: `frontend/src/store/{chartStore,layoutStore,chartTaskTabsRuntimeStore,watchlistStore}.ts`,
  `frontend/src/hooks/{useChartLayoutPersistence,useWatchlistRemoteRefresh}.ts`,
  `frontend/tests/chart/savedLayoutReload.test.ts`.

### Fix - Saved layouts no longer share drawings; delete button per layout (2026-12-22)

- "Save current as..." makes an independent copy (indicators and drawings of every symbol); layouts
  that already shared a scope are separated when opened; switching saves the layout left behind.
- Each layout in the menu (desktop, mobile) has its own delete button.
- API: `GET /drawings?layoutId=` (backend redeploy needed; the client falls back to per-symbol lists).
- Files Modified: `frontend/src/store/{layoutScopeCopy,layoutStore,chartTaskTabsRuntimeStore,chartStore}.ts`,
  `frontend/src/services/api/resources/drawingsApi.ts`, `frontend/src/app/globals.css`,
  `frontend/src/components/{toolbar/TopToolbar,mobile/MobileChartToolsWorkspace}.tsx`,
  `frontend/tests/{chart/savedLayoutReload.test,browser/mobileFeatureParity.spec}.ts`, `backend/internal/drawings/{handler,repo,handler_test}.go`,
  `backend/docs/API.md`.

### Fix - Line and shape templates keep the label text (2026-12-22)

- Files Modified: `frontend/src/components/chart/drawing/settings/drawingSettingsSchema.ts`,
  `frontend/src/types/drawing.ts`, `frontend/tests/drawing/drawingSettingsSchema.test.ts`,
  `frontend/tests/browser/drawingInteractions.spec.ts`.

### Fix - Saved layouts and indicators survive sign-out, F5 and another device (2026-12-22)

- "Save current as..." keeps the chart's indicator/drawing scope instead of moving part of it to a
  new one; the chart tab remembers the scope of the layout it opened.
- Indicator saves: a delete answered 404 no longer blocks every later save, a failed write is
  retried, and sign-out sends queued indicator and UI changes first.
- Opening a layout writes its indicators to the account; a layout open in another chart tab is
  shown in that tab.
- Files Modified: `frontend/src/store/{chartStore,layoutStore,chartTaskTabsStore,chartTaskTabsRuntimeStore,uiStore}.ts`,
  `frontend/src/hooks/useChartLayoutPersistence.ts`, `frontend/src/services/auth/terminalAccount.ts`,
  `frontend/src/components/{toolbar/TopToolbar,mobile/MobileChartToolsWorkspace}.tsx`,
  `frontend/tests/chart/savedLayoutReload.test.ts`, `frontend/tests/shims/alias.ts`.

### Fix - Mobile Account sign-in button shows "Sign in with Google" (2026-12-22)

- Files Modified: `frontend/src/components/auth/SignInButton.tsx`, `frontend/src/i18n/documentLocalization.ts`.

### Fix - Signing in no longer blanks the chart like a page reload (2026-12-22)

- The anonymous chart keeps running until the account's workspace, with its history already read,
  replaces it. Saving to the account stays closed until then, as before.
- Files Modified: `frontend/src/store/{authStore,accountChartSelection,chartTaskTabsStore,chartTaskTabsRuntimeStore,chartStore}.ts`,
  `frontend/src/hooks/useWorkspaceBootstrap.ts`, `frontend/src/components/chart/{ChartArea,ChartLayoutWorkspace}.tsx`,
  `frontend/tests/chart/accountChartSelection.test.ts`, `frontend/tests/ui/workspaceVisibility.test.ts`.

### Fix - Chart keeps its candles while signing in; starter watchlist symbols (2026-12-22)

- The Google sign-in popup set the workspace not ready, so every chart showed no candles until it
  closed. `authenticating` no longer changes readiness.
- An empty watchlist (anonymous visitor, or a new account's first list) starts with ten symbols:
  NZDUSDm, EURAUDm, CHFJPYm, XAUUSDm, USDCADm, USDJPYm, EURUSDm, AUDUSDm, AUDJPYm, BTCUSDT.P.
- Files Modified: `frontend/src/hooks/useWorkspaceBootstrap.ts`, `frontend/src/store/watchlistStore.ts`,
  `frontend/src/store/watchlistDefaults.ts`, `frontend/tests/watchlist/starterWatchlist.test.ts`,
  `frontend/src/components/chart/PriceChart.tsx` (comment only).

### Chart date ranges (2026-12-21)

- Prepare multiple indicator plots before changing the chart and let the browser paint the input first. An empty drawing layer now skips redundant layout measurements while the axes settle.
- Preserve the selected or pending date range when switching symbols quickly. Prepare the destination history before autoscaling a zoomed-out chart.
- Keep live indicator values available across the first tick after revisiting a cached range. Keep the previous chart visible through a slow calculation and release the wait when the user picks another range.
- Start loading monthly candles on hover or keyboard focus for All and skip its calendar request. During rapid clicks, skip intermediate redraws and finish on the last selection.
- Skip the extra pan prefetch after fitting a shortcut. Reuse the exchange time zone formatter and separate indicator batch completion from chart writes.
- Prepare missing older bars and indicators together before changing the time axis. Keep short windows of the active symbol cached across incoming ticks.
- Range buttons stay usable while the next backend window loads. The chart fits the selected range before paint, and a new pick or pan cancels the previous range.
- Switching from All or 5Y to an intraday range uses the latest trading day. Repeated picks on the same exchange date reuse the resolved boundary.

### Fix - Backend CI build on Linux (2026-12-21)

- CI `backend` failed with `undefined: batchWindows`: the file `batch_windows.go` was read by
  Go as Windows-only (`_windows` suffix = build constraint), so it was skipped on the Linux
  runner. Renamed to `batch_window_cache.go`; `GOOS=linux go vet ./...` passes.
- Files Modified: `backend/internal/pineruntime/batch_window_cache.go` (renamed from
  `batch_windows.go`), `.claude/skills/marketlens-lessons/references/tooling.md`,
  `.claude/skills/marketlens-lessons/references/data-and-backend.md`.

### Feature - Chart Settings dialog, Session breaks style, session-aligned 2H/4H (2026-12-21)

- Chart settings are now TradingView's Settings dialog (gear menu → "Settings…", chart
  right-click → "Settings…", mobile Chart display → "Chart settings"): 750×548, tabs Canvas (Grid
  lines) and Events (Session breaks + line style button), Cancel / Ok. Edits show at once; Cancel,
  Esc, × and a click outside restore the values from when it opened. Grid lines and Session
  breaks left the gear dropdown.
- Session breaks colour (palette + opacity), thickness 1–4 and solid/dashed/dotted, saved as
  `sessionBreaksStyle` (local + account, backend default). Measured on tradingview.com: dashed
  5w/6w, dotted 1w/3w (w = thickness), and the line crosses indicator panes (RSI) like ours.
- Forex, metal, index and commodity 2H/4H bars are built by the backend from the feed's H1 bars,
  anchored at 17:00 New York like TradingView (FX:USDJPY 4H opens 22/02/06/10/14/18 UTC in winter).
  `History`, `CachedHistory` and `HistoryAround` serve them, so chart, Pine
  `request.security` and replay history agree; a live tick opens the following bar wherever bars
  are anchored. Crypto and stocks keep the feed's bars.
- Files Modified: `frontend/src/components/toolbar/ChartSettingsDialog.tsx` (new),
  `frontend/src/components/toolbar/ChartSettingsMenu.tsx`, `frontend/src/components/chart/ChartContextMenu.tsx`,
  `frontend/src/components/Terminal.tsx`, `frontend/src/components/mobile/MobileChartToolsWorkspace.tsx`,
  `frontend/src/store/uiStore.ts`, `frontend/src/services/market-data/sessionBreaks.ts`,
  `frontend/src/components/chart/sessionBreaksPrimitive.ts`, `frontend/src/components/chart/PriceChart.tsx`,
  `frontend/src/services/market-data/formingBar.ts`, `backend/internal/brokerfeed/session_bars.go` (new, + test),
  `backend/internal/brokerfeed/service.go`, `backend/internal/settings/model.go` (+ test),
  `frontend/tests/chart/sessionBreaks.test.ts`, `frontend/tests/chart/formingBar.test.ts`.

### Feature - Session breaks (2026-12-21)

- Chart settings → "Session breaks" (desktop menu and mobile Tools → Chart display), off by
  default like TradingView: a dashed #4985E7 1 px line (5 on / 6 off) between the last bar of a
  trading day and the first bar of the next, in every pane, on intraday intervals only.
  Measured on tradingview.com: FX:USDJPY 5m/4H breaks at 17:00 New York (also on the Sunday
  reopen), BINANCE:BTCUSDT at 00:00 UTC, none on 1D. The trading day reuses `dailySessionFor`
  (watchlist Chg); forex/metal/index/commodity of any feed use 17:00 New York, US stocks the New
  York date, crypto the UTC day. Saved in the UI settings (`sessionBreaksVisible`, local + account).
- Files Modified: `frontend/src/services/market-data/sessionBreaks.ts` (new),
  `frontend/src/services/market-data/dailyChange.ts` (`tradingDayBounds`),
  `frontend/src/components/chart/sessionBreaksPrimitive.ts` (new),
  `frontend/src/components/chart/PriceChart.tsx`, `frontend/src/store/uiStore.ts`,
  `frontend/src/store/workspaceDefaults.ts`, `frontend/src/components/toolbar/ChartSettingsMenu.tsx`,
  `frontend/src/components/mobile/MobileChartToolsWorkspace.tsx`, `frontend/src/components/ui/icons.tsx`,
  `backend/internal/settings/model.go` (+ test), `frontend/tests/chart/sessionBreaks.test.ts` (new),
  `frontend/tests/ui/workspaceDefaults.test.ts`.

### Feature/Fix - Bottom panel: Replay, Pine Editor and Analytics rewritten; Analytics no longer empty (2026-12-21)

- Analytics showed "No closed trades yet" while the Journal tab listed 10 closed trades
  (production, signed in): the simulator account's server report (0 trades) always replaced the
  journal report. `pickAnalyticsReport` keeps the journal report unless the server report covers
  at least as many trades. The tab is now laid out like TradingView's Strategy Tester: Overview
  (headline metrics + equity/drawdown curve), Performance summary (metric table, R distribution,
  months) and List of trades, with a clear empty/loading state and a journal-sync warning.
- Replay tab: summary row (date, status dot, speed, price, session, bar progress), "Go to" date
  form, replay trading account row (balance, equity, realized/unrealized P&L, open positions),
  tracks table, connection line. Transport: labelled Play/Pause button, speed dropdown
  (fastest first, with update rate) instead of the slider.
- Pine Editor: TradingView-style toolbar (script menu with search / favorite / add / delete,
  New, Save, Publish, primary "Add to chart"), syntax-highlighted editor (transparent textarea
  over a highlighted layer), Tab indents, Enter keeps indentation, Ctrl+S saves, Ctrl+Enter adds
  to chart, status bar with message, caret line/column and Pine version.
- Files Modified: `frontend/src/components/analytics/AnalyticsPanel.tsx`,
  `frontend/src/services/analyticsReportSource.ts`, `frontend/src/components/replay/ReplayDashboard.tsx`,
  `frontend/src/components/replay/ReplayControls.tsx`, `frontend/src/components/pine/PineEditor.tsx`,
  `frontend/src/components/pine/pineSyntax.ts`, `frontend/src/components/ui/SummaryStrip.tsx`,
  `frontend/src/app/globals.css`, `frontend/src/i18n/documentLocalization.ts` (Vietnamese labels),
  `frontend/tests/ui/pineSyntax.test.ts`,
  `frontend/tests/trade/analyticsReportSource.test.ts`.

### Docs - Local Replay harness result, no code change (2026-12-18)

- Local Playwright harness (outside the repo) drove Replay at 1x and 3x with the phase2 fixture and
  five mocked indicators: 60 fps in both, no long frames. The 3x jerkiness is not reproduced locally.
- Files Modified: `docs/NEXT_TASKS.md`, `.claude/skills/marketlens-lessons/references/testing.md`.

### Chore - Temporary Replay burst trace added then removed (2026-12-18)

- `PriceChart.tsx` recorded `window.__replayTrace` per burst frame for the production measurement
  (commit eaae93e); removed in the following commit.

### Fix - Replay candle body moves linearly at 1x and 3x (2026-12-18)

- `interpolateReplayCandle` was a quadratic ease-out, so each bar's body finished in half a bar
  while the scroll stayed linear. Now linear on the same burst clock.
- Files: `frontend/src/components/chart/replayCandlePresentation.ts`,
  `frontend/tests/chart/replayCandlePresentation.test.ts`, lesson in
  `.claude/skills/marketlens-lessons/references/chart-viewport.md`.

### Fix - Replay panel follows the dataset when bars are appended (2026-12-18)

- `cursor.advanced` events carry `rowCount` and `lastAvailableTime` (`cursorAdvancedPayload`).
  `replayClientStore.applyEvent` updates `track.dataset`, so "Source row" and the Play/Next gate
  follow appended rows. Events from older servers keep the known size.
- Files: `backend/internal/replay/runtime_repo.go`, `extend_test.go`;
  `frontend/src/store/replayClientStore.ts`, `tests/replay/replayClientStore.test.ts`.

### Fix - Replay rows near the live edge come from MT5, not the tick-built cache (2026-12-18)

- `ExtendSessionData` always reads through (`refresh=true`).
- `settledReplayBars` leaves bars that closed less than 60 s ago out of new datasets; they are
  appended later from MT5.
- Files: `backend/internal/replay/extend.go`, `service.go`, `extend_test.go`.

### Fix - Replay start never counts the forming bar as its future row (2026-12-18)

- `replayHistoryWindow` drops the forming bar (`closedReplayBars`) from the cached and
  deep-history windows before checking that a start has a real future row. A start on the
  last closed bar now gets "no Replay data" instead of a session that begins at the dataset
  tail.
- Files: `backend/internal/replay/service.go`, `extend_test.go`, `service_test.go`.

### Fix - Saved MACD styles take TradingView's defaults (2026-12-18)

- `migrateIndicatorStyleDefaults` (once per instance, `styleRevision`): Signal #ff9800 becomes
  #ff6d00 and MACD/Signal width 2 becomes 1, but only where the saved value still equals the
  old default. Runs when local, remote and layout indicators load. Migrated presets are saved
  again.
- `macd.pine`: MACD and Signal set `linewidth = 1` (the runtime's default for a plot without
  `linewidth` is 2).
- Files: `frontend/src/components/chart/indicators/indicatorStyleMigration.ts`,
  `store/chartStore.ts`, `types/indicators.ts`, `tests/chart/indicatorStyleMigration.test.ts`;
  `backend/internal/pineruntime/sources/macd.pine`, `builtin_runtime_test.go`.

### Fix - Replay stores closed bars only; no error on the first Next after a new bar (2026-12-18)

- `closedReplayBars` drops the forming tail bar when a dataset is created or extended (rows are
  stored complete and never rewritten). A start inside the forming bar still works.
- `replayTrackNeedsData` / `replayCanMoveForward` wait until the bar after the tail has closed
  (`last + 2 * interval`).
- `ExtendSessionData` reads through (`refresh=true`) when the cached window lacks the closed
  bar. `completedForwardMove`: Play or Next on a still-completed session is a no-op instead of
  a 400 error.
- Files: `backend/internal/replay/extend.go`, `service.go`, `runtime_repo.go`, `extend_test.go`;
  `frontend/src/services/replay/replayForward.ts`, `tests/replay/replayForward.test.ts`.

### Fix - Replay reaches the current bar; RSI legend stays in its pane in Replay; light-theme indicator colours (2026-12-18)

- Replay datasets grow near their tail: `DatasetExtender` / `Service.ExtendSessionData` fetches
  bars after `last_time` and `Repo.AppendDatasetBars` appends them (row lock, next seq, no
  rewrite); the engine calls it before play/step/clock steps (every >= 3 s, within 100 rows of
  the end); `reopenCompletedReplay` turns a completed session back to paused when rows were
  added. Client: `replayCanMoveForward` + `useReplayAtEnd` keep Play/Next enabled while a
  newer bar can exist; `stepActiveReplay` uses the same rule.
- `useDraggableSurface`: the user's offset (`requestedRef`) is separate from the clamped,
  shown one; anchors' style/class changes re-clamp (MutationObserver). Fixes the RSI legend
  pushed into the price pane when the Replay panel opened.
- Light theme: `indicatorResultForTheme` draws near-white indicator colours in the light text
  colour with the same alpha (series, point colours, borders, legend, labels without their own
  background, dashboard values); dark theme unchanged.
- MACD = TradingView built-in: dashed zero line rgba(120,123,134,0.5), histogram first as
  columns #26a69a/#b2dfdb/#ffcdd2/#ff5252, MACD #2962ff and Signal #ff6d00 at width 1. Saved
  style keys unchanged (`builtin:primary`, `builtin:secondary`, histogram "plot:3").
- Forming-bar live plan follows the new MACD plots (Histogram, MACD, Signal, Zero Line) and
  carries the histogram colour rule (`FormingBarPlan.Columns`), so the live column turns
  teal/red as the price moves without a server round trip (`formingColumnColor`).
- Tests: `backend/internal/replay/extend_test.go`, `builtin_runtime_test.go` (MACD),
  `builtin_sources_test.go`, `frontend/tests/replay/replayForward.test.ts`,
  `tests/chart/indicatorThemeColors.test.ts`, `tests/browser/{chartPopupClamp,indicatorLightTheme}.spec.ts`.
- Files: `backend/cmd/api/main.go`, `backend/internal/replay/{extend.go,engine.go,runtime_repo.go}`,
  `backend/internal/pineruntime/{builtin_sources.go,sources/macd.pine}`,
  `frontend/src/components/chart/{PriceChart.tsx,indicators/indicatorThemeColors.ts}`,
  `frontend/src/components/replay/{ReplayControls.tsx,ReplayFloatingToolbar.tsx,useReplayAtEnd.ts}`,
  `frontend/src/hooks/useDraggableSurface.ts`, `frontend/src/services/replay/{replayForward.ts,replaySocket.ts}`,
  lessons (data-and-backend, ui-and-css, series-and-drawings, tradingview-parity), docs.

### Test - Watchlist re-sorts when Chg% arrives late (2026-12-17)

- `tests/browser/watchlistLateQuoteSort.spec.ts`: holds the daily-change history of 4 added
  symbols, then answers with flat bars that give each a set Chg%; the rows sorted by Chg% must
  re-order. Fails on the Watchlist before 01b3dfa (rows keep insertion order), passes now.
- Files: `frontend/tests/browser/watchlistLateQuoteSort.spec.ts`, docs.

### Fix - Last React Compiler stale reads; hazard scanner reads useMemo bodies (2026-12-17)

- `marketTimeAtom(symbol)` (last valid quote timestamp, else `wallClockAtom`, stepped every
  15 s only while read) in `store/marketDataStore.ts`. Read by the drawing alert dialog, the
  "Add alert" availability hook and the Alert Center target text; `drawingAlertTargets` now
  requires the market time. Before, with no quote, the clock stopped at the first render.
- OrderTicket's MT5 sizing fallback is `defaultMt5SymbolInfo(symbol, catalogEntry, 0)` (pure);
  `getDefaultMt5SymbolInfo` stays for non-render code.
- Desktop Watchlist price/change sorts follow live quotes (as the mobile list does): a
  derived atom keeps the order key (`watchlistQuoteSortOrder`), groups and sections sort by it
  (`sortByQuoteSortOrder`), and the list re-renders only when the order changes. Before, the
  order was a quote snapshot taken when the sort changed (unsorted after F5).
- `react-compiler-hazards.cjs`: `[memo]` hits in useMemo bodies, synchronous callbacks in
  render (`.map` in JSX), method calls no longer match same-named functions, only top-level
  functions are traced, route handlers skipped. 0 hits (was 32 mostly false positives).
- Tests: `tests/watchlist/watchlistSort.test.ts` (live order key, subset order),
  `tests/chart/marketDataStoreSubscriptions.test.ts` (market time), alert target tests pass
  the market time.
- Files: `frontend/src/store/{marketDataStore.ts,watchlistSort.ts}`,
  `frontend/src/components/{alerts/AlertCenter.tsx,watchlist/Watchlist.tsx,trade/OrderTicket.tsx}`,
  `frontend/src/components/chart/drawing/{useDrawingActions.tsx,alerts/DrawingAlertDialog.tsx,
  alerts/drawingAlertCapabilities.ts}`, `frontend/src/services/mt5/symbolMapping.ts`,
  `.claude/skills/marketlens-lessons/{scripts/react-compiler-hazards.cjs,references/react-compiler.md}`.

### Performance - React Compiler compiles the chart hosts (2026-12-17)

- `PriceChart`, `DrawingLayer` and `AlertOverlay` lose `"use no memo"`: 431 functions
  compiled, 0 skipped, no opt-outs. Their render no longer reads the chart API, refs, the
  symbol registry or quotes.
- AlertOverlay: hit strips and the pill's delete cell are placed from a value store that
  `draw` fills (layout effect, viewport frames, one frame after a candle update); it no longer
  re-renders on every market tick of any symbol.
- DrawingLayer: selection text buttons and editors are measured outside render into a value
  store keyed by the selection state; refs are written in layout effects.
- PriceChart: chart handles in state, context built by `useChartBaseContext`, previous-result
  memos in `createPreviousValueCell`, the indicator cache revision passed as an argument.
- Fixed on the way: picking another tool cancels an unfinished drawing again (the interaction
  manager reads `activeTool` as a value); indicator panes refill after a live history
  invalidation (runtime scopes keyed on the runtime revision).
- Tooling: `react-compiler-hazards.cjs` skips literal-argument render counters.
- Files: `frontend/src/components/chart/{PriceChart.tsx,DrawingLayer.tsx,AlertOverlay.tsx,
  ChartContext.tsx,chartValueStore.ts,drawing/interaction/DrawingInteractionManager.ts}`, `.claude/skills/marketlens-lessons/` (react-compiler,
  chart-viewport references, hazards script), `docs/`.

### Performance - React Compiler on; every component compiles; stale-render hazards fixed (2026-12-17)

- `reactCompiler` in `next.config.mjs` (`babel-plugin-react-compiler` 1.0.0, preserve existing
  memoization). 427 components/hooks compiled, 0 skipped; `PriceChart`, `DrawingLayer`,
  `AlertOverlay` opt out with `"use no memo"` (render-time chart API/ref reads).
- Code the compiler could not lower was rewritten: try/finally via `withFinally`
  (`utils/async.ts`) or module helpers, latest-value refs written in `useLayoutEffect`,
  "run on id change" and subscribe-once effects as `useEffectEvent`, DOM measured into state,
  hook results with `...Ref` fields destructured, all `react-hooks` eslint-disables removed.
- Render-time reads of state outside React (the compiler would cache them): symbol catalog
  lookups use `useMarketSymbol` / `useDisplaySymbol` / `findMarketSymbol(catalog, id)` /
  `displaySymbolIn(catalog, id)`; "Add alert" for a Vertical line uses
  `useDrawingAlertAvailable` (quote clock); the replay date field reads the clock on open;
  `ChartPerformanceOverlay` keeps its snapshot in state; `PositionsTable` reads `timeAtom`;
  `ChartLayoutWorkspace` keys pane drawings on the revision argument. OrderTicket's simulator
  metrics now also follow the symbol and risk unit.
- Tooling: `.claude/skills/marketlens-lessons/scripts/react-compiler-report.cjs` and
  `react-compiler-hazards.cjs`; lesson `references/react-compiler.md`.
- Files: `frontend/{next.config.mjs,package.json,package-lock.json}`, 70 files under
  `frontend/src` (components, hooks, stores, `services/market-data/symbols.ts`,
  `store/marketSymbolStore.ts`, `utils/async.ts`).

### Performance - Price-pane indicators and the time toolbar skip candle ticks (2026-12-17)

- With an indicator on the price pane, every tick still re-rendered the drawing layer: the
  chart context's `getIndicatorPoints` was a new function per tick. It is now one stable
  reader of the latest overlay values (absent without overlays, as before).
- `ChartTimeToolbar` is memoized and gets candles that change only when the bar times do;
  the Go to marker reads the forming bar's high from the series.
- Measured (fixture with SMA/EMA/VWAP, Better RSI, VSA; 20 ticks, dev): DrawingLayer renders
  18 -> 0, ChartTimeToolbar render time 22 ms -> 1.7 ms, PriceChart renders 43 -> 34, all
  React commits 101 ms -> 74 ms. New Playwright test (10 ticks with a price-pane indicator:
  0 DrawingLayer renders; it fails with 10 without the fix).
- Files: `chart/{PriceChart.tsx,ChartArea.tsx,ChartTimeToolbar.tsx}`,
  `tests/browser/drawingIndicatorPane.spec.ts`.

### Performance - Candle ticks no longer re-render the chart overlays; PriceChart split (2026-12-17)

- `ChartContext` no longer changes on every candle update: `ctx.candles` is a live getter, and
  the new `ctx.candlesStore` / `useChartCandles(selector)` let a component re-render only for
  the part it shows. DrawingLayer, TradeLevels, DrawingToolbar, MobileDrawingPalette,
  LongPressValuesTooltip and the idle Replay picker no longer re-render per tick; AlertOverlay
  re-renders when the last close changes, DrawingPreviewLayer only when it has something drawn.
  ChartArea's overlay layers no longer depend on the candles.
- PriceChart split: `IndicatorPaneChrome.tsx` (pane legends and buttons, memo),
  `IndicatorPaneOverlays.tsx` and `CurrentPriceMarker.tsx` moved out (3184 -> 2886 lines).
- Measured on the dev build (AUDJPYm live, idle 10 s): DrawingLayer renders 5 -> 0, PriceChart
  subtree commit time 11.5 ms -> 4.6-6.7 ms, p95 2 ms -> 1 ms; PriceChart itself still renders
  once per tick (it owns the series data). Playwright: 10 fixture ticks, DrawingLayer renders 0.
- Files: `chart/{ChartContext.tsx,PriceChart.tsx,ChartArea.tsx,DrawingLayer.tsx,AlertOverlay.tsx,
  DrawingPreviewLayer.tsx,LongPressValuesTooltip.tsx,IndicatorPaneChrome.tsx,
  IndicatorPaneOverlays.tsx,CurrentPriceMarker.tsx}`, `replay/ReplaySelectionLayer.tsx`,
  `tests/browser/drawingIndicatorPane.spec.ts`.

### Feature - Indicator panes: pane above price, hidden indicator, multi-pane drag, maximize (2026-12-17)

- The drawing canvas reaches up over panes placed above the price pane (drawing coordinates
  still start at the price pane, negative above it): the user's layout with Better RSI on top
  now takes drawings there. Vertical lines run through those panes too.
- A hidden indicator keeps its pane and its drawings on its last scale (TradingView measured:
  Better RSI hidden, scale 14.1-87.4 kept); the scale is kept in localStorage
  `tv:drawingPaneScales` when hiding, so a reload keeps the drawings in place.
- A selection across panes moves together, each drawing by the same screen offset on its own
  scale (TradingView: 70 px in both the price and RSI pane). A maximized indicator pane shows
  and hits its drawings (the canvas stays visible; price drawings are skipped while the price
  pane is hidden).
- Performance: the pane under the pointer (pane buttons) lives in a small store, so crossing
  panes re-renders only the button groups, not PriceChart. Drawing canvas paints are counted in
  the chart probe (`drawing.paint.frames`, `drawing.paint`); a 30-frame drag paints ~31 times,
  p95 under 1 ms, with no per-frame React render.
- Files: `drawing/interaction/{FrameRectCache.ts,TransformSession.ts,DrawingInteractionManager.ts}`,
  `drawing/coordinates/{chartPaneResolver.ts,drawingPanes.ts,screenAnchor.ts}`,
  `drawing/{drawingRenderer.ts,renderer/CanvasRenderer.ts,tools/plugins/AxisLineTools.ts}`,
  `chart/{DrawingLayer.tsx,PriceChart.tsx,ChartContext.tsx,IndicatorLegend.tsx}`,
  `services/chartPerformanceProbe.ts`, tests `drawingIndicatorPanes.test.ts`,
  `drawingIndicatorPane.spec.ts`.

### Feature - Draw on indicator panes like TradingView (2026-12-17)

- A drawing started in an indicator pane belongs to that indicator (`ownerIndicatorId`),
  stores its values and is drawn, hit-tested and dragged in that pane only (points clamp to
  the pane). Removing the indicator removes its drawings; undo brings both back. Indicator
  drawings offer only time alerts; magnet is off there.
- Files: `frontend/src/types/drawing.ts`,
  `frontend/src/components/chart/drawing/coordinates/{drawingPanes.ts,chartPaneResolver.ts}`,
  `drawing/{drawingRenderer.ts,renderer/CanvasRenderer.ts,renderer/SpatialIndex.ts,renderer/renderMemo.ts,hittest/HitTestEngine.ts,interaction/DrawingInteractionManager.ts,alerts/drawingAlertCapabilities.ts}`,
  `chart/{ChartContext.tsx,PriceChart.tsx,DrawingLayer.tsx,DrawingPreviewLayer.tsx,indicators/paneLayoutHistory.ts}`,
  tests `tests/drawing/drawingIndicatorPanes.test.ts`, `tests/browser/drawingIndicatorPane.spec.ts`,
  lessons (series-and-drawings, tradingview-parity).

### Fix - Favorite drawing tools toolbar like TradingView (2026-12-16)

- Tools can be dragged along the toolbar to reorder them (the order is saved to the account's
  favorites). The toolbar stays where it was dragged after F5 (`tv:favToolsPosition`).
- Look measured on tradingview.com: 24 px #555 handle with TV's dot grip, 28 px icons, inset
  hover box, accent active tool. Right-click opens "Hide Favorite Drawing Tools Toolbar"
  (it no longer removes the tool); a star at the bottom of the left rail shows/hides it.
- Light theme read from TradingView's theme tokens: handle #b8b8b8, tools #000, shadow
  #dbdbdb/#ebebeb (dark: #555, #b8b8b8, black), as `--favorites-*` vars in `globals.css`.
- Files: `frontend/src/components/toolbar/{DrawingToolbar.tsx,favoriteToolsToolbarModel.ts}`,
  `frontend/src/hooks/{useDraggableDialog.ts,useDrawingToolFavorites.ts}`,
  `frontend/src/app/globals.css`, `frontend/src/i18n/localization.ts`,
  `frontend/tests/ui/favoriteToolsToolbarModel.test.ts`, lesson (ui-and-css).

### Fix - Replay stood still for a moment every second (2026-12-16)

- The backend sends one batch per second at >= 1x; the chart animated its bars in 960 ms and
  then waited 4-8 frames for the next batch. A burst now lasts 1.1 x the smoothed gap between
  batches, so the next batch continues it while it still moves; a step that only finishes a
  bar takes that part of the time, and the burst clock starts on the current frame.
- Files: `frontend/src/components/chart/{PriceChart.tsx,replayCandlePresentation.ts}`,
  `frontend/tests/chart/replayCandlePresentation.test.ts`, lesson (chart-viewport).

### Fix - Replay shook the chart drawings on every new bar (2026-12-16)

- In Replay at 10x a Long position (and every drawing) jumped one bar back and forth on each
  appended candle. Lightweight Charts shifted the view by one bar on the append while the
  Replay follow's range write only lands at the next paint, and the drawing layer painted in
  between. The burst now appends with `shiftVisibleRangeOnNewBar` off while it follows, and an
  interrupted step starts from the edge it last wrote.
- Files: `frontend/src/components/chart/PriceChart.tsx`, lessons (chart-viewport, testing).

### Fix - 409 in the console on the first chart save after another tab or device saved (2026-12-16)

- The chart task tabs sync queue only learned another browser tab's or device's save from a 409
  on its own next PUT (seen when creating an alert: the alert's chart owner is saved in the
  task tabs). It now re-reads the server document on focus, on becoming visible and every 30 s
  while visible, merges it with the same rebase rules (the task shown here keeps its version)
  and saves at the current revision. A real simultaneous save still rebases after a 409.
- Files: `frontend/src/services/api/{chartTaskTabsSyncQueue,chartTaskTabsSyncRuntime}.ts`,
  `frontend/src/store/chartTaskTabsRuntimeStore.ts`, `frontend/src/hooks/useChartLayoutPersistence.ts`,
  `frontend/tests/chart/chartTaskTabsSyncQueue.test.ts`, lesson (data-and-backend).

### Feature - Trend tools 1:1 with tradingview.com + Vertical line time alerts (2026-12-16)

- Trend tools menu: TradingView icons, hotkey hints, help link per tool; Geometric shapes order
  (Arrow marker before Arrow); flyouts fit the window and scroll inside the glass card.
- Floating toolbars/dialogs as measured: no Style on Parallel channel/Regression/pitchforks,
  Regression Templates + width + Add Alert, Cross line without alert, Flat/Disjoint channel and
  Regression alerts, channels alert on their continuation; Vertical line "Extend"; Horizontal ray
  text 12 px centre below; pitchfork Background without opacity.
- Vertical line "Add Alert": new `time` technical alert target (TS + Go evaluators, validation),
  fires once when the market reaches the line's time.
- Alert Center Log shows "Time" for a time alert instead of a crossing arrow and level (found in
  the production check; `frontend/src/components/alerts/AlertCenter.tsx`).
- Files: `frontend/src/{types/{drawingToolManifest,drawing,technicalAlerts}.ts,components/toolbar/DrawingToolbar.tsx,app/globals.css,components/chart/drawing/**,components/alerts/{AlertCenter,AlertEditDialog}.tsx,services/{dynamicAlertTargets,notifications/alertMessage}.ts,store/alertStore.ts}`,
  `backend/internal/alerts/{model,technical_evaluator,technical_evaluator_test}.go`, tests
  `frontend/tests/drawing/{trendToolsTradingViewParity,tradingViewRequestedCatalogParity}.test.ts`.

### Fix - Better RSI background and guides missing in Replay (2026-12-16)

- The Replay cutoff no longer clears `extendToVisibleRange` on hline/fill guides; with history context the
  guides kept one point and the chart drew no band.
- Files: `backend/internal/pineruntime/{replay_cutoff.go,replay_cutoff_test.go,builtin_runtime_test.go}`,
  `.claude/skills/marketlens-lessons/references/series-and-drawings.md`.
- Production API checked after deploy; testing lesson for probing Replay playback added
  (`.claude/skills/marketlens-lessons/references/testing.md`).

### Feature - OANDA market data feed (2026-12-14)

- OANDA sidecar (v20 REST + pricing stream, token only in backend/.env) on the shared broker bridge;
  `/api/v1/oanda`, `OANDA:<NAME>` ids, opt-in with `OANDA_FEED_ENABLED`.
- Shared `bridge/feed_server.py` for non-MT5 sidecars (FXCM moved onto it).
- Removed the browser OANDA adapter and `NEXT_PUBLIC_OANDA_*` (token was exposed in the bundle).
- Files: `backend/bridge/{feed_server.py,oanda_stream/*,fxcm_stream/fxcm_server.py}`,
  `backend/cmd/api/main.go`, `backend/internal/config/config.go`, `run-backend-production.ps1`,
  `.env.example`, `backend/.env.example`, `frontend/.env.example`,
  `frontend/src/services/market-data/{backendFeeds.ts,MarketDataService.ts,HistoricalDataService.ts,symbols.ts}`,
  `frontend/src/services/security/contentSecurityPolicy.ts`, `frontend/tests/chart/backendFeeds.test.ts`.

### Fix - One-bar jolt after a quick 1m interval/symbol switch (2026-12-14)

- A data replacement at the live edge keeps the right offset (was: the old logical range restored a frame
  after Lightweight Charts painted the new bar, pulling the chart back one bar; the next switch jolted too).
- A new bar that arrives with the closing values of the previous one is appended instead of a full `setData`.
- An interval switch subscribes the new series before releasing the old one: the symbol stays streamed (no
  feed unsubscribe/subscribe) and keeps its newest tick, so a cached 1m window opens the new minute's bar at once.
- Files: `frontend/src/components/chart/{chartDataWindowPolicy.ts,PriceChart.tsx}`,
  `frontend/src/services/market-data/candleSeries.ts`, `frontend/src/store/marketDataStore.ts`,
  `frontend/src/services/market-data/providers/BackendFeedProvider.ts`,
  `frontend/tests/chart/{chartDataWindowPolicy,candleSeries,marketDataStoreSubscriptions,backendFeedIdleClose}.test.ts`.

### Fix - Indicator pane Maximize (2026-12-14)

- Maximizing a collapsed indicator pane draws it in full (was an empty pane); Restore collapses it again.
- A maximized pane hides the other panes completely (no 2 px candle strip or separator at its edges).
- Files: `frontend/src/components/chart/{chartMaximizedPane.ts,PriceChart.tsx,indicators/indicatorPaneLayout.ts}`,
  `frontend/tests/chart/chartMaximizedPane.test.ts`, `frontend/tests/browser/indicatorPaneOrder.spec.ts`.

### UI - Arrow marker sizes and line Add Alert (2026-12-14)

- Arrow marker: fixed head up to 90 px, proportional from 96 px (tradingview.com pixels).
- "Add Alert" on every Trendline / Arrow; an ended segment alerts on its continuation.
- Files: `frontend/src/components/chart/drawing/tools/plugins/ArrowTools.ts`,
  `frontend/src/components/chart/drawing/alerts/drawingAlertCapabilities.ts`, alert and shapes tests.

### UI - Geometric shapes vs tradingview.com (2026-12-14)

- Arrow is a Trendline with an arrow end (same dialog, Text tab, toolbar text colour).
- Arrow mark up/down and Arrow marker drawn as TradingView's filled glyphs with labels; TradingView
  colours, fonts, colour-only Style row and colour/text-colour toolbars.
- No line-style button on Circle, Ellipse, Rotated rectangle, Triangle, Arc.
- Files: `frontend/src/components/chart/drawing/tools/plugins/{ArrowTools,LineFamilyTools}.ts`,
  `frontend/src/types/drawingToolManifest.ts`, `frontend/src/components/chart/drawing/settings/{drawingSettingsSchema.ts,LineStyleSections.tsx}`,
  `frontend/src/components/chart/{ObjectSettingsDialog,DrawingSettingsToolbar}.tsx`,
  `frontend/tests/drawing/shapesTradingViewParity.test.ts`.

### UI - Fibonacci tools 1:1 with tradingview.com (2026-12-14)

- Sentence-case names in TradingView order (Fib channel third, Pitchfan last), Alt+F for Fib
  retracement, an icon per tool.
- "Use one color" recolours every level and guide line (no checkbox); Levels line width/style
  lists; Fib channel Extend select; Text checkbox; faded swatches on disabled rows.
- Floating toolbar: colour/width/style act on all fib lines, buttons per tool as on
  TradingView, no background button.
- Pitchfan rebuilt (rays through M +/- v(C-B)/2, median, bands) and listed.
- Drawing labels and axis badges group thousands; time badge "Mon 14 Dec '26 03:21".
- Files: `frontend/src/components/chart/drawing/tools/plugins/{fibGeometry,PitchfanTool,LevelFanTools,axisLabels}.ts`,
  `frontend/src/components/chart/drawing/settings/{FibStyleFields,DrawingSettingsFields}.tsx`,
  `frontend/src/components/chart/drawing/settings/{drawingSettingsSchema,toolbarStroke}.ts`,
  `frontend/src/components/chart/{DrawingSettingsToolbar,drawing/DrawingToolIcon}.tsx`,
  `frontend/src/types/{drawingToolManifest,fibLevels}.ts`, `frontend/src/app/globals.css`, tests, docs, lessons.

### UI - Trade workspace redesign (2026-12-14)

- Account header with Paper/Live badge and KPI strip (Balance, Equity, Open P/L, Return or
  Free margin / Margin level / Leverage), tabs with counts, flat account rail with status dots.
- Order ticket: symbol/price header, segmented order type, suffixed inputs, risk presets,
  segmented Risk basis / Lot mode, 2x2 summary, Sell/Buy buttons with bid/ask and spread.
- Positions table: larger rows, Long/Short pills, empty state with hotkeys. Readable font
  sizes in the copier panels; Vietnamese copy for the new labels.
- Simulator header now shows Balance = realized equity and Equity = balance + open P/L.
- Files: `frontend/src/components/trade/{TradeWorkspace,OrderTicket,PositionsTable,Mt5CommandLog,ExecutionModeSwitch,ContinuousCopierPanel,CopierGuidePanel}.tsx`,
  `frontend/src/i18n/documentLocalization.ts`, docs, lessons.

### Perf - parallel broker history reads on a shared worker pool (2026-12-14)

- `bridge/feed_workers.py`: priority worker pool shared by the sidecars (MT5 1 worker, FXCM
  `FXCM_HISTORY_WORKERS`=4 with one ForexConnect communicator per worker).
- Go `brokerfeed.Config.HistoryConcurrency`: the API sends as many history reads at once as
  the sidecar has workers (was 1). Bridge history request ids use an atomic counter; clock ids
  collided under parallel reads on Windows and left one request waiting 60 s.
- 30 FXCM instruments requested together: all fresh in 16.5 s instead of 30.2 s.
- Files: `backend/bridge/{feed_workers.py,test_feed_workers.py}`,
  `backend/bridge/{mt5_stream,fxcm_stream}/*`, `backend/internal/brokerfeed/{service.go,feed_name_test.go}`,
  `backend/internal/config/config.go`, `backend/cmd/api/main.go`, `backend/.env.example`, docs.

### Fix - FXCM share CFDs hidden from the catalog (2026-12-14)

- On production FXCM:GOOG.US hung on "Loading market data" with a 1,928.63 title price: the
  demo's share CFDs carry weekend quotes newer than (and far from) their history, Asian ones
  lag days, `.ext` ones have none. `FXCM_INCLUDE_SHARES` (default false) keeps InstrumentType
  8 out of the catalog; 124 instruments remain, all checked against their history.
- Files: `backend/bridge/fxcm_stream/{fxcm_server.py,test_fxcm_server.py,README.md}`,
  `backend/.env.example`, docs, lessons.

### Feature - FXCM sidecar subscribes every instrument (2026-12-14)

- `FXCM_SUBSCRIBE_ALL` (default true): after login the sidecar switches every disabled FXCM
  offer on (`SetSubscriptionStatus`, 50 per request) and logs in again once to load them; the
  catalog grows from 20 to 517 (forex, indices, commodities, bonds, metals, crypto, shares).
  New instruments trigger a debounced catalog resend; the SDK's off-main-thread warning is
  filtered. Same-currency CFDs (Bund EUR/EUR) are classified as non-forex in the frontend.
- Files: `backend/bridge/fxcm_stream/{fxcm_server.py,test_fxcm_server.py,README.md}`,
  `backend/.env.example`, `frontend/src/services/market-data/symbols.ts`,
  `frontend/tests/chart/backendFeeds.test.ts`, docs, lessons.

### Fix - FXCM history prices rounded to the instrument's digits (2026-12-14)

- Production returned float64 noise (`1.0887200000000001`) in FXCM bars; the sidecar now
  rounds bars and tick backfill to the offer's digits like live ticks.
- Files: `backend/bridge/fxcm_stream/{fxcm_server.py,test_fxcm_server.py}`, lessons, docs.

### Feature - FXCM market data on a broker feed shared by every broker (2026-12-14)

- `internal/mt5stream` became `internal/brokerfeed`: one Go service per broker sidecar
  (`Config.Feed`, `Label`), so the MT5 optimisations (candle cache, coverage, freshness
  proofs, single-flight reads, background refresh, forming bar, tick backfill) serve every
  broker. Replay reads `marketfeed` types.
- `bridge/feed_protocol.py`: the bridge protocol shared by the sidecars; the MT5 sidecar uses it.
- FXCM sidecar `bridge/fxcm_stream` (ForexConnect, Python 3.7, read-only): catalog of the
  account's subscribed offers, live bid/ask, bid OHLC history, 3m from 1m, Go-to, tick backfill.
- API `/api/v1/fxcm` (`FXCM_FEED_ENABLED`), router prefix `FXCM:`; production scripts start
  the sidecar when enabled (`FXCM_STREAM_PYTHON`).
- Frontend: `fxcm` feed (`FXCM:EURUSD`, exchange FXCM), data-driven `backendFeeds.ts`, broker
  catalog mapping shared by MT5 and FXCM, commodity paths classified before currency pairs.
  Removed the unimplemented `providers/FxcmProvider.ts` placeholder.
- Files: `backend/internal/brokerfeed/*` (moved), `backend/internal/{config,replay}/`,
  `backend/cmd/api/main.go`, `backend/bridge/{feed_protocol.py,mt5_stream/mt5_server.py,fxcm_stream/*}`,
  `backend/.env.example`, `build-production.ps1`, `run-backend-production.ps1`,
  `frontend/src/services/market-data/{backendFeeds.ts,symbols.ts,MarketDataService.ts}`,
  `frontend/src/types/marketData.ts`, `frontend/tests/chart/backendFeeds.test.ts`.

### Fix - MT5 history: a stale held tick no longer marks an old window fresh (2026-12-14)

- A symbol nobody streams kept its last tick in the API's memory; on Monday that Friday tick
  made cached windows ending on Friday answer `freshnessKnown: true, stale: false` with no
  refresh (EURUSDm 1m/15m/1H/4H on production). A held tick now counts only while its symbol
  streams on the current bridge connection and arrived after the symbol joined the stream;
  otherwise the bridge's freshness proof or a background refresh decides.
- Weekend gaps checked on production for 15 symbols and six timeframes: all correct.
- Files: `backend/internal/mt5stream/service.go`, `service_test.go`,
  `stream_subscription_test.go`.

### Perf - One paint per chart update, fewer chart renders (2026-12-12)

- Lightweight Charts 5.3 repaints every pane twice for a full update; option writes and series
  primitive updates that change nothing are skipped, and the trade markers plugin is attached
  only while Replay has markers. A tick or switch now paints once.
- A history refresh keeps the objects of unchanged candles, so the series gets the latest bar
  instead of a full rewrite of candles and indicators ~150 ms after the switch.
- Runs of one Pine `plot.style_linebr` output are drawn as one series with gaps (one oscillator
  went from 83 to 10 series).
- The drawing canvas repaints after a viewport event only while the time/price mapping moves.
- Price marker, bar countdown and Pine labels/tables update their own components; PriceChart
  renders 3-7 times per switch (was 15-20), pane buttons not at all.
- Production, 15 cached switches x 4 runs with the eight catalog indicators: longest frame per
  switch median 51-54 -> 17-18 ms, max 64-67 -> 55-71 ms.
- Files: `PriceChart.tsx`, `IndicatorLegend.tsx`, `indicatorPaneLayout.ts`,
  `indicatorOutputMerge.ts`, `plainDataEqual.ts`, `chartValueStore.ts`, Pine primitives,
  `referenceExtensionPrimitive.ts`, `CanvasRenderer.ts`, `DrawingLayer.tsx`, `TradeLevels.tsx`,
  `candleSeries.ts`, `marketDataStore.ts`, tests.

### Perf/Fix - Interval switch with all indicators, vertical line across panes (2026-12-12)

- An interval switch no longer removes and re-creates indicator series: outputs renamed per box
  (a Pine box per day or per gap) kept re-creating 84-241 series per switch. Series are reused
  by kind (line, histogram, baseline, band); surplus ones become emptied spares; Pine paint
  order is restored with `setSeriesOrder`.
- While a commit rewrites many series, the crosshair is held and put back once through the
  chart's own mousemove path (Lightweight Charts hit-tested the whole pane twice per write).
- Dev server, 15 cached switches with the eight catalog indicators: longest frame median
  120 -> 96 ms, p90 174 -> 128 ms, max 195 -> 132 ms; series created per switch 84-241 -> 0.
- Vertical line crosses the indicator panes down to the time scale like TradingView (manifest
  `spansPanes`); Crossline stays in the price pane (measured on tradingview.com).
- Measured on tradingview.com, kept as is: VWAP draws a vertical segment at each session
  reset; a Pine script with a label per day overlaps its labels on 1D.
- Files: `frontend/src/components/chart/{PriceChart.tsx,indicatorSeriesReuse.ts,chartCrosshairBatch.ts}`,
  `frontend/src/components/chart/drawing/{drawingRenderer.ts,tools/plugins/AxisLineTools.ts}`,
  `frontend/src/types/drawingToolManifest.ts`, tests `tests/chart/{indicatorSeriesReuse,chartCrosshairBatch}.test.ts`,
  `tests/drawing/drawingPaneClip.test.ts`, `tests/browser/chartViewportSync.spec.ts`.

### Fix - Live stress test: one feed socket, no blank interval switch, drawings stay in their pane (2026-12-12)

- The MT5/Binance stream socket stays open 10 s after its last symbol leaves: with an empty
  watchlist every symbol or interval switch had closed and reopened it (31 sockets in 20 switches).
- Interval picks (toolbar menu, typed interval, mobile bar) keep the current chart until the new
  interval's window and indicator results are ready, like symbol picks (first visit of 1H/4H/1D
  showed no candles for ~200-250 ms).
- Drawings are clipped to the price pane: with indicator panes below, Fib levels and position
  zones were drawn over the VSA pane.
- Files: `frontend/src/services/market-data/providers/BackendFeedProvider.ts`, `frontend/src/hooks/useChartSymbolSwitch.ts`, `frontend/src/components/{toolbar/TopToolbar.tsx,toolbar/QuickTimeframeSwitcher.tsx,mobile/MobileTimeframeBar.tsx,chart/ChartLayoutWorkspace.tsx}`, `frontend/src/components/chart/DrawingLayer.tsx`, `frontend/src/components/chart/drawing/{drawingRenderer.ts,renderer/CanvasRenderer.ts,renderer/renderMemo.ts,tools/plugins/axisLabels.ts}`, `frontend/tests/chart/backendFeedIdleClose.test.ts`, `frontend/tests/drawing/{drawingPaneClip,renderCulling}.test.ts`.

### Fix - No dropped frame while drawing right after the first click (2026-12-12)

- The alert AudioContext (~75 ms to create) waits until the user has stopped moving for 1 s,
  not only for an idle gap, so it never lands in the middle of a drawing.
- Files: `frontend/src/services/notifications/sound.ts`, `frontend/tests/ui/alertSoundUnlock.test.ts`.

### Fix - Symbol switch never blanks the chart or its indicator panes (2026-12-12)

- Any symbol pick (watchlist, Symbol Search, mobile) goes through one shared switch: the row is highlighted at once and keeps the current chart until the new
  symbol's window and every shown indicator's result are ready (any indicator; max 700 ms), then
  swaps candles and indicators in one frame.
- Cold windows take the streamed price in their forming bar (browser), and the MT5 API folds
  its newest tick into a forming bar served from its cache.
- Panes hidden by "Maximize pane" no longer leave their legend, labels or buttons on screen.
- Files: `frontend/src/hooks/useChartSymbolSwitch.ts`, `frontend/src/components/{watchlist/Watchlist.tsx,toolbar/SymbolSearch.tsx,mobile/MobileMarkets.tsx,mobile/MobileSymbolPicker.tsx}`, `frontend/src/services/market-data/{chartHistoryPrefetch.ts,MarketDataService.ts}`, `frontend/src/services/{indicatorRuntimeCache.ts,indicatorRuntimePolicy.ts}`, `frontend/src/hooks/useMarketData.ts`, `frontend/src/components/chart/{PriceChart.tsx,ChartLayoutWorkspace.tsx}`, `frontend/tests/chart/{indicatorRuntimePrepare,feedLiveCandles}.test.ts`, `frontend/tests/browser/indicatorPaneOrder.spec.ts`, `backend/internal/mt5stream/{forming_bar.go,forming_bar_test.go,service.go}`.

### Fix - Quick symbol switching without flicker; smoother first drawing click (2026-12-11)

- Watchlist rows prefetch the chart history on hover (80 ms), on press and for the next rows
  on arrow keys, so a first visit no longer shows an empty chart for ~300 ms.
- The market-change viewport reset runs in a microtask after commit instead of a rAF, so the
  first frame of a new symbol is already at the right range; the viewport version bump is
  committed with `flushSync`, so HTML overlays (price label, text buttons, navigation) move
  in the same frame as the canvas.
- A symbol shown from the cache replays ticks received while it was off screen before it
  paints (no stale close then jump).
- The alert AudioContext is created in idle time (~82 ms hitch on the first click removed);
  the legend change text uses a cached number formatter.
- Files: `frontend/src/components/chart/{afterCommit.ts,PriceChart.tsx,chartLegendFormat.ts}`, `frontend/src/hooks/useMarketData.ts`, `frontend/src/services/market-data/{MarketDataService.ts,chartHistoryPrefetch.ts}`, `frontend/src/components/watchlist/Watchlist.tsx`, `frontend/src/services/notifications/sound.ts`, `frontend/tests/chart/afterCommit.test.ts`.

### Fix - A watchlist deleted on another device is dropped on 404 (2026-12-11)

- A list write or active-list switch that answers 404 drops the list at once (with the writes
  queued for it), makes the first list active when it was the active one (as the server does)
  and shows "Watchlist deleted on another device" instead of "Watchlist sync failed".
- Files: `frontend/src/store/{watchlistStore.ts,watchlistLayoutVersion.ts}`, `frontend/tests/watchlist/watchlistLayoutVersion.test.ts`.

### Fix - Deleting a watchlist changed on another device refused with 409 (2026-12-11)

- Backend: `DELETE /watchlists/:id?baseVersion=N` deletes only that version; an older one
  returns 409 `watchlist_layout_conflict` with the stored list. Without it, deletes as before.
  `Store.Delete` takes `baseVersion *int64`.
- Frontend: delete runs in the list's write queue with its version (`writeListAtVersion`); on
  409 the list goes back where it was with a toast, and the active-list switch is not sent.
- Files: `backend/internal/watchlists/{model.go,repo.go,handler.go,handler_test.go,repo_integration_test.go}`, `backend/docs/API.md`, `frontend/src/store/watchlistStore.ts`, `frontend/src/services/api/resources/watchlistsApi.ts`.

### Fix - Stale rename/sort/sharing refused with 409 too (2026-12-11)

- Backend: `PATCH /watchlists/:id` accepts `baseVersion`; an older one returns the same 409
  `watchlist_layout_conflict` with the stored list, a matching one applies and bumps
  `layoutVersion`. Without it (older clients) PATCH works as before (no check, no bump).
  `Store.Update` now takes a `WatchlistPatch`.
- Frontend: rename, sharing and sort go through the same per-list queue as layout writes
  (`writeListAtVersion`) with `baseVersion`, so a page never conflicts with itself and a stale
  page shows the stored list with the toast.
- Files: `backend/internal/watchlists/{model.go,repo.go,handler.go,handler_test.go,repo_integration_test.go}`, `backend/docs/API.md`, `frontend/src/store/{watchlistStore.ts,watchlistLayoutVersion.ts}`, `frontend/src/services/api/resources/watchlistsApi.ts`.

### Fix - Stale watchlist layout writes refused with 409 (2026-12-11)

- Backend: `watchlists.layout_version` (migration 0045), returned as `layoutVersion` and bumped
  by every layout replace and symbol add/remove. `PUT /watchlists/:id/layout` accepts
  `baseVersion`; an older one returns 409 `watchlist_layout_conflict` with the stored list.
  Requests without `baseVersion` behave as before.
- Frontend: remembers each list's `layoutVersion` (bootstrap, refresh, create, every layout
  write) and sends it as `baseVersion`. On 409 it shows the stored list with a warning toast
  and drops layout writes that were queued before the conflict.
- Files: `backend/migrations/0045_watchlist_layout_version.{up,down}.sql`, `backend/internal/watchlists/{model.go,repo.go,handler.go,handler_test.go,repo_integration_test.go}`, `backend/docs/API.md`, `frontend/src/store/{watchlistStore.ts,watchlistLayoutVersion.ts}`, `frontend/src/services/api/resources/watchlistsApi.ts`, `frontend/tests/watchlist/watchlistLayoutVersion.test.ts`.

### Fix - Watchlist sections and edits synced across devices (2026-12-11)

- An open page re-reads its watchlists from the server when it becomes visible or focused
  and every 30 s while visible, and applies them only when they differ from the screen and
  no local write ran during the read. Sections made on one computer now show on the other
  without F5, and a stale tab no longer writes its old layout over them.
- Files: `frontend/src/store/{watchlistStore.ts,watchlistRemoteRefresh.ts}`, `frontend/src/hooks/useWatchlistRemoteRefresh.ts`, `frontend/src/components/layout/GlobalRuntime.tsx`, `frontend/src/services/api/resources/watchlistsApi.ts`, `frontend/tests/watchlist/watchlistRemoteRefresh.test.ts`.

### Performance - Chart history with the page after F5; indicator warm-up on the server (2026-12-11)

- The active chart's history is read as soon as the symbol catalog answers (from the last
  active symbol/interval kept in localStorage), instead of after `/sync/bootstrap`; the chart
  joins that read or paints it from the store when the workspace selects the same series.
- Backend: indicator requests may send `historyContextBars`; the runtime prepends the older
  bars from the feed and answers only for the posted bars. The browser now posts only the
  chart bars with `historyContextBars` and no longer downloads `history limit=5000`:
  same values, ~88 KB up / ~84 KB down per update instead of ~490 / ~450-730 KB.
- Removed `frontend/src/services/indicatorWarmupCandles.ts` and its test.
- Files: `frontend/src/services/market-data/{chartBootSelection.ts,chartHistoryPrefetch.ts}`, `frontend/src/hooks/{useChartHistoryPrefetch.ts,useMarketData.ts}`, `frontend/src/components/layout/GlobalRuntime.tsx`, `frontend/tests/chart/chartBootSelection.test.ts`, `frontend/src/services/{indicatorRuntimeCache.ts,indicatorRuntimeBatcher.ts,indicatorRuntimePolicy.ts,api/resources/indicatorRuntimeApi.ts}`, `frontend/tests/architecture/pineIndicatorBoundary.test.ts`, `backend/internal/pineruntime/{history_context.go,history_context_test.go,handler.go,models.go}`.

### Performance - BTCUSDT.P price as early as MT5 after F5 (2026-12-11)

- The browser handshakes one WebSocket per host at a time, so the second feed stream (Binance
  Futures behind MT5) opened ~150 ms late. A feed whose socket is queued reads its cached
  quotes once over REST `/<feed>/ticks` meanwhile; the stream snapshot follows as before.
  Production: BTC quote ~65 ms after its socket starts (was ~330 ms), ahead of MT5.
- Each feed stream marks its first connect/open/snapshot/tick/quote/cached-quotes
  (`marketlens:feed:<feed>:<stage>` User Timing) for load measurements.
- Files: `frontend/src/services/market-data/providers/{BackendFeedProvider.ts,streamHandshakes.ts}`, `frontend/tests/watchlist/streamHandshakes.test.ts`.

### Feature - Left toolbar Cursors and Forecasting menus like TradingView (2026-12-11)

- Cursors menu: Cross, Horizontal cursor, Vertical cursor, Dot, Arrow, Demonstration, Magic,
  Eraser, plus the "Values tooltip on long press" switch (holding the mouse still 0.5 s shows
  Open/High/Low/Close/Change/Vol beside the pointer). Each cursor sets TradingView's crosshair
  lines, axis labels and pointer image; the pane cursor now really shows (it was set on a
  pointer-events:none layer). Demonstration: red spot, Alt+drag strokes that fade over 4 s,
  dismissible hint; the crosshair stays on the pointer while a stroke is drawn.
- Forecasting and measurement tools: Long/Short position joined the group (TV order and
  sections FORECASTING / VOLUME-BASED / MEASURERS), new icons. All flyouts: TV group names,
  40px rows, selected plate, ★ and "?" on hover, no shortcut column.
- Files: `frontend/src/types/drawingToolManifest.ts`, `frontend/src/components/toolbar/DrawingToolbar.tsx`, `frontend/src/components/chart/drawing/{CursorModeOverlay.tsx,cursorPointer.ts,DrawingToolIcon.tsx,settings/drawingToolPreferences.ts}`, `frontend/src/components/chart/{LongPressValuesTooltip.tsx,valuesTooltip.ts,DrawingLayer.tsx,PriceChart.tsx}`, `frontend/src/store/chartStore.ts`, `frontend/src/i18n/localization.ts`, `frontend/src/app/globals.css`, `frontend/tests/chart/cursorModes.test.ts`, `frontend/tests/drawing/{tradingViewRequestedCatalogParity,drawingToolPreferences}.test.ts`, toolbar Playwright specs.

### Performance - Watchlist rows before sign-in finishes; faster /auth/session (2026-12-11)

- The signed-in watchlist paints at page load from a read-only copy of the last server
  answer (localStorage, per Firebase uid) and starts its price stream, instead of waiting
  ~0.9 s for Firebase, `/auth/session` and `/sync/bootstrap`. Nothing is synced to the
  server from the copy; the bootstrap answer replaces it; no account, another account or
  sign-out drops it. Quote subscriptions retry once the symbol catalog answers.
- Backend: `/auth/session` reuses a valid access cookie of the token's user after a local
  ID-token check, skipping Firebase's revocation round trip (~350 ms) on every page load.
  Every other path keeps the revocation check. Checked on production: `/auth/session`
  131-148 ms (was ~466), watchlist prices ~320 ms after JS start (was ~1.1 s).
- Files: `frontend/src/store/watchlistBootCache.ts`, `frontend/src/store/watchlistStore.ts`,
  `frontend/src/hooks/useWorkspaceBootstrap.ts`, `frontend/src/hooks/useMarketDataBootstrap.ts`,
  `frontend/src/hooks/useStoreHydration.ts`, `frontend/tests/watchlist/watchlistBootCache.test.ts`,
  `backend/internal/auth/{firebase,verify,service}.go` + tests, lessons, ARCHITECTURE.

### Performance - Watchlist shows prices right after F5 (2026-12-11)

- Watchlist rows no longer wait ~1 s at "—" after a reload or after adding a symbol. The
  1 s row refresh (TradingView's pace for ticks) started counting from the empty first
  render, so the stream snapshot was held back ~900 ms. The first price and the daily
  change filling in now show at once; ticks keep the 1 s pace.
- Files: `frontend/src/components/watchlist/Watchlist.tsx`,
  `frontend/src/components/watchlist/quoteRefresh.ts`,
  `frontend/tests/watchlist/quoteRefresh.test.ts`, lessons. Checked on production: prices
  160-190 ms after the rows (before ~975 ms).

### Performance - Indicators browser opens and filters without flicker (2026-12-11)

- The Store list no longer disappears behind "Loading public indicators..." on every open
  and keystroke, and the first open no longer flashes "No indicators found.". Backend
  answers are cached per query and refreshed in the background; rows of the previous query
  stay dimmed until the new answer arrives. Filtering stays on the backend.
- Files: `frontend/src/components/toolbar/IndicatorMenu.tsx`,
  `frontend/src/services/indicatorDefinitions.ts`,
  `frontend/tests/browser/desktopOverlayRegression.spec.ts`, lessons. Checked on production.

### Fixed - US market holidays and early closes in stock daily change (2026-12-11)

- Stock Chg% no longer rolls on NYSE holidays (it showed ~0% all day) and measures from the
  13:00 New York close after an early-close day. Rule-based NYSE calendar in
  `usMarketCalendar.ts`, equal to the NYSE 2026-2028 holiday and early-closing calendar.
- Files: `frontend/src/services/market-data/{usMarketCalendar.ts,dailyChange.ts}`,
  `frontend/tests/watchlist/{usMarketCalendar,dailyChange}.test.ts`, lessons.

### Fixed - US stock daily change measured from the regular 16:00 New York close (2026-12-11)

- MT5 stocks (all USD listings) take the previous close from the regular 16:00 New York
  close and keep it until the next weekday 09:30 open, like TradingView's Chg. Exness trades
  them in extended hours, so the D1 close (~19:00 New York) gave AAPLm -0.10% against
  TradingView's -3.08%; now -3.40% (TradingView's -3.08% plus the -0.38% pre-market move in
  our live price). Non-USD stocks would keep D1.
- Files: `frontend/src/services/market-data/{dailyChange.ts,MarketDataService.ts}`,
  `frontend/tests/watchlist/dailyChange.test.ts`, lessons.

### Fixed - Index and commodity daily change measured from 17:00 New York (2026-12-11)

- MT5 indices (US30, USTEC, US500, DE30, UK100, JP225, HK50, AUS200, FR40, STOXX50, IN50 and
  the `_x10`/`_x100` contracts) and commodities now use the 17:00 New York close too, like
  TradingView's OANDA / Pepperstone CFDs and TVC:USOIL (measured with TradingView's scanner).
  Exness pauses these CFDs 17:00-18:00 New York, so the close is the last price before the
  pause. Crypto keeps the UTC D1 close (TradingView's crypto day is UTC; checked on
  production: BTCUSDm -0.64%, TradingView exchanges -0.62..-0.71%). Stocks unchanged.
- Files: `frontend/src/services/market-data/{dailyChange.ts,MarketDataService.ts}`,
  `frontend/tests/watchlist/dailyChange.test.ts`, lessons.

### Fixed - Forex/metal daily change measured from 17:00 New York (2026-12-11)

- Chg / Chg% (watchlist, tab title, mobile list) of MT5 forex and metals now uses the
  close at 17:00 New York (TradingView's trading day, DST-aware) read from H1 bars, not the
  Exness D1 close at 00:00 UTC. EURAUDm showed +0.11% against TradingView's +0.27%: the
  midnight close was 1.65744, the 17:00 New York close 1.65467 (now +0.28%). Crypto,
  indices, stocks and commodities keep the D1 close.
- Files: `frontend/src/services/market-data/{dailyChange.ts,MarketDataService.ts}`,
  `frontend/tests/watchlist/dailyChange.test.ts`, lessons.

### Performance - Symbol Search opens and filters without lag (2026-12-11)

- The dialog mounted all ~2000 catalog rows on open and on every keystroke. It now mounts
  only the rows in view (virtual list, memoised rows, search keys built once). Measured on
  the dev build: open 390-556 ms -> 13-20 ms, a keystroke 216-488 ms -> 7-11 ms, DOM 18.6k
  -> 170 nodes. Same dialog for the watchlist "Add symbol". Checked on production: open
  7-15 ms, a keystroke 2-6 ms.
- Files: `frontend/src/components/toolbar/SymbolSearch.tsx`,
  `frontend/tests/browser/desktopOverlayRegression.spec.ts`, lessons.

### Fixed - Per-bar fill colours survive the saved Style colour (2026-12-11)

- A Pine script added through the editor stores bar 0's fill colour in its Style values; a
  fill coloured per bar was then painted in that one colour. The Style colour now replaces
  only a one-colour fill, as for plots (both engines).
- Files: `backend/internal/pineruntime/{compiler.go,stateful_runtime.go,fill_band_test.go}`.

### Fixed - Pine plot display flags like TradingView (2026-12-11)

- A plot without `display.pane` is no longer drawn, one without `display.price_scale` has
  no price label, and one with neither (`display.none`, status line only) no longer moves
  the pane scale. fill() between hidden plots still paints. Both engines.
- Files: `backend/internal/pineruntime/{pine_display.go,compiler.go,models.go,stateful_eval.go,stateful_runtime.go}`, `frontend/src/components/chart/PriceChart.tsx`, `frontend/src/types/indicators.ts`, tests.

### Fixed - fill(plot, plot) band stays in the pane autoscale (2026-12-11)

- Both band edges count in the pane autoscale, so a band whose second plot is hidden in the
  Style tab no longer runs past the pane edge.
- Files: `frontend/src/components/chart/pineBandFillPrimitive.ts`, `frontend/tests/chart/pineBandFill.test.ts`.

### Fixed - Pine fill(plot, plot) bands and color.rgb() like TradingView (2026-12-11)

- fill(plot1, plot2) paints the area between both plots on both engines: straight edges
  between bar centres, each segment in the colour of its right bar, no area across na bars,
  a quarter-bar stub in the na bar's colour before a gap (measured on tradingview.com).
  Before, the vector engine refused plot fills and the stateful VM drew nothing for plots
  that move.
- The vector engine resolves `color.rgb()` (also per bar); before, those plots fell back
  to the default palette.
- Files: `backend/internal/pineruntime/{fill_band.go,compiler.go,expression.go,schema.go,models.go,stateful_runtime.go}`, `frontend/src/components/chart/{pineBandFillPrimitive.ts,PriceChart.tsx}`, `frontend/src/services/indicatorSeriesWritePlan.ts`, `frontend/src/types/indicators.ts`, tests.

### Fixed - Pine fill / plot / hline layer order like TradingView (2026-12-11)

- Pine outputs paint as fills, then plots, then hlines on both runtime engines, whatever the
  call order (measured on tradingview.com). Before, the vector engine drew hlines under the
  plots and the stateful VM drew fills over the plots.
- Files: `backend/internal/pineruntime/compiler.go`, `stateful_runtime.go`, `layer_order_test.go`.

### Changed - Drawing dialog number boxes like TradingView (2026-12-11)

- Coordinates (price, bar index, price offset, angle) and Visibility (from / to) boxes are the
  100x34 chevron field: prices show the symbol precision and step one tick, bars and interval
  bounds step by 1; leaving a box unchanged commits nothing (a rounded display never moves
  the stored price). The 22 px chevron slot is always reserved (text box stays 70 px).
- Visibility: the dialog widens from 380 to 453 px on that tab (position dialog 400 -> 453),
  rows at x 20 / 116 / 225 / 333, slider 100x10 #303030 track, #dbdbdb span between 12 px
  black pointers with a 2 px white border.
- Typed Visibility bounds stay as typed (Minutes 2-58) instead of snapping to the chart's
  intervals: `intervalVisibility.ranges` keeps the rows, `timeframes` still decides drawing;
  old drawings without `ranges` read as before.
- Files: `frontend/src/components/ui/TvNumberInput.tsx`, `chart/drawing/settings/DrawingCoordinatesFields.tsx`, `DrawingCoordinateExtraField.tsx`, `DrawingIntervalVisibilityFields.tsx`, `chart/drawing/visibility/drawingIntervalVisibility.ts`, `types/drawing.ts`, `chart/ObjectSettingsDialog.tsx`, `chart/PositionSettingsDialog.tsx`, `app/globals.css`, `tests/drawing/drawingIntervalVisibility.test.ts`, `tests/browser/drawingInteractions.spec.ts`, `tests/browser/mobileOverlayResponsive.spec.ts`.

### Added - Binance Futures: USDⓈ-M perpetuals (2026-12-11)

- `/api/v1/binance-futures/*` (same contract as `/mt5` and `/binance`) serves Binance USDⓈ-M
  perpetual contracts (`PERPETUAL` + `TRADIFI_PERPETUAL`, USDT/USDC) from `fapi.binance.com` and
  `wss://fstream.binance.com/market/stream`. Same `binancestream` code as spot, parameterised by
  `Market`; `marketfeed.Route` matches prefix and suffix. New env `BINANCE_FUTURES_*`.
- Frontend: feed `binance-futures`, ids `BINANCE:<PAIR>.P` shown `BTCUSDT.P`, tag Perpetual;
  alerts, Replay and Pine route to it.
- Fixed: broker-variant matching treated `.P` as a broker suffix (perpetual could use spot
  quotes/ticks); notification deep links rejected `BINANCE:` ids.
- Files: `backend/internal/binancestream/market.go` (new), `service.go`, `rest.go`, `stream.go`,
  `history.go`, `trades.go`, `handler.go`, `service_test.go`; `backend/internal/marketfeed/router.go`,
  `router_test.go`; `backend/internal/config/config.go`; `backend/cmd/api/main.go`;
  `backend/docs/API.md`, `CONFIGURATION.md`; `frontend/src/services/market-data/backendFeeds.ts`,
  `symbols.ts`, `symbolAliases.ts`, `MarketDataService.ts`; `frontend/src/services/exchange.ts`,
  `notifications/deepLink.ts`; `frontend/src/types/marketData.ts`; `frontend/tests/chart/backendFeeds.test.ts`,
  `tests/alerts/notificationDeepLink.test.ts`.

### Changed - Indicator Style parity: stateful VM, chevron number field, markers (2026-12-11)

- Scripts run by the stateful Pine VM obey the Style tab like the vector compiler: plot
  colour (uniform colours only), width, line style, plot type, Price line, visibility, hline
  colour/width/style/level (fills follow the moved level) and fill colour. Style keys come from
  a parse-order call sequence (`plot:N`, `hline:<var>`, `fill:N`).
- Number inputs in the indicator dialog and the hline level box are TradingView's ui-lib
  number field: 22x14 Increase/Decrease chevrons shown on hover/focus, ±step on click and
  Arrow keys, #303030 border, #707070 hover, 2px #2962ff focus ring.
- Price line switch: TradingView's measured track/knob colours, hover and pressed states.
- Plot markers measured on tradingview.com: diamonds 9/14/17/20 px at width 1-4, crosses
  3w arms w thick, circles 2w+1; step lines on whole pixels (odd widths no longer blurred).
- Files: `backend/internal/pineruntime/stateful_style.go` (new), `stateful_parser.go`, `stateful_eval.go`, `stateful_runtime.go`, `plot_style_test.go`; `frontend/src/components/ui/TvNumberInput.tsx` + `tvNumberStep.ts` (new), `IndicatorSettingsDialog.tsx`, `chart/pinePlotLinePrimitive.ts`, `app/globals.css`, `tests/chart/pinePlotLine.test.ts`, `tests/ui/tvNumberStep.test.ts`, `tests/browser/indicatorStyleSettings.spec.ts`.

### Fixed - Binance live check: Spot tag and per-feed catalog outage (2026-12-11)

- Binance pairs are tagged "Spot" (were "Perpetual") in symbol search and the symbol button.
- MT5 catalog down while Binance answers: the MT5 chart shows "Market data unavailable", a new
  profile waits for MT5 instead of opening the first Binance pair, the fallback without MT5 is
  BINANCE:BTCUSDT, and each failed feed toasts once ("MT5 symbol catalog failed").
- Files: `frontend/src/services/exchange.ts`, `frontend/src/store/marketSymbolStore.ts`,
  `frontend/src/hooks/useMarketData.ts`, `frontend/src/components/chart/InvalidSymbolNotice.tsx`,
  `frontend/src/components/toolbar/SymbolSearch.tsx`, `frontend/src/components/mobile/MobileSymbolPicker.tsx`,
  `frontend/tests/chart/backendFeeds.test.ts`, lessons (data-and-backend, testing)

### Added - Indicator plot-type menu and hline level box like TradingView (2026-12-11)

- Plot rows: 34x34 plot-type menu (Line, Line with breaks, Step line, Step line with breaks,
  Step line with diamonds, Histogram, Cross, Area, Area with breaks, Columns, Circles) with a
  "Price line" switch; hline rows: 100x34 level box. The Go runtime applies them; the chart
  paints each type and the dotted price line, histogram / area keep 0 in the autoscale.
- Files: `backend/internal/pineruntime/plot_style.go` (+test), `schema.go`, `compiler.go`, `models.go`, `stateful_runtime.go`, `frontend/src/components/toolbar/IndicatorPlotTypeSelect.tsx`, `IndicatorSettingsDialog.tsx`, `frontend/src/components/ui/TvSelect.tsx`, `frontend/src/components/chart/pinePlotLinePrimitive.ts`, `PriceChart.tsx`, `frontend/src/app/globals.css`, types, tests

### Changed - Indicator settings Style tab like TradingView (2026-12-11)

- Plot and hline rows have one 75x34 "Color" button (swatch + line sample); its picker sets
  colour, opacity, Thickness and Line style and stays open. Fills have a 34x34 "Color" button.
- Rows are one run 50px apart with controls 222px from the dialog edge (Precision too); the
  Plots / Horizontal lines / Fills headings are gone. Input colour buttons are named "Color".
- Files: `frontend/src/components/toolbar/IndicatorSettingsDialog.tsx`, `indicatorStyleLine.ts`, `frontend/src/app/globals.css`, tests (`tests/ui/indicatorStyleLine.test.ts`, `tests/browser/indicatorStyleSettings.spec.ts`)

### Changed - Colour picker labels and behaviour like TradingView (2026-12-11)

- Dialog pickers stay open after a pick (Add returns to the palette); toolbar pickers close.
- Custom colours are named "Custom color N, #hex" and can be removed with right-click.
- Opacity % is a text field applied live; hex Add is never disabled, Enter does nothing.
- Dialog colour buttons are named "Color"; toolbar buttons use TradingView's names; width and
  style menus are TradingView's glass menus; Escape on a toolbar menu keeps the selection.
- Fixed CI: backend files from unrelated unfinished work were reverted on master (c8f61c0).
- Files: `frontend/src/components/ui/ColorPicker.tsx`, `frontend/src/components/chart/DrawingSettingsToolbar.tsx`, `ObjectSettingsDialog.tsx`, `frontend/src/app/globals.css`, `frontend/src/i18n/documentLocalization.ts`, tests (`drawingInteractions.spec.ts`, `mobileOverlayResponsive.spec.ts`, `mobileDrawing.spec.ts`)

### Added - Binance market data through the Go API, one pipeline with MT5 (2026-12-11)

- Backend: shared `internal/marketfeed` (types, tick hub, HTTP/WS handler, candle and coverage
  helpers, prefix router) used by `mt5stream` and the new `binancestream` (`/api/v1/binance/*`:
  catalog, klines history with kline-stream cache, aggTrade ticks coalesced per 100 ms,
  reconnect backfill, Retry-After back-off). Alerts, replay and Pine `request.security` route
  `BINANCE:` symbols to Binance. New env: `BINANCE_FEED_ENABLED`, `BINANCE_REST_URL`,
  `BINANCE_STREAM_URL`, `BINANCE_QUOTE_ASSETS`.
- Frontend: Binance symbols (`BINANCE:BTCUSDT`, shown as BTCUSDT on BINANCE) load with the MT5
  catalog and use the same provider, history loaders, forming bar, freshness and daily change;
  the browser no longer calls Binance directly (old provider and CSP hosts removed). MT5-only
  module names became feed-neutral (`formingBar`, `latestBars`, `latestWindowLoader`,
  `historyFreshness`, `marketFeedApi`, `BackendFeedProvider`, ...).
- Files: `backend/internal/{marketfeed,binancestream,mt5stream,config,httpserver,alertworker}`,
  `backend/cmd/api`, `frontend/src/services/market-data/*`, `frontend/src/store/marketSymbolStore.ts`,
  `frontend/src/hooks/{useMarketData,useMarketSymbolCatalog}.ts`, `frontend/src/server/pushAlertEvaluator.ts`

### Changed - Colour picker and dialog colour buttons like TradingView (2026-12-11)

- Picker measured on tradingview.com: ring instead of check mark, TradingView swatch names,
  custom colours before "+", TradingView Opacity slider and % box, glass card from the
  toolbar and solid card flush under dialog buttons.
- Dialog colour buttons: TradingView's 34px button with a checker swatch; colour + line rows
  are one button whose picker adds Thickness (1-4px) and Line style; unticked rows disabled.
- Escape in a picker closes only the picker.
- Files: `frontend/src/components/ui/{ColorPicker.tsx,colorPickerModel.ts}`, `frontend/src/app/globals.css`, `drawing/settings/{DrawingSettingsFields,FibStyleFields,LineStyleSections,MeasureStyleFields}.tsx`, `ObjectSettingsDialog.tsx`, `PositionSettingsDialog.tsx`, tests (`colorPickerModel.test.ts`, `drawingInteractions.spec.ts`, `mobileOverlayResponsive.spec.ts`)

### Changed - Drawing "No fill" replaced by TradingView's Background checkbox (2026-12-11)

- Colour pickers have no "No fill" swatch any more (TradingView has none). Shapes turn their
  body off with the dialog's Background checkbox, which keeps the colour and opacity, hides
  the toolbar fill button and becomes the tool default for the next drawing.
- Callout, table and pattern bodies respect Background off; old "No fill" shapes load as
  Background off with the tool's default colour (same picture).
- A second click on an open toolbar colour/menu button closes it, like TradingView.
- Files: `frontend/src/components/ui/ColorPicker.tsx`, `DrawingSettingsToolbar.tsx`,
  `ObjectSettingsDialog.tsx`, `drawing/settings/DrawingSettingsFields.tsx`,
  `drawing/tools/plugins/{shared,AnnotationTools,ProjectionRichTools,LabeledPatternTools}.ts`,
  `drawing/persistence/drawingCodec.ts`, tests (`drawingCodec`, `shapeBackground`,
  `drawingInteractions.spec.ts`, `mobileDrawing.spec.ts`)

### Fixed - Toolbar colours become the tool's style for the next drawing, like TradingView (2026-12-11)

- Measured on the TradingView charting library: picking a swatch keeps the fill opacity
  (20% stays 20%), and a new rectangle is drawn with the line colour and fill opacity last
  picked on the floating toolbar (line #FFA726 + fill 75% carried over). MarketLens only saved
  tool defaults from the settings dialog, so the next rectangle went back to purple 20%.
- The floating toolbar now saves the tool defaults on every style change (line, fill, opacity,
  text colour, width, style, font size).
- Tests: Playwright picker spec checks the next rectangle; two drawing specs scope the "More"
  button to the drawing toolbar (legend rows also have "More"); the mobile Rectangle spec taps
  below the indicator legend.
- Files: `frontend/src/components/chart/DrawingSettingsToolbar.tsx`,
  `frontend/tests/browser/drawingInteractions.spec.ts`, `frontend/tests/browser/mobileDrawing.spec.ts`

### Tests - Short position checked against TradingView (2026-12-11)

- Short labels measured on the TradingView charting library match MarketLens (stop above,
  target below, middle label into the larger zone on a narrow box); new layout test.
- Files: `frontend/tests/drawing/drawingPaneClip.test.ts`

### Fixed - Long/Short Qty, PnL and narrow-box labels from TradingView's source (2026-12-11)

- Qty follows TradingView's `_roundQty` (charting library risk-reward chunk): QTY precision
  "Default" floors to whole units, crypto keeps 3 decimals; a chosen precision rounds.
- PnL printed with the symbol's price precision (TradingView's series formatter), tick offsets
  grouped ("7,000").
- Labels wider than the box: target/stop labels step 14 px further out and the middle label
  moves into the larger zone (TradingView `_createLabelsRenderers`), so a close stop stays visible.
- `DrawingMarketContext.assetClass` from the symbol catalog.
- Files: `frontend/src/components/chart/drawing/tools/{positionRenderer.ts,positionMetrics.ts}`,
  `frontend/src/components/chart/drawing/drawingRenderer.ts`,
  `frontend/src/components/chart/{DrawingLayer.tsx,DrawingPreviewLayer.tsx}`, tests
  `frontend/tests/position/positionMetrics.test.ts`, `frontend/tests/drawing/drawingPaneClip.test.ts`

### Fixed - Long/Short labels and line colour like TradingView (2026-12-11)

- The PnL / Qty / ratio label is centred on the entry line (it sat under the entry and hid a
  stop a few ticks away). Numbers as TradingView prints them: no digit grouping, prices in
  the symbol's full precision ("0.00080", axis badges too), percent with 3 decimals, PnL
  with 2 ("Open PnL: 0.00"), amounts up to 2.
- Long/Short saved before 2026-12-03 carried the global blue (#2962ff) as `color`; since that
  field became the "Lines" colour they drew a blue entry line. The codec resets that legacy
  shape (`positionStats` without `positionInfoBlocks`) to #808080 and re-saves it.
- Files: `frontend/src/components/chart/drawing/tools/{positionRenderer.ts,positionMetrics.ts}`,
  `frontend/src/components/chart/drawing/persistence/drawingCodec.ts`, tests
  `frontend/tests/drawing/{drawingCodec,drawingPaneClip}.test.ts`,
  `frontend/tests/position/positionMetrics.test.ts`

### Changed - alert line menu like TradingView (2026-12-11)

- Alert line right-click menu rebuilt from a tradingview.com measurement: glass card, no title
  row, Pause/Restart · Edit… · Clone · Delete, separator, "Alert lines" checkbox and "Change
  alerts color…". New `tv-menu-glass` chrome, `CirclePlay` icon, colour picker
  `anchorPoint`, chart setting `alertLineDisplay`.
- Files: `frontend/src/components/chart/{AlertContextMenu.tsx,AlertOverlay.tsx,alertLinePrimitive.ts,alertLineDisplay.ts}`,
  `frontend/src/store/chartStore.ts`, `frontend/src/components/ui/{ColorPicker.tsx,icons.tsx}`,
  `frontend/src/app/globals.css`, `frontend/tests/browser/alertLineMenu.spec.ts`,
  `frontend/tests/alerts/alertLinePrimitive.test.ts`

### Added - left price axis for a second indicator in a pane, like TradingView (2026-12-10)

- The second indicator of a pane, and the first pane indicator moved into the price pane,
  get the left price axis (TradingView L1R1): one left axis column for every pane (empty
  where unused), the indicator's last value and the crosshair labelled on it; a third one
  still gets a scale without axis (Lightweight Charts has one axis per side).
- Overlays start after the left axis: the price-pane frame (drawings, alerts, trade levels,
  replay selection, legends), Pine label/table frames, pane legends, the series legend
  (`--chart-plot-left`), the context-menu time, the "Go to" chip and the zoom limit.
- Dragging the left axis scales it like the right axis; Reset resets both.
- A pane indicator moved into the price pane is listed after the indicators already there.
- Files: `frontend/src/components/chart/PriceChart.tsx`, `indicators/indicatorPaneLayout.ts`,
  `chartRegistry.ts` (`chartPlotLeft`), `chartPriceScalePan.ts`, `chartZoomLimits.ts`,
  `ChartArea.tsx`, `ChartLayoutWorkspace.tsx`, `ChartTimeToolbar.tsx`,
  `chartInteractionTestHarness.ts`; tests `indicatorPaneLayout.test.ts`,
  `chartPriceScalePan.test.ts`, `chartZoomLimits.test.ts`, `indicatorPaneOrder.spec.ts`

### Fixed - Pine labels and tables drawn in their indicator's pane (2026-12-10)

- Pine labels and tables were drawn only for overlays on the price pane: an overlay moved to
  its own pane (Move to) lost them, and pane indicators never had them. Each indicator's
  labels/tables are now drawn in its own pane (clipped to it), labels projected on the
  indicator's scale; hidden while the pane is collapsed.
- Files: `frontend/src/components/chart/PriceChart.tsx`;
  `frontend/tests/browser/indicatorPaneOrder.spec.ts`

### Added - legend "More > Move to": several indicators in one pane, like TradingView (2026-12-10)

- Each legend row has a "More" button with TradingView's "Move to" sub-menu: Existing pane
  above / New pane above / Existing pane below / New pane below, offered as on
  tradingview.com (existing = the neighbouring pane, the price pane included; new = only
  from a pane with more than one source). Indicators can share a pane, move into the price
  pane, and overlays can get their own pane.
- The pane is saved on the indicator (`pane`), so it survives a reload; Move to is undoable
  (Ctrl+Z / Ctrl+Y). Pane buttons act on the whole pane (Delete pane removes all of its
  indicators).
- A second indicator in a pane, or a pane indicator on the price pane, has its own scale
  without an axis (TradingView shows a left axis; see KNOWN_ISSUES).
- Files: `frontend/src/components/chart/indicators/indicatorPaneLayout.ts`, `PriceChart.tsx`,
  `IndicatorLegend.tsx`, `store/chartStore.ts`, `types/indicators.ts`, `ui/icons.tsx`; tests
  `indicatorPaneLayout.test.ts`, `tests/browser/indicatorPaneOrder.spec.ts`

### Fixed - line.new price label and default width (2026-12-10)

- Stateful VM: line.new reaching past the last bar no longer gets a price-scale label
  (TradingView shows none). Vector engine: line.new without width is 1 px (was 2).
- Files: `backend/internal/pineruntime/{stateful_runtime.go,object_runtime.go,drawing_style_test.go}`

### Added - Pine drawing extend, arrows, box text and VM setters (2026-12-10)

- line.new / box.new extend.left and extend.both (extend.both also extends right now), line
  arrow styles (open 45° chevrons, (5w + 0.5) px arms), box.new text with TradingView's sizes,
  padding, alignment, wrap and auto size; box.new/line.new default colour color.blue.
- Stateful VM: box.* and line.* setters, getters, copy and delete (function and method form),
  box text arguments, text./font. enums.
- Files: `backend/internal/pineruntime/{drawing_style.go,stateful_drawing_calls.go,models.go,object_runtime.go,stateful_eval.go,stateful_runtime.go}`,
  `frontend/src/components/chart/pineDrawingPrimitive.ts`, `frontend/src/types/indicators.ts`,
  tests `drawing_style_test.go`, `pineDrawing.test.ts`

### Fixed - a down market data server no longer blocks the chart (2026-12-10)

- With the Go API / MT5 bridge down (or answering 502), the chart showed "Loading market
  data" forever in an overlay that took every click over the chart area (time zone, Go to
  and the time axis toolbar). Status overlays no longer take input; after a failed history
  read the chart shows "Market data unavailable" with the server's reason and "Retrying
  automatically", and loads by itself once the server answers.
- The symbol catalog is fetched again while it fails (before, pages with cached symbols
  never retried), and the error toast shows once per outage instead of every 4 seconds.
- Files: `frontend/src/components/chart/{ChartArea.tsx,chartLoadingPolicy.ts}`,
  `frontend/src/hooks/{useMarketData.ts,useMt5SymbolCatalog.ts}`,
  `frontend/src/store/{chartStore.ts,marketSymbolStore.ts}`, `frontend/src/i18n/documentLocalization.ts`;
  tests `chartLoadingPolicy.test.ts`, `tests/browser/chartDataUnavailable.spec.ts`

### Added - Full TradingView pane bar: price pane moves, Delete / Collapse / Maximize, Ctrl+Z (2026-12-10)

- Every pane (the price pane too) shows TradingView's pane buttons on hover: Move pane up /
  down (the price pane can move below indicator panes; the first indicator pane can move
  above it), Delete pane, Collapse pane / Restore pane (legend row only, 33 px, others keep
  their proportions) and Maximize pane / Restore pane (only that pane shows). Which buttons
  show is `paneButtonState`, measured on tradingview.com.
- Order and collapsed state are saved on the indicators (`paneAbovePrice`,
  `paneCollapsed`), so they survive a reload; maximize is a view state as on TradingView.
- Move, collapse/restore and delete are undoable with Ctrl+Z / the toolbar Undo, redo with
  Ctrl+Y or Ctrl+Shift+Z (`runUndoablePaneAction` on the shared command history).
- Price-pane overlays (series legend, drawings, alerts, trade levels, indicator labels,
  price marker) sit in a frame that follows the price pane; code that assumed pane 0 is the
  price pane now asks `chartPriceSeries` / `chartPricePaneIndex` (`chartRegistry.ts`).
- Files: `frontend/src/components/chart/indicators/{indicatorPaneLayout.ts,paneLayoutHistory.ts}`
  (new), `PriceChart.tsx`, `IndicatorLegend.tsx`, `chartVisualProfile.ts`, `chartRegistry.ts`,
  `ChartArea.tsx`, `ChartLayoutWorkspace.tsx`, `chartLegendStack.ts`, `AlertOverlay.tsx`,
  `DrawingLayer.tsx`, `ChartTimeToolbar.tsx`, `chartInteractionTestHarness.ts`,
  `DrawingInteractionManager.ts`, `ui/icons.tsx`, `app/globals.css`, `store/chartStore.ts`,
  `types/indicators.ts`; tests `indicatorPaneLayout.test.ts`, `chartVisualProfile.test.ts`,
  `indicatorPaneOrderStore.test.ts`, `tests/browser/indicatorPaneOrder.spec.ts`

### Fixed - line.new and box.new borders drawn like TradingView (2026-12-10)

- New `PineDrawingPrimitive`: line.new lines (future part included) and box outlines with
  TradingView's drawing dashes (dashed [5w, 6w], dotted [w, 2w]), butt caps, miter joins,
  dash from the first point; a box outline is one closed path clockwise from its top-left.
- Box borders are drawn at all now (were missing): border_color (default color.blue,
  na = none), border_width, border_style on box.new for both engines, box.set_border_* on the
  vector engine. Runtime outputs `drawing: "line" | "box"` and `border`.
- Files: `frontend/src/components/chart/{pineDrawingPrimitive.ts,referenceExtensionPrimitive.ts,PriceChart.tsx}`,
  `frontend/src/types/indicators.ts`,
  `backend/internal/pineruntime/{models.go,object_runtime.go,stateful_eval.go,stateful_runtime.go}`,
  tests `pineDrawing.test.ts`, `drawing_border_test.go`

### Added - Move pane up / down for indicator panes, like TradingView (2026-12-10)

- Hovering an indicator pane shows TradingView's pane buttons at its top right, left of the
  price scale (24x24, 4px below the pane top): "Move pane up" (not on the first indicator
  pane) and "Move pane down" (not on the last). A move swaps the two panes and each keeps
  its height, as measured on tradingview.com.
- The order is the indicator registry order (`moveIndicatorPaneAtom`), so it is saved in
  local storage and in the presets' server positions and survives a reload.
- Fixed: indicator pane legends stayed in place after the user dragged a pane separator
  (the pane rows were observed before Lightweight Charts created them).
- Files: `frontend/src/components/chart/{PriceChart.tsx,IndicatorLegend.tsx,chartVisualProfile.ts}`,
  `frontend/src/components/chart/indicators/indicatorChartScope.ts`, `frontend/src/store/chartStore.ts`,
  tests `indicatorChartScope.test.ts`, `chartVisualProfile.test.ts`, `indicatorPaneOrderStore.test.ts`,
  `tests/browser/indicatorPaneOrder.spec.ts`

### Fixed - hline dashes, line.new width and math.round precision match TradingView (2026-12-10)

- hline(): one butt-capped stroke across the whole pane with TradingView's dashes (dashed
  [5w, 6w], dotted [w, 3w], starting at the pane's left edge); its series line is hidden.
- line.new(width = 8) is 8 px on the vector engine (was clamped to 4).
- math.round(x, precision) honours precision on both engines, half away from zero on the
  decimal text (1.005 -> 1.01, -1.25 -> -1.3), as measured on TradingView.
- Files: `frontend/src/components/chart/{referenceExtensionPrimitive.ts,PriceChart.tsx}`,
  `backend/internal/pineruntime/{pine_math.go,expression.go,stateful_eval.go,object_runtime.go}`,
  tests `referenceExtension.test.ts`, `pine_math_test.go`, `plot_line_contract_test.go`

### Fixed - Pine plot() lines drawn like TradingView; % and math.* in the vector engine (2026-12-10)

- One shared renderer for every plot() line (`PinePlotLinePrimitive`, TradingView's
  algorithm): round caps and joins, isolated plot.style_linebr value = dash of ±bar spacing/4,
  a colour change starts at the previous point, dashed [5w, 6w] / dotted [w, 3w] with
  TradingView's dash phase, bar centres on whole pixels. The LineSeries stays (lineVisible
  false) for autoscale, crosshair, last value and price line; no points after the last bar.
- Backend: `plot: true` on plot() outputs (both engines), plot linestyle (named or position
  15, plot.linestyle_*), line width no longer clamped to 4; settings offer the default width.
- Vector engine: `%` (Pine semantics, -7 % 3 = -1, x % 0 = na) and math.exp/sin/cos/tan/
  asin/acos/atan/sqrt/log/log10/round/floor/ceil/sign on series; shared with the VM.
- Files: `frontend/src/components/chart/{pinePlotLinePrimitive.ts,PriceChart.tsx}`,
  `frontend/src/components/toolbar/IndicatorSettingsDialog.tsx`, `frontend/src/types/indicators.ts`,
  `backend/internal/pineruntime/{compiler.go,schema.go,models.go,expression.go,value.go,stateful_eval.go,stateful_runtime.go,pine_math.go}`,
  tests `pinePlotLine.test.ts`, `pine_math_test.go`, `plot_line_contract_test.go`

### Fixed - Indicator pane layout, scale labels and time labels match TradingView (2026-12-10)

- Desktop panes split 2:1:1 (price pane 2 shares, each indicator pane 1), as measured on
  TradingView; mobile keeps the larger price pane.
- Indicator scales use the symbol precision when the script sets none (XAUUSD RSI 54.573).
- hline() levels get no price-scale label; a linebr plot keeps one label at its last value.
- Crosshair time label "Thu 10 Dec '26  05:49" (daily+: "Tue 08 Sep '26"); day marks on the
  time axis show the day alone ("10").
- Files: `frontend/src/components/chart/{chartTheme.ts,chartTimeNavigation.ts,chartVisualProfile.ts,PriceChart.tsx}`,
  `backend/internal/pineruntime/{compiler.go,stateful_runtime.go}`, tests
  `price_scale_label_test.go`, `chartVisualProfile.test.ts`, `chartTimeNavigation.test.ts`,
  `zonedTimeScaleBehavior.test.ts`

### Fixed - plot.style_linebr keeps single-bar values on both Pine engines (2026-12-10)

- Isolated linebr values are drawn (one-bar dash, as on TradingView) and shown in the legend;
  the stateful VM now breaks linebr plots at na instead of joining them.
- Files: `backend/internal/pineruntime/{compiler.go,stateful_runtime.go}`,
  test `linebr_segments_test.go`

### Fixed - Pine colour constants and EMA/RMA warm-up match TradingView (2026-12-10)

- color.red/blue/black/teal use TradingView's values (#F23645, #2962FF, #363A45, #089981).
- ta.ema and ta.rma start with the simple average of the first length values, as on
  TradingView (EMA was up to 0.0085 off on its first bars).
- Files: `backend/internal/pineruntime/{schema.go,expression.go,builtin_sources.go}`,
  tests `seeded_average_test.go`, `compiler_test.go`, `label_metadata_test.go`,
  `stateful_compat_test.go`

### Fixed - Indicators: drawings past the last bar, request.security history, stateful hline (2026-12-10)

- The newest FVG box and Pine lines/boxes that end after the last bar (or use extend.right)
  are drawn past the last bar like TradingView, without adding empty time slots.
- request.security warms up on older MT5 bars of the requested timeframe, so ADR levels on
  the oldest loaded days match TradingView.
- Stateful Pine engine: hline(), fill() between hlines, history operator on any expression
  (`ta.sma(x, n)[1]`), line/box extend. Vector engine: per-bar strings and str.format.
- Files: `backend/internal/pineruntime/{object_extension.go,security_history.go,handler.go,
  object_runtime.go,stateful_eval.go,stateful_runtime.go,request_security.go,expression.go,
  value.go,compiler.go,models.go}` + tests, `backend/cmd/api/{main.go,pine_security_history.go}`,
  `frontend/src/components/chart/{referenceExtensionPrimitive.ts,PriceChart.tsx}`,
  `frontend/src/types/indicators.ts`, `frontend/tests/chart/referenceExtension.test.ts`

### Fixed - Indicators match TradingView: trading calendar, Pine number text, status line (2026-12-10)

- Measured against TradingView on OANDA:AUDJPY 15m: SMA, EMA, MACD, Better RSI, VSA, VWAP, ADR
  and FVG now match (VWAP was 0.52 off and ADR drew 8 extra days because days were UTC days).
- One trading calendar (exchange timezone, session, week start) for request.security,
  time(tf) and ta.vwap; empty keeps the MT5 broker calendar. The chart display time zone is no
  longer sent as syminfo.timezone.
- str.tostring / str.format print like TradingView in both Pine engines ("70 pips", "5.183K",
  "12.35%", "#,##0.00", half-up rounding); display.* flags supported.
- Indicator legend shows one value per output at the crosshair bar, with the symbol precision
  ("106.234", not "106.2"), ∅ for na and the plot colour; hlines and drawings stay out.
- Better RSI source is valid Pine v6 (`int cycler = na`).
- Files: `backend/internal/pineruntime/{pine_format.go,pine_display.go,trading_calendar.go,
  expression.go,stateful_eval.go,stateful_runtime.go,object_runtime.go,compiler.go,
  request_security.go,runtime_common.go,runtime_jobs.go,models.go,value.go,builtin_sources.go,
  sources/rsi.pine}` + tests (`pine_format_test.go`, `pine_display_test.go`,
  `trading_calendar_test.go`, `tvparity_harness_test.go`, `compiler_test.go`,
  `request_security_causality_test.go`), `frontend/src/services/indicatorStyle.ts`,
  `frontend/src/components/chart/{IndicatorLegend.tsx,PriceChart.tsx}`,
  `frontend/src/types/indicators.ts`, `frontend/src/services/indicatorRuntimePolicy.ts`,
  `frontend/tests/chart/indicatorStyle.test.ts`

### Fixed - History paging at the 5000-bar cap; fewer React renders while panning (2026-12-09)

- Panning left no longer downloads older pages the 5000-bar series would drop: the last page
  asks only for the bars that still fit (BTCUSDm 15m on production fetched 1000 + 1000 bars
  to keep 100; now 100), and a full series stops without a request.
- Dragging the chart re-renders only the overlays that have something to draw: toolbars,
  trade levels, alerts without alerts, previews without drawings and the idle Replay picker
  no longer render per pan frame; DrawingLayer renders per frame only while a drawing is
  selected or edited. Dev probe, 336 drag frames: 678 -> 140 React commits, 455 -> 96 ms.
- Files: `frontend/src/services/market-data/historyPolicy.ts`,
  `frontend/src/hooks/useMarketData.ts`, `frontend/src/components/chart/{ChartContext.tsx,
  DrawingLayer.tsx,ChartNavigationControls.tsx,AlertOverlay.tsx,DrawingPreviewLayer.tsx}`,
  `frontend/src/components/{toolbar/DrawingToolbar.tsx,mobile/MobileDrawingPalette.tsx,
  trade/TradeLevels.tsx,replay/ReplaySelectionLayer.tsx}`,
  `frontend/tests/chart/historyPolicy.test.ts`, `frontend/tests/browser/drawingInteractions.spec.ts`

### Fixed - Multi-chart Replay viewport and production push routes (2026-12-09)

- A chart that Replay leaves returns to the live edge with its bar spacing instead of a 2-bar
  view; a chart selected while Replay is paused shows the Replay price at once.
- Production `/api/push/*` and `/api/notifications/send|test` no longer crash with an empty
  500: npm override `jwks-rsa > jose 5.10.0` (CommonJS) because Vercel functions cannot
  `require()` the ESM-only jose 6. `engines.node` 24.x matches CI.
- Files also: `frontend/tests/architecture/serverModulesWithoutRequireEsm.test.ts`
- Files: `frontend/src/components/chart/PriceChart.tsx`,
  `frontend/src/components/chart/chartViewportController.ts`, `frontend/package.json`,
  `frontend/package-lock.json`, `frontend/tests/chart/chartViewportController.test.ts`

### Fixed - Multi-chart layouts: Replay per pane, first-press activation, chart tabs (2026-12-09)

- Replay no longer crashes when the active pane changes during playback; Replay toolbar,
  timing menu, dashboard and top button act on the selected chart's track; Replay times use
  the chart time zone; replacing a traded session asks first.
- The press that selects an inactive chart also pans, draws or opens the menu on it.
- Chart task tabs: larger, symbol logo, TradingView-style selected/hover states.
- Files: `frontend/src/components/chart/{paneGestureHandoff.ts,ChartLayoutWorkspace.tsx,
  ChartTaskTabs.tsx,PriceChart.tsx,replayCandlePresentation.ts,ChartArea.tsx}`,
  `frontend/src/components/replay/*`, `frontend/src/components/toolbar/TopToolbar.tsx`,
  `frontend/src/services/replay/{replayActiveChart.ts,replaySocket.ts}`,
  `frontend/src/store/replayLayoutStore.ts`, `frontend/src/utils/time.ts`, tests.

### Changed - Dialog selects use a TradingView listbox instead of the native popup (2026-12-09)

- New `TvSelect` (`frontend/src/components/ui/TvSelect.tsx`, `.tv-select-trigger` /
  `.tv-listbox` in `globals.css`) with measured TradingView styling and keyboard support.
- Used by drawing settings (`DrawingSettingsFields.tsx` `Select`), Long/Short settings
  (`PositionSettingsDialog.tsx`), indicator settings (`IndicatorSettingsDialog.tsx`), the
  drawing alert dialog (`DrawingAlertDialog.tsx`) and the Alert Center form (`AlertCenter.tsx`).

### Changed - Long/Short hover and drag, dialog controls, Indicators dialog, legend status (2026-12-09)

- Long/Short position: stats and handles hide when the pointer leaves the window; a hovered
  handle resizes without selecting first; drags no longer build Intl formatters or read
  computed styles per frame (`DrawingInteractionManager.ts`, `HitTestEngine.ts`,
  `ToolRegistry.ts`, `positionRenderer.ts`, `chartTheme.ts`).
- Drawing settings: font-size select (97x34) and Bold / Italic toggles match TradingView; one
  shared `FontStyleToggles` replaces two inline copies (`DrawingSettingsFields.tsx`,
  `ObjectSettingsDialog.tsx`, `FibStyleFields.tsx`, `MeasureStyleFields.tsx`,
  `LineStyleSections.tsx`, `globals.css`).
- Indicators dialog restyled to the measured TradingView panel (`IndicatorMenu.tsx`,
  `SymbolSearch.tsx` shares `.tv-glass`); dialog titles and tabs #b8b8b8.
- Legend shows the market-status pill (Open / Closed) from the MT5 session status
  (`ChartArea.tsx`).
- Specs assert toggle state with `aria-pressed` (`tests/browser/drawingInteractions.spec.ts`).
- Date-range bar (Go to, range shortcuts) is gated by the loading state of the series on screen
  (prop from `ChartArea.tsx`), not the global live `loadingAtom`: fixture and Replay charts no
  longer lock it while a live history load retries (`ChartTimeToolbar.tsx`).

### Changed - All frontend and Go dependencies upgraded to the latest releases (2026-12-09)

- Frontend (`frontend/package.json`, lockfile):

  | Package | Old | New |
  |---|---|---|
  | next / eslint-config-next | 16.3.1 | 16.5.1 |
  | react / react-dom | 19.0.0 | 19.3.1 |
  | jotai | ^2.20.1 | ^3.1.0 (3.1.0) |
  | firebase | ^12.16.0 | ^13.4.0 (13.4.0) |
  | firebase-admin | 13.5.0 | 14.6.0 |
  | ky | ^2.0.2 | ^2.2.0 (2.2.0) |
  | idb | 8.0.1 | 8.0.4 |
  | tailwind-merge | 3.0.1 | 3.7.3 |
  | tailwindcss / @tailwindcss/postcss | 4.3.3 | 4.3.5 |
  | postcss (dev + override) | 8.5.23 | 8.5.34 |
  | sharp (override) | 0.35.0 | 0.35.6 |
  | eslint | 9.39.5 | 10.16.0 |
  | @playwright/test | 1.61.1 | 1.65.2 |
  | @types/react / @types/react-dom | 19.0.8 / 19.0.3 | 19.3.3 / 19.3.0 |
  | @types/node | 22.13.0 | 22.20.7 (kept on the oldest supported runtime, Node 22) |
  | CI frontend job Node | 22 (npm 10) | 24 (npm 11): npm 10 rejects the lockfile over typescript-eslint's optional TS 7.1 peer |
  | lightweight-charts, clsx, typescript (TS6 6.0.2), @typescript/native (TS7 7.0.2) | - | already latest |
  | @tanstack/react-query 5.66.0, framer-motion 12.0.6 | - | removed (no queries, no imports) |
  | overrides | - | `uuid` removed (no longer in the tree); new `@firebase/firestore > @grpc/grpc-js 1.14.7` |

- `npm audit` and `npm audit --omit=dev`: 0 vulnerabilities (were: nanoid via the old PostCSS pin,
  grpc-js 1.9 under the client Firestore SDK, ESLint-chain advisories).
- Backend (`backend/go.mod`, `go.sum`): `go 1.26.5` -> `go 1.27.5`; fiber v3.4.0 -> v3.7.0,
  contrib websocket v1.2.1 -> v1.3.2, firebase go v4.20.0 -> v4.23.0, pgx v5.10.0 -> v5.13.0,
  golang-jwt v5.3.1 -> v5.4.0, migrate v4.19.1 -> v4.20.1, zerolog v1.33.0 -> v1.35.1,
  x/crypto v0.53.0 -> v0.60.0, x/sys v0.46.0 -> v0.50.0, google api v0.287.0 -> v0.317.0,
  gorilla/websocket v1.5.3 -> v1.5.4-0.20250319132907-e064f32e3674 (fixes GO-2026-6278, weak
  mask-key PRNG; no tagged release has the fix), plus ~50 indirect modules. `govulncheck`: none.
- Code: `src/app/providers.tsx` no longer wraps the app in a React Query provider.
- Files: `frontend/package.json`, `frontend/package-lock.json`, `frontend/src/app/providers.tsx`,
  `frontend/tests/architecture/frameworkToolchainUpgrade.test.ts`,
  `backend/go.mod`, `backend/go.sum`, `docs/SECURITY.md`, `.github/workflows/ci.yml`.

### Changed - Toolbars, chart legend and Symbol Search follow TradingView (2026-12-09)

- Measured on tradingview.com (anonymous dark and light chart, Playwright DOM dump) and copied:
  top/bottom toolbar text and icons #b8b8b8 (light #000000), Trade button as a transparent pill
  with a 1px #303030 ring; drawing-toolbar and right-rail buttons paint a rounded inset box on
  hover/active (34x34 r6 / 38x38 r8, #303030 active) and keep the icon colour instead of
  turning blue.
- Chart legend: symbol description as title ("Australian Dollar vs Japanese Yen · 15 · MT5"),
  TradingView interval labels (15, 1h, 1D), labels touching values ("O105.596"), OHLC values in
  the candle colours and the bar's change against the previous close ("+0.010 (+0.01%)").
- Symbol Search (also "Add symbol"): no title bar, 840x680 translucent blurred panel with
  radius 20, pill chips (#222 / active #f2f2f2), 58px two-line rows with a 36px logo, matched
  part of the ticker in blue and an uppercase type badge.
- Files: `frontend/src/app/globals.css`, `frontend/src/components/chart/{ChartArea.tsx,chartTheme.ts,chartLegendFormat.ts}`,
  `frontend/src/components/toolbar/{TopToolbar.tsx,DrawingToolbar.tsx,SymbolSearch.tsx}`,
  `frontend/src/components/layout/RightSidebar.tsx`, `frontend/src/components/ui/IconButton.tsx`,
  `frontend/tests/chart/chartLegendFormat.test.ts`, `frontend/tests/browser/chartLayoutWorkspace.spec.ts`,
  `frontend/tsconfig.test.json`.

### Added - Browser tab title with live price; watchlists start unsorted (2026-12-09)

- The tab title follows TradingView: "<symbol> <last> ▲ +0.18%" for the active chart, plus the
  layout name when signed in ("Unnamed" if none). `DocumentTitle` is its own component so
  ticks re-render nothing else.
- New and anonymous watchlists start in manual order (no highlighted "Symbol ↑"), like
  TradingView. A list created on the server keeps the local sort instead of the server's
  default 'symbol' (copies of sorted lists lost their sort before). Existing server lists keep
  their stored sort.
- Watchlist rows were measured against TradingView (14px rows of 30px, 18px logos, pip digit
  at 10.5px, changed-digit colouring): already identical.
- Files: `frontend/src/components/layout/{DocumentTitle.tsx,documentTitleFormat.ts,GlobalRuntime.tsx}`,
  `frontend/src/store/watchlistStore.ts`, `frontend/tests/ui/documentTitleFormat.test.ts`,
  `frontend/tsconfig.test.json`.

### Fixed - Chart pane colours matched an old TradingView palette (2026-12-09)

- TradingView's chart pane is now #000000 with an opaque #303030 grid (light: #ffffff /
  #d3d3d3), no border between the plot and the price/time scales, time-axis labels in the axis
  colour (#b8b8b8 / #000000). MarketLens still drew #0f0f0f with a 6% grid (#1c1c1c) and
  #2e2e2e scale borders, so candles looked paler. Candle colours were already identical.
- Default view checked again: a fresh TradingView chart is 6px bars + 10 bars right offset,
  same as MarketLens; larger bars on the user's TradingView come from their saved layout zoom.
- Files: `frontend/src/components/chart/{chartTheme.ts,chartVisualProfile.ts}`,
  `frontend/src/components/chart/drawing/tools/plugins/shared.ts`,
  `frontend/src/app/globals.css`, `frontend/tests/chart/chartVisualProfile.test.ts`.

### Fixed - Replay indicators ran ahead of the animated candles (2026-12-09)

- EMA/SMA and other indicators were drawn to the end of the revealed batch while its candles
  were still being animated in. The indicator projection now stops at the newest candle the
  burst has drawn (`replayIndicatorCutoff`), so the lines grow with the candles.
- Files: `frontend/src/components/chart/{PriceChart.tsx,replayCandlePresentation.ts}`,
  `frontend/tests/chart/replayCandlePresentation.test.ts`.

### Fixed - Replay chart shook while playing (indicators ahead of candles) (2026-12-09)

- Indicators are computed from the whole Replay batch, so the time scale already reached the
  batch's last bar while candles were still being drawn into it: the offset-based follow threw
  the view back ~1 bar per candle and forward ~10 bars per batch. Playback now follows the
  newest candle by logical index on the shared burst clock (`setVisibleLogicalRange`), in the
  same frame as each append. Removed the per-append viewport glide.
- Files: `frontend/src/components/chart/{PriceChart.tsx,replayCandlePresentation.ts,chartViewportController.ts}`,
  `frontend/tests/chart/{replayCandlePresentation,chartViewportController}.test.ts`.

### Fixed - Replay burst ran late and jerked every second (2026-12-09)

- A burst timed each bar on its own clock, starting on the frame after the previous bar ended,
  so ten 96 ms bars took ~1.1 s and the next one-second batch arrived first. That re-run
  snapped the half-drawn bar and popped the remaining bars in at once. The burst now runs on
  one shared clock (`replayBurstClock`) and a mid-burst batch continues from what is on screen.
- Files: `frontend/src/components/chart/{PriceChart.tsx,replayCandlePresentation.ts}`,
  `frontend/tests/chart/replayCandlePresentation.test.ts`.

### Fixed - Replay chart shook at 10x on M5 (2026-12-09)

- Every live market tick rebuilt the Replay candle array (`useChartSeries` memo keyed on live
  candles), which restarted the candle effect and cut the running animation several times a
  second; it is now keyed on the Replay bars only. The per-bar animation length now divides
  the one-second tick by the chart bars it revealed (2 on M5 at 10x, was the speed: 10), so
  bars move for the whole second instead of rushing and stopping. This was also the trigger of
  the skipped bars below.
- Files: `frontend/src/hooks/useChartSeries.ts`,
  `frontend/src/components/chart/{replayCandlePresentation.ts,PriceChart.tsx}`,
  `frontend/tests/chart/replayCandlePresentation.test.ts`.

### Fixed - Replay at high speed skipped bars (gaps) (2026-12-09)

- At 10x the replay chart could jump 8 bars at once and leave a flat bar before the jump
  (user screenshot: many empty stretches in Replay, one weekend gap live). The backend bars
  match live exactly; the chart dropped them when its burst animation was interrupted by a
  re-render with the same bars. The remaining bars now continue as a burst.
- Files: `frontend/src/components/chart/{replayCandlePresentation.ts,PriceChart.tsx}`,
  `frontend/tests/chart/replayCandlePresentation.test.ts`.

### Checked - Clipboard write on Chart/Trade switch (2026-12-09)

- Reported by the Browser pane during testing; instrumented the page: no clipboard write on
  workspace switches. No code change. Files: `.claude/skills/marketlens-lessons/references/
  tooling.md`, `docs/HANDOFF.md`.

### Fixed - Replay trading reset left positions behind (2026-12-09)

- Backend `ledgerRuntime.reset` (reset_trading, and seek/restart with `resetTrading`) deleted
  orders and fills but kept positions and equity points (stale max drawdown). It now clears
  all four and resets the account. Rewinding needs `resetTrading` when any order or position
  exists, not only fills (a pending order was submitted later in simulated time).
- Frontend: Restart / Previous bar in a traded session reset in place after the confirmation
  instead of forking; fork remains the fallback for a backend without the fix. Select bar
  backwards in a traded session now asks first too.
- Files: `backend/internal/replay/{trading.go,runtime_repo.go,trading_test.go}`,
  `frontend/src/services/replay/replaySocket.ts`,
  `frontend/src/components/replay/ReplayClientRuntime.tsx`.

### Fixed - Smooth Replay playback and Replay control bugs (2026-12-09)

- Playback: the chart no longer jumps a whole bar per update; it glides to the new bar at
  constant speed (`ChartViewportController.glideToPosition`, stops on user input). Bars grow
  over 96% of the clock period with a quadratic ease-out (was cubic, then idle). The >= 1x
  burst path no longer calls `setData` with every revealed bar each second.
- Step onto the last bar no longer leaves the status on PAUSED (optimistic override never
  cleared) with 400 "step requires a paused session" on every further Next bar; controls now
  settle on the command reply.
- Restart in a traded session failed with 409; Previous bar silently wiped all Replay orders and
  positions. Both now ask first and then fork a fresh session.
- A hidden or throttled tab no longer lets the glide fall further behind each bar until the
  newest bars leave the right edge: it starts at most 2 bars behind (`REPLAY_GLIDE_MAX_LAG_BARS`).
- Next/Forward disabled at the end, Previous/Rewind at the first bar, all while connecting.
- Fewer requests: the stream's opening snapshot no longer re-downloads every track's bars; a
  fill refreshes only the trading projection once (was session + all bars per event); bar
  merges are O(1) per bar.
- Files: `frontend/src/components/chart/{PriceChart.tsx,chartViewportController.ts,
  replayCandlePresentation.ts}`, `frontend/src/store/replayClientStore.ts`,
  `frontend/src/services/replay/replaySocket.ts`, `frontend/src/components/replay/
  {ReplayClientRuntime.tsx,ReplayControls.tsx}`, `frontend/src/components/ui/IconButton.tsx`,
  `frontend/tests/{replay/replayClientStore.test.ts,chart/chartViewportController.test.ts}`.

### Fixed - Alert popups now close by themselves (2026-12-08)

- Triggered-alert toasts were sticky (`duration: 0`): they piled up (up to five) until each was
  closed by hand. They now close after 20 s (`ALERT_TOAST_DURATION_MS`); the Logs panel keeps
  every trigger. Sound, system notification and push are unchanged.
- Files: `frontend/src/services/notifications/notify.ts`.

### Added - TradingView feed Python source in `backend/bridge/tv_stream` (2026-12-08)

- Vendored tv-live v0.1.0 (MIT): OHLCV from TradingView's anonymous chart WebSocket,
  history load, bar replay and local indicators. Source only: no Go consumer, API route,
  frontend provider or production-runner step uses it yet.
- Two fixes over upstream: echo the server's `~h~N` heartbeat instead of sending a Socket.IO
  ping `"2"` (the server dropped the socket every 30 s), and stop history loads at
  `series_completed` instead of always waiting ~20 s.
- Files: `backend/bridge/tv_stream/*` (offline tests in `test_tv_stream.py`).

### Fixed - `/auth/refresh` 401 loop after sign-out (2026-12-07)

- Signed out, the push-alert hook kept requesting `/settings/integrations`, and each 401 tried
  `/auth/refresh` (401 again) and retried. The client now skips 401 session recovery once the
  tab is signed out (until a session call succeeds), and the hook waits for a backend session.
- Files: `frontend/src/services/api/client.ts`, `frontend/src/hooks/useAuthSession.ts`,
  `frontend/src/hooks/usePushAlertSync.ts`, `frontend/tests/ui/apiClientSessionTiming.test.ts`.

### Fixed - Drawings 409 and drawings restored/overwritten from a stale cache (2026-12-07)

- Loading a symbol uploaded every locally cached drawing that the server did not list or that
  had a higher `clientRevision`, with the cache's old `serverRevision`. With other tabs or
  devices on the account this gave `POST /drawings/batch` 409, and the 409 retry re-created
  drawings deleted elsewhere or overwrote newer server edits (production, 2026-12-07: two
  BTCUSDm drawings rewritten on a symbol switch).
- Now `reconcileCachedDrawings` uploads a cached drawing only if it never reached the server,
  or if it has newer edits and the server is still at the revision this browser last saw.
- Files: `frontend/src/components/chart/drawing/persistence/drawingConflictPolicy.ts`,
  `frontend/src/store/chartStore.ts`, `frontend/tests/drawing/drawingConflictPolicy.test.ts`.

### Fixed - "Chart tabs changed elsewhere" toast and chart jumping between browser tabs (2026-12-07)

- With the app open in two browser tabs or devices on one account, each tab saved the whole
  task-tab document whenever its chart changed (symbol, interval, panes). The older tab's save
  got 409, adopted the server copy, switched its visible chart to the other tab's state and
  showed the toast "Chart tabs changed elsewhere" (user screenshot).
- On 409 the sync queue now GETs the server copy and rebases this tab's edits onto it
  (`rebaseChartTaskTabs`): the task this tab shows keeps its local version and stays active;
  other tasks take an edit made here, else the server copy; adds/closes from both sides are
  kept; a local reorder wins. Then it saves again. The old adopt-and-toast path runs only after
  3 rebases in a row still conflict.
- Saves wait for the server document: `primeChartTaskTabsSync` after the bootstrap hydration.
  A placeholder built before it (backend login failed, session established later) is no longer
  sent at revision 0 or stored as the pending recovery copy.
- Server copies are normalized and compared with sorted keys (jsonb reorders them).
- Files: `frontend/src/store/chartTaskTabsStore.ts`, `frontend/src/store/chartTaskTabsRuntimeStore.ts`,
  `frontend/src/services/api/chartTaskTabsSyncQueue.ts`, `frontend/src/services/api/chartTaskTabsSyncRuntime.ts`,
  `frontend/src/hooks/useWorkspaceBootstrap.ts`, `frontend/tests/chart/chartTaskTabs{Store,SyncQueue}.test.ts`.

### Fixed - 401 burst on page load after the access cookie lapsed (2026-12-07)

- A page opened more than 15 min after the last refresh sent every backend request with the
  expired access cookie: 12 console 401s on production, then a refresh and retries. The
  refresh could also race the bootstrap `/auth/session` on the same refresh token, which the
  backend treats as theft (all sessions revoked).
- Backend: `/auth/google`, `/auth/session`, `/auth/refresh` return `accessExpiresIn` (ms left)
  and `accessExpiresAt` (unix ms; for a reused access cookie its exp claim). The client prefers
  the relative value: a browser clock 40 s slow read the absolute one 40 s late.
- Frontend: session operations run one at a time (tab chain + Web Lock across tabs); the
  expiry is stored in localStorage and the client refreshes 30 s before it, requests waiting
  for it; a refresh done after a request started is reused instead of rotated again. Older
  backend: 15 min assumed. Sign-out / rejected refresh clear it.
- Files: `backend/internal/auth/{handler.go,jwt.go,service.go,handler_test.go,service_test.go}`,
  `frontend/src/services/api/client.ts`, `frontend/src/hooks/useAuthSession.ts`,
  `frontend/tests/ui/apiClientSessionTiming.test.ts`, `frontend/docs/ARCHITECTURE.md`, lessons.

### Fixed - Chart drag no longer switches the price scale to manual (2026-12-07)

- Any drag in a pane (even 1px vertical) turned its price auto-scale off, so candles slid out of
  the main pane and the VSA pane showed 0 at the top with negative volumes (user screenshot,
  XAUUSDm 5m). Like TradingView, a plot drag now keeps auto-scale; only a price-axis drag
  switches the pane to manual (then plot drags pan vertically).
- Bar spacing no longer shrinks when the plot width changes (`lockVisibleTimeRangeOnResize`
  false, as TradingView keeps 6px / 10 bars on resize): first load gave 5.987px, which failed
  `chartZoomAnchor` "Reset chart view".
- Files: `frontend/src/components/chart/chartPriceScalePan.ts`, `chartVisualProfile.ts`,
  `frontend/tests/chart/chartPriceScalePan.test.ts`, `frontend/tests/browser/chartViewportSync.spec.ts`,
  `frontend/docs/ARCHITECTURE.md`, `.claude/launch.json` (`frontend-dev-prod-api`), lessons.
- Verified on production after deploy (BTCUSDm 5m with VSA and MACD).

### Fixed - Indicator batches were never sent on short charts (2026-12-07)

- Production (AUDJPYm 1m, SMA/EMA/MACD) sent one `/compute` per indicator although the backend
  serves `/compute-batch`: with fewer bars than the warm-up target every indicator got its
  own merged candle array, and the batcher groups by array. The merge is now memoized per
  (history, chart) array.
- Files: `frontend/src/services/indicatorWarmupCandles.ts`,
  `frontend/src/services/indicatorRuntimeCache.ts`, `frontend/tests/chart/indicatorWarmupCandles.test.ts`.

### Performance - batch indicator compute (2026-12-07)

- New `POST /api/v1/indicator-runtime/compute-batch`: one candle list and symbol context plus
  `indicators[]` (max 32); each runs as the same cached, deduplicated job as `/compute` and
  returns its own `status`, in order. The candle window is normalized and hashed once per
  request (binary SHA-256 of time/OHLCV bits instead of JSON per indicator).
- Frontend: `IndicatorRuntimeBatcher` groups the runtime calls of one update by candle array
  and context into one request (4 HTTP requests in flight); a lone call or an older backend
  (404/405) uses `/compute` as before. Browser specs route both endpoints.
- Files: `backend/internal/pineruntime/{handler.go,models.go,runtime_jobs.go}`, new
  `batch_runtime_test.go`; `frontend/src/services/indicatorRuntimeCache.ts`,
  `indicatorRuntimeScheduler.ts`, `api/resources/indicatorRuntimeApi.ts`, new
  `indicatorRuntimeBatcher.ts`; tests `tests/chart/indicatorRuntimeBatcher.test.ts`,
  `indicatorRuntimeScheduler.test.ts`, new `tests/browser/indicatorRuntimeRoute.ts` and five
  specs using it.

### Performance - render follow-ups (2026-12-07)

- Drawings repaint on a forming-bar tick only when a visible drawing reads candle values
  (`readsCandleValues` adapter flag: anchored VWAP, ranges, Long/Short, Forecast).
- Indicator runtime requests share one candle JSON (per-candle fragments cached) and send a
  Blob body; results render once per frame.
- The viewport version moved out of PriceChart state into a store read by `useChartCtx()`:
  pan/zoom no longer re-renders PriceChart.
- Files: `PriceChart.tsx`, `ChartContext.tsx`, new `chartViewportVersion.ts`, `DrawingLayer.tsx`, `drawing/renderer/renderMemo.ts`, `drawing/tools/ToolRegistry.ts`, `positionRenderer.ts`, `plugins/DataDrivenTools.ts`, `plugins/RangeTools.ts`, `plugins/PositionForecastTool.ts`, `services/api/client.ts`, `services/api/resources/indicatorRuntimeApi.ts`, `services/indicatorRuntimeCache.ts`, new `services/indicatorRuntimePayload.ts`; tests `tests/chart/indicatorRuntimePayload.test.ts`, `tests/drawing/drawingMarketCandles.test.ts`.

### Performance - candle and indicator rendering (2026-12-07)

- Indicator series are no longer windowed to the viewport; writes use a tail plan
  (`resolveIndicatorSeriesWrite`: none / update-latest / append up to 64 bars / replace).
  Projection reuse, stable result arrays and memoized chart chrome cut React work; Intl
  formatters are cached; the alert overlay no longer measures layout on every draw.
  Dev benchmark: tick React commit 2890 -> 1342 ms, pan/zoom 1829 -> 465 ms, indicator
  `setData` on 60 appends 73 -> 0. New opt-in benchmark spec.
- Files: `PriceChart.tsx`, `ChartArea.tsx`, `DrawingLayer.tsx`, `AlertOverlay.tsx`, `ChartTimeToolbar.tsx`, `IndicatorLegend.tsx`, `DrawingSettingsToolbar.tsx`, `ChartNavigationControls.tsx`, `chartTimeNavigation.ts`, `drawing/tools/plugins/axisLabels.ts`, `services/indicatorSeriesWritePlan.ts`, `indicatorSeriesProjection.ts`, `indicatorRuntimePolicy.ts`, `indicatorRuntimeCache.ts`, `chartOptimizationRollout.ts`, `chartBenchmarkHarness.ts`, `market-data/candleRepository.ts`, `utils/format.ts`; deleted `services/candleViewport.ts`, `services/indicatorComputationCache.ts`, `tests/chart/candleViewport.test.ts`; new `tests/browser/chartRenderBenchmark.spec.ts`; `tests/chart/indicatorSeriesWritePlan.test.ts`,
  `tests/architecture/pineIndicatorBoundary.test.ts`.

### Fixed - Long/Short price-axis badges no longer pinned to the scale edge (2026-12-07)

- Production ETHUSDm 1m: the stop of a Long far above the view showed as a "1523.44" badge at
  the top of the price scale. A target/entry/stop outside the visible price range now has no
  badge; the selection band stays within the price scale (not over the time scale).
- Files: `frontend/src/components/chart/drawing/tools/positionRenderer.ts`,
  `frontend/tests/drawing/drawingPaneClip.test.ts`.

### Fixed - Time-axis day marks follow the chart time zone (2026-12-07)

- lightweight-charts weighs time marks on UTC dates, so with UTC+7 a second "7 Dec" appeared at
  07:00 (UTC midnight) and local midnight showed as a time (USDCHFm 1m on production).
  `PriceChart` now uses `createChartEx` with a behavior built on `defaultHorzScaleBehavior()`
  that weighs marks on wall-clock time in the chart zone and picks the label type from that
  zone when formatting, so a runtime zone change relabels existing marks.
- Files: `frontend/src/components/chart/zonedTimeScaleBehavior.ts`,
  `frontend/src/components/chart/PriceChart.tsx`, `frontend/tests/chart/zonedTimeScaleBehavior.test.ts`.

### Fixed - Long/Short stats labels piled over the legend when the position is off-screen (2026-12-07)

- Production ETHUSDm 1m: a Long with "Always show stats" outside the visible range drew its
  three stats labels on top of each other in the pane's top-left corner, over the legend.
  Stats are now skipped when the box is out of view, and labels pinned to the pane edge
  stack instead of overlapping. Positions inside the pane are unchanged.
- Files: `frontend/src/components/chart/drawing/tools/positionRenderer.ts`,
  `frontend/tests/drawing/drawingPaneClip.test.ts`,
  `.claude/skills/marketlens-lessons/references/series-and-drawings.md`.

### Changed - Drawing visual snapshot matrix baselines regenerated (2026-12-04)

- The opt-in matrix (`DRAWING_VISUAL_MATRIX=1`) could not open tool flyouts (it clicked the
  group button, which arms a tool) or the Icons emoji picker, and every baseline was stale
  (chart root 1021 px wide vs 1033 px). It now opens "More tools: <group>", picks an emoji from
  the picker, uploads a picture through the Image dialog, and commits standalone Text with
  Escape. 70 baselines regenerated against the dev fixture chart and re-run green without
  `--update-snapshots`; 14 baselines of tools no longer offered for creation removed.
- Files: `frontend/tests/browser/drawingSnapshotMatrix.spec.ts`,
  `frontend/tests/browser/drawingSnapshotMatrix.spec.ts-snapshots/*`.

### Changed - MT5 warmer warms 1H/30m/15m/2H for priority symbols (2026-12-04)

- Production after the 4H/1W warmer went live: each interval is built separately, so the
  first isolated 1H/30m/15m/2H reads of 4H-warmed symbols still took 0.7-1.7 s.
- New priority-only stages after 1W: 1H@600, 30m@720, 15m@900, 2H@500 (chart first loads),
  for watchlist symbols, opened symbols and currencies/metals; the deep 1M stage stays last
  and covers every symbol. Verified on production after rebuild: untouched forex symbols
  1H 0.22-0.69 s, 30m 0.22-0.38 s, 15m/2H 0.19-0.23 s (stocks outside the set 0.8-1.4 s).
- Files: `backend/internal/mt5stream/{warmer,warmer_test}.go`.

### Changed - MT5 warmer also warms 4H and 1W first loads (2026-12-04)

- Production, symbols already warmed on 1M: the first 4H read still took 1.2-2.5 s and the
  first 1W 0.75-1.4 s (1D/1H/30m/15m/5m/1m: 90-460 ms). The cost is the first intraday read
  of a symbol and it stays paid (10+ minutes later the same 4H reads took 73-230 ms).
- The warmer's stages are now per timeframe: 1M@72 (shallow), 4H@400, 1W@100 (one read each,
  the chart's first-load windows), then 1M@240 (deep). Same priority order and idle gating.
- Needs a backend rebuild on the production host (`run-backend-production.ps1`).
- Files: `backend/internal/mt5stream/{warmer,warmer_test}.go`.

### Fixed - Interval switch waited 750 ms for a fill that was ready in ~150 ms (2026-12-04)

- Production: switching AUDJPYm to an uncached interval showed "Loading market data" for
  ~1.1 s (30m) to ~1.45 s (4H). The first read answered in 230-550 ms with a pending seed;
  the backend had the full window 100-180 ms later (measured on 10 symbol/intervals), but
  the loader always waited 750 ms before polling again.
- Pending fills are now polled after 100, 150, 250, 500 ms, then every 750 ms
  (`mt5PendingFillPollDelayMs`); each poll is a cache read, the fill stays single-flight.
- Files: `frontend/src/services/market-data/{historyPolicy,mt5LatestWindowLoader}.ts`,
  `frontend/tests/chart/mt5LatestWindowLoader.test.ts`,
  `frontend/tests/browser/mt5ColdHistoryLoad.spec.ts`.

### Changed - Text and Image tools, Magnet / Lock / Hide modes like TradingView (2026-12-04)

- Text group offers only Text and Image. Text edits in a TradingView text box (Enter = new
  line, Escape / click away commit; clicking away no longer deletes the text). Image opens an
  upload dialog (JPG/PNG/WEBP, 2 MB, Transparency), supports Ctrl+V and aspect-kept corner
  resize; saved 2-corner images migrate to a centre anchor.
- Magnet flyout (Weak / Strong / Snap to indicators); Lock and Hide are chart-wide modes with
  TradingView's Hide scopes; "New drawings" sync moved to the Object tree.
- Files: `frontend/src/types/{drawing,drawingToolManifest}.ts`, `components/chart/{DrawingLayer,ChartArea,ObjectSettingsDialog,PriceChart}.tsx`,
  `components/chart/drawing/{TextBoxEditor,DrawingToolIcon}.tsx`, `drawing/image/{imageFile.ts,ImageSettingsFields.tsx,ImageUploadDialog.tsx}`,
  `drawing/tools/{ToolRegistry,adapters}.ts`, `drawing/tools/plugins/{TextTool,ImageTool,ProjectionRichTools}.ts`,
  `drawing/interaction/DrawingInteractionManager.ts`, `drawing/persistence/drawingCodec.ts`,
  `drawing/settings/{drawingSettingsSchema,drawingToolPreferences}.ts`, `drawing/testing/adapterContractAudit.ts`,
  `drawing/objectTree/ObjectTreePanel.tsx`, `components/toolbar/DrawingToolbar.tsx`, `components/mobile/MobileDrawingPalette.tsx`,
  `components/trade/TradeLevels.tsx`, `components/ui/icons.tsx`, `store/chartStore.ts`, `i18n/localization.ts`; tests `frontend/tests/drawing/textImageTools.test.ts` (new), `allToolAdapterContract`, `drawingSettingsSchema`,
  `drawingToolPreferences`, `specialHandleProfiles`, `toolManifest`, `tradingViewRequestedCatalogParity`, `waveDCatalog`
  unit tests; `tests/browser/{drawingInteractions,chartLayoutWorkspace,drawingSnapshotMatrix,mobileFeatureParity}.spec.ts`.

### Fixed - Drawings no longer paint over the price and time scales (2026-12-04)

- Trend lines with Extend right, rays and every other drawing body stop at the pane edge
  like TradingView (production: an extended USDCHFm 4H trend line ran through the price-axis
  column). `renderDrawing` clips to the pane once the scale sizes are known.
- Axis badges painted from a tool's `render` (line-family price labels, horizontal /
  vertical / cross line labels, the position tool's price labels and selection band) are
  queued with `paintOnAxis` and painted on the scales after the clip.
- Position stats labels and Gann/pitch fan level labels clamp to the pane instead of the
  canvas, so the clip does not cut them.
- Files: `frontend/src/components/chart/drawing/drawingRenderer.ts`,
  `drawing/tools/plugins/{axisLabels,LevelFanTools}.ts`, `drawing/tools/positionRenderer.ts`,
  test `frontend/tests/drawing/drawingPaneClip.test.ts`.

### Fixed - Tab crash when switching 15m -> 30m -> 15m with an indicator (2026-12-04)

- Production (AUDJPYm + SMA 50): back on 15m the page threw `Value is null` from
  lightweight-charts' candlestick paint on every frame until the renderer died ("This page
  couldn't load"); the chart also stopped updating, which looked like a slow load.
- Root cause: lightweight-charts 5.2.0 bug. A repeated `setData` with identical times on the
  only series holding data kept stale time points; the next candle `setData` dropped the
  times shared with the indicator, so candle rows kept stale indexes. Fixed upstream in 5.3.0.
- Upgraded lightweight-charts 5.2.0 -> 5.3.0 (also fixes scroll animations stopping one
  frame short; the controller's end-offset landing stays as a no-op safety net).
- Measured locally with production data: 15m <-> 30m <-> 1H switches paint candles in
  80-260 ms and the SMA in 80-550 ms, no page errors (before: error storm and crash).
- Files: `frontend/package.json`, `frontend/package-lock.json`,
  `frontend/src/components/chart/chartViewportController.ts` (comments),
  `frontend/tests/browser/lwcTimeframeSwitchDataLayer.spec.ts` (fails on 5.2.0).

### Fixed - Reset chart view and "Scroll to the most recent bar" like TradingView (2026-12-04)

- Measured on tradingview.com (XAUUSD 5m and 1H, Playwright with real input): Alt+R lands in
  one frame on 6px bars with 10 bars of right offset and price autoscale on; a fresh chart
  opens the same way.
- Reset no longer chains `scrollToRealTime()` after `resetTimeScale()`: that animation
  started from the old offset and, because Lightweight Charts 5.2 drops the last frame of
  its scroll animations, stopped at ~9.2 bars instead of the default.
  "Scroll to the most recent bar" keeps its animation and now sets the exact end offset
  afterwards (before: -0.6 bars after a long pan, still left of the newest candle).
- Default density changed from 16px / 8 bars to TradingView's 6px / 10 bars for the first
  paint and Reset chart view (user decision 2026-12-04). Interval/symbol changes still keep
  the current zoom.
- Files: `frontend/src/components/chart/{chartViewportController,chartRegistry,chartTheme,
  chartVisualProfile}.ts`, tests `chartViewportController.test.ts`,
  `chartVisualProfile.test.ts`, `chartZoomAnchor.spec.ts`, `chartViewportSync.spec.ts`.

### Changed - A warmed 1M/1W window answers from memory without a freshness refresh (2026-12-04)

- Production: a warmed EURGBPm 1M came back from memory in 0.2 s but stayed `pending` ~1.6 s,
  because the bridge's proof that its newest bar is current is trusted for at most 60 s
  without a streamed tick, so the first load waited for a native refresh.
- For 1W and 1M the proof now also holds while the window's newest bar meets the proof's
  minimum and the next bar cannot have opened yet: next week / next calendar month of that
  bar, minus 14 h because MT5 bar times are the broker's clock (UTC-12..+14). Other
  timeframes keep the 15-60 s TTL. The chart's 5-bar refresh right after the paint still
  corrects the forming bar's OHLC.
- Verified on production (02486b5): a warmed EURGBPm 1M painted complete ~0.4 s after
  selection (was ~2.1 s).
- Files: `backend/internal/mt5stream/{service.go,freshness_proof_test.go}`.

### Changed - MT5 history warmer works breadth-first, by asset class (2026-12-04)

- Production after 2a6887a: warming each symbol to 240 monthly bars in catalog order (stocks
  and crypto first) reached ~17 of 358 symbols in 10 minutes; XAGUSDm (#337) and EURAUDm
  (#103) were still cold (~13-14 s on 1M).
- The warmer now warms every symbol to 72 monthly bars (the 60-bar 1M first load, which
  also covers 1W/1D) before deepening any symbol to 240. Order: watchlist, opened symbols,
  Market Watch (`visible`), then asset class from the symbol path: currencies/metals,
  indices, commodities, crypto, stocks, indicator-only rates last. The list is re-ranked
  after every symbol, so a symbol a user just opened goes next. On the production catalog
  XAGUSDm moves to #140 and EURAUDm to #70.
- Verified on production with 14d6915: ~20 min after the rebuild a warmed EURGBPm 1M painted
  complete in ~2.1 s (cold symbols ~11-14 s); NZDUSDm, not reached yet, was still ~10.8 s.
  The short-cache fix: GBPUSDm 1D painted once with 300 bars.
- Files: `backend/internal/mt5stream/{warmer.go,warmer_test.go}`.

### Fixed - A short cached MT5 read was served as the complete latest window (2026-12-04)

- Found while testing the warmer on production: after the watchlist's daily-change quote
  (`1D&limit=6`) a chart's `1D&limit=300` answered those 6 bars marked fresh and complete
  (XAGUSDm, EURAUDm), so the chart painted a stub and filled in only after its older pages
  loaded - the "loads a little, the rest ~10 s later" report. Any short latest read could
  cause it (the 5-bar refresh of an open chart, a 24-bar seed).
- The Go cache now records how deep its newest contiguous window goes (`latestCoverage`,
  extended by overlapping latest reads, reset across a gap, `AtStart` when MT5 returned fewer
  bars than asked). A cache hit requires the requested bars or the start of the series;
  otherwise the read answers `refreshPending` and fills in the background. Disjoint Go-to
  windows are no longer served as part of the latest window either.
- Files: `backend/internal/mt5stream/{latest_coverage.go,latest_coverage_test.go,service.go}`.

### Added - MT5 history warmer: cold 1M symbols no longer wait for MT5's M1 download (2026-12-04)

- User report: a cold 1M chart on production took ~10-12 s to show its full window. Measured:
  the cost is MT5 downloading the symbol's M1 history on its first read (cold CHFZARm 1M in
  12-bar steps: 1-4 s each, 31 s total; afterwards 1W/1D/4H/1M of that symbol took 0-217 ms).
- The Go API now reads 1M in 24-bar steps (up to 240) for watchlist symbols, then symbols
  users opened, then the rest of the catalog, only while the single MT5 history slot is idle
  (no read running or queued, no background fill, no user read in the last 2 s).
  `MT5_HISTORY_WARM_ENABLED` (default true) turns it off.
- Files: `backend/internal/mt5stream/{warmer.go,warmer_test.go,service.go}`,
  `backend/internal/watchlists/repo.go`, `backend/internal/config/config.go`,
  `backend/cmd/api/main.go`, `backend/.env.example`, `docs/ARCHITECTURE.md`.

### Fixed - Cold 1M chart loaded in two steps and its EMA flickered (2026-12-04)

- Regression from f47f2fa (same day): the loader painted the backend's pending seed (24 of
  60 monthly bars), then the full window. The chart visibly loaded twice, and an EMA 20
  computed on the seed was a short stub that was recomputed on every 750 ms poll (each poll
  republished the seed and invalidated the indicator history context) - user reports on
  EURUSDm and AUDUSDm 1M.
- The loader now publishes once, the complete window (`canPublishMt5HistoryPage` requires
  not pending again); its retry/backoff recovery is unchanged. Verified with real data:
  cold SEKPLNm 1M showed nothing while the fill was pending, then all 54 bars at once.
- Files: `frontend/src/services/market-data/{mt5LatestWindowLoader.ts,mt5HistoryFreshness.ts}`,
  `frontend/src/hooks/useMarketData.ts`, `frontend/src/components/chart/ChartLayoutWorkspace.tsx`,
  `frontend/tests/browser/mt5ColdHistoryLoad.spec.ts`, `frontend/tests/chart/mt5HistoryFreshness.test.ts`.

### Fixed - A symbol never loaded before stayed blank on 1M/1W (2026-12-04)

- Root cause (reproduced on production and with `page.route`): the cold read's current
  seed (`refreshPending`, e.g. 24 of 60 monthly bars) was hidden until the backend finished
  the full window, and any failure during the cold load (network, 5xx, bridge timeout,
  unverifiable window) was left to the periodic refresh: 2 retries, then its interval, which
  is 5 minutes on 1W/1M (3 s on 1m, so short intervals hid it).
- Refactor: one loader, `loadMt5LatestWindow`, for the active chart and layout panes. It
  paints every window that contains the current bar, merges the full window over the seed
  (view stays put), polls a pending fill without cancelling it, asks for one explicit
  refresh only when a finished read lacks the current bar, and retries with 1-10 s backoff
  until the window is complete. The periodic refresh and favorite prefetch start only after
  it completes (the prefetch no longer competes with the cold fill on the MT5 slot).
  Removed the `mt5BackfillPendingRef` / `mt5NeedsFullRefreshRef` state machine and
  `mt5ActiveHistoryRequest`.
- Verified with real production data (new frontend on :3005, MT5 calls forwarded to
  api.tradingterminal.io.vn): cold CHFSGDm 1M painted 24 bars ~1 s after the first answer,
  60 bars when the fill finished, then older pages with no gaps.
- Files: `frontend/src/services/market-data/{mt5LatestWindowLoader.ts,mt5HistoryFreshness.ts,
  mt5LatestBars.ts,HistoricalDataService.ts,historyPolicy.ts}`, `frontend/src/hooks/useMarketData.ts`,
  `frontend/src/components/chart/ChartLayoutWorkspace.tsx`,
  `frontend/tests/browser/mt5ColdHistoryLoad.spec.ts`,
  `frontend/tests/chart/{mt5HistoryFreshness,historyPolicy}.test.ts`.

### Fixed - Closed-browser messages still showed UTC (root cause in the database) (2026-12-04)

- Live check after f77c1c7: a worker-fired alert (09:07:48 UTC, exact first tick) still said
  "Múi giờ hiển thị: UTC". The push device column defaulted to 'UTC' and Go wrote 'UTC' for an
  empty zone, so a device that never reported its zone could not fall back to a sibling
  device or the saved chart setting. Migration 0044 makes the zone nullable and clears stored
  'UTC' values (a device on UTC re-sends it on its next sync); Go keeps an empty zone empty.
- Verified live after the rebuild: worker-fired crossDown 1544.10 (09:14:12 UTC @1544.02)
  arrived on Discord as "16:14:12 UTC+7", "Asia/Ho_Chi_Minh (UTC+7)", "Bộ xử lý nền".
- Files: `backend/migrations/0044_push_device_unknown_time_zone.{up,down}.sql`,
  `backend/internal/alerts/{model,push_devices,model_test,repo_integration_test}.go`.

### Fixed - Indicator legend box swallowed chart taps beside short rows (2026-12-04)

- Since the legend stacks under the symbol legend (27daefc), on a phone it sits under the
  two-line symbol legend, and its whole box (as wide as the widest row) blocked drawing taps,
  clicks and pans beside shorter rows; `mobileDrawing.spec.ts` drew no Rectangle. Only the
  legend rows and the mobile drag handle take input now, like TradingView. The spec asserts
  the tap beside a short row reaches the chart.
- Files: `frontend/src/components/chart/IndicatorLegend.tsx`, `frontend/src/app/globals.css`,
  `frontend/tests/browser/mobileDrawing.spec.ts`.

### Fixed - Saved layout panes blank for a symbol the broker spells differently (2026-12-04)

- A saved pane named `EURUSD` stayed blank on a broker that only lists `EURUSDm`. Saved
  symbols are now mapped to the broker's only matching spelling when a layout, chart tab or
  workspace is restored and when the MT5 catalog loads; anything still unknown shows
  "Invalid symbol" like TradingView.
- Files: `frontend/src/services/market-data/symbols.ts`, `frontend/src/store/{replayLayoutStore,
  marketSymbolStore,chartStore}.ts`, `frontend/src/components/chart/{InvalidSymbolNotice.tsx,
  ChartArea.tsx,ChartLayoutWorkspace.tsx}`, `frontend/tests/chart/paneSymbolResolution.test.ts`.

### Fixed - Unstreamed symbols kept MT5 history refreshing forever (2026-12-04)

- Without a streamed tick the Go API answered every cached history read with
  `refreshPending` and queued another MT5 refresh on its single history slot; the browser
  kept polling. The API now keeps the bridge's freshness proof (checked against MT5's own
  tick) per series and trusts it for half a bar (15-60 s). Verified live on production after
  the rebuild (2026-12-04).
- Files: `backend/internal/mt5stream/{service.go,service_test.go}`.

### Changed - Chart snapshot exported like TradingView (2026-12-04)

- Download image / Copy image produced a bare lightweight-charts screenshot: no legend, no
  last-price label, no header/footer, only the active chart. Measured TradingView's export
  (anonymous chart, dark and light): chart widget in a 1px frame, 9px sides, 26px
  "Created with ..., <date> UTC" header, 59px logo footer, legend repainted without buttons.
- The new snapshot does the same with MarketLens branding, theme colours, every chart of a
  multi-chart layout at its on-screen place, overlay canvases (drawings, alerts, positions)
  and DOM overlays marked `data-chart-snapshot` (symbol legend, indicator legends,
  last-price label, Pine labels/tables) repainted. File name
  `<symbol>_<YYYY-MM-DD>_<HH-mm-ss>.png` in local time.
- Files: `frontend/src/components/chart/{chartSnapshot.ts,chartSnapshotLayout.ts,chartRegistry.ts,
  PriceChart.tsx,ChartArea.tsx,ChartLayoutWorkspace.tsx,IndicatorLegend.tsx}`,
  `frontend/src/hooks/useChartSnapshotActions.ts`, `frontend/src/components/journal/JournalPanel.tsx`,
  `frontend/src/components/mobile/MobileJournalWorkspace.tsx`,
  `frontend/tests/chart/chartSnapshotLayout.test.ts`, `frontend/tests/browser/chartSnapshotExport.spec.ts`.

### Fixed - Date ranges blanked the chart or left empty space on production (2026-12-04)

- Switching to an interval under 900 bars (YTD/1Y on 1D) could blank the chart ~2 s later:
  a background write of a large interval (1m prefetch) pruned every flat-only series,
  including the one on screen. Protected keys are now kept (`pruneFlatCandleSeries`).
- 5Y/All fit the already-loaded bars immediately while older pages load, instead of keeping
  the previous spacing with empty space left of the first bar.
- Re-tested live after the backend rebuild: catalog, 00:00 range starts, Go to, Custom range.
- Files: `frontend/src/store/marketDataStore.ts`,
  `frontend/src/services/market-data/candleRepository.ts`,
  `frontend/src/components/chart/ChartTimeToolbar.tsx`,
  `frontend/tests/chart/candleRepository.test.ts`.

### Fixed - MT5 candles follow live ticks; frozen layout panes; history-start retry loop (2026-12-04)

- Audit of the MT5 -> Go API -> chart candle path, measured on XAUUSDm. The last candle only
  changed on each rates poll (15m: every ~5 s, 1D: 60 s, 1W/1M: 5 min) while the bid ticked
  several times a second; TradingView moves it on every tick. Live `tick` messages now move
  the forming bar (close/high/low, tick volume) and open the adjacent intraday bar on its first
  tick (`mt5FormingBar.ts`); rates reads stay authoritative and overwrite them, and the newest
  tick is re-applied after a read. Snapshot quotes, older bars, gaps and 1D/1W/1M bar opens are
  left to rates.
- In a multi-chart layout the non-active MT5 pane never refreshed: its 1m bars stopped at load
  time (seen: 14:55 bar still last at 14:57). Panes now re-read rates every 2x the active
  cadence (min 10 s) through the shared `refreshMt5LatestBars`.
- At the start of a symbol's history each pan at the left edge re-sent the same empty
  `before=` request to the single MT5 history worker. A cursor is now exhausted after 2 empty
  pages.
- Files: `frontend/src/services/market-data/{mt5FormingBar.ts,mt5LatestBars.ts,
  MarketDataService.ts,HistoricalDataService.ts,providers/Mt5Provider.ts}`,
  `frontend/src/hooks/useMarketData.ts`, `frontend/src/components/chart/ChartLayoutWorkspace.tsx`,
  `frontend/src/types/marketData.ts`, `frontend/tests/chart/{mt5FormingBar,mt5LiveCandles}.test.ts`.

### Fixed - Alerts missed price touches while the Go API restarted (2026-12-04)

- The API keeps MT5 ticks in memory only; ticks printed during a restart or bridge reconnect
  (~33 s measured on a rebuild) never reached the alert worker, so a level touched and left
  in that gap never fired. After each connect the API now asks the sidecar for the missed
  ticks of every symbol an alert reads (`ticks.backfill`: last hour after a cold start, since
  the last retained tick after a reconnect). The sidecar answers from `copy_ticks_range` in
  chunks; the API merges them by market time, hides the symbol until then (max 10 s) and
  kicks the evaluator. Needs a Go API rebuild and a sidecar restart.
- Live check after the first rebuild found the gap still empty: a chart already streamed
  ETHUSDm live before the alert worker read it, and the request started at that live tick
  (1 tick merged). The start is now the last tick held when the connection opened
  (`backfillFrom`), else now-1h.
- Verified live after the 7c3af63 rebuild: the last hour of ETHUSDm is continuous (6372
  ticks, largest gap 7.4 s), backfill and live ticks meet at 07:47:34, and the earlier
  07:26:07-07:26:40 restart gap now has its 46 ticks.
- Files: `backend/internal/mt5stream/{backfill.go,backfill_test.go,service.go}`,
  `backend/cmd/api/main.go`, `backend/bridge/mt5_stream/{mt5_server.py,test_mt5_server.py}`.

### Fixed - Closed-browser Discord/Telegram showed UTC instead of the chart time zone (2026-12-04)

- Worker messages said "Múi giờ hiển thị: UTC" while open-tab messages used
  Asia/Ho_Chi_Minh. Loading a push device turned a missing zone into the concrete "UTC"
  (`normalizeAlertTimeZone`), so neither the sibling-device fallback nor the Go API's saved
  chart setting was ever used. A missing zone now stays missing (`storedAlertTimeZone`)
  through the store, the pending delivery and the integration message.
- Verified live the same day after the backend rebuild: trendline ray crossDown and crossUp
  fired by the closed-browser worker on the exact crossing tick (07:28:42.784 @1556.92,
  07:30:11.232 @1557.19); Discord level rounded (1,557.02). The rebuild wiped the API's
  in-memory tick history and left ~33 s (07:26:07-07:26:40 UTC) without ticks.
- Files: `frontend/src/services/notifications/alertMessage.ts`,
  `frontend/src/server/{pushAlertStore,pushAlertDeliveryPolicy,pushAlertEvaluator}.ts`,
  `frontend/tests/alerts/alertDeliveryReliability.test.ts`.

### Fixed - Trendline alert level shown with 8 decimals (2026-12-04)

- Discord/Telegram/push showed "Mức cảnh báo: 1,556.39967598" for a trendline alert (the
  line projected at trigger time). Computed or dragged levels (more than 5 decimals) now use
  the trigger quote's precision (at least 2); typed levels keep their digits. Web
  (`formatAlertTargetPrice`) and Go (`formatNotificationTargetPrice`) agree.
- Verified live 2026-12-04: "Price below" one-time alerts (fire on the first tick at or under
  the level, or at once when already true), trendline ray alerts (below and crossing up on
  the exact crossing tick, one event and one Discord message each, tab open).
- Files: `frontend/src/services/notifications/alertMessage.ts`,
  `frontend/tests/alerts/alertNotificationMessage.test.ts`,
  `backend/internal/settings/{integrations,integrations_test}.go`.

### Fixed - Alert on an extended trend line stopped at point B (2026-12-04)

- A trend line (or info line / trend angle) set to "Extend right" draws past point B, but
  its alert target was always a segment: after B the alert went inactive and the drawing
  toolbar no longer offered "Add alert", so price crossing the drawn extension never
  notified. Reproduced live on ETHUSDm M1. Line alerts now use the extension the line
  draws (right = ray A->B, left = ray B->A, both = infinite, tool defaults included), the
  same rule channels already used. Alerts created before this keep their saved segment;
  recreate them on the extended line.
- Files: `frontend/src/components/chart/drawing/alerts/drawingAlertCapabilities.ts`,
  `frontend/tests/drawing/dynamicAlerts.test.ts`.

### Verified - Wick-only alert touches on live M1 (2026-12-04)

- 10 ETHUSDm crossUp/crossDown alerts around the price, browser closed, checked against
  `/api/v1/mt5/ticks`: all 9 touched levels fired with `triggeredAt` and `triggerPrice`
  equal to the first crossing tick; the untouched one stayed active. Two levels were
  touched only by the M1 wick (body never reached them) and several were crossed for
  0.7-3 s before price reversed. No code change.
- Files: `docs/{CHANGELOG,CURRENT_PROGRESS,NEXT_TASKS,HANDOFF}.md`.

### Changed - Push: short body for the lock screen (2026-12-04)

- The iPhone lock screen showed "🚨 CẢNH BÁO GIAO DỊCH — ETHUSDM" (a repeat of the title)
  and cut the level and price. Push and system notifications now use
  `formatAlertPushMessage`: "<condition>: <level>" and "Giá kích hoạt: <price> · <time>",
  plus the note. Telegram/Discord and the in-app toast keep the full message.
- Files: `frontend/src/services/notifications/{alertMessage,notify}.ts`,
  `frontend/src/server/pushAlertEvaluator.ts`, `frontend/tests/alerts/alertNotificationMessage.test.ts`.

### Added - iPhone push: installable web app (2026-12-04)

- The user's iPhone never received push. iOS delivers web push only to a site opened from
  the Home Screen as a web app (iOS 16.4+); the site had no web app manifest, so "Add to Home
  Screen" made a Safari shortcut that can never get a push token.
- New `app/manifest.ts` (`display: standalone`, icons) and `appleWebApp` metadata.
- Google sign-in: the Home Screen app's user agent has no "Safari" token, which the
  embedded-browser guard treated as a webview; `isEmbeddedAppBrowser(ua, standalone)` now
  allows the installed app (`isStandaloneDisplay`).
- Push settings on iPhone/iPad in a browser tab explain how to install instead of
  "not supported in this browser".
- Files: `frontend/src/app/{manifest.ts,layout.tsx}`, `frontend/src/services/platform/displayMode.ts`,
  `frontend/src/services/auth/{browserAuthPolicy,firebaseAuth}.ts`,
  `frontend/src/services/notifications/push.ts`, `frontend/tests/ui/browserAuthPolicy.test.ts`.

### Fixed - Push: dead FCM tokens, phone not notified (2026-12-04)

- Live: fan-out reported `sent: 2, devices: 3`; Windows and Discord got the alert, the phone
  did not. Nothing ever removed a token FCM reports as unregistered, and the response hid
  which send failed.
- `/api/push/send` now returns the failure codes (`failed`, never tokens), logs them, and
  deletes devices whose token is `registration-token-not-registered` /
  `invalid-registration-token`. The closed-browser evaluator stops retrying such a token.
- Service worker: if `getNotifications` is missing or rejects, the alert is still shown
  (a push without a notification is lost, and iOS revokes silent subscriptions).
- Files: `frontend/src/server/pushSendErrors.ts` (new), `frontend/src/app/api/push/send/route.ts`,
  `frontend/src/server/pushAlertEvaluator.ts`, `frontend/src/app/firebase-messaging-sw.js/route.ts`,
  `frontend/tests/alerts/alertDeliveryReliability.test.ts`.

### Fixed - Alerts: every "Every time" trigger returned 500 after the backend rebuild (2026-12-04)

- Cause: the re-arm window query in `Repo.Trigger` (commit f1ae25c) used
  `$3 - ($4::bigint * interval ...)`; an untyped parameter minus an interval is ambiguous in
  PostgreSQL, so every recurring trigger failed with 500 ("Alert sync failed"). One-time alerts
  were not affected. Fix: compute both bounds in Go and compare `triggered_at` with them.
- CI: the `backend` job now runs PostgreSQL 16, applies the migrations and runs the alerts
  repository integration test (`ALERTS_INTEGRATION_DATABASE_URL`).
- Closed-browser sync: a hide/pagehide flush no longer resends a snapshot the server already
  has (every tab switch posted `/api/push/alerts/sync` again).
- Closed-browser "Every time" cadence: live events came 64 s then 119 s apart. The evaluator
  re-armed by wall clock but matched the first replayed tick, whose market time was still
  inside the backend's 60 s window, so `Repo.Trigger` returned `alreadyTriggered` and the
  watcher's 1-minute cooldown pushed the next event out. The evaluator now matches only ticks
  past the market-time window (`splitAtRecurringRearm`), and the watcher kicks only for such a
  tick.
- Files: `backend/internal/alerts/repo.go`, `.github/workflows/ci.yml`,
  `frontend/src/hooks/usePushAlertSync.ts`, `frontend/src/server/{pushAlertEvaluator,pushAlertDeliveryPolicy}.ts`,
  `backend/internal/alertworker/{watcher,watcher_test}.go`,
  `frontend/tests/alerts/alertDeliveryReliability.test.ts`.

### Changed - Chart: date-range bar and Go to dialog 1:1 with TradingView (2026-12-04)

Measured on anonymous tradingview.com charts and reproduced.
- Range bar: 1Y now switches to 1D (was 1W); every range starts at a trading-day boundary
  in the exchange time zone (1D today 00:00, 5D today minus 4 days, months/years by calendar,
  YTD Jan 1) and runs to the last bar keeping the right offset; 5Y/All page in older history
  first. The clicked range stays highlighted until the user pans/zooms, changes interval or
  symbol, or uses Go to. TradingView sizes (38px buttons, inset plate, separator, tooltip)
  and the calendar-with-arrow Go to icon.
- Go to dialog rebuilt: Date and Custom range tabs, 302px centred, no scrim, outside click /
  Escape close, Enter submits, future days disabled on Date, days -> months -> 20-year
  calendar views, 15-minute time list (enabled up to 4H), last tab remembered.
- Go to > Date keeps the zoom and centres the bar that contains the time (09:15 on 1H = the
  09:00 bar, was 10:00) with a grey chip above the bar that stays until the next chart
  interaction (was a zoom-in, a dashed line and a 3.6 s chip). Custom range shows exactly the
  chosen bars. Daily and longer bars are found by calendar date (`barLookupTime`), so YTD
  starts on the first bar of the year.
- Minimum bar spacing 1px (was 1.5): long ranges and wheel zoom-out clamp like TradingView.
- Dark dialog buttons: primary #f2f2f2 / black text, secondary white (all `tv-button-*`).
- Backend (needs a rebuild): shortcut catalog 1Y -> 1D, YTD tooltip, 4H in
  `specificTimeTimeframes`, `ResolveIn` with exchange-zone day boundaries.
- Files: `backend/internal/timenavigation/{service,handler,service_test}.go`,
  `frontend/src/components/chart/{ChartTimeToolbar,GoToDateDialog,chartTimeNavigation,chartViewportController,ChartArea}`,
  `frontend/src/hooks/useMarketData.ts`, `frontend/src/app/globals.css`,
  `frontend/src/components/chart/{chartVisualProfile,chartRegistry}.ts`,
  `frontend/tests/chart/{chartTimeNavigation,chartViewportController}.test.ts`,
  `frontend/tests/browser/desktopOverlayRegression.spec.ts`.

### Fixed - Alerts: duplicate "Every time" events, closed-browser latency, 503 accounts (2026-12-04)

Found while re-testing on tradingterminal.io.vn: one "Every time" alert sent three Discord
messages within 20 s (open tab, then "Bộ xử lý nền" twice) with UTC times.
- Fix: the backend had no re-arm window, and the worker kept re-arm state per push device,
  so the tab and every device of the user committed their own event. `Repo.Trigger`
  now returns the existing event (`alreadyTriggered`) for a recurring alert triggered
  within 60 s of market time; the worker also blocks on the canonical `lastTriggeredAt`
  and on commits earlier in the same run. A device that loses the race sends only its own
  push, never Telegram/Discord again. Worker messages borrow a sibling device's time zone
  instead of UTC.
- New: closed-browser alerts are near-instant. A watcher in the Go API
  (`alertworker.Watcher`, `ALERT_TRIGGER_WATCH_INTERVAL=500ms`) checks every new MT5 tick
  against armed alerts with the canonical evaluator and kicks the evaluator at once
  (coalesced, 60 s cooldown per alert); the 60 s schedule stays as the fallback.
- Fix: push fan-out no longer needs push permission in the triggering tab. `/api/push/send`
  resolves the signed-in Firebase user to its backend id (new worker endpoint
  `POST /push/worker-devices/owner`) and pushes to every push-enabled device; the service
  worker shows one notification per event even when the tab and the worker both push it.
- Fix: `GET /execution/accounts` returned 503 for any user with a managed MT5 account: the
  Rust gateway decoded every account's metadata as an EA snapshot. It now lists EA
  accounts only (managed ones come from the connector endpoint) and skips an undecodable
  row instead of failing the list. The browser backs off (2 s → 60 s) while it fails.
- Files: `backend/internal/alerts/{repo,model,watch,push_devices,handler}.go` (+ tests),
  `backend/internal/alertworker/{scheduler,watcher}.go` (+ test),
  `backend/internal/config/config.go`, `backend/cmd/api/main.go`, `backend/.env.example`,
  `backend/execution/crates/execution-gateway/src/main.rs`,
  `frontend/src/server/{pushAlertEvaluator,pushAlertDeliveryPolicy,pushFanOut,pushAlertStore}.ts`,
  `frontend/src/app/api/push/send/route.ts`, `frontend/src/app/firebase-messaging-sw.js/route.ts`,
  `frontend/src/services/notifications/{notify,push}.ts`,
  `frontend/src/services/execution/registryRetry.ts`, `frontend/src/hooks/useExecutionRegistry.ts`,
  `frontend/tests/alerts/alertDeliveryReliability.test.ts`.

### Fixed - Alerts: "price touched but no notification" (2026-12-04)

Found by testing every case on tradingterminal.io.vn and reading the delivery paths.
- Fix: when the server worker or another tab committed a trigger first (`alreadyTriggered`),
  the open tab showed nothing; it now shows the popup/sound (deduped per canonical event id).
  Reconciled worker triggers (last 10 min) now notify too, and a foreground FCM message is
  shown via `onMessage` (Firebase never shows a push while a tab of the site is visible).
- Fix: a one-time alert fired by an open desktop tab never reached the phone (the worker
  only evaluates active alerts). `/api/push/send` now fans out to every push-enabled device
  of the same user.
- Fix: the MT5 sidecar polled only the newest tick every 100 ms, so wick extremes that MT5
  bars show never reached alerts. It now replays the in-between ticks (`copy_ticks_from`);
  Go keeps 16384 ticks per symbol. Needs a sidecar/API restart on the production host.
- Fix: a cached snapshot quote (21 minutes old) fired an "Every time" alert, and the 60 s
  re-arm gate compared broker event time, so it fired twice. Stale quotes no longer
  trigger; the re-arm gate runs on the browser clock.
- Fix: alert popup stays until closed (was 8 s); sound unlocks on the first click/key (an
  AudioContext created in a background tab stayed suspended); system notifications go
  through the service worker (Android Chrome rejects `new Notification`) with one tag per
  event and `renotify`, instead of one shared tag that replaced earlier alerts.
- Fix: alert times showed UTC next to a UTC+7 chart; `resolvedChartTimeZoneAtom` is now
  derived (chart zone, backend exchange zone, else browser zone) and the Alerts log uses it.
- Fix: the create-alert Value followed every tick, so typing "3716.9" became "3716.64637169";
  it is filled once per symbol, like TradingView. Symbols not on the chart now show a price.
- Files: `hooks/{useAlertEngine,usePushTriggerReconcile,useForegroundAlertPush}.ts`,
  `store/{alertStore,chartStore}.ts`, `services/alertConditions.ts`,
  `services/notifications/{notify,browser,sound,push,browserAlertTriggerQueue,alertNotificationDedupe}.ts`,
  `server/{pushAlertEvaluator,pushFanOut}.ts`, `app/api/push/send/route.ts`,
  `app/firebase-messaging-sw.js/route.ts`, `components/alerts/AlertCenter.tsx`,
  `components/chart/ChartTimeToolbar.tsx`, `components/layout/GlobalRuntime.tsx`,
  `utils/time.ts`, `backend/bridge/mt5_stream/mt5_server.py` (+ test),
  `backend/internal/mt5stream/service.go`, `tests/alerts/alertDeliveryReliability.test.ts`.

### Changed - Watchlist 1:1 with TradingView, daily change fixed (2026-12-03)

- Fix: watchlist Chg/Chg% is last minus the previous D1 close (TradingView's daily change);
  it was the change since the previous tick (XAU showed +0.01% vs +2.6%).
- Feature: TradingView watchlist layout and menus: title menu (Share list, Make a copy,
  Rename, Add section, Clear list, Create new list, Upload list, Open list Shift+W), "..."
  menu (Group by none/sections/symbol type, Customize columns, Logo, Symbol/Name), sort cycle,
  keyboard Up/Down/Delete, right-click menu, square pair logos.
- Feature: TradingView tick feedback: rows refresh about once a second, the whole price
  flashes green/red for 500 ms, then the changed digits stay coloured.
- Fix: `XAUUSD247m` (broker base "USD") is a metal; searching `XAUUSD` picks `XAUUSDm` first;
  header/row columns aligned (header 12/8 px insets, rows 16/0 px).
- Files: `services/market-data/{dailyChange,MarketDataService,symbols}.ts`,
  `providers/Mt5Provider.ts`, `components/watchlist/{Watchlist,WatchlistContextMenu,SymbolLogo}.tsx`,
  `components/watchlist/watchlistUpload.ts`, `store/{watchlistDisplay,watchlistStore}.ts`,
  `components/toolbar/SymbolSearch.tsx`, `components/mobile/MobileMarkets.tsx`,
  `components/ui/icons.tsx`, `app/globals.css`, tests under `tests/watchlist/` and
  `tests/browser/platformUi.spec.ts`.

### Fixed - Volume profile inputs and Sector toolbar colours (2026-12-03)

- Fix: Fixed range volume profile is created with TradingView's inputs, 1000 rows and a 100 %
  value area (read with the chart API); Anchored volume profile keeps 24 rows / 70 %.
- Fix: Sector's floating toolbar has TradingView's "Background color 1" and "Background color
  2" buttons (both with opacity) plus the line width, via manifest `toolbarColors` and the new
  `toolbarLineWidth` flag.
- Files: `types/drawingToolManifest.ts`, `drawing/settings/drawingSettingsSchema.ts`,
  `DrawingSettingsToolbar.tsx`, `tests/drawing/{waveDCatalog,toolManifest,drawingToolPreferences}.test.ts`.

### Changed - Forecasting / Measurers tools 1:1 with TradingView (2026-12-03)

- Feature: the Ranges flyout has TradingView's sections and order (FORECASTING: Position
  forecast, Bars pattern, Ghost feed, Sector; VOLUME-BASED: Anchored VWAP, Fixed range / Anchored
  volume profile; MEASURERS: Price range, Date range, Date and price range).
- Feature: Price/Date/Date and price range draw TradingView's fill, edges, centre arrows and a
  dark info label ("97.631 (2.74%) 9,763.1", "45 bars, 1d 23h", "Vol 1.71 M") above or below
  the range; Extend (left/right, top/bottom), Border, Stats checklist, Label and Label
  background in a new dialog profile "measure" (`MeasureStyleFields.tsx`, manifest
  `measureSettings`); volume is summed from the chart's candles.
- Feature: Forecast became TradingView's 2-point Position forecast: curve, source/target labels
  and a SUCCESS/FAILURE badge evaluated from the candles (old 3-point drawings still render).
- Feature: Sector fills a gradient between two background colours, grey border, third handle
  on the circle. Anchored VWAP follows live candles with ±1σ bands; volume profiles use
  TradingView's colours and box background; Bars pattern copies HL bars unscaled; Ghost feed
  draws ghost candles.
- Files: `types/{measureTools,drawing,drawingToolManifest}.ts`, `i18n/localization.ts`,
  `drawing/settings/{drawingSettingsSchema.ts,MeasureStyleFields.tsx}`, `ObjectSettingsDialog.tsx`,
  `DrawingSettingsToolbar.tsx`, `drawing/drawingRenderer.ts`, `drawing/tools/adapters.ts`,
  `drawing/tools/plugins/{RangeTools,measureLabels,PositionForecastTool,ProjectionRichTools,
  DataDrivenTools,lineStats}.ts`, tests under `tests/drawing/` and
  `tests/browser/drawingInteractions.spec.ts`.

### Changed - Fibonacci tools 1:1 with TradingView (2026-12-03)

- Feature: the 10 Fibonacci flyout tools (Retracement, Trend-Based Extension, Time Zone, Channel,
  Speed Resistance Fan, Trend-Based Time, Circles, Spiral, Speed Resistance Arcs, Wedge) follow
  the geometry, default levels/colours and settings rows measured on tradingview.com.
  Retracement puts 0 on the second point; bands take the higher level's colour; time levels are
  interpolated in screen space; Wedge takes 3 clicks; Spiral is a golden log spiral plus ray.
- Feature: per-tool defaults and dialog rows are manifest data (`FIB_*_DEFAULTS`,
  `fibSettings`); one dialog component `FibStyleFields.tsx` renders them (levels in two columns,
  per-level line style where TradingView has it, grid, label sides, full circles, reverse).
- Change: Pitchfan, Gann Fan, Gann Square and Gann Box are hidden from the palette until a user
  needs them (adapters kept, saved drawings still render).
- Files: `types/{drawing,fibLevels,drawingToolManifest}.ts`,
  `drawing/settings/{drawingSettingsSchema.ts,FibStyleFields.tsx}`, `ObjectSettingsDialog.tsx`,
  `drawing/tools/plugins/{fibGeometry,fibRetracementFamily,FibExtensionTool,FibChannelTool,
  FibTimeTools,FibSpeedFanTool,RadialLevelTools,FibSpiralTool,TimeProjectionTools,LevelFanTools,
  channelDataGeometry}.ts`, `drawing/tools/adapters.ts`, `drawing/alerts/drawingAlertCapabilities.ts`,
  tests under `tests/drawing/` and `tests/browser/drawing*.spec.ts`.

### Fixed - Interval menu groups collapse (2026-12-03)

- Fix: the group headers in the desktop interval menu (TICKS, SECONDS, MINUTES, HOURS, DAYS)
  showed a chevron but were not clickable. They are now buttons that collapse/expand the group;
  the collapsed set is remembered in `localStore` (`tv:collapsedTimeframeGroups`).
- Fix: the menu's inner scroller is `overflow-x-hidden` (a user saw a horizontal scrollbar with
  groups collapsed; not reproduced in the built-in browser at 1120-1400 px, cause unconfirmed).
- Files: `toolbar/TimeframeSelector.tsx`, `toolbar/timeframeSelectorModel.ts`,
  `tests/ui/timeframeSelectorModel.test.ts`.

### Changed - Text Anchor drawing, light alert line, Long/Short Stats parity (2026-12-03)

- Feature: Text floating toolbar has TradingView's "Anchor drawing": an anchored text keeps its
  screen position while the chart scrolls or zooms; unanchoring moves it to where it is shown.
  Shared projector wrapper (`coordinates/screenAnchor.ts`) used by render, hit test, spatial
  index, axis markers and moves; manifest `screenAnchorable`.
- Fix: price alert line colours in the light theme measured on tradingview.com (black line,
  triangle, border and text on a white pill).
- Feature: Long/Short "Stats" offers TradingView's 11 info blocks (TP/SL price, percent, tick
  offset and amount, Open/closed PL, Qty, Risk/reward ratio) with TradingView's label text and
  compact mode; old `positionStats` drawings keep their labels. "Lines" colour/width paints the
  entry line; the dialog's Lines control can change the colour. Toolbar gains "Create limit
  order" (fills the order ticket and opens the Trade workspace; no order is placed).
- Files: `types/{drawing,drawingToolManifest}.ts`, `drawing/coordinates/screenAnchor.ts`,
  `drawing/{drawingRenderer,hittest/HitTestEngine,renderer/SpatialIndex,renderer/CanvasRenderer,
  interaction/DrawingInteractionManager}.ts`, `DrawingLayer.tsx`, `DrawingSettingsToolbar.tsx`,
  `alertLinePrimitive.ts`, `PositionSettingsDialog.tsx`, `drawing/settings/{DrawingSettingsFields.tsx,
  drawingSettingsSchema.ts}`, `tools/{positionRenderer,positionStatsText,positionCreation}.ts`,
  `store/chartStore.ts`, `ui/icons.tsx`, tests (`screenAnchor`, `positionStatsText`).

### Changed - Shapes follow-ups, alert delete confirm, Long/Short re-check (2026-12-03)

- Feature: Path, Curve and Double curve get TradingView's Left/Right end (open arrows), Extend
  left/right line and Background (off by default); Path defaults to a right Arrow end. Curve is
  created with two clicks like TradingView: a third anchor 15% of the chord off its midpoint is
  added at commit (manifest `creationDerivedPoint`) and the curve is the parabola through it;
  Extend continues the curve past its ends. Old freeform curves still render.
- Fix: the Background checkbox now turns shape fills off (`shapeFill` reads `channelBackground`).
  Rectangle's extend options are labelled "Extend left / Extend right".
- Feature: Template menus (both dialog branches, toolbar, right-click) have "Apply Defaults",
  which resets the style fields to the tool defaults (manifest + saved defaults).
- Feature: removing an alert from the chart (pill trash, menu Remove, Delete key) asks
  "Delete this alert?" with TradingView's wording (en + vi).
- Feature: cursors measured on tradingview.com: "default" over point anchors, resize arrows over
  Ellipse's and Arc's minor-axis anchor (manifest `anchorCursors`, "chord-normal").
- Feature: Long/Short re-checked against tradingview.com: new boxes span 15% of the pane width
  (whole bars) with target/stop 16.4% of the pane height from the entry; floating toolbar shows
  Text color / Profit background color / Stop background color (manifest `toolbarColors`);
  dialog tabs Inputs, Style, Visibility (no Coordinates); Lines default #808080, 1 px.
- Files: `types/drawingToolManifest.ts`, `drawing/settings/{drawingSettingsSchema,LineStyleSections}`,
  `ObjectSettingsDialog.tsx`, `DrawingSettingsToolbar.tsx`, `drawing/useDrawingActions.tsx`,
  `interaction/{DrawingInteractionManager,drawingCursor,creationDerivedPoints}.ts`,
  `tools/plugins/{shared,shapeGeometry,openCurve,CurveTool,DoubleCurveTool,PathTool,BrushTool,
  RectangleTool,RotatedRectTool,CircleTool,EllipseTool,TriangleTool,ArcTool,PolylineTool}.ts`,
  `tools/positionCreation.ts`, `DrawingLayer.tsx`, `store/chartStore.ts`, `AlertOverlay.tsx`,
  `i18n/localization.ts`, tests (`openCurves`, `drawingCursor`, settings schema, manifest,
  position creation).

### Changed - Shapes, drawing menus and price alert line 1:1 with TradingView (2026-12-03)

- Feature: Shapes (Rectangle, Rotated rectangle, Path, Circle, Ellipse, Polyline, Triangle, Arc,
  Curve, Double curve) use TradingView factory colours/defaults and settings tabs. Rectangle text
  follows TradingView's layout (Top above / Inside / Bottom below, fs/3 padding, wrap), font size
  list and middle-line width; Circle/Ellipse text is inscribed.
- Feature: TradingView cursors over drawings (pointer, resize arrows, grabbing) and a crosshair
  that follows a drag; "+ Add text" shows only while the selected shape is hovered.
- Feature: drawing right-click menu and toolbar More rebuilt with TradingView's items, order and
  submenus (Template, Visual order incl. Bring forward/Send backward, Visibility on intervals,
  Object tree); toolbar "Add alert" button; toolbar menus close on any outside press.
- Feature: price alert line drawn as a series primitive (dashed line, axis triangle) with
  TradingView's hover pill and trash cell; `AlertLines.tsx`/`alertLineRegistry.ts` removed.
- Compatibility: stored drawings unchanged; renderers keep their old fallbacks for payloads
  without `fillColor`/`textColor`.
- Files: `types/drawingToolManifest.ts`, `types/drawing.ts`, `drawing/settings/drawingSettingsSchema.ts`,
  `ObjectSettingsDialog.tsx`, `tools/plugins/{shared,RectangleTool,shapeTextLayout}.ts`,
  `interaction/{DrawingInteractionManager,drawingCursor}.ts`, `history/drawingClipboard.ts`,
  `DrawingLayer.tsx`, `DrawingContextMenu.tsx`, `DrawingSettingsToolbar.tsx`,
  `drawing/{useDrawingActions,DrawingActionList}.tsx`, `visibility/drawingIntervalVisibility.ts`,
  `store/chartStore.ts`, `AlertOverlay.tsx`, `alertLinePrimitive.ts`, `ChartArea.tsx`,
  `ChartLayoutWorkspace.tsx`, `services/alertConditions.ts`, `app/globals.css`, tests.

### Changed - Brushes (Brush, Highlighter) 1:1 with TradingView (2026-12-03)

- Feature: Brush defaults #00bcd4 / 2 px with Left/Right end (Normal|Arrow, open barbs) and an
  optional Background that fills the stroke (off, stroke colour at 20%); Highlighter defaults
  #f23645 at 20% / 20 px with a Thickness select (8-96 px). Both dialogs show Style +
  Visibility only (Coordinates removed), no line-style picker; floating toolbar has colour
  (with opacity for Highlighter), tool-specific widths, no line style and no background button;
  selection marks the axes with bands only (no per-sample badges).
- Refactor: manifest `strokeControls`, `toolbarFill`, `selectionAxisMarkers`; Extend became its
  own `"extend"` settings feature (line family and channel variants keep it). Brush/Highlighter
  share one data-driven adapter (`BrushTool.ts`); shared `arrowHead` gained an open style.
- Fix: freehand samples keep their time between bars (`freehandTimeBetweenBars`, passed via
  `creationPointerProjection` for `pointer-continuous` tools). Snapping each sample to a bar
  turned round strokes into stairs at wide bar spacing; they are now smooth like TradingView.
- Compatibility: stored strokes are unchanged; older Highlighters keep rendering at least 8 px.
- Files: `types/drawingToolManifest.ts`, `drawing/tools/plugins/BrushTool.ts`, `shared.ts`,
  `axisLabels.ts`, `drawing/settings/drawingSettingsSchema.ts`, `LineStyleSections.tsx`,
  `DrawingSettingsFields.tsx`, `chart/DrawingSettingsToolbar.tsx`, `testing/toolFixtures.ts`,
  `chart/DrawingLayer.tsx`, `interaction/DrawingInteractionManager.ts`,
  `coordinates/drawingCoordinates.ts`, tests in `tests/drawing/`.

### Changed - Trend tools 1:1 with TradingView (2026-12-02)

- Feature: every tool in the Trend tools flyout (Trendline, Ray, Info line, Extended line, Trend
  angle, Horizontal line/ray, Vertical line, Crossline, Parallel channel, Regression trend, Flat
  top/bottom, Disjoint channel, Pitchfork + 3 styles) compared against tradingview.com and fixed:
  2px default width, blue ring/square handles, axis badges and highlight bands while selected and
  while creating, step-by-step creation preview, Info line stats panel, trend angle arc/label,
  aligned line text, channel 7-level editor, price offset/angle coordinates, regression colours and
  Pearson's R, Disjoint channel mirrored second line, pitchfork style selector, symbol-precision
  coordinates, background click selects channels/pitchforks, toolbar text colour and stroke
  controls for every stroke tool, flyout sections LINES/CHANNELS/PITCHFORKS and icons.
- Refactor: 12 per-tool plugins replaced by 4 data-driven factories; manifest-declared defaults
  via `resolveDrawingProperty`; dialog coordinates/visibility tabs built once; line-profile style
  rows moved to `LineStyleSections`; canvas memo hashes drawing identity instead of 200 lines of
  hand-listed fields (fixes missed repaints for new settings).
- Migration: legacy 4-point Disjoint channels are converted to the 3-anchor model on load.
- Fix (indicators): provider history is merged only as warm-up before the chart's first bar,
  and indicator series are clipped to the chart's own bars, so MA/VWAP/RSI/VSA always describe
  the candles on screen (previously fixture/foreign bars shifted the time scale and hid candles).
  Indicator panes use stretch factors (price max(3, 2n) : pane 1) instead of fixed 124px, so panes no
  longer collapse when several share a short chart. The drawing test harness now reports which
  readiness check failed.
- Docs/skills: new `.claude/skills/parity-workflow` (general parity procedure + dialog dump and
  CRLF-safe patch scripts); new lessons in `marketlens-lessons`.
- Files modified: `frontend/src/types/{drawing,drawingToolManifest,regressionTrend}.ts`,
  `frontend/src/components/chart/{DrawingLayer,DrawingSettingsToolbar,ObjectSettingsDialog,chartRegistry}.tsx?`,
  `frontend/src/components/chart/drawing/{drawingRenderer,DrawingToolIcon}`,
  `drawing/renderer/CanvasRenderer.ts`, `drawing/persistence/drawingCodec.ts`,
  `drawing/overlays/drawingOverlayTargets.ts`, `drawing/settings/*`,
  `drawing/tools/{adapters.ts,plugins/*}`, `frontend/src/services/{indicatorRuntimeCache,indicatorSeriesProjection}.ts`,
  `frontend/src/components/chart/{PriceChart.tsx,chartVisualProfile.ts}`, `frontend/tests/{drawing,chart}/*`,
  `.claude/skills/**`, `docs/*`.

### Docs - `marketlens-lessons` agent skill (2026-12-02)

- Feature: project skill `.claude/skills/marketlens-lessons` records verified lessons from recent
  bug fixes (viewport/zoom, series/drawings, data/backend, UI/CSS, testing, TradingView parity,
  tooling) with a format and rules so later agents add, correct or delete lessons.
  `.claude/CLAUDE.md` and `AGENTS.md` point to it. Lessons are taken from current code and live
  measurements, not from older CHANGELOG entries.
- Fix: control characters and lost backslashes in tool paths in `docs/HANDOFF.md` and
  `docs/NEXT_TASKS.md` (a shell escaping bug wrote a literal backspace / carriage return).
- Verified: TradingView wheel zoom measured with real input (plain wheel keeps the right edge,
  Ctrl + wheel keeps the bar under the cursor); MarketLens matches (`chartZoomAnchor.spec.ts`).
- Files modified: `.claude/skills/marketlens-lessons/**` (new), `.claude/CLAUDE.md`, `AGENTS.md`,
  `docs/{CHANGELOG,CURRENT_PROGRESS,HANDOFF,NEXT_TASKS}.md`.

### Changed - Ctrl/Cmd + wheel zooms around the cursor (2026-12-02)

- Feature: TradingView wheel zoom: plain wheel keeps the right edge fixed; Ctrl/Cmd + wheel (and
  trackpad pinch) keeps the bar under the cursor fixed. `PriceChart` sets
  `rightBarStaysOnScroll` per wheel event in the capture phase, before Lightweight Charts zooms.
- Tests: `tests/browser/chartZoomAnchor.spec.ts` covers both anchors.
- Files modified: `frontend/src/components/chart/PriceChart.tsx`,
  `frontend/tests/browser/chartZoomAnchor.spec.ts` (new).

### Fixed - README logo invisible on GitHub dark mode (2026-12-04)

- Fix: the `<picture>` light/dark switch followed the OS theme, so GitHub dark mode on a light
  OS showed the black mark on a near-black page. READMEs now use one logo that works on both:
  the white eye on a black rounded tile (`docs/media/logo.svg`, same as the app icon).
- Files modified: `README.md`, `README.en.md`, `docs/media/logo.svg` (new),
  `docs/{CHANGELOG,HANDOFF}.md`.

### Fixed - Page description no longer mentions removed SMC (2026-12-04)

- Fix: the site `<meta name="description">` advertised Smart Money Concepts, which was removed;
  it now lists charts, 87 drawing tools, Market Replay, alerts, journaling, analytics and
  risk-checked multi-account MT5 execution.
- Files modified: `frontend/src/app/layout.tsx`, `docs/{CHANGELOG,HANDOFF}.md`.

### Changed - New monochrome logo (2026-12-04)

- Feature: replaced the violet lens/candles logo with a monochrome "eye" mark (solid almond with
  a candlestick cut out), in the TradingView spirit: one colour, solid geometric shapes, no
  coloured tile. Favicon (16/32/48/256) and `icon.svg` are a white eye on a black rounded tile;
  `apple-icon.png` is full-bleed. READMEs show the bare mark via `<picture>`, white for GitHub
  dark mode and black for light mode. Push notifications keep using `/favicon.ico`.
- Files modified: `frontend/src/app/{favicon.ico, icon.svg (new), apple-icon.png (new)}`,
  `docs/media/{logo-dark.svg, logo-light.svg}` (new), `README.md`, `README.en.md`,
  `docs/{CHANGELOG,CURRENT_PROGRESS,HANDOFF}.md`.

### Docs - README demo GIF and screenshots (2026-12-04)

- Feature: README (vi + en) now opens with a demo GIF (Fib Retracement, Long Position, pattern
  tools menu, alerts panel) and has a Screenshots section (terminal, drawing tools, indicators,
  alerts), all captured from the live app with real market data.
- Files modified: `README.md`, `README.en.md`, `docs/media/{demo.gif, terminal.png,
  drawing-tools.png, indicators.png, alerts.png}` (new), `docs/{CHANGELOG,CURRENT_PROGRESS,
  NEXT_TASKS,HANDOFF}.md`.

### Docs - README rewrite for GitHub discoverability (2026-12-02)

- Feature: rewrote both READMEs (Vietnamese and English) from marketing copy into a developer
  README: badges (CI, stars, stack), highlights with verified counts (87 drawing tools from
  `ALL_DRAWING_TOOL_IDS` minus cursors/eraser/measure), grouped feature and drawing-tool lists,
  Mermaid architecture diagram, tech stack, frontend-only quick start, full-backend run steps,
  tests, project structure, roadmap links, contributing, security reporting, disclaimer and a
  star-history chart. No screenshots yet: the live API returned Cloudflare 530 while writing.
- Files modified: `README.md`, `README.en.md`, `docs/{CHANGELOG,CURRENT_PROGRESS,NEXT_TASKS,HANDOFF}.md`.

### Changed - TradingView zoom/viewport, instant interval switching, dead-code cleanup (2026-12-02)

- Feature: interval/symbol changes keep the current zoom (bar spacing) and return to the latest
  bar; only "Reset chart view" restores the default zoom (`ChartViewportController.reset`).
- Feature: TradingView navigation: on-hover bar near the bottom of the chart (zoom out/in, scroll
  left/right, reset) and a "Scroll to the most recent bar" button when the latest bar is
  off-screen (`ChartNavigationControls`); keyboard Ctrl+Up/Down zoom, Left/Right scroll one bar
  (when no drawing is selected), Alt+R reset view.
- Feature: no loading flash when switching intervals. Favorite intervals are prefetched in the
  background after the active chart loads (`useMarketData`), and the loading pill only shows
  when a load takes over 400ms (`useDelayedFlag`).
- Fix: OANDA provider ignored the `NEXT_PUBLIC_OANDA_ACCOUNT_ID` fallback it computed.
- Refactor: removed 89 unused exports (API client calls, store getters/atoms, math/time/format
  helpers, legacy constants) and 4 dead modules (`UserMenu`, `TradePanel`, `ui/Panel`,
  `chart/interaction/ChartInteractionManager`); no unused locals remain (`tsc --noUnusedLocals`).
- Files modified: `frontend/src/components/chart/{ChartNavigationControls.tsx (new),
  chartViewportController.ts, chartRegistry.ts, PriceChart.tsx, ChartArea.tsx}`,
  `frontend/src/hooks/{useHotkeys.ts, useMarketData.ts, useDelayedFlag.ts (new)}`, many files
  under `frontend/src/{services,store,types,utils}` (dead-code removal),
  `frontend/tests/chart/chartViewportController.test.ts`.

### Fixed - Unit test build drops TypeScript 7-removed node10 resolution (2026-12-02)

- Fix: `frontend/tsconfig.test.json` now uses `moduleResolution: "bundler"` with CommonJS output
  (the same pairing `tsconfig.tools.json` already uses) instead of the removed `node`/node10 mode,
  and drops the `ignoreDeprecations: "6.0"` escape hatch. Node16/NodeNext was rejected: it treats
  the ESM-only `lightweight-charts` type imports as CJS-to-ESM imports (TS1541/TS1479). Bundler
  resolution keeps the `@/*` and `ky` shim path aliases and the CommonJS emit, so no runtime app
  code or test runner changed. The test config also type-checks under the TypeScript 7 `tsc`.
- Verified: `npm run test:build`; unit suites drawing 278, ui 65, alerts 92, watchlist 29,
  chart 210, architecture 16, replay 46, trade 84, position 57, indicator-catalog 3, all passing;
  `npm run typecheck` and `npm run lint` clean.
- Files modified: `frontend/tsconfig.test.json`, `docs/CHANGELOG.md`, `docs/NEXT_TASKS.md`,
  `docs/HANDOFF.md`.

### Fixed - Playwright suite green (84 passed) (2026-12-02)

- Fix: history prepend kept the view only by luck. The deferred logical-range restore ran before
  the time scale applied the new newest-bar index, overflowed the right-offset clamp and jumped to
  the far right. A pure prepend now restores the right offset (`scrollToPositionIfRevision`).
- Fix: deferred viewport restores/resets are guarded by `mutationToken()` (real input and
  programmatic writes only), so passive range notifications after a data swap no longer cancel the
  symbol-change reset.
- Fix: desktop toolbar and mobile Draw sheet list the same tools via
  `isDrawingToolListedInPalette` (mobile was missing cursor tools).
- Fix: drawing Coordinates tab maps bar indices to the bars the main chart renders
  (`getMainChartBarTimes`), not the possibly empty global candle store.
- Fix: mobile magnet choices and interval-visibility rows meet the 44px touch target and no
  longer overflow the settings sheet. `IconButton` exposes `aria-pressed` for toggles.
- Tests: updated for the Symbol Search dialog, TradingView palette colors and menu widths, the
  per-unit Visibility tab, in-app prompts, and toasts unrelated to the action under test.
- Files modified: `frontend/src/components/chart/{PriceChart,chartViewportController,chartRegistry,
  ObjectSettingsDialog}.tsx/ts`, `chart/drawing/{coordinates,settings}/*`, `types/drawingToolManifest.ts`,
  `toolbar/DrawingToolbar.tsx`, `mobile/MobileDrawingPalette.tsx`, `ui/IconButton.tsx`,
  `app/globals.css`, `frontend/tests/browser/*.spec.ts`.

### Fixed - Pine hline()/fill() span the pane; no endless right scroll (2026-12-02)

- Fix: `hline()`/`fill()` guides (e.g. Better RSI 80/70/60/40/30/20 and the 30–70 band) were
  projected onto a stale visible range, so they started mid-pane after panning. They now span
  from the first to the last loaded candle, independent of the viewport.
- Fix: the projection no longer emits future whitespace points. Those points added time-scale
  slots, and each re-projection let the chart scroll further right, so it could be dragged into
  empty space forever. The right margin is now painted by `ReferenceExtensionPrimitive` (a series
  primitive that draws the same line/band from the last bar to the pane edge), like TradingView.
- Files modified: `frontend/src/services/indicatorSeriesProjection.ts`,
  `frontend/src/components/chart/PriceChart.tsx`,
  `frontend/src/components/chart/referenceExtensionPrimitive.ts` (new),
  `frontend/tests/chart/indicatorSeriesProjection.test.ts`.

### Changed - TradingView parity: icons, panels, dialogs, menus, toasts (2026-12-02)

- Feature: in-repo icon set `frontend/src/components/ui/icons.tsx` (original thin-stroke 24px glyphs,
  lucide-compatible props: `size`, `strokeWidth`, `absoluteStrokeWidth`; `IconComponent` type);
  `lucide-react` removed from `package.json`. Drawing tools use the 28px `DrawingToolIcon` set.
- Feature: `CommandManager` notifies subscribers (`subscribe`/`getSnapshot`, only when
  undo/redo availability changes); header Undo/Redo use `useCommandHistoryState()`.
- Feature: shared TradingView chrome in `globals.css` (`tv-menu*`, `tv-dialog*`, `tv-button*`,
  `tv-input`, `tv-floating-toolbar`) now inside `@layer components` so utilities can override.
  Applied to: context menu, dropdowns, color picker, floating drawing toolbar, favorites bar,
  drawing-tool flyouts, object/position/indicator settings, coordinates and visibility tabs
  (per-unit interval ranges), Save template, Go to, time-zone menu, Indicators dialog, alert
  create/edit dialogs, MT5 order editor, live-order confirm, app settings, timeframe dialogs,
  trade dialogs, replay floating toolbar, chart loading pill, risk panel.
- Feature: Symbol Search is a TradingView-style dialog (category pills, ranked results, keyboard
  navigation) shared by the header symbol pill and the watchlist "Add symbol" action.
- Feature: Alerts panel (create form grid, Active/Triggered/Expired/Log sections, notification
  checkboxes), Replay bottom panel, Watchlist header and empty state, main corner menu (account,
  theme, language, market-data status), widget rail panel launchers, error/notification toasts and
  the loading splash (workspace skeleton + spinner) restyled to match TradingView.
- Removed: `AuthControl.tsx`, `LanguageMenu.tsx`, `ConnectionBadge.tsx` (folded into `MainMenu.tsx`).
- Files modified: `frontend/src/components/**` (see commit), `frontend/src/app/globals.css`,
  `frontend/package.json`, `frontend/package-lock.json`, `frontend/tests/**`.

### Fixed - Motionless click no longer commits a drawing move (2026-12-02)

- Fix: `TransformSession.pointerAdjustedForSnap` applied the snap as `dragStart + snapped - reference`,
  which drifts by one ulp even when nothing snaps; a click/double-click on a drawing body then
  committed a "move" with ~1e-14 price noise and bumped `clientRevision`. It now adds only the
  snap's own correction to the pointer (regression test in `tests/drawing/transformSession.test.ts`).
- Tests: the mobile watchlist delete confirmation is queried as `alertdialog` (its real ARIA role).
  Both previously failing Playwright tests now pass.
- Files modified: `frontend/src/components/chart/drawing/interaction/TransformSession.ts`,
  `frontend/tests/drawing/transformSession.test.ts`, `frontend/tests/browser/platformUi.spec.ts`.

### Changed - Long/Short Position matches TradingView; renderer refactor (2026-12-02)

- Feature: Position tool UI follows TradingView (measured on tradingview.com): 20% profit/stop zones
  without borders or level lines; Target/Stop labels centred outside the box with a 12px gap;
  two-line "Open/Closed PnL, Qty / Risk/reward ratio" label under the entry line, coloured by P&L;
  rectangular price-axis level labels; blue price-axis band when selected; progress fill and dashed
  entry→exit guide once filled. Stats and handles show on hover or selection ("Always show stats"
  now defaults off).
- Feature: four round handles like TradingView — target (price only), entry (price + start time),
  stop (price only), right edge (width only) — replacing six square handles.
- Feature: default box width is ~128px (TradingView) instead of a 20-bar minimum.
- Feature: drawing-toolbar group buttons activate the last-used tool; a slim arrow on the right
  edge opens the flyout (TradingView). Placing a position no longer shows a "ticket prepared" toast
  (the Trade ticket is still prefilled). Loading splash is a flat chart-coloured screen.
- Refactor: `positionRenderer.ts` rewritten as scene → zones → axis → stats → handles (~470 lines
  vs ~800); duplicate hit detection and `positionLabelLayout` removed; adapters can provide
  `renderHoverOverlay`, which `CanvasRenderer` paints above drawings for the hovered item.
- Feature: header "Alert" (TradingView wording, no count badge) vs. the rail's "Alerts"; rail
  watchlist button is "Watchlist, details and news"; Layout menu "New chart tab" is a menuitem.
- Fix: `next.config.mjs` allows dev origin `127.0.0.1`; Next was answering 403 for dev chunks there,
  so Playwright (which serves on 127.0.0.1) never mounted the app.
- Tests: browser specs open tool groups via the "More tools: <group>" arrow, add chart tasks via the
  Layout menu when the single-task strip is hidden, and allow half-a-bar snapping drift for inline
  text editors.
- Files modified: `frontend/src/components/chart/drawing/tools/{positionRenderer,positionGeometry,positionProjectedGeometry,positionCreation,positionHitResolution,ToolRegistry}.ts`,
  `frontend/src/components/chart/drawing/renderer/CanvasRenderer.ts`, `frontend/src/components/chart/{DrawingLayer,PositionSettingsDialog}.tsx`,
  `frontend/src/components/toolbar/DrawingToolbar.tsx`, `frontend/src/components/layout/Splash.tsx`, `frontend/src/store/chartStore.ts`,
  `frontend/src/i18n/localization.ts`, position and browser tests.

### Changed - Broker-case symbol names in the UI (2026-12-01)

- Feature: `displaySymbol()` (`services/market-data/symbols.ts`) shows the MT5 catalog's exact name
  (`XAUUSDm`) wherever a symbol is displayed: header symbol pill, symbol search, chart legend,
  price-marker title, watchlist rows/search/drag label, mobile symbol picker and markets. App state,
  storage keys and API requests keep the upper-case ids unchanged.
- Files modified: `frontend/src/services/market-data/symbols.ts`, `frontend/src/components/toolbar/SymbolSearch.tsx`,
  `frontend/src/components/chart/{ChartArea,PriceChart}.tsx`, `frontend/src/components/watchlist/Watchlist.tsx`,
  `frontend/src/components/mobile/{MobileMarkets,MobileSymbolPicker}.tsx`, `frontend/tests/chart/marketSymbols.test.ts`.

### Changed - TradingView last-price label and price axis (2026-12-01)

- Feature: the current-price marker is TradingView's flat box inside the price axis (price row +
  countdown row, 17px each, 12px Trebuchet stack, candle colour) with no symbol tag or arrow.
- Feature: countdown uses two-digit fields ("07:47", "04:05:06"); price axis and canvas use
  thousands separators ("3,655.000") and the TradingView font stack.
- Files modified: `frontend/src/components/chart/{PriceChart.tsx,chartVisualProfile.ts,countdownPresentation.ts}`,
  `frontend/tests/chart/countdown.test.ts`, `frontend/tests/browser/{chartLayoutWorkspace,desktopOverlayRegression}.spec.ts`.

### Fixed - MT5 history for case-sensitive broker symbols (2026-12-01)

- Fix: the MT5 sidecar maps `history.request` symbols (uppercased by Go) back to the broker's exact
  catalog name, so brokers with lowercase suffixes (Exness `XAUUSDm`) return candles instead of
  `symbol_select(XAUUSDM) failed`. Stream subscriptions already did this.
- Files modified: `backend/bridge/mt5_stream/mt5_server.py`, `backend/bridge/mt5_stream/test_mt5_server.py`.

### Changed - TradingView 1:1 desktop UI, Smart Money Concepts removed (2026-12-01)

- Feature: desktop shell reproduces TradingView Supercharts geometry (38px header, 52px drawing
  toolbar, 4px gutters, 302px widget pages + 45px right icon rail, 38px time-range bar, 38px
  bottom text-tab bar) and palette (dark #222/#000, light #ebebeb/#fff, accent #2962ff,
  Trebuchet MS/system font stack). Chart canvas colours follow the same palette.
- Feature: header reordered like TradingView (symbol pill, intervals, Indicators, Alerts, Replay,
  layout menu, settings, fullscreen, snapshot, theme, language, connection, Trade pill, auth);
  chart legend is plain text; the task-tab strip only appears with 2+ tasks ("New chart tab" moved
  into the layout menu).
- Removed: Smart Money Concepts engines, worker, store, overlay layer, toolbar/mobile menus,
  replay dashboard SMC stats, tests, and the backend `user_settings.smc` settings section
  (migration 0043 drops the column). Brand identifiers such as the `SMC:` order-comment prefix,
  `smc-terminal` IndexedDB name and "SMC Terminal" labels are unrelated and kept.
- Files modified: `frontend/src/app/globals.css`, `frontend/src/components/layout/{TerminalLayout,RightSidebar,BottomPanel}.tsx`,
  `frontend/src/components/toolbar/{TopToolbar,DrawingToolbar,SymbolSearch,TimeframeSelector,IndicatorMenu,ChartSettingsMenu}.tsx`,
  `frontend/src/components/chart/{ChartArea,ChartTimeToolbar,chartTheme}.ts(x)`, `frontend/src/components/ui/{IconButton,Resizer}.tsx`,
  `frontend/src/components/desktop/DesktopTerminal.tsx`, `frontend/src/store/workspaceDefaults.ts`, i18n, mobile tools,
  replay dashboard, bootstrap/hydration hooks, tests; `backend/internal/settings/*`,
  `backend/internal/workspace/handler_test.go`, `backend/migrations/0043_drop_user_settings_smc.*`; docs.

### Changed - Managed MT5 worker off, repository slimmed (2026-12-01)

- Feature: `run-backend-production.ps1` skips managed MT5 worker (mt5_vm) install, receipt and
  readiness gates unless `EXECUTION_MT5_MANAGED_WORKER_ENABLED=true` (default false).
- Removed old-coder and codebase-memory mandates from `AGENTS.md`.
- Deleted `tools/`, `.artifacts/`, `.codebase-memory/`, `.cbmignore`, `docs/agent-evidence/`,
  `docs/fixtures/`, and historical/phase documentation; added consolidated `docs/ARCHITECTURE.md`.
- Files modified: `run-backend-production.ps1`, `backend/.env.example`, `AGENTS.md`,
  `.github/workflows/ci.yml` (comments), `docs/*`, `backend/docs/*`, `frontend/docs/ARCHITECTURE.md`,
  `backend/README.md`, `backend/execution/README.md`, `backend/bridge/mt5_vm/README.md`,
  `frontend/README.md`, `frontend/tools/source-state-lightweight-charts.mjs`.

### Changed - Managed MT5 Windows credential custody (2026-08-24)

- Replaced the managed-MT5 HashiCorp Vault client, runtime settings, token file, disposable server,
  and capability gate with a source-owned Windows Credential Manager adapter.
- Added opaque 128-bit targets, bounded/versioned blobs, sanitized typed errors, exact idempotent
  deletion, buffer clearing, stale-canary cleanup, and a startup write/read/delete/absence probe.
- Preserved authenticated connect/rotate/grant/remove ordering while keeping broker passwords out of
  PostgreSQL, Rust, worker arguments/environment, browser responses, and logs.
- Added real Windows lifecycle tests, 10,000 property cases, five credential-store mutants, Linux
  fail-closed compilation, updated operator/security docs, and legacy-setting rejection.

### Added - Bare-metal managed MT5 + automatic EA lifecycle (2026-08-23)

- Completed the authenticated browser-to-Go/Vault-to-Rust worker lifecycle for a bounded one-host
  deployment: durable generation-fenced placement, one-time credential grants, redirected-stdin MT5
  login, exact terminal identity, named-pipe EA 1.26 bootstrap, readiness, reconnect, cleanup, and
  restart recovery.
- Added the dry-run-first bare-metal worker installer/status tooling with exact roots, hash/signature
  and topology attestation, protected ACLs, a dedicated interactive Scheduled Task, immutable
  installed agent copy, loopback-only HTTP exception, and correct long-running task health.
- Added migration `0042`, owner/identity HMAC boundaries, browser password clearing, EA publication,
  changed-line coverage, mutation controls, capability/secret gates, and the single persisted
  `tools/verify-mt5-baremetal-managed-ea.ps1` entry point.
- Production build and CI artifact paths now build/package `mt5-vm-agent.exe`; deploy verifies it and
  preflights the required identity-key file. The canonical runner wires that file to Rust but does
  not install or launch the worker.
- Added `MT5_BAREMETAL_MANAGED_EA_RUNBOOK.md`. Production cutover and the R15-9 two-owner/three-Demo
  broker gate remain separate explicit actions; no Live/funded operation was authorized.
- Wired the desktop/mobile managed MT5 dialog to the authenticated Go connector API for connect,
  credential rotation/reconnect, registry refresh, disconnect, and removal. The shared client uses
  the production `NEXT_PUBLIC_API_BASE_URL` and cookie session; backend capability advertisement
  controls whether the managed flow is visible.

### Added - MT5 local image automation and broker-neutral enrollment (2026-08-21)

- Added hash/signer-pinned unattended installation for one to four distinct MT5 terminal slots,
  exact terminal/profile/catalog/license attestation, manifest validation, transactional golden
  image policy, bounded/coalesced Hyper-V worker policy, and explicit host bootstrap opt-in.
- Added exact-PID official MT5 server-catalog enrollment using current-user DPAPI credentials only
  in memory. Reusable automation remains broker-neutral and emits no login, password, or server.
- Refreshed the disposable FTMO credential and enrolled a clean signed Exness slot. The safe
  Python/API bootstrap and final FTMO/Exness single/coexisting read-only matrix pass; the older
  `-10005` result is historical RED evidence.
- Added the single PowerShell gauntlet for the new scope: 96 Python tests, 14 parser checks, 26/26
  mutation controls, secret/process-argument gates, clean bootstrap, and the real read-only matrix
  pass. No order mutation was invoked.
- Real golden-VHDX publication and worker registration remain fail-closed until the local host has
  Hyper-V management plus an operator-supplied base VHDX, virtual switch, guest provision/self-test,
  worker health, and private registration integration.

### Added - MT5 VM connector Phase 4a/4b read synchronization (2026-08-20)

- Wired authenticated Rust worker ingestion for account, positions, pending orders and
  instruments with atomic worker/session/lease/sequence fencing, identity mismatch rejection,
  complete-vs-partial reconciliation and paired portfolio freshness.
- Added owner-scoped Go snapshot/history routes and Rust admin reads. Public responses contain
  normalized values only; history windows, rows, limits and tamper-evident cursors are bounded.
- Added Python normalization for `history_orders_get`/`history_deals_get`, stable agent wire names
  (`instrument_snapshot`, `orders_history_snapshot`, `deals_snapshot`), and migration `0041` for
  normalized order history, deals and explicit coverage state.
- Added `tools/verify-mt5-phase4.ps1` as the single fail-closed gauntlet. Rust gateway 93/93,
  agent 22/22 (one credentialed live test ignored), Python 37/37, Go `./...`, and Go vet pass.
  The persisted manual runner kills 5/5 safety mutants.
  PostgreSQL 0040/0041 round-trip is intentionally BLOCKED until a disposable database URL is
  supplied; no production migration or live broker operation was performed.
- Files added/updated: `backend/migrations/0041_mt5_vm_history_sync.{up,down}.sql`, Rust gateway
  sync/control/main, MT5 agent protocol, Python adapter/tests, Go connector client/handler/tests,
  `tools/verify-mt5-phase4.ps1`, and the Phase 0-4 evidence/operator docs.

### Added - MT5 VM connector Phase 4a increment 1: read-sync foundation (2026-08-19)

- Added migration `0040_mt5_vm_read_sync`: five additive tables holding normalized, non-secret
  observations for account state, positions, pending orders and symbol specifications, plus
  `execution_mt5_vm_sync_state` recording the per-family high-water mark, last result and last
  error code. Every row carries a sync envelope (worker, lease generation, worker session
  generation, sync sequence, observed_at) so a write can be fenced before it lands. Verified
  up -> down -> up against a real PostgreSQL 17.6. No column was added to an existing table; the
  freshness anchors from `0038` are reused.
- Added `execution-gateway/src/mt5_vm_sync.rs`: the decision core for plan invariant 8, "empty is
  not unknown". Only a `complete` snapshot may delete rows it does not mention or advance a
  freshness anchor; `partial` and `failed` still upsert what they observed but may never remove
  anything. A `complete` snapshot with zero rows does clear the portfolio, so the rule cannot decay
  into "never delete". Also fences stale/ahead lease generations, replaced worker sessions and
  replayed sequences, matches broker identity, classifies freshness (a future timestamp is stale,
  a non-authoritative observation is never fresh), and refuses any decimal that is not a plain
  decimal string. Written RED first: 19 of 21 tests observed failing before implementation.
  23 new tests; the gateway suite is 90/90.
- Added `bridge/mt5_vm/phase4_snapshots.py`: read-only normalization of MT5 into stable lowercase
  names, string decimals and opaque string tickets. An unknown MT5 enum raises rather than being
  guessed; NaN and infinity are refused; only a masked four-digit login suffix travels. The
  collector distinguishes an empty tuple (`complete`, empty) from `None` (`failed`) from one
  unusable row (`partial`). 17 new tests; the Phase 1 adapter tests still pass.
- **Not complete.** The SQL ingestion transaction, the owner-scoped Go read API, the
  `InstrumentSnapshot` agent message kind, the gauntlet script and the mutation controls are
  increment 2. SPEC scenarios 8 and 9 are unverified. See
  `docs/agent-evidence/mt5-vm-phase4a-read-sync/EVIDENCE.md` section 6.
- Files added: `backend/migrations/0040_mt5_vm_read_sync.{up,down}.sql`,
  `backend/execution/crates/execution-gateway/src/mt5_vm_sync.rs`,
  `backend/bridge/mt5_vm/phase4_snapshots.py`,
  `backend/bridge/mt5_vm/test_phase4_snapshots.py`,
  `docs/MT5_WINDOWS_VM_CONNECTOR_PHASE4A.md`,
  `docs/agent-evidence/mt5-vm-phase4a-read-sync/{SPEC,EVIDENCE}.md`. One line added to
  `execution-gateway/src/main.rs`.

### Fixed - `backend-artifact` packaging crashed on its first CI run (2026-08-19)

- The `Package artifact` step in `.github/workflows/ci.yml` derived the `SHA256SUMS` paths with
  `-replace '^\.\', '' -replace '\', '/'`. Both patterns end in a dangling backslash escape,
  so PowerShell rejected them before a single file was hashed:
  `The regular expression pattern ^\.\ is not valid.` The job failed with exit code 1 right
  after the `Copy-Item` of `execution-gateway.exe`, so no artifact was ever published.
- The relative path is now derived the same way `tools/verify-backend-deploy.ps1` derives it -
  `Substring` against the pushed stage directory, `TrimStart('\')`, and a literal
  `.Replace('\', '/')` - so no regex is involved and the two packagers cannot drift. `SHA256SUMS`
  is excluded by name before hashing rather than by comparing the computed relative path.
- Files modified: `.github/workflows/ci.yml`.

### Added - One-command backend deploy from CI artifacts (2026-08-19)

- Added the `backend-artifact` job to `.github/workflows/ci.yml`. On every push, after the existing
  `backend` and `execution-rust` test jobs pass, it builds `api.exe`, `migrate.exe`,
  `mt5-stream.exe` (`CGO_ENABLED=0`, `-trimpath`) and the release `execution-gateway.exe` on
  `windows-latest`, then publishes them with a `MANIFEST.json` and `SHA256SUMS`. A `v*` tag also
  attaches the zip to a GitHub Release. The job never deploys.
- Added `tools/deploy-backend.ps1`, the one command for the production host. It resolves the
  artifact (local `-ArtifactPath`, `gh run download`, or `gh release download -Tag`), verifies every
  file against `SHA256SUMS`, refuses an artifact whose commit does not match the checked-out `HEAD`
  unless `-AllowCommitMismatch` is given, refuses to proceed when a foreign process holds a target
  port, applies forward-only migrations with the packaged `migrate.exe`, and then delegates the
  restart to `run-backend-production.ps1 -SkipPull -SkipBuild -SkipMigrations`. Binaries roll back
  automatically on a failed restart; migrations never do.
- The production host no longer needs Go or Rust. It needs PowerShell, the managed MT5 Python
  environment, and either `gh` or a downloaded artifact.
- Added `tools/lib/MarketLensBackend.psm1` (env, bind-port, listener-ownership and checksum
  helpers) and `tools/verify-backend-local.ps1`, which starts the compiled API and Rust gateway and
  probes twelve endpoints, asserting 401 when the protected surface is mounted and 404 when it is
  not, and failing on any 5xx.
- Added `tools/verify-backend-deploy.ps1`, a seven-layer fail-closed gauntlet.
- `run-backend-production.ps1` is unchanged; the deploy path delegates to it rather than
  reimplementing restart, MT5 startup or health gating.
- Files modified: `.github/workflows/ci.yml`, `AGENTS.md`, `docs/OPERATIONS.md`,
  `docs/{CURRENT_PROGRESS,NEXT_TASKS,HANDOFF,KNOWN_ISSUES}.md`,
  `docs/agent-evidence/backend-oneshot-deploy/{SPEC,EVIDENCE}.md`, and new files under `tools/`.

### Changed - Frontend framework toolchain upgrade: Next 16.3.1, Tailwind 4.3.3, TypeScript 7.0.2 (2026-08-18)

- Upgraded Next.js and `eslint-config-next` to `16.3.1`, Tailwind CSS to `4.3.3`
  with the dedicated `@tailwindcss/postcss` plugin, and the TypeScript CLI to
  `7.0.2` (npm alias `@typescript/native`). `typescript` now resolves to
  `@typescript/typescript6@6.0.2`, which keeps the JavaScript compiler API that
  typescript-eslint requires; TypeScript 7 has none. Removed direct
  `autoprefixer`, which Tailwind v4 subsumes.
- Migrated Tailwind to the CSS-first theme: every terminal, ink, brand, market,
  font, radius, shadow and transition token now lives in `@theme` inside
  `src/app/globals.css`, and `tailwind.config.ts` is deleted.
- Fixed a Tailwind v4 cascade-layer regression: v4 emits utilities inside real
  CSS layers, so the unlayered `button, input, select, textarea { font: inherit }`
  reset in `globals.css` began outranking every `text-*`/`font-*` utility on
  buttons and inputs. Element-level resets now live in `@layer base`, restoring
  the v3 relationship. This had widened the desktop toolbar past its container.
- Reverted three upgrader rewrites of runtime strings: the DOM event name
  `"blur"` had been renamed to `"blur-sm"` in `PriceChart.tsx` and
  `TradeWorkspace.tsx` (leaking window listeners) and in the `commitMode` union
  in `PositionSettingsDialog.tsx`.
- Removed `baseUrl` from all three tsconfigs and moved the test/tools projects
  from `moduleResolution: "Node"` to `"bundler"`; TypeScript 7 removed both
  options. CommonJS emit for `node --test` is unchanged.
- Fixed two issues reported by the React Compiler lint rules that ship enabled in
  `eslint-config-next@16.3.1`: a cursor write through a borrowed ref in
  `CursorModeOverlay.tsx` and a non-memoized `useMemo` dependency in
  `TradeWorkspace.tsx`.
- Build-time type checking runs through the TypeScript 6 API rather than the
  TypeScript 7 CLI, because Next resolves its CLI strictly as `typescript/bin/tsc`.
  Type errors are never ignored, and TypeScript 7 checks the same project through
  `npm run typecheck`.
- Added `tools/verify-frontend-framework-upgrade.ps1` (nine-layer fail-closed
  gauntlet) and `frontend/tests/architecture/frameworkToolchainUpgrade.test.ts`.
- Files modified: `frontend/package.json`, `frontend/package-lock.json`,
  `frontend/postcss.config.mjs`, `frontend/next.config.mjs`,
  `frontend/src/app/globals.css`, `frontend/tsconfig.json`,
  `frontend/tsconfig.test.json`, `frontend/tsconfig.tools.json`,
  `frontend/tailwind.config.ts` (deleted), 78 Tailwind-utility-bearing
  `frontend/src/**/*.tsx` files, `frontend/tests/architecture/frameworkToolchainUpgrade.test.ts`,
  `tools/verify-frontend-framework-upgrade.ps1`,
  `docs/agent-evidence/frontend-framework-upgrade/{SPEC,EVIDENCE}.md`,
  `docs/{CURRENT_PROGRESS,NEXT_TASKS,HANDOFF,KNOWN_ISSUES,SECURITY}.md`,
  `frontend/docs/{ARCHITECTURE,PLATFORM_UI_ARCHITECTURE}.md`.

### Fixed - Bounded PostgreSQL push-evaluator egress (2026-08-13)

- Reduced the default durable alert-evaluator cadence from 15 seconds to 60
  seconds so closed-browser alert polling does not generate unnecessary
  PostgreSQL reads and compare-and-swap writes during idle periods.
- Changed push-device compare-and-swap writes to return only the FCM token and
  new state version. The API no longer reads or echoes the wide alert,
  last-price, and evaluator-state JSONB columns after every successful update.
- Added a regression check for the compact write response and documented Neon
  data-transfer quota failures as an external readiness/deployment blocker.

### Added - MT5 Windows VM connector Phase 3 vault and account API (2026-08-13)

- Added migration `0039` for credential revisions, restart-safe pending secret
  references, removal state, and one-time worker grant hashes. PostgreSQL stores
  no raw grant token or broker password.
- Added a backend-owned Vault KV v2 client and authenticated connect, status,
  reconnect/rotate, disconnect, and remove routes with owner injection, revision
  fencing, rate limits, compensation, permanent credential-version deletion, and
  audit. Worker grants are bound to the exact worker/session/lease/command and
  consumed in Rust before Vault retrieval.
- Added a backend capability response and bilingual English/Vietnamese desktop
  and mobile UI. There is no frontend managed-connector feature env; the flow is
  shown only when Go confirms Vault-backed support.
- Verified the 67-test Rust gateway suite, Go config/execution/Vault/API tests,
  TypeScript typecheck, i18n completeness, and whitespace checks. Operational
  activation remains gated by `MT5_WINDOWS_VM_CONNECTOR_PHASE3.md`.

### Added - Durable MT5 Windows VM control plane Phase 2 (2026-08-12)

- Added migration `0038` for non-secret VM account bindings, a versioned worker
  registry, hashed generation-fenced worker sessions, monotonic account leases,
  and durable lifecycle commands/acknowledgements. Existing accounts remain on
  `connector_kind=ea` unless explicitly migrated to `windows_vm`.
- Added private execution-gateway worker hello, heartbeat, poll, and ack routes;
  admin registry/command routes; compatible `SKIP LOCKED` placement; heartbeat,
  lease, and deadline fencing; bounded command redelivery; and a complete-sync
  ready gate. Scheduling remains capped at four terminals per worker.
- Added an independent optional worker bootstrap secret. Enrollment is disabled
  when it is absent, stores only worker-session token hashes, and cannot use the
  execution admin credential. No public credential or order route was added.
- Added shared strict Phase 2 DTOs and eight control-plane regression tests. The
  full execution-gateway suite passes 64 tests; operational activation remains
  gated on disposable-PostgreSQL restart and signed-worker rotation/reassignment
  evidence documented in `MT5_WINDOWS_VM_CONNECTOR_PHASE2.md`.

### Added - Secure multi-runtime MT5 Windows VM connector Phase 1 prototype (2026-08-12)

- Added authenticated, versioned HMAC control/adapter frames with replay,
  expiry, identity, lease, frame-size, and redaction guards; bounded per-account
  command/event queues; startup throttling; and explicit runtime transitions.
- Added a pool of separately installed, signed and pinned terminal slots,
  restrictive ACL/reparse validation,
  Windows Job Object process/memory limits, a read-only single-account Python
  adapter, and a local lifecycle harness for provision, two clean restarts,
  forced crash recovery, heartbeat, and graceful stop.
- Verified 21 Rust tests and ten Python Phase 1 tests. Added effective disabled
  MCP configuration in the real MetaTrader instance directory, strict Job
  inheritance before adapter bootstrap, safe Python IPC error classes, and a
  Windows regression proving initialize failure leaves no terminal or adapter.
  Resolved the fresh-start IPC blocker by using the supported installed-slot,
  non-portable boundary and pinning the enrolled broker catalog from the actual
  MetaTrader instance directory. The credentialed FTMO provision, two clean
  restarts, forced crash recovery, heartbeat, graceful stop, and one-pair settled
  CPU/RSS observation pass. Smart App Control blocks the unsigned debug agent,
  so the explicit ignored Rust live-test host supplies driver/Job Object evidence;
  a signed normal-agent rerun, independent FTMO web comparison, and live
  two-account isolation remain before Phase 1 can move beyond conditional pass.
  The Phase 1 entrypoint has no default shared terminal, requires an explicit
  valid Authenticode agent on the normal path, and keeps `-AgentPath` mutually
  exclusive with its Cargo-only Application Control live-test path.

### Added - Secure multi-terminal MT5 Windows VM connector Phase 0 (2026-08-12)

- Replaced and deleted the TickerAll/MetaApi cloud-provider plan with the
  authoritative Windows VM Plans 0-9. Users remain browser-only while one Rust
  worker supervises multiple isolated MT5 terminal/Python-adapter pairs.
- Added the `mt5-vm-agent` Rust crate with bounded preallocated O(1) runtime
  lookup, isolated account paths, hard capacity limits, and non-zero/stale lease
  fencing. Six Rust tests pass.
- Added a read-only Python/PowerShell Phase 0 harness. DPAPI ciphertext stays
  outside Git, plaintext travels only over redirected stdin, account results are
  refused inside the repository, and no order API is present. Eight Python tests
  and all four host checks pass. Fixed the stdin entrypoint's double-validation
  bug and added an end-to-end regression for the executable path.
- Provisioned an ignored managed Python 3.14 x64 environment with MetaTrader5
  5.0.6090 and websockets 17.0.1, and installed the Microsoft C++ Build Tools
  needed to build/test the Rust Windows agent.
- Completed the operator-owned FTMO Free Trial read-only account gate: demo mode,
  exact login/server matches, terminal connectivity, and all read snapshots pass.
  Added a manually reviewed schema-valid fixture without credentials or account
  identifiers. Phase 0 is complete and Phase 1 is next.

### Documented - MT5 cloud connector Plan 0 contract gate (2026-08-11)

- Reviewed current official TickerAll, MetaApi, and FTMO contract/security
  material and added the executable Phase 0 provider matrix, demo lifecycle
  cases, permission questions, redaction policy, and secret-safe resume runbook.
- Marked TickerAll `CONDITIONAL_STOP` because its public API does not document
  required pending-order management/state, complete instrument specifications,
  or stream replay ordering. Selected MetaApi for fallback live validation,
  subject to proving ambiguous-outcome recovery without native documented trade
  idempotency.
- Recorded the Phase 0 gate as blocked—not passed—because provider tokens,
  three disposable MT5 demo families, and written broker/prop-firm access
  permissions are not available. Added a JSON schema and sanitized pending
  result; production code and secret configuration remain unchanged.

### Documented - Universal web-only MT5 cloud connector plan (2026-08-11)

- Added the authoritative Plans 0-9 for a broker-neutral cloud MT5 connector
  that lets users connect login/password/server and trade entirely from
  MarketLens without opening or installing MT5, WebTerminal, an EA, or a local
  connector.
- Kept the existing Go authentication boundary, Rust execution/risk/command
  authority, PostgreSQL ledger, owner isolation, trade authorization, copier,
  and audit contracts. Connector providers are transport drivers rather than
  broker-specific execution paths.
- Defined TickerAll as the first validation and vertical-slice provider,
  MetaApi as the secondary implementation, and mandatory gates for credentials,
  synchronization, idempotency, ambiguous outcomes, broker certification,
  feature flags, rollback, and production canaries.

### Fixed - Multi-chart canvases and drawing tools survive focus changes (2026-08-11)

- Fixed inactive charts turning blank after repeatedly selecting panes in a
  multi-chart layout. Candle data and OHLC state were intact, but replacing the
  active chart with a newly mounted non-interactive preview let a delayed
  device-pixel-ratio canvas resize clear its bitmap without a following paint.
- Keep one read-only preview mounted for every visible pane and place the full
  interactive chart on an opaque layer above the active preview. Focus changes
  now replace only that interactive layer, while each pane's painted preview
  and kline subscription remain stable.
- Force every Lightweight Charts resize to repaint its DPR-scaled backing
  canvases atomically. When a covered preview becomes visible again, re-commit
  its already-rendered candle series and restore the same logical viewport so a
  late backing-store reset cannot leave either the active or inactive chart
  blank without changing zoom or pan.
- Suppress indicator, drawing, alert, marker, and pointer decorations on the
  covered preview so it cannot duplicate runtime work or contend for the active
  chart's alert-line registry. Split preview subscription ownership from REST
  history recovery to avoid duplicate active-pane history requests.
- Preserve the selected drawing tool while activating another pane. Text,
  two-point tools, continuous tools, and position tools no longer require a
  second selection before drawing on the newly active chart; pane-local editor
  and indicator state still closes safely during the switch.
- Treat inline text editing as the sole active affordance: hide the floating
  drawing settings toolbar and suppress the placeholder's selection handles
  until the text is saved or cancelled, removing the overlapping `Add text`
  box seen in compact multi-chart panes.
- Added browser regressions that alternate panes six times, wait beyond the
  delayed canvas-resize race after each switch, and inspect actual bullish or
  bearish candle pixels on both active and inactive charts. Additional coverage
  creates Text, Trendline, Brush, and position drawings across pane changes and
  verifies that each remains owned by its target chart.

### Fixed - Shared continuous-copier confirmation dialogs (2026-08-11)

- Replaced the continuous copier's remaining browser-native confirmations for
  switching groups, creating a group, and refreshing server state with the
  shared promise-based `PlatformDialog` flow.
- Destructive confirmations now use terminal theme tokens, cancel-first focus,
  keyboard trapping and restoration, responsive portal layering, and
  `alertdialog` semantics instead of browser-owned UI.
- Added an AST-based UI boundary test that rejects native `alert`, `confirm`,
  and `prompt` calls without confusing price-alert features, ARIA live regions,
  comments, or user-facing strings for browser APIs.
- Documented the shared dialog contract in
  [`PLATFORM_DIALOGS.md`](PLATFORM_DIALOGS.md).

### Added - Localized MT5 Copier onboarding and control surface (2026-08-10)

- Added an accessible Copier guide tab that explains continuous lifecycle
  copying versus one-shot web-order routing, terminal/account prerequisites,
  safe activation order, runtime statuses, the five-minute offline window, and
  duplicate-routing risk.
- Localized the guide, continuous group editor, one-shot route editor, sizing
  previews, validation, runtime badges, symbol mapping, confirmations, and
  toasts in English and Vietnamese through the typed localization catalog.
- Added keyboard tab navigation with Arrow keys, Home, and End; guide actions
  return focus to the selected mode tab. Mobile controls retain 44-pixel touch
  targets and the panels keep their existing responsive layout.
- Verified TypeScript, the localization suite, all 80 trade tests, and the
  production frontend build.

### Fixed - Live-tail indicator feedback loop no longer shakes the chart (2026-08-10)

- Re-ran the production symbol/timeframe stress sequence in the user's Edge
  session after the MT5 publication fix and confirmed that a separate one-bar
  shake remained. A React/LWC probe showed 903 stable candles, one changed
  forming-candle reference per MT5 refresh, and no new programmatic viewport
  writes while the logical range still alternated by exactly one bar.
- Traced the loop to pane reference guides such as Better RSI levels. Their
  `extendToVisibleRange` endpoints occupy synthetic future timestamps on the
  native Lightweight Charts timeline. At the live tail, the indicator viewport
  hysteresis incorrectly required a one-bar safety inset beyond the clamped
  dataset edge, so every range callback rebuilt the window, moved the guide
  endpoint by one timeframe, and triggered the opposite range callback.
- Clamped dataset edges are now valid hysteresis boundaries. A live-tail window
  reuses its overscan revision through one-bar synthetic range jitter, stopping
  indicator projection from feeding its own future endpoint back into the time
  scale while preserving normal viewport shifts and right-whitespace guides.
- Added the captured 903-candle/one-bar range matrix as a unit regression.
  All 190 chart tests, the focused viewport/MT5 browser regressions, TypeScript
  typechecking, and the production frontend build pass.

### Fixed - MT5 stale warm-up windows no longer shake the live chart (2026-08-10)

- Reproduced the remaining production shake directly in the user's Edge session
  on `tradingterminal.io.vn` while rapidly alternating `AUDJPY` timeframes and
  symbols. Frame capture showed the whole candle/FVG projection moving by about
  one bar while the price scale expanded and contracted; it was not normal tick
  movement or an overlay-only repaint.
- Sampled the production MT5 history endpoint during the same incident. The
  first `3m`/`5m` response was explicitly `stale` and `refreshPending`, omitted
  the current bar, and was followed in under a second by an authoritative window
  containing the new bar. The frontend was publishing both windows, so the
  market reset ran against the stale bar count before the authoritative append
  shifted time and price projection again.
- Added an explicit MT5 history publication gate. The active chart and inactive
  pane previews now keep a cold key empty/loading while a stale or pending cache
  warms, publish only an explicitly authoritative latest window, and escalate a
  completed-but-still-unverified cache to a full refresh instead of polling or
  displaying it indefinitely.
- Added unit coverage for the publication contract plus a browser regression
  that holds an authoritative response after a stale/pending first page and
  requires the canvas to remain empty until the coherent window arrives.

### Fixed - Edge chart jitter during timeframe changes (2026-08-10)

- Reproduced the production issue in the user's active Edge session on AUDJPY
  while cycling `5m`, `15m`, and `30m`, with Fair Value Gap on the main chart
  and Better RSI in a native pane. The settled chart and repeated AUDJPY `15m`
  backend snapshots were stable; the visible shake occurred only during the
  frontend transition window.
- Removed the competing live time-scale write that reapplied default spacing
  and right offset before the candle and indicator series had reconciled.
  Theme, grid, locale, and timeframe-format refreshes now apply presentation-only
  time-scale options, while `ChartViewportController` owns the single deferred
  market reset for every symbol and supported timeframe.
- Market changes now cancel an unfinished price gesture without autoscaling the
  outgoing series. Candle, runtime-indicator, pane, and current-price writes run
  in layout effects so Lightweight Charts receives one coherent native frame
  before the controller restores latest-bar alignment and all-pane autoscale.
- Extended the chart harness and browser regression across all 11 supported
  timeframes, including the reported `5m -> 15m -> 30m -> 15m` sequence, with
  overlay and pane indicators. Every transition requires exactly one
  programmatic viewport write, controller/native logical-range agreement, fixed
  pane geometry, and restored autoscale. Typecheck and all 188 chart tests pass.

### Fixed - MT5 EA readiness version drift (2026-08-10)

- Made the Rust execution gateway publish its active minimum EA version through
  the account registry, and made the Go BFF compare the observed EA against that
  value instead of the obsolete hard-coded `1.22` threshold.
- Accounts on an older EA now appear blocked with the required version instead
  of incorrectly showing `READY` and failing later as `target account is not
  ready` when a web Limit order is routed.
- Added client-side order blocking with actionable upgrade guidance, updated the
  current production contract to EA `1.25`, and added Go/TypeScript regressions.
### Fixed - Provider-neutral prop-account stage profiles (2026-08-10)

- Replaced the in-process FTMO preset list with a validated, versioned
  PostgreSQL profile catalog. Official FTMO profiles are seed rows, while the
  evaluator, API, and UI operate on generic rule strategies and never branch
  on a provider name.
- Added distinct selectable profiles for FTMO 1-Step Challenge and Account,
  2-Step Challenge, Verification, and Account. Account configuration now
  requires an explicit per-account profile/stage choice; broker name, server,
  login, and balance are never used to guess a stage or silently save a default.
- Added generic data strategies for static and end-of-day-trailing maximum
  loss, overall profit targets, Best Day limits, and Minimum Trading Days while
  retaining versioned assignment snapshots and common safety actions.
- Kept challenge capital resolution on declared reference tiers and required
  manual confirmed capital for funded/account profiles, where scaling, merging,
  rollover, rewards, or account replacement can invalidate a fixed tier.
- Documented history quality explicitly: EOD high-water and daily results begin
  with observed guard state, Best Day is currently based on observed daily
  balance deltas, and MT5 telemetry cannot yet prove Minimum Trading Days.
  Official provider reporting remains authoritative for pass/breach status.

### Fixed - Indicator panes recover after live history invalidation (2026-08-10)

- Fixed a common runtime-scope race that could leave RSI or any other backend
  indicator pane empty after MT5 replaced or hydrated its live history window.
  The pane itself had the correct native height, but the chart still retained
  the previous history-generation scope and filtered out the new compute
  result, removing the line, reference levels, right scale, and dynamic legend
  value until another market render happened.
- Recompute the active scope snapshot on every chart render so global live
  history generations are observed immediately, while preserving the same Set
  identity when the effective scopes have not changed. Runtime retention,
  cancellation, cache reads, and completion notifications therefore agree on
  one current scope without restarting stable requests.
- Extended the browser harness to expose native series point counts and added a
  regression that starts with empty indicator results, invalidates live
  history, then requires both separate panes to receive non-empty series and a
  native price range. Typecheck, all 187 chart tests, and the focused browser
  interaction spec pass.

### Fixed - Replay session replacement keeps candlesticks visible (2026-08-10)

- Fixed an intermittent blank main chart when selecting a new Replay point
  while the previous Replay session still had a candle animation frame in
  flight. The paused replacement session now installs its own candlestick batch
  and viewport instead of freezing the previous session's presentation.
- Restricted Pause-frame preservation to the exact same Replay session and
  authoritative candle-array identity. Fork, seek, restart, and other data
  replacements therefore continue through the normal full-series write path.
- Added regression coverage for both session replacement and same-session
  candle-window replacement, then verified the complete chart suite and the
  active-Replay First day browser flow.

### Fixed - Continuous copier production migration (2026-08-06)

- Fixed PostgreSQL check-constraint name collisions in
  `0035_execution_continuous_copier`. Cross-column revision-order checks and
  fixed-quantity mode validation now use explicit names that cannot collide
  with PostgreSQL's automatically generated per-column check names.
- Verified that the failed migration transaction left the application schema
  at version 34, cleared only the dirty migration marker, and then applied
  migration 0035 through the canonical production runner.
- Completed the production Go/Rust build, forward migration, managed restart,
  and local/public health gates after the correction.

### Fixed - Profile-driven prop-account capital floors (2026-08-01)

- Fixed Prop Risk Guard treating the current, already-drawn-down balance as the
  initial capital, which incorrectly granted a fresh daily and maximum-loss
  allowance. Both UI and backend now resolve starting capital from generic
  profile reference balances and use equity headroom to the real floor.
- Existing assignments self-reconcile on the backend. First activation or a
  corrected assignment uses a conservative first-day baseline. Re-enabling or
  changing protection mid-day also tightens the existing baseline, so the guard
  cannot silently reset the firm's daily-loss allowance.
- Added profile metadata for reference balances and locked-rule behavior, so
  future firms extend data instead of adding provider-specific branches. A
  profile without reference balances continues to support manual capital, while
  an invalid reference-based profile fails closed.
- The web card now refreshes automatically while a corrected assignment waits
  for its first fresh heartbeat.
- Added the 50,000 to 45,698.07 regression vector: daily allowance 2,500,
  maximum-loss floor 45,000, and remaining total headroom 698.07.

### Added - Automated prop-firm risk guard (2026-08-01)

- Added a broker-neutral, versioned Prop Risk Guard for the web execution path,
  with locked FTMO 2-Step presets and a configurable profile for future firms.
- Added pre-trade enforcement for mandatory Stop Loss, per-trade risk, combined
  position + pending-order risk, daily equity drawdown, maximum drawdown, stale
  telemetry, and protected safety buffers. Oversized orders are automatically
  capped to the largest safe broker quantity step and are rejected only when
  the remaining budget is below the venue minimum.
- Added heartbeat-owned daily baselines in each firm's IANA timezone, sticky
  daily locks, and automatic cancel-pending/close-position commands. Exposure
  opened outside the web without Stop Loss is detected on the next heartbeat
  and triggers the same emergency path.
- Prevented position Stop Loss and pending-entry edits from increasing committed
  risk while protection is enabled. Added authenticated Go APIs, account-level
  UI configuration, a live workspace status badge, audit records, migration
  `0034_execution_prop_risk_guard`, and common extension documentation.

### Fixed - Active alerts open their chart symbol (2026-07-31)

- Made each active Alert Center row navigate the active chart to the alert's
  stored symbol and close the drawer so the selected market is visible
  immediately.
- Kept alert deletion as a separate action, so using the trash button never
  changes the chart symbol.

### Fixed - TradingView candle density and deep-zoom parity (2026-07-31)

- Benchmarked the production chart against a live TradingView USDCAD 5-minute
  chart with native Chrome wheel input. Restored TradingView's half-plot-width
  extreme zoom instead of stopping candle slots at 30 pixels.
- Standardized the initial 16-pixel candle spacing across timeframes and reset
  a fresh market to its latest-bar viewport instead of fitting every downloaded
  candle into the screen.
- Matched TradingView's current `#089981` bullish and `#f23645` bearish candle,
  wick, and volume palette.
- Continue deriving the deep-zoom limit from the live pane minus price-scale
  width on every resize, so desktop, split, browser-zoom, and mobile layouts
  share one responsive implementation without hardcoded viewport dimensions.
- Expanded pure and browser regressions for initial density, candle palette,
  responsive half-plot zoom, repeated price-axis scaling, and resize behavior.

### Fixed - Price-axis zoom remains responsive after interrupted drags (2026-07-30)

- Replaced Lightweight Charts' private price-axis press-scaling lifecycle with
  an application-owned pointer gesture that uses the public visible-range API
  and preserves the native TradingView-style scaling curve.
- Added idempotent cleanup for pointer release, cancellation, lost capture,
  window blur, document visibility changes, missing mouse buttons, and chart
  teardown so one interrupted drag cannot block later price-axis zoom.
- Preserved wheel, pinch, time-axis scaling, plot pan, and native double-click
  auto-scale reset behavior.
- Added pure regression coverage for repeated and cancelled gestures plus a
  browser scenario with cancellation, twelve alternating price-axis drags, and
  double-click reset.

### Fixed - Live MT5 order editing and durable chart identity (2026-07-30)

- Added a shared responsive editor for desktop and mobile: open positions can
  update or remove SL/TP, while pending orders can update entry, SL, and TP
  without cancel-and-replace exposure.
- Added the durable `modifyPendingOrder` command across the TypeScript client,
  Rust execution domain/gateway, PostgreSQL-backed command queue, and MT5 EA.
  Gateway validation checks owner/account resource scope, protection side, and
  broker minimum stop distance before delivery.
- Linked orders submitted from Long/Short drawings to their account, durable
  command, broker order, and broker position. The existing drawing sync stores
  this metadata in the backend payload, so reloads and other devices retain
  `SUBMITTING`, `PENDING`, `LIVE`, `REJECTED`, or `CLOSED` identity.
- Added ticket-qualified `LIVE` and `PENDING` chart price lines so real broker
  resources remain distinguishable when multiple unlinked risk drawings exist.
- Released and verified `MarketLensExecutionEA 1.24`; older EA releases are blocked
  from command routing because they do not understand pending-order mutation.
- Added regression coverage for command wire shapes, drawing-link
  reconciliation, and drawing-codec persistence.

### Fixed - Baseline indicator crash during rapid symbol switches (2026-07-30)

- Sanitized indicator runtime points at the common projection boundary before
  any Lightweight Charts Line, Histogram, or Baseline series write.
- Pine warm-up samples with `null`, `NaN`, infinite values, or invalid times are
  now dropped instead of reaching `BaselineSeries.setData()` and crashing the
  production page during a hot symbol switch.
- Cached the sanitized projection by immutable runtime snapshot, preserving
  reference stability for valid and malformed data so live/Replay renders do not
  repeatedly scan and allocate the same series or visibly jitter the chart.
- Added regression coverage for malformed runtime payloads, projection reuse,
  and dynamic baseline fills.

### Fixed - Shared current-price marker tone on desktop and mobile (2026-07-30)

- Changed the shared `PriceChart` marker tone to follow the live price relative
  to the active candle open instead of the previous tick, so a small retrace no
  longer flips only the price chip against the candle direction.
- Routed symbol, price, countdown, and pointer fills through one CSS custom
  property to prevent split red/green repaint frames on mobile Safari while
  retaining the same implementation on desktop and mobile.
- Added model coverage for bullish/bearish retraces and browser regression
  coverage requiring every visible marker segment to resolve the same color.

### Fixed - Production crash when the first live quote arrives (2026-07-30)

- Kept the Alert Center's quote and candle atom hooks unconditional so the
  transition from cached candles to a live quote cannot change React's hook
  order and crash the whole production page.
- Verified the hotfix with a focused hook-rule check, typecheck, chart tests,
  and the optimized production build.
- Repeated chart drags while rapidly switching seven Forex symbols on the
  deployed Chrome production session; the chart remained responsive and the
  post-deploy console recorded no new errors.

### Fixed - Stable chart viewport during rapid market switches (2026-07-29)

- Treated every symbol or timeframe identity change as a fresh candle data
  window even when the old and new markets share the same timestamps, as
  commonly happens between Forex pairs on the same interval.
- Deferred the market-change viewport reset until the next animation frame so
  stale indicator series from the previous market are reconciled before
  autoscale runs, preventing the transient price-scale collapse and chart
  jitter seen while switching symbols repeatedly in production.
- Added chart regression coverage for overlapping-timestamp market changes,
  same-market history prepends, and disjoint same-market replacements.

### Fixed - Drag and switch chart responsiveness (2026-07-30)

- Replaced broad market-data subscriptions with per-symbol, per-session, and
  per-series atoms so an unrelated watchlist tick no longer re-renders every
  chart pane or scans every quote row.
- Coalesced crosshair writes, isolated the OHLC HUD, and kept cached candles
  interactive instead of showing a blocking blur overlay during a warm switch.
- Invalidated queued viewport RAFs at market boundaries and made deferred
  market resets revision-safe, so a drag started immediately after a symbol
  change cannot be overwritten by the previous market's reset.
- Debounced left-edge history prefetch until the viewport settles, suppressed
  it during a market reset, and added authoritative key guards plus aborts to
  superseded history/gap requests.
- Reused value-equal candle objects during MT5 tail refreshes to preserve the
  realtime latest-bar update path, cancelled unretained indicator scopes, and
  filtered runtime notifications to active charts.
- Prevented same-key subscription reference leaks, redundant pane sync writes,
  repeated retained-series persistence, and per-tick trade marker recreation.
- Added regression coverage for selector isolation, idempotent subscriptions,
  viewport invalidation, warm/cold loading policy, candle structural sharing,
  and runtime-scope cancellation.

### Fixed - Desktop top toolbar clipping at narrow widths and browser zoom (2026-07-29)

- Reworked the shared desktop `TopToolbar` density rules so Chart and Trade
  keep the same anchored left and right controls from the 1100px desktop
  boundary through wide screens, including longer Vietnamese labels.
- Progressively hides secondary button text, symbol contract/exchange metadata,
  branding copy, and the connection label while retaining every action's
  accessible name; saved layout names are now bounded and truncated.
- Changed both desktop workspace shells to non-scrollable clipping so browser
  focus cannot scroll a hidden overflow area and cut off the left side of the
  toolbar.
- Added browser regression coverage for Vietnamese Chart and Trade workspaces
  at 1100, 1280, 1431, 1536, 1600, and 1720px with populated market-symbol
  metadata.

### Added - TradingView-style emoji, sticker, and icon picker (2026-07-29)

- Replaced the single empty Icons action with a TradingView-style picker:
  categorized emojis, trading stickers, monochrome symbols, recently used
  items, and bottom tabs for **Emojis**, **Stickers**, and **Icons**.
- The selected item now becomes the next Emoji drawing default, including
  centered rendering and hit-testing for multi-glyph trading stickers.
- Stored the active selection, bounded recent history, and Emoji tool defaults
  in backend-synced chart settings, with backend defaults and deep-merge
  regression coverage for cross-device persistence.

### Added - Clear all active alerts (2026-07-29)

- Added a localized **Clear all** action to the active Alert Center section.
- Added a danger confirmation showing the number of affected alerts before
  clearing local/chart state and queuing every deletion to PostgreSQL.

### Changed - Position drawings keep the Chart workspace open (2026-07-29)

- Long/Short Position placement still prepares the Trade ticket but no longer
  switches the desktop workspace away from Chart.
- Added a localized informational toast that identifies the prepared side,
  confirms that no order was submitted, and directs the user to open Trade
  when ready.
- Added browser coverage for retained Chart navigation, position creation, and
  the prepared-ticket notification.

### Added - Shared codebase knowledge graph for coding agents (2026-07-29)

- Added a mandatory graph-first startup gate for coding agents: resolve the
  matching repository/worktree, verify the index, and query task-relevant
  architecture, symbols, and call paths before editing source.
- Added a persistent `.codebase-memory/graph.db.zst` artifact with merge-safe
  Git attributes so new agents and machines can bootstrap without a cold full
  index.
- Enabled local automatic indexing and file watching, persisted the
  graph-first architecture decision, and documented Windows installation,
  first-artifact export, integrity verification, maintenance, and graph UI
  operation in `docs/CODEBASE_MEMORY.md`.

### Added - Complete English/Vietnamese terminal localization (2026-07-29)

- Added a persisted English/Vietnamese selector to desktop and mobile, browser-language
  first-run detection, and the matching HTML language metadata.
- Localized the current desktop, mobile, chart, drawing, Replay, indicator, watchlist,
  alert, journal, analytics, Pine, authentication, settings, and trade UI copy while
  excluding market data and user-authored content.
- Mapped every drawing tool and group by stable manifest ID to TradingView's official
  Vietnamese terminology; saved drawings, favorites, templates, and alerts keep their
  existing identifiers.
- Added a bounded compatibility catalog for legacy English UI and older Vietnamese trade
  setup screens, plus regression coverage for all drawing labels, typed keys, count
  interpolation, and both translation directions.

### Changed - One TradingView-style color picker for every chart tool (2026-07-29)

- Replaced the separate drawing, position, indicator, desktop, and mobile color
  controls with one shared color-picker primitive.
- Added the 80-swatch TradingView-style palette, opacity slider and percentage
  field, plus a custom-color view with editable HEX, saturation/value plane,
  and vertical hue rail.
- Custom colors added through the `+` view are retained locally and immediately
  become available to every tool that opens the common picker.
- Preserved alpha for tools without a separate opacity field using standard
  eight-digit CSS hex colors, while fields with an explicit opacity property
  continue to store opacity separately.
- Added palette, color normalization, HSV conversion, and alpha regression
  coverage, plus mobile browser assertions for the common picker contract.

### Fixed - Shared color picker input isolation and drawing repaint (2026-07-29)

- Marked every portalled color-picker surface as chart UI so the drawing
  engine's document capture listeners never interpret palette, custom `+`, or
  opacity interactions as canvas creation, selection, or transform input.
- Fixed selected-object color controls intermittently closing before their
  click handler ran, which prevented custom color entry or left drawings
  visually unchanged depending on popup position and active drawing mode.
- Routed fill color and fill opacity through separate drawing properties for
  every manifest tool with the `fill` capability, avoiding alpha being applied
  once in the color value and again by the canvas renderer.
- Added browser regression coverage for custom HEX entry, retained selection,
  single- and multi-object stroke/fill updates, opacity updates, undo/redo, and
  immediate drawing-canvas repaint.

### Fixed - Deterministic MT5 coalesced-waiter CI coverage (2026-07-29)

- Removed a scheduler-dependent race from the canceled coalesced history
  waiter regression by waiting until both callers have joined the same
  in-flight request before canceling the first caller.
- Added a bounded assertion for delivery to the remaining active waiter so a
  regression fails promptly instead of consuming the full 60-second MT5
  history timeout in GitHub Actions.

### Fixed - Drawing and Go-to labels follow the selected chart timezone (2026-07-29)

- Kept backend candle, drawing, Replay, and Go-to coordinates as immutable Unix
  UTC values while routing the resolved IANA display zone through every chart
  pane and drawing canvas.
- Fixed selected vertical-line and cross-line time badges showing UTC after the
  chart was set to a named zone such as `Asia/Ho_Chi_Minh`.
- Made drawing coordinate date/time fields render and parse in the same
  selected chart timezone while preserving their Unix UTC value.
- Stopped caching preformatted Go-to marker text so a visible marker now
  reformats immediately when the timezone changes without moving its candle.
- Added the reported cross-date regression for `2026-07-24 20:45 UTC` /
  `2026-07-25 03:45 Asia/Ho_Chi_Minh`, including drawing-projector coverage.

### Fixed - Indicator pane legends remain attached to native panes (2026-07-29)

- Replaced render-time pane DOM measurement with one common
  `ResizeObserver`/`requestAnimationFrame` geometry pipeline for every
  separate-pane indicator.
- Prevented legends from flashing over the main price chart while native panes
  are still laying out, and kept them aligned after indicator changes, chart
  resize, and pane-height changes.
- Added unit geometry coverage and a two-pane browser regression that verifies
  initial and post-resize legend alignment.

### Changed - Frontend validation and operations moved to TypeScript (2026-07-29)

- Replaced the standalone JavaScript/MJS source checks with executable
  `node:test` TypeScript suites under `frontend/tests/architecture`, including
  updated SMC menu ownership and Replay/Pine boundary coverage.
- Replaced the obsolete duplicate-drawing evidence script with a regression
  test that verifies duplicate IDs are non-empty, unique, independently
  mutable, and removable through undo.
- Moved the push worker, Firestore migration, and chart/drawing benchmarks to
  typed `frontend/tools` entrypoints compiled through `tsconfig.tools.json`.
- Centralized clean TypeScript test compilation in `npm run test:build`, added
  `npm run test:architecture`, and removed the legacy `frontend/scripts`
  JavaScript/MJS sources.

### Added - Five-minute offline MT5 copy window (2026-07-28)

- Offline MT5 targets can now be selected for copy routing. Rust persists each
  target as `waiting` with an absolute five-minute deadline instead of
  immediately rejecting it as not ready.
- When the target EA reconnects, the gateway waits for a fresh authenticated
  account and instrument snapshot, then reruns symbol, quantity, SL/TP, risk,
  and trading-permission validation before changing the command to `queued`.
- A background expiry sweep marks an undelivered target
  `DEFERRED_DELIVERY_EXPIRED`; an expired command can never be revived by
  starting MT5 later.
- Added migration `0033_execution_deferred_copy`, camelCase/legacy response
  normalization, `waiting` outcome support, deadline-aware toasts, and
  user-facing guidance that each MT5 account needs its own terminal/EA.

### Added - One-action multi-account trade copy (2026-07-28)

- Added a Copy action to every live MT5 position and pending-order row on
  desktop and mobile.
- Added an accessible multi-select target dialog that defaults to configured
  copy-routing targets, falls back to all eligible MT5 accounts, and reuses
  each target's allocation rule. Offline targets use the bounded waiting
  window described above.
- Existing positions copy as new market orders; pending orders preserve side,
  kind, quantity, entry, stop loss, and take profit. The source account is
  excluded so the existing trade is never submitted twice.
- One exact-payload authorization covers the multi-target route, while Rust
  still validates, queues, and reports every target independently.
- Added order-routing regressions for multi-target copy and the empty/source-only
  fail-closed boundary.

### Fixed - Live execution no longer loses trade authorization context (2026-07-28)

- Forwarded the one-time trade authorization token and authenticated backend
  session ID from the public Go execution API to the internal Rust execution
  gateway for both routed orders and lifecycle commands.
- Fixed valid `POST /api/v1/execution/orders` requests failing with `422`
  during gateway JSON decode, and fixed cancel, close, and modify actions being
  rejected before reaching the durable command queue.
- Added Go client regressions covering the complete internal order and command
  envelopes, including owner, payload, authorization token, and session binding.

### Changed - Optional browser-session trade password (2026-07-28)

- Removed the WebAuthn/passkey enrollment, challenge, verification, encrypted
  credential storage, frontend ceremony code, and Go dependencies.
- Added an optional per-user trade password with Argon2id hashing, common-value
  rejection, request throttling, and escalating temporary account locks.
- The password is requested once per browser trade session. A random,
  server-backed `HttpOnly`, `SameSite=Strict`, production-`Secure` session
  cookie shares the unlock across tabs without exposing it to frontend code.
- Added explicit browser locking, 12-hour absolute and two-hour idle unlock
  limits, and revocation on password or security-setting changes.
- Preserved one-time exact-payload authorization for every live action and
  atomic Rust consumption, including when password protection is disabled.

### Fixed - Go to restores the visible price range (2026-07-28)

- Reset every chart pane to automatic price scaling after Go to and the shared
  time-range shortcuts change the visible time window, so candles at a
  materially different historical price no longer render outside the viewport.
- Kept history-prepend viewport restoration independent from price scaling so
  ordinary background history loads still preserve intentional manual scaling.

### Changed - Shipped Pine indicator sources migrated to v6 (2026-07-28)

- Migrated every embedded built-in Pine source from v4/v5 to
  `//@version=6`, including typed-input and removed-`transp` conversion for VSA.
- Updated FVG and Swing High/Low sources for Pine v6's non-nullable boolean
  model and explicit pivot-presence conditions.
- Added source invariants requiring all catalog indicators and full indicator
  fixtures to remain on Pine v6 while preserving focused v5 compatibility
  tests for saved user scripts.

### Extended - Pine v6 conformance foundation (2026-07-28)

- Added `while`, `break`, `continue`, `for ... by`, modulo operators, generic
  collection annotations, legacy namespace arrays, ordered maps, and basic
  matrices to the stateful runtime.
- Added call-site-isolated history for stateful TA evaluation and expanded the
  TA surface with change/momentum, extrema, crosses, RSI, ATR, bands, HMA, and
  MACD families.
- Normalized `plotshape`, `plotchar`, and `plotarrow` output into the common
  drawing transport.
- Added Pine v6 conformance tests, the
  `GET /api/v1/pine-runtime/capabilities` contract, and a documented support
  matrix that separates implemented behavior from features requiring realtime,
  strategy, library, or external data engines.

### Fixed - MT5 open-position and pending-order synchronization (2026-07-28)
- Fixed valid MT5 positions and pending Limit/Stop orders remaining empty in
  the Trade workspace when an unrelated instrument metadata record or command
  event failed validation in the same EA heartbeat transaction.
- Rust now commits the money-sensitive portfolio lane before independently
  validating and persisting instrument discovery and command telemetry. This
  also protects existing EA 1.22 terminals during a rolling deployment.
- Released `MarketLensExecutionEA 1.23` with independent portfolio, command-event, and
  instrument retry/backoff lanes. Portfolio snapshots are sent first, and EA
  logs now identify the exact failing lane without exposing credentials.
- Recompiled and verified the downloadable `.ex5` with MetaEditor reporting
  zero errors and zero warnings; refreshed the SHA-256 checksum and signed
  source/binary release manifest.
- Added a Rust regression proving auxiliary metadata validation remains
  fail-closed without coupling it to the valid portfolio envelope.

### Added - Strict CSP and exact-payload trade authorization (2026-07-28)

- Added one-time 256-bit authorization tokens bound to the exact transaction payload, user,
  active session, operation, and short expiry.
- Made the Rust execution gateway atomically consume authorizations before enqueueing; payload
  mutation, replay, expiry, revoked sessions, and unavailable authorization storage fail closed.
- Added an enforced per-request nonce CSP with production `strict-dynamic`, development-only
  `unsafe-eval`, blocked script attributes/framing/objects, and a dedicated Firebase worker policy.

### Fixed - Clear user-owned Trade data on sign out (2026-07-28)
- Invalidated the previous backend-session flag immediately when the Firebase
  identity changes, closing the account-switch window before the new identity
  finishes its own backend exchange.
- Added explicit logout resets for the execution-account registry, selected
  account, account-rail layout, copy targets, MT5 account/risk/portfolio
  snapshots, instrument metadata, Activity history, pending commands and local
  session state. A signed-out Trade workspace no longer renders broker, server
  or equity data from the previous user.
- Reset the remote Simulator identity, positions and equity to the anonymous
  `$10,000` default. Added regressions proving identity switches invalidate the
  old backend session and registry reset removes every previous-user account
  projection.

### Fixed - Trade account-card drag/drop interaction (2026-07-28)
- Made the full Trade account card start a reorder gesture, matching Watchlist
  rows, instead of limiting pointer drag to the small grip button.
- Made the complete source card lift above the rail and follow the pointer
  vertically during an active reorder, while its original layout slot remains
  reserved. Pointer hit-testing passes through the floating card so the row
  underneath still receives an accurate before/after drop preview.
- Moved active gesture tracking to window-level pointer listeners so dragging
  remains stable after the pointer leaves the grip or source card. The final
  pointer position now determines the drop edge, pointer cancellation/blur
  aborts safely, and a completed drag cannot accidentally select the source
  account.
- Kept the management action outside the drag surface and retained Arrow
  Up/Down reordering on the grip. Added regressions for the shared two-axis drag
  threshold and row-half drop resolution.

### Fixed - Near-instant warm Replay activation (2026-07-27)
- Reused the backend's already-loaded latest chart window when it contains the
  selected Replay bar and at least one playable future interval. Selecting a bar
  from the visible chart no longer starts a redundant strict-before MT5 history
  request that could occupy the single native history worker for 60–70 seconds.
- Preserved the authoritative immutable-dataset boundary by copying the warm
  backend window into the normal checksum-addressed Replay dataset; no browser
  candle data is uploaded or trusted.
- Kept deep-history correctness unchanged. Select date, First day, sparse market
  closures, and any selection outside the warm window still use the validated
  strict-before fetch/probe path.
- Added regressions proving warm creation performs exactly one cache-only read
  and no deep-history round trip, while a cache miss cannot enqueue native MT5
  work before fallback.

### Fixed - Replay history retention across every chart timeframe (2026-07-27)
- Stopped preparing every intraday Replay session from a fixed 5,000-row `1m`
  dataset. Auto Replay now pins the shared playback resolution (`1m` through
  `4H`, or `1D` for daily/weekly/monthly charts), so higher-timeframe charts no
  longer lose most of their pre-cursor candle history when Replay starts.
- Kept the server projection causal and immutable: candles after the Replay
  cursor remain hidden, while the longer left-side context comes from the same
  backend-owned dataset rather than merging live browser candles.
- Added coverage for every supported chart timeframe and synchronized layouts,
  including the reported `1H` regression.
### Added - Synced execution-account drag/drop order (2026-07-27)
- Added pointer-based drag/drop ordering for every account in the Trade rail,
  including the synthetic Simulator entry and all MT5 broker accounts. The
  grip also supports Arrow Up/Down for keyboard users and exposes an accessible
  saved-state announcement.
- Persisted the complete per-user order in PostgreSQL through the authenticated
  Go BFF and loopback-only Rust admin API. New accounts append safely, removed
  accounts are ignored, and the two-second registry refresh now synchronizes
  order across tabs and devices.
- Added optimistic UI with rollback/refetch, monotonic revisions to prevent
  silent cross-device overwrites, strict identifier/duplicate/size validation,
  owner-scoped broker-account authorization, and an audit event for every
  successful layout update.
- Added migration `0030_execution_account_layout`, Rust owner/revision tests,
  Go BFF authentication/validation tests, and frontend merge/reorder tests.

### Improved - Progressive MT5 chart cold load (2026-07-27)
- Replaced the blank, full-window wait on a previously unseen MT5
  symbol/timeframe with a bounded viewport seed followed by a full `countBack`
  backfill. The policy is timeframe-based for every symbol; for example, a
  cold `1M` chart paints after 24 native monthly bars instead of waiting for
  all 60 initial bars.
- Reused the existing Go single-flight/cache path for the background fill and
  exposed `refreshPending` even when the first seed is already current.
  Repeated browser polls therefore read memory and cannot enqueue duplicate
  MT5 history jobs.
- Changed the active chart to poll a pending backfill without `refresh=true`.
  This prevents a browser refresh from cancelling the Go request while the
  uninterruptible native MT5 call still occupies the sole history worker.
  Once the full window is ready, it atomically replaces the viewport seed and
  invalidates indicator warm-up context.
- Kept strict-before pagination and Replay's out-of-cache deep-history fallback
  on their full-window paths; progressive loading applies only to a cold
  latest-window chart read.
- Added an end-to-end Go service regression for `XRPUSD 1M` covering the
  24-bar first paint, one 60-bar background fill, and the completed cached
  response.

### Fixed - MT5 outcome reconciliation and Trade activity feedback (2026-07-27)
- Stopped treating a delivered command whose EA acknowledgement timed out as a
  broker rejection. It now becomes `unknown` with
  `DELIVERY_OUTCOME_UNKNOWN`, is never redelivered after its deadline, and
  remains open for a late EA accepted/rejected acknowledgement.
- Added migration `0029_execution_delivery_outcome_unknown` to recover existing
  `DELIVERY_EXPIRED` rows. A late broker acknowledgement can now replace the
  legacy failure, clear its stale delivery error, and finalize the parent
  command without requiring a duplicate order.
- Added account-scoped, deduplicated Activity history. Clear records a
  per-account cutoff, so the two-second state refresh cannot restore cleared
  outcomes; switching account no longer mixes execution logs.
- Replaced the fixed-height MT5 log plus misleading empty panel with a
  full-height Activity feed containing timestamps, severity, event type, and
  complete messages.
- Added success notifications for accepted, filled, partially filled, and
  cancelled MT5 outcomes. Delivery timeouts now show a sticky reconciliation
  warning instead of “Broker rejected”, while commands never delivered remain
  a distinct error.
- Added frontend outcome/activity regressions and a Rust migration contract
  regression.

### Fixed - MT5 queued-command poll HTTP 500 (2026-07-27)
- Fixed a Rust wire-contract mismatch where an absent optional order price was
  persisted as JSON `null` but rejected when PostgreSQL decoded the same
  command for EA delivery. This caused `/v1/ea/poll` to return HTTP 500 only
  while a Place command was queued, leaving `attempt_count=0`.
- Added one strict, shared nullable-decimal codec across execution-domain
  account, instrument, risk, routing, portfolio, and lifecycle fields. Decimal
  values remain lossless JSON strings; missing fields and explicit `null` are
  accepted, while JSON floating-point numbers remain rejected.
- Added domain round-trip coverage and a gateway regression using the exact
  persisted Limit-order payload shape that failed in production. This is a
  backend-only compatibility fix; EA 1.22 remains the required release.

### Fixed - MT5 command poll liveness and EA version gating (2026-07-27)
- Replaced the 15-minute generic EA-session readiness check with a dedicated,
  persisted `last_poll_at` signal. An account is executable only while its EA
  has completed a command poll within the last 15 seconds; event heartbeats
  alone can no longer make a non-polling terminal appear `READY`.
- Added fail-closed EA release telemetry and minimum-version gating.
  `MarketLensExecutionEA 1.22` reports `eaVersion` in every account snapshot. Missing
  or older versions appear blocked with an actionable update message and
  cannot receive Place, modify, close, or cancel commands.
- Distinguished commands that were never delivered
  (`DELIVERY_UNAVAILABLE`, `attempt_count=0`, no `first_delivered_at`) from
  commands delivered but awaiting reconciliation
  (`DELIVERY_OUTCOME_UNKNOWN`). Delivery expiry uses the first delivery
  timestamp once one exists.
- Added migration `0028_execution_ea_poll_liveness`, Rust and Go version-gate
  regressions, and a verified EA 1.22 download artifact.

### Fixed - Candle continuity across layout, Replay, and browser refresh (2026-07-26)
- Kept the active pane's last coherent live frame when a layout transition
  temporarily empties its keyed market-data series; retention now protects both
  the interactive chart and read-only sibling panes.
- Kept live candles visible until the first authoritative Replay bar batch is
  ready instead of rendering an empty track during the ownership handoff.
- Added a bounded, 24-hour session cache scoped by drawing layout, pane,
  symbol, and timeframe. A browser refresh paints up to 600 recent live candles
  immediately while the backend history request revalidates the pane.
- Persisted only live frames and required an exact scope match, preventing
  Replay bars or another pane's symbol/timeframe from leaking into a chart.
- Replaced Replay's unconditional 120-bar initial viewport with an adaptive
  40–120-bar span. A partially revealed 50–60-bar session now fills the chart
  instead of reserving a large empty block that looks like missing candles,
  while a one-bar First-day session remains readable without over-zooming.

### Fixed - Atomic, low-latency Replay activation and pane ownership (2026-07-26)
- Kept the current live/Replay candles visible while a new session is prepared,
  then activated its snapshot and revealed bars in one client-store update so
  charts never render an intermediate empty series.
- Embedded the initially revealed aggregate bars in create/fork responses,
  removing the redundant snapshot GET and one bars GET per track. Connected
  Step commands now consume their ordered WebSocket events without reloading
  the complete revealed history after every click.
- Paused competing live-history requests only while dataset creation is in
  progress and stopped inactive Replay panes from fetching unused live history.
- Made `Current chart` the safe default for expanded layouts, preserved the
  owning pane slot in single-chart backend sessions, and kept all non-owner
  panes on live data when focus moves. `All charts` remains an explicit scope.
- Kept every non-owner pane's live feed running while a Replay session prepares.
  The active chart now hands its last coherent live series to the read-only
  preview before focus changes, so switching among symbols/timeframes cannot
  produce a blank inactive pane in any arrangement.
- Reused the actor's authoritative idle trading projection and already-locked
  session/track rows for ordinary Replay steps. This removes seven read-only
  PostgreSQL round trips from the common no-order/no-position frame while
  retaining the deterministic ledger path whenever trading state is active.
- Reduced the trailing window for discrete Play, Restart, and Step actions from
  300 ms to 24 ms; the speed slider keeps the larger coalescing window.
- Added delayed-response browser coverage proving candles never reach zero,
  create activation performs no follow-up snapshot/bars GET, sparse all-chart
  slots remain stable, and Current-chart Replay does not migrate on pane focus.

### Extended - Pine v6 Pivot Hilo runtime compatibility (2026-07-26)
- Migrated the submitted GPL Pivot Hilo Support/Resistance R5.4 source from
  Pine v4 to Pine v6 with typed inputs, namespaced math/TA calls, explicit
  boolean conditions, `color.new()` transparency, and simple plot offsets.
- Added Pine v6 execution semantics to the common stateful VM: boolean-only
  conditions, lazy `and`/`or`, call-site-isolated function/local history,
  stateful SMA/EMA/RMA/WMA/VWMA, `ta.valuewhen()`, numeric math/casts, mutable
  `line.get_x2()`/`line.set_x2()`, and plot title/style/width/offset metadata.
- Preserved Pivot Hilo MA variants, automatic/ideal pivots, confirmed
  HH/LH/HL/LL labels, pivot markers, mutable and historical S/R levels, chaos
  channels, fractal-break markers, Replay causality, and GPL attribution.
  Alert declarations compile but event delivery remains an explicit diagnostic.

### Extended - Pine UDT and Swing High/Low compatibility (2026-07-26)
- Extended the common stateful Pine VM so user-defined type constructors accept
  positional and named field arguments, preserve omitted field defaults, and
  reject unknown, duplicate, excess, or positionally misplaced arguments.
- Strengthened the submitted LuxAlgo Swing Highs/Lows regression fixture with
  generic input-schema assertions and a real Shooting Star pivot case covering
  UDT field selection, dynamic label text, transparent backgrounds, style,
  color overrides, and multiline tooltip metadata.

### Fixed - TradingView indicator parity and expanded Pine context (2026-07-26)
- Replaced the simplified catalog ADR with the object-driven ADR 50 SR Pro
  source, including independent daily H50/L50 lines, zones, right-edge labels,
  distance/completion values, and the fixed top-right dashboard.
- Upgraded catalog RSI to the Better RSI presentation with 20/30/40/60/70/80
  reference levels, purple range fill, emphasized overbought/oversold segments,
  and the stateful color cycler at the configurable middle level.
- Added VSA Wyckoff Volume to the backend-defined catalog and preserved its
  ultra-high through low per-bar palette even for old instances containing a
  previously generated scalar Style color.
- Extended the common runtime request/cache contract with ticker, asset class,
  minimum tick, and timezone metadata. Pine `syminfo.type`,
  `syminfo.mintick`, `syminfo.tickerid`, `syminfo.timezone`,
  `format.mintick`, and `str.format_time()` now use active market context.
- Made style extraction evaluate source/input color defaults, honor
  `editable=false`, recognize positional plot styles and fill titles, and avoid
  exposing a single color override for series-color plots.

### Fixed - Auth bootstrap security and bounded PostgreSQL Push sync (2026-07-26)
- Replaced the browser's expected `me -> refresh -> google` startup probes with
  one `POST /api/v1/auth/session` call that verifies the Firebase identity
  before reusing, rotating, or creating the matching backend session.
- Added a rollout-only fallback to `/auth/google` for `/auth/session` `404/405`
  so the frontend remains compatible when backend deployment is intentionally
  deferred; credential, origin, rate-limit, and 5xx failures never fall back.
- Restricted login to verified Google provider identities, blocked
  cross-Firebase-user cookie inheritance, and prevented disabled/deleted users
  from logging in, updating, resolving `/auth/me`, or refreshing.
- Added an eight-second Firebase revocation/disabled-user check during backend
  session establishment, with retryable `503` classification for transient
  upstream failure instead of a misleading credential `401`.
- Hardened backend JWTs with fixed HS256, issuer, audience, issued-at, token
  size, and TTL checks; changed auth cookies to HttpOnly/Secure/SameSite=Strict
  with production fail-fast validation.
- Made refresh rotation one atomic PostgreSQL lock/revoke/insert operation so a
  concurrent replay cannot mint two descendants; revoked all active user
  sessions when a used refresh token is replayed.
- Added cookie-aware Origin enforcement for unsafe requests and a
  120-requests-per-five-minutes auth establishment limit with loopback-only
  trust of Cloudflare's client-IP header.
- Bounded `/api/push/alerts/sync` to eight seconds, propagated cancellation to
  the Go worker API, and separated retryable storage/deadline `503` responses
  from non-retryable device ownership `409` responses without logging identity
  or token payloads.
- Updated runtime dependencies to patched Next/Firebase/PostCSS/Sharp and Go
  module releases. Production npm audit and reachable Go vulnerability scans
  now report zero findings; the remaining full npm audit warning is isolated
  to the non-production ESLint dependency chain.
- Added the release/deploy/verification/rollback checklist in
  `docs/AUTH_PUSH_SECURITY_RELEASE_2026-07-26.md`.

### Changed - Push alert state moved from Firestore to PostgreSQL (2026-07-26)
- Extended `push_tokens` with device settings, browser alert snapshots,
  evaluator cursors, pending delivery state, notification timezone, and an
  optimistic state version.
- Added service-authenticated Go worker endpoints for push-device
  ensure/get/list/update/delete operations and switched every Next push route
  plus the closed-browser evaluator to those PostgreSQL endpoints.
- Retained Firebase Admin only for signed ID-token verification and FCM
  delivery, removing Firestore quota/IAM/network dependencies from push
  registration and evaluation.
- Added compare-and-swap retries so browser snapshot sync and overlapping
  evaluator instances cannot overwrite newer device state.
- Added a dry-run-by-default `migrate:push-firestore` command to preserve
  existing `pushAlertDevices` records during the production cutover.

### Fixed - Watchlist manual reorder and backend order sync (2026-07-26)
- Restored symbol drag/drop within the same section and across section
  boundaries by targeting symbols by ticker plus before/after edge instead of
  mixing sorted display positions with canonical array indexes.
- Materialized the visible per-section order before each manual move and added
  a persisted `Custom order` sort mode, so dragging while sorted by Last,
  Change, or Symbol immediately produces the order shown by the drop marker.
- Persisted symbol order, section order/indexes, and manual sort metadata in one
  serialized backend layout transaction, with frontend, API, and migration
  regressions covering same-section and section-boundary moves.

### Fixed - Resilient chart countdowns and compact Info Line UI (2026-07-26)
- Kept the live candle-close countdown visible across every chart and layout
  when the optional MT5 session feed is missing, unknown, closed, or expired,
  while retaining broker-observation time whenever it remains usable.
- Preserved the stale-candle guard so the clock fallback cannot manufacture a
  new countdown after the latest concrete candle has already closed.
- Reworked the Info Line measurement panel into a compact, high-contrast
  endpoint overlay that automatically switches sides near the price scale and
  ellipsizes safely inside narrow multi-chart panes.
- Added countdown/session unit coverage, compact-pane Info Line regressions,
  and an updated browser visual snapshot for the shared chart UI.

### Fixed - Common indicator pane presentation (2026-07-26)
- Propagated Pine declaration `format` and `precision` through the common
  runtime result contract, giving volume and percent outputs the same native
  formatting for every symbol without frontend indicator-name dispatch.
- Added shared volume-pane autoscaling based on the visible median bar, while
  preserving real spikes, so high-nominal symbols no longer render normal
  volume as a nearly solid histogram.
- Restored autoscale on the first non-empty write to every separate indicator
  pane, eliminating the transient blank RSI pane after an asynchronous load.
- Recognized modern `plot.style_linebr` syntax and made ADR daily levels
  explicitly discontinuous, preventing false vertical connectors at day
  boundaries.
- Added RSI 70/50/30 reference bands and background fill through ordinary Pine
  `hline()`/`fill()` output, plus runtime and frontend regression coverage for
  all presentation contracts.
### Fixed - Chart restore, pan stability, markers, and multi-pane ownership (2026-07-24)
- Persisted the authenticated user's latest symbol in the backend chart settings
  slice, protected pending writes across refresh, flushed them before sign-out,
  and made the preference win after automatic default-layout restoration.
- Reset live symbol/timeframe changes to the latest-price viewport with default
  spacing and price auto-scale, removing the need to press Reset after each
  market selection.
- Deferred manual price-scale mode until the first real plot-drag movement and
  cleared gesture ownership on release, cancel, blur, or missing mouse buttons,
  preventing repeated vertical pan sessions from becoming stuck.
- Restored the visible symbol chip and live candle-close countdown on current
  price markers, including read-only panes in multi-chart layouts.
- Made new drawings and indicators pane-owned, canceled transient tools/editors
  on pane activation, retained explicit opt-in sync scopes, and rendered cached
  read-only drawings in inactive panes so objects no longer appear to move with
  active-chart focus.

### Fixed - Watchlist drag/drop layout sync race (2026-07-24)
- Serialized full-layout API writes per watchlist in the frontend while keeping
  different watchlists independent and allowing later writes to continue after
  an earlier request fails.
- Locked the owned watchlist row before the backend layout transaction deletes
  and reinserts symbols/sections, preventing overlapping requests from hitting
  `UNIQUE (watchlist_id, symbol)` and returning `500`.
- Added watchlist sync-queue regressions and documented the remaining
  transaction-order last-write-wins behavior across tabs/devices.

### Fixed - Production Push registration stalls (2026-07-24)
- Switched Firebase Admin Firestore calls used by the serverless push store to
  the supported HTTP/1.1 REST transport, avoiding stalled gRPC channel setup
  during Vercel cold starts.
- Removed the extra per-request Firebase Auth revocation lookup while retaining
  signed ID-token validation, matching the canonical Go API authentication
  behavior.
- Bounded `/api/push/register` at eight seconds and now distinguish a retryable
  Firebase/storage outage (`503`) from token ownership conflict (`409`), with
  safe server logs that never include bearer tokens, FCM tokens, or user ids.
- Added regressions for network-independent token verification and server
  operation deadlines, and documented the production Firestore/IAM checks.

### Fixed - Push token registration aborts (2026-07-24)
- Stopped routing production Firestore device mutations through the global
  serialization queue required only by the local JSON fallback, preventing a
  busy evaluator pass from starving an unrelated FCM token registration.
- Added one bounded retry for the idempotent registration request and normalized
  browser timeout/abort exceptions, so the Alert Center no longer exposes
  `signal is aborted without reason`.
- Added regressions for transient abort recovery, final timeout messaging, and
  non-retryable server rejections.

### Fixed - Closed-browser trendline alerts missing Telegram/Discord delivery (2026-07-24)
- Made PostgreSQL the closed-browser worker's alert-definition source through a
  service-authenticated, signed-owner `/api/v1/alerts/worker-snapshot` route.
  Evaluator cursors can now survive a missed final browser sync, while the last
  validated browser snapshot remains an outage fallback.
- Made canonical trigger 404s retryable so optimistic alert creation cannot
  permanently quarantine a worker candidate that arrives just before the Go
  create transaction. Recurring alerts also seed recovery from their canonical
  trigger lifecycle.
- Removed the production scheduler's silent localhost default by deriving the
  evaluator endpoint from the first non-local HTTPS CORS origin when no explicit
  URL is configured, with fail-fast URL validation.
- Increased retained MT5 history from 512 to 4,096 ticks per symbol and expanded
  the evaluator replay lookback from ten minutes to one hour.
- Added regressions for canonical snapshot authentication/filtering and drawing
  payloads, creation-race retry classification, canonical cursor merges,
  production URL derivation, and scheduler-gap tick retention.
### Changed - Multi-drawing colors and responsive settings palette (2026-07-23)
- Kept the floating drawing toolbar available for Ctrl/Cmd multi-selections and
  added capability-aware line/text and fill color actions across every selected
  object. Mixed colors are explicit, incompatible fill targets are skipped, and
  each bulk change is one atomic undo/redo transaction.
- Portalled drawing-settings color palettes outside the dialog overflow boundary
  and clamped them to the Visual Viewport, fixing the left-edge clipping shown
  by compact dialogs.
- Portalled mobile drawing-toolbar palettes to the document viewport so a
  translated toolbar cannot become their fixed-position containing block and
  pull the palette back over its own trigger.
- Wrapped dense text controls and alignment fields, removed the standalone Text
  dialog's fixed body height, and standardized mobile palette targets at 44px
  with a five-column compact layout.
- Added bulk patch/history unit regressions plus browser assertions for
  multi-selection stroke/fill history, compact palette bounds, and non-overlap
  between mobile palettes and their triggers.

### Fixed - Disjoint chart data-window replacement (2026-07-23)
- Refit the chart after a structural candle replacement when the previous and
  next time windows do not overlap, deferring the fit until stale indicator
  series are removed. Drawing gestures now receive valid time/price projections
  immediately after fixture, symbol, or timeframe data swaps.
- Strengthened the development drawing harness so browser tests wait for a
  stable, paintable viewport and report the visible/logical range when that
  contract is not reached.

### Fixed - Alert sync validation and broker-symbol push delivery (2026-07-23)
- Validated alert symbols, positive prices, notes, drawing provenance, immutable
  technical targets, lifecycle timestamps, and trigger evidence at the browser
  and API adapter boundaries. Dynamic drawing timestamps may remain fractional,
  Unicode notes use the same 500-code-point limit in Go and TypeScript, and
  PostgreSQL `numeric(20,8)` rounding no longer produces false trigger 400s.
- Made a one-time trigger race between the open browser and closed-browser worker
  idempotent. The losing request receives the canonical event with HTTP 200
  instead of surfacing `Alert sync failed (400)` or dispatching a duplicate
  browser notification.
- Added catalog-aware alert symbol resolution across browser quotes, alert
  subscriptions, push snapshots, MT5 tick replay, and reconciliation. Known
  aliases (`BTCUSDT`/`BTCUSD`, `ETHUSDT`/`ETHUSD`, `XAUUSD`/`GOLD`) and unique
  broker suffixes such as `EURUSDm`, `EURUSD.raw`, `US30.cash`, and `AAPL.r`
  resolve consistently; ambiguous catalog variants fail closed.
- Made the Go MT5 tick endpoints subscribe catalog-only alert symbols on demand,
  resolve cached aliases/suffixes, deduplicate resolved requests, and return no
  history for an unknown requested symbol instead of leaking every cached tick.
- Hardened full push snapshots and evaluator state against concurrent browser
  syncs and worker writes. Malformed snapshots are rejected atomically, client
  writes are serialized per device, Firestore updates use transactions, local
  fallback writes are atomic, and frozen pending deliveries survive alert
  edits/removals without reactivating completed channels.
- Added alert/push regressions for API error extraction, symbol variants, MT5
  tick routing, snapshot validation, sync ordering, stale evaluator merges, and
  per-channel delivery progress.

### Changed - Go 1.26.5 and Fiber 3.4 backend runtime (2026-07-22)
- Raised the backend module requirement to Go 1.26.5 and migrated Fiber from
  v2.52.13 to v3.4.0, including the compatible v3 WebSocket contrib module.
- Migrated handlers to the native Fiber v3 context interface, unified body
  binding, typed request-ID access, slice-based CORS configuration, and the v3
  test configuration API.
- Adopted Fiber's native graceful-listen context and disabled eager multipart
  parsing for this JSON/WebSocket-only API, while retaining the existing body
  and request timeout limits.

### Added - TradingView-style multi-chart layouts and Replay scope (2026-07-22)
- Activated the Layout menu with real Single, 2 Horizontal, 2 Vertical, and
  Grid 2x2 chart workspaces on desktop and mobile. Each pane retains its own
  symbol/timeframe, hidden panes survive arrangement changes, and selecting a
  preview transfers the interactive chart and drawing context to that pane.
- Extended authenticated saved-layout snapshots with arrangement, all pane
  markets, active pane, Replay scope, panels, indicators, and drawing context.
  Save, update, make-default, default bootstrap, confirmed delete/fallback, and
  `Ctrl+S` now follow the selected layout lifecycle.
- Added Current chart and All charts Replay scopes. Synchronized layouts create
  one ordered backend track per visible pane, while a current-chart session
  safely maps any active UI pane to the backend's required slot zero.
- Added keyboard/ARIA states plus focused unit and Playwright regression
  coverage. Architecture and maintenance rules are documented in
  `frontend/docs/CHART_LAYOUT_ARCHITECTURE.md`.

### Fixed - MT5 cold-start tick offset and freshness evidence (2026-07-22)
- Rejected tick-to-M1 offset candidates outside the civil `UTC-14` through
  `UTC+14` range. Cold terminal caches can initially return M1 rows that are
  days old; those gaps are no longer mistaken for a broker timezone offset.
- Defaulted to zero whenever the strongest live-symbol candidates are tied,
  preventing conflicting terminal/cache evidence from shifting every streamed
  tick and weakening latest candle freshness checks across every timeframe.
- Required non-zero evidence to normalize within three minutes of the current
  Unix epoch, rejecting plausible intraday stale-history gaps as well as
  multi-day gaps.
- Added regression coverage for multi-day and intraday cold history, conflicting
  candidates, and legitimate positive/negative broker offsets.

### Fixed - Common Pine color-literal compilation (2026-07-22)
- Added shared `#RRGGBB` and `#RRGGBBAA` literal scanning to both Pine expression
  evaluators, including assigned colors, `input.color()` defaults, and nested
  `color.new()` calls.
- Stopped modern catalog configurations from producing a compile diagnostic for
  their source-defined colors. The frontend previously rejected that otherwise
  usable response, leaving RSI and other affected indicator panes empty.
- Added generic valid/invalid color-literal coverage and source-default runtime
  tests for every current built-in without legacy color overrides.

### Changed - Single production backend entrypoint (2026-07-19)
- Defined **build backend production** and **run backend** as one root command:
  `.\run-backend-production.ps1`.
- The runner pulls a clean worktree, provisions MT5 Python, stages the API build, migrates, safely
  replaces repository-owned processes, starts ports `8765`/`8080`, and gates success on verifier,
  database, MT5, and public API health.
- Added backend-only and staged-API modes to `build-production.ps1`; direct artifact builds remain
  manual/CI operations and no longer represent a complete production restart.

### Changed - Production backend operator runbook (2026-07-19)
- Added a canonical Windows production-host sequence for pull, forward-only migration, optional
  backend-only Go build, MT5 market-data bridge/API/tunnel startup, and local/public health checks.
- Kept the existing full Go + Next.js production build as the primary option; the backend-only path
  is explicitly optional when the frontend is unchanged.
- Documented Cloudflare Tunnel recovery for browser-side API network errors, preventing a healthy
  localhost API from being mistaken for a reachable public API.

### Fixed - Production MT5 verifier runtime (2026-07-19)
- The full Windows production build now provisions `backend/.venv-mt5`, installs and imports-checks
  `MetaTrader5`/`websockets`, and fails early for an invalid explicit terminal path.
- The Go API auto-resolves the provisioned Python runtime and verifier script from supported launch
  directories, so a clean server no longer depends on a globally registered `python` command.
- API startup now capability-probes configured, managed-venv, and PATH Python candidates and falls
  back automatically when a stale service override cannot import `MetaTrader5`.
- MT5 dependency failures now show an actionable settings message, and malformed API/network errors
  no longer crash the frontend while reading `toLowerCase()` from an undefined value.

### Fixed - Per-user MT5 verification and Trade access (2026-07-19)
- Replaced the build-wide MT5 enable switch with authenticated per-user verification persisted on
  `user_integrations`; changing or clearing an account invalidates its prior verification.
- Added **Save & Verify MT5** with separate Configured/Verified states and actionable failure
  messages. MT5 becomes selectable only for the verified user, while order actions additionally
  require a connected bridge reporting the same login and broker server.
- Added a bounded, stdin-only MT5 verifier helper, serialized verification against the shared local
  terminal, race-safe database updates, migration 23, and backend/frontend regression coverage.

### Fixed - Sub-pip drawing handle drag smoothness (2026-07-19)
- Stopped quantizing drawing render-memo coordinates to four decimal places.
  On five-decimal Forex symbols, consecutive prices such as `1.14361` and
  `1.14362` previously shared the same signature, so live Target, Stop, Entry,
  and generic drawing-handle frames were skipped until the fourth decimal
  changed and the object appeared to stick or jump.
- Centralized exact point signatures for live transforms, committed drawings,
  pending creation previews, and projected-geometry caching. Pointer samples
  remain animation-frame coalesced, preserving the existing CPU bound while
  allowing every distinct market tick to repaint.
- Added renderer regressions for one-tick (`0.00001`) live, committed, and
  pending geometry changes; drawing, Long/Short Position, typecheck, lint,
  benchmark, and production-build verification remain green.

### Fixed - Mobile Google sign-in guidance (2026-07-19)
- Detect embedded mobile app browsers before opening Firebase Google Auth, so
  Zalo, Facebook, Messenger, Instagram, TikTok, Google-app, and Android WebView
  users receive an actionable Safari/Chrome instruction instead of Google's
  `403: disallowed_useragent` page.
- Preserve Google popup sign-in in supported system browsers and add UI unit
  coverage for embedded Android/iOS agents plus Safari and Chrome on iOS.
- Document the Google OAuth embedded-user-agent policy and production support
  checklist in `frontend/docs/AUTH_UI.md`.

### Fixed - Firebase Admin auth route runtime (2026-07-19)
- Pinned the frontend `firebase-admin` dependency to `13.5.0` so Next.js can
  load `firebase-admin/auth` without the `jwks-rsa@4` / ESM-only `jose` runtime
  failure that surfaced as HTTP 500 on `/api/push/alerts/status`.
- Regenerated `frontend/package-lock.json`; a clean `npm ci` and Next.js
  production build now complete successfully on the supported Node runtime.

### Fixed - Blocked notification permission UX (2026-07-19)
- Stop calling `Notification.requestPermission()` after Chromium has returned
  `denied`, preventing repeated console warnings and ineffective prompts.
- Label Browser and Push channels as blocked and show the exact Site settings
  recovery path when the user has dismissed the notification prompt too many
  times.

### Fixed - Self-generated drawing revision conflicts (2026-07-19)
- Rebase newer drawing edits/deletes queued behind an in-flight write to the
  server revision returned by that write, preventing rapid drag/edit sequences
  from producing their own 409 and `[drawing-conflict]` warning.
- Preserve newer local geometry while advancing its acknowledged
  `serverRevision`; genuine multi-tab conflicts still use last-write-wins.
- Add a regression covering a newer edit queued while the prior drawing write
  is awaiting acknowledgement.

### Changed - Generic Pine source support and `SWING_SR` removal (2026-07-19)
- Treat Pine source as the common backend contract for catalog, saved, public,
  and future indicators. The runtime exposes Pine version and literal/enum
  declaration metadata, executes the supported historical subset on a common
  backend path, and enforces the inclusive Replay cutoff before evaluation.
- Added the user-provided Swing Highs/Lows Pine v5 fixture to generic runtime
  regression coverage. It exercises UDTs, pivot confirmation, multiline
  descriptions, escaped newlines, grouped inputs, and label style/tooltip
  properties while preserving the LuxAlgo CC BY-NC-SA 4.0 attribution.
- Removed `SWING_SR` from the active catalog/source set. Persisted legacy rows
  are not deleted, but direct runtime requests for that type are unsupported;
  clients can present an explicit unavailable/migration state without silently
  selecting a replacement formula.
- Made vector drawing constructors execute per creation bar (including
  multiline calls and sparse branches), preserved creation-time text/color,
  retained every enclosing condition for nested branches, applied global object
  limits in creation order, and normalized Pine defaults for omitted plot/label
  colors without conflating them with `color(na)`.
- Made current-symbol `request.security()` causal across fixed higher
  timeframes, accepted positional or named required arguments, and failed
  closed for external symbols, invalid/lower timeframes, `gaps_on`, or
  `lookahead_on`. Intermediate series assignments are re-evaluated inside the
  higher-timeframe child context. Missing/legacy/v6 version boundaries now emit
  compatibility warnings and versions newer than v6 fail closed.
- Updated `docs/PINE_RUNTIME_GO_MIGRATION.md`, `backend/docs/API.md`, and
  `backend/docs/DATABASE.md` with the compatibility boundary and official
  TradingView execution/declaration references.

### Fixed - Replay indicator no-lookahead boundary (2026-07-18)
- Added one backend-owned `replayCutoff` contract for catalog, saved-source, and
  future indicators. Replay candles are filtered before Pine compilation and
  returned series, labels, and drawing extensions cannot cross the selected
  historical candle.
- Isolated live and Replay runtime caches, made fallback causal during forward
  navigation, and prevented history warm-up from importing the current Replay
  candle's provider OHLC (which may contain future high/low/close values).
- Added backend generic-primitive, FVG, HTTP, invalid-boundary, and cache-key
  regressions plus frontend cutoff, cache-causality, projection, label, and
  magnet-point coverage.

### Fixed - Vietnamese notification copy and selected timezone parity (2026-07-18)
- Unified toast, browser, FCM, Telegram, and Discord alert bodies through one
  Vietnamese formatter with explicit event, target, trigger-price, source,
  note, and display-time fields.
- Propagated the effective chart IANA timezone through browser-open and
  closed-browser worker delivery, including daylight-saving offsets; invalid or
  legacy records fall back to UTC. Provider receipt timestamps remain client
  metadata while the message-body event time is authoritative.

### Fixed - Canonical trendline-alert lifecycle across restart (2026-07-18)
- Made both browser-open and closed-browser alerts commit lifecycle/history to
  Go/PostgreSQL before FCM, Telegram, or Discord delivery. A one-time alert that
  produced a remote notification can no longer bootstrap as active and redraw
  its orange alert overlay after a browser or computer restart; the source
  trendline remains independent and is not deleted.
- Added the service-authenticated `/api/v1/alerts/worker-trigger` route using the
  shared worker secret plus signed user delivery token. Worker persistence
  failures block notification delivery; transient failures retain an exact
  pending candidate for retry even when no new market tick is available, while
  permanent rejections wait for a corrected browser sync.
- Added migration `0022_alert_event_idempotency`: alert events retain their arming
  revision and exact trigger retries are idempotent for one-time and recurring
  alerts. Closed-browser sync now waits for a signed credential and cannot erase
  an existing worker credential with its initial loading state.
- Added browser-side exact-evidence retry with capped backoff. A committed trigger
  that races an edit/delete still emits from its frozen pre-edit snapshot without
  overwriting the newer local state. Browser evaluation now waits for
  `workspaceReady`, so stale local cache cannot fire before authenticated
  bootstrap classifies a previously triggered one-time alert.
- Added per-device/channel worker delivery state: FCM remains per device,
  Telegram/Discord group by canonical event/channel within one evaluator run, and
  failed channels retry without restoring the alert line. Worker attempts use
  at-least-once retry semantics, but without a transactional provider outbox a
  narrow crash/resync window can still lose or duplicate notification delivery;
  lifecycle/history and reopen state remain idempotent.
- Added backend route/repository regressions and frontend canonical-order,
  credential-gate, worker-body, and failure-path tests; updated alert/API/database
  documentation against TradingView's drawing/alert-line separation.

### Added - Generic stateful Pine runtime and source-backed catalog (2026-07-17)
- Added a generic closed-bar Pine parser/VM for UDTs, function-local `var`,
  tuples, typed reference arrays, methods, loops, history, independent
  `request.security()` contexts, boxes/lines/tables, plots, and fills. Dispatch
  depends on syntax/AST capabilities, never a script title or FVG formula.
- Converted every current built-in (`SMA`, `EMA`, `VWAP`, `RSI`, `MACD`, `ADR`,
  `SWING_SR`, `FVG`) to embedded Pine source. Both catalog entries and scripts
  saved by any user now call the same `Compile` pipeline; the built-in route is
  only a config-to-input/style adapter.
- Applied the user-provided `Fair Value Gap [LuxAlgo]` Pine v5 source behavior:
  middle-candle confirmation, threshold, configurable timeframe,
  `n-2`/`n+extend` boxes, strict-close mitigation, mitigation/unmitigated levels,
  per-bar dynamic fills, source colors, and dashboard options. Its source keeps
  the LuxAlgo attribution and CC BY-NC-SA 4.0 notice.
- FVG history now follows the chart's loaded runtime window (globally capped at
  5,000 candles) instead of a fixed 300-bar default; viewport projection keeps
  rendering proportional to the current pan/zoom range.
- Added fixed four-worker runtime pools with bounded queues, deterministic
  ordered compiler workers, request singleflight, timeout/panic isolation, and
  a bounded LRU. Saved
  scripts with equal source/properties/candles share work across script/user
  identities while each response is rebound to its own chart instance ID.
- Fixed sparse FVG viewport projection so crossing segments retain their
  anchors and fully missed segments cannot read beyond the point array.
- Added fail-closed diagnostics for unsupported strategies/orders, multi-symbol
  data, lower-TF arrays, map/matrix/polyline, `while`, `varip`, and unsupported
  visuals. Alert conditions remain non-blocking but are reported as having no
  event-delivery support.
- Added backend common-compiler/stateful/source-parity/cache/identity tests plus
  chart viewport regressions.

### Fixed - ADR live labels and transient SMC chart range crash (2026-07-17)
- Preserved Pine object points beyond the latest candle when the indicator
  viewport reaches the live tail. ADR H50/L50 lines now extend into the chart's
  right-offset whitespace and their current labels retain a valid time-scale
  anchor; historical viewports continue to discard unrelated future points.
- Guarded the SMC canvas against Lightweight Charts 5.2 transiently throwing
  `Value is null` from `getVisibleRange()` while time points are being cleared
  or hydrated. Only that known transition is treated as an unavailable range;
  unrelated chart API failures still surface.
- Added live-tail/historical indicator viewport regressions and focused SMC
  visible-range tests.

### Changed - Backend-owned common indicator runtime and Swing S/R (2026-07-16)
- Moved all built-in indicator formulas out of the browser into one Go runtime registry with a
  shared `POST /api/v1/indicator-runtime/compute` request/result contract for current and future
  indicators. SMA, EMA, VWAP, RSI, MACD, ADR, and Swing S/R now return chart-ready series from the
  backend; the frontend only caches and renders those API results.
- Added Swing high/low support and resistance with independent strengths and OHLC-derived sources,
  confirmed/no-lookahead pivots, dotted historical level segments, active price labels, and shared
  style overrides.
- Extended the backend Pine subset with `ta.pivothigh()` / `ta.pivotlow()` and `hlcc4` source input
  metadata, then added registry, HTTP-contract, pivot-confirmation, and segment regression tests.
- Removed the frontend SMA/EMA/RSI/MACD/VWAP/ADR incremental calculators and dependency state so
  there is no browser calculation fallback that can diverge from backend results.
- Documented pivot-formation alerts as explicitly deferred work in
  `docs/PIVOT_FORMATION_ALERT_PLAN.md`, including the backend event registry,
  immutable snapshots, closed-browser evaluator, deduplication, Replay boundary,
  migration/API contract, and the rule that the frontend never detects or
  submits pivot events.

### Fixed - Shared drawing coordinate-field layout (2026-07-17)
- Made every field in the shared drawing coordinate editor use an explicit
  label-above-control grid instead of relying on inline label flow. Price,
  Unix-time, date/time, and bar-index controls now remain aligned without
  labels colliding with their inputs.
- Made exact-number inputs fill their grid cell consistently across Fib,
  line/shape drawing, and Long/Short Position settings dialogs.
- Added responsive browser coverage at the reported `558x501` viewport, plus
  the existing compact portrait and landscape checks, to preserve label/input
  separation, full-width controls, reachable footers, and zero page overflow.

### Fixed - MT5 stale-history candle gaps (2026-07-17)
- Detected small active-chart refresh pages that begin more than one bar interval after the cached
  candle tail. This identifies the cold-terminal case where MT5 first returns a stale window and a
  later refresh returns warmed rates that cannot safely be merged onto it.
- Re-fetched the normal initial history window and authoritatively replaced both flat and chunked
  frontend candle caches, removing stale outlier candles that previously created a large price gap
  and compressed the chart autoscale.
- Preserved normal merge behavior for overlapping, directly adjacent, and older paginated history
  pages, with chart regression coverage for disconnected and valid refresh boundaries.

### Changed - Drawing gesture lifecycle and interaction-frame performance (2026-07-17)
- Unified all two-point tools on shared click-click and press-drag-release semantics with a 4px
  threshold, pointer-id ownership, explicit capture/release, and a release guard that prevents the
  finishing gesture from arming another drawing.
- Coalesced pointer samples to display cadence, batched continuous samples, kept anchor previews
  outside React reconciliation, cached canvas bounds per frame, and read market snapshots only for
  tools that require them.
- Reused committed spatial indexes and DPR-correct static canvas layers during active gestures
  while preserving z-order and invalidating caches on projection, store, selection, or market
  context changes.
- Committed single- and multi-drawing transforms as one store write, one history entry, and one
  persistence/sync batch.
- Added unit and browser regressions for two-point creation, `buttons = 0` pointer telemetry, Keep
  Drawing release isolation, static-scene caching, and atomic batch updates.

### Added - MT5 Position Sizer-compatible web lot calculation (2026-07-16)
- Added a broker-agnostic position-sizing core and an MT5 adapter for percent/money risk,
  account-basis selection, round-trip commission, direction-specific tick values, contract-size
  conversion, broker lot rules, and free-margin caps.
- Extended the bridge `symbol.info` metadata contract with tick loss/profit values, contract and
  calculation modes, symbol currencies, margin fields, spread, and an optional `risk.snapshot`.
- Added focused TypeScript and Python regression coverage plus the historical frontend guide
  `frontend/docs/MT5_POSITION_SIZING.md` (later retired with the browser bridge; use
  [trade execution architecture](TRADE_EXECUTION_ARCHITECTURE.md) for the current contract).
- Documented the remaining scope boundary: the web ticket covers the core one-stop/one-target
  workflow; the full MQL5 application's multi-target, swap/carry, and Trading-tab workflows
  are not yet represented.

### Fixed - Shared mobile action dialogs and symbol identity (2026-07-16)
- Replaced every remaining browser-native `prompt`/`confirm` in mobile
  watchlists, saved layouts, drawing/indicator cleanup, account reset, MT5
  position closing, and Replay bracket editing with one responsive
  `PlatformDialog` primitive.
- Reused the same promise-based prompt/confirmation flow for desktop watchlist,
  layout, and positions actions. Dialogs now preserve focus, trap keyboard
  navigation, keep destructive actions cancel-focused, and layer correctly
  above full-screen mobile sheets.
- Removed the drawing engine's last native text prompt fallback; text placement
  continues through the shared inline React editor on desktop and mobile.
- Restored recognizable symbol artwork in mobile market lists and pickers with
  shared logo metadata plus asset-class glyph fallbacks when no remote logo is
  available.
- Added browser regressions that reject native dialogs, exercise create/delete
  watchlist popups on mobile, verify desktop reuse, and keep compact viewports
  overflow-free.

### Fixed - Mobile chart timezone and settings popup anchoring (2026-07-16)
- Restored trigger-anchored placement for the chart timezone menu on touch
  viewports. Mobile CSS now constrains the popup size without overriding the
  computed `left`/`top`, so it no longer opens at the screen's top-left corner.
- Matched timezone popup placement math to its 250px surface and added a
  mobile platform regression that verifies the menu remains anchored and
  inside the viewport.
- Kept interval-visibility tiles full-width with 44px touch targets while
  preserving compact square checkbox controls elsewhere in settings dialogs.
- Disabled the Next.js development badge so it cannot cover mobile controls
  during local UI verification.

### Fixed - Broker-aligned candle countdowns (2026-07-15)
- Replaced Unix-epoch modulo countdown alignment with the active candle's UTC
  open timestamp, so intraday, daily, and weekly timers follow the actual MT5
  broker session instead of anchoring weekly bars to Thursday.
- Made `1M` advance by UTC calendar month rather than a fixed 30-day duration,
  including leap years and 28/29/30/31-day months. Long countdowns now retain
  their day component, for example `3d 17:10:00`.
- Kept long countdown labels on one compact price-scale row and added regression
  coverage for all 11 supported chart timeframes, stale candle anchors, weekly
  broker boundaries, and calendar-month rollover.

### Fixed - MT5 Go-to viewport after around-history loads (2026-07-15)
- Kept the `history/around` response in the shared candle store and verified the
  resolved candle is present before applying the Go-to logical range.
- Guarded the deferred viewport-preservation frame used after candle-series
  replacement with the viewport-controller revision. A newer Go-to jump or
  user gesture now cancels the stale restore instead of snapping the chart back
  to the latest loaded bars.
- Added controller regression coverage for both current and stale deferred
  ranges, and verified a live EURUSD 15m jump from July 15 to July 2 lands on
  `Thu 02 Jul '26 00:00`.

### Fixed - Mobile overlay and toast responsiveness (2026-07-14)
- Replaced the one-size-fits-all mobile dialog viewport with shared adaptive
  sheets, safe-area-aware headers/footers, scrollable bodies and horizontal
  tab strips across settings, alerts, templates, watchlists and confirmations.
- Added common mobile popover treatment, Visual Viewport clamping for dropdowns
  and context menus, and coarse-pointer safeguards that keep native scrolling
  intact instead of starting desktop dialog drags.
- Made mobile toasts non-blocking snackbars above bottom navigation, preserved
  native checkbox dimensions with 44px hit areas, and added responsive browser
  and viewport unit coverage.
- Centered the mobile timeframe overflow chevron in its fixed 44x44px touch
  target and added a render-level regression for the alignment.

### Fixed - Backend-owned chart timezone formatting (2026-07-15)
- Removed the crosshair formatter's hard-coded UTC rendering and made the
  toolbar clock, Go-to marker, time-axis ticks, and floating crosshair label use
  one resolved chart timezone.
- Extended `GET /api/v1/chart/time-navigation/shortcuts` with the backend-owned
  `timeZone.exchange` IANA zone and explicit `timeZone.data: "UTC"` coordinate
  contract. Added validated `CHART_TIME_ZONE` configuration with embedded Go
  timezone data for consistent Windows/container deployments.
- Kept MT5 candles, drawings, Replay, indicators, and trade coordinates in Unix
  UTC; the frontend fetches the timezone catalog once and formats synchronously
  without issuing requests during pointer movement.
- Added backend API/config validation and frontend regressions for the exact
  `2026-07-01 00:15 Asia/Ho_Chi_Minh` / `2026-06-30 17:15 UTC` boundary.

### Fixed - Go-to navigation outside loaded chart history (2026-07-14)
- Stopped the chart `Go to` action from silently selecting the first or last
  currently loaded candle when the requested date is outside the client window.
- Added `GET /api/v1/mt5/history/around` and bridge-side left/right history
  loading. Forward lookup expands across weekends and market closures and
  returns explicit `requestedTime` and first-tradable `resolvedTime` values.
- Made the frontend wait for the resolved candle to enter the shared candle
  store before moving the viewport and rendering the marker. Missing future
  data now produces an actionable dialog error instead of a misleading jump.
- Added Go, Python, and chart-math regressions for out-of-window dates,
  weekend expansion, exact resolution, and the no-tail-clamping invariant.

### Fixed - Replay playback across sparse market gaps (2026-07-13)
- Extended Replay history forward when a selected candle is followed by a
  weekend, holiday, or broker-session closure. Readiness now checks that the
  returned candle tail covers the requested history boundary instead of only
  counting one interval of future rows; session creation also requires at least
  one real future source row.
- Made the authoritative Replay clock skip an interval containing no source
  rows to the next stored market candle. It does not fabricate gap candles and
  keeps synchronized tracks on one shared simulated-time barrier.
- Added exact `Jul 10, 23:30/23:45 -> Jul 13, 00:00`, daily-source, and 10x
  regressions, including `play -> __clock_step`, cursor advancement, and the
  invariant that playback remains `playing` while crossing the weekend.

### Fixed - Replay selection, data availability, and one-bar viewport (2026-07-13)
- Required paginated MT5 history cache entries to cover the requested `before`
  boundary before Replay may reuse them. An unrelated stale tail now triggers a
  synchronous bridge refresh instead of producing a false 422 response.
- Allowed a visible partial first chart bucket to fork at its first available
  source row, while continuing to reject targets from an earlier bucket or an
  uncovered synchronized track.
- Preserved transport-aware API status codes in request logs and translated
  `data_point_unavailable` details into an actionable UTC availability range on
  create, reconnect, fork, control, and trading failures.
- Rebuilt Replay bar selection as a primary-pointer, pointer-captured and
  keyboard-accessible slider. Mobile now receives an immediate selection line,
  explicit confirm/cancel controls, a compact in-chart transport dock, and a
  direct route to the full Replay workspace.
- Initialized every hydrated Replay session/reset with a deterministic
  history-sized logical range. `Select bar -> Select date -> First day` no
  longer lets `fitContent()` stretch the single first candle across the chart.
- Guarded ResizeObserver, viewport, crosshair, and delayed Replay viewport work
  during teardown; chart removal now waits for the active Lightweight Charts
  paint stack to unwind, preventing the `Object is disposed` canvas race.
- Added Go, Node, and Playwright regressions for stale history coverage, partial
  first buckets, UTC error copy, mobile Replay touch/landscape behavior, and the
  full active-Replay First day transition.

### Fixed - Drawing transforms and mobile touch ownership (2026-07-13)
- Moved default and multi-selection drawing translation into logical-bar space
  when chart context is available. Rectangles and other tools now preserve
  their rendered width while crossing weekends, session gaps, and Replay data
  gaps instead of shrinking after a move.
- Added reference-counted chart interaction ownership shared by drawings,
  alerts, and Replay selection, so one overlay cannot re-enable chart pan/zoom
  while another gesture is still active.
- Made captured touch blockers non-passive and cancelable during transforms,
  preventing the underlying chart from stealing Rectangle move/resize input on
  mobile browsers.
- Added transform-session and real mobile-touch browser regressions that verify
  geometry preservation, Rectangle handle resize, and an unchanged chart
  viewport.

### Added - Drawing maintenance Phase 8 Wave C (2026-07-12)
- Added ABCD, XABCD, Triangle, Three Drives, Head and Shoulders, five Elliott wave variants, and
  Time Cycles.
- Added a shared manifest-labeled pattern renderer with price-leg ratios, topology validation,
  seven-anchor support, exact hit/bounds behavior, and bounded repeating time cycles.
- Added `NEXT_PUBLIC_DRAWING_PHASE8_WAVE_C=false` as a creation-only rollback while retaining
  adapter/codec compatibility for saved patterns.
- Expanded catalog/codec/browser coverage to 73 persistent tools and documented official behavior,
  model compatibility, intentional differences, and performance findings.

### Added - Drawing maintenance Phase 8 Wave B (2026-07-12)
- Added Fib Channel, Fib Speed Resistance Fan/Arcs, Fib Circles, Fib Wedge, Trend-Based Fib Time,
  Pitchfan, Gann Fan/Square/Box, and all four Pitchfork variants.
- Implemented shared level/fan, radial, grid, and median-line geometry with manifest-driven settings,
  persistence, coordinates, visibility, templates, synchronization, and undo/redo behavior.
- Added the `NEXT_PUBLIC_DRAWING_PHASE8_WAVE_B=false` creation rollback switch while retaining
  adapter/decoder compatibility for saved drawings.
- Expanded adapter/codec/browser contracts to 62 persistent tools and documented official behavior,
  intentional differences, model compatibility, and performance findings.

### Added - Drawing maintenance Phase 8 Wave A (2026-07-12)
- Added Price Range, Date Range, Date and Price Range, Flat Top/Bottom, Disjoint Channel, Note,
  Callout, Comment, Price Label, Signpost, Flag Mark, Cyclic Lines, and Fib Time Zone.
- Implemented the catalog through four reusable manifest-backed adapter families with shared
  settings, coordinates, visibility, history, sync, persistence, object-tree, and template behavior.
- Added Wave A geometry/adapter/codec/browser tests and official behavior/intentional-difference
  documentation; the catalog audit now covers 48 persistent tools.
- Added the creation-only `NEXT_PUBLIC_DRAWING_PHASE8_WAVE_A=false` rollback switch while retaining
  adapter/decoder compatibility for saved Wave A drawings.

### Fixed - Integration credential testing (2026-07-11)
- Changed Telegram and Discord test actions to save the current draft before
  delivery, preventing tests from using stale stored credentials.
- Added distinct Telegram bot-token/chat-ID validation, rejected swapped fields,
  improved field guidance, and surfaced safe provider rejection descriptions.

### Added - Backend closed-browser scheduler (2026-07-11)
- Added a persistent Go scheduler that invokes the Next alert evaluator at boot
  and on a configurable interval with shared-secret authentication, bounded
  timeout, sequential execution, and failure logging.
- Made cron-job.org and Vercel Cron optional fallbacks instead of required
  production infrastructure when the Go backend remains online.

### Added - Private integration settings screen (2026-07-11)
- Added a Connections & notifications dialog for MT5 account provisioning and
  per-user Telegram/Discord credentials, enable flags, and test sends.
- Added authenticated backend integration APIs and migration 0017 with AES-GCM
  encrypted secret storage; API responses expose configuration flags only.
- Routed closed-browser Telegram/Discord delivery through signed per-user
  delivery tokens and the Go backend; deployment env no longer contains any
  user's bot token, chat ID, or Discord webhook.
- Hardened the evaluator endpoint with official Vercel `CRON_SECRET` bearer
  authentication while retaining `PUSH_WORKER_SECRET` for external schedulers.
- Documented secret replacement/clear semantics and the MT5 bridge reconnect
  boundary.

### Changed - Researched time-navigation parity (2026-07-11)
- Extended the backend navigation catalog with the `Alt+G` Go-to hotkey and
  backend-owned specific-time timeframe capabilities.
- Aligned `1Y` with TradingView's documented weekly resolution and limited
  clock-time selection to supported intraday intervals below four hours.
- Documented the Zerodha, TradingView Help, Advanced Charts, Lightweight Charts,
  timezone, and user-provided video references that govern future maintenance.

### Fixed - Go-to selection persistence (2026-07-11)
- Preserved the last successfully applied Date or Custom range when reopening
  the chart Go-to dialog, matching TradingView instead of resetting to the
  latest candle on every open.
- Added regression coverage for restoring remembered values in the selected
  chart timezone.

### Changed - Backend-owned chart time shortcuts (2026-07-11)
- Added public chart time-navigation catalog and resolve APIs; the Go backend
  now owns shortcut order, tooltip, target timeframe, and UTC range math.
- Rewired the bottom chart toolbar to fetch and apply backend responses after
  asynchronous timeframe changes, removing the duplicated frontend policy.
- Added Go unit and HTTP contract tests and updated the API and chart navigation
  architecture documentation.

### Fixed - Native pane legend hydration (2026-07-11)
- Stopped portaling React legend `<div>` elements into Lightweight Charts'
  internal pane `<tr>` nodes; legends now remain in the `PriceChart` overlay
  root and follow measured pane coordinates without invalid table markup.
- Extended the browser synchronization guard to fail on the corresponding
  invalid-nesting or hydration console error.

### Added - Viewport controller and browser synchronization guard (2026-07-11)
- Centralized main-chart auto-fit, navigation, replay, prepend restore, reset,
  and benchmark viewport mutations behind one controller with revision, cause,
  settling ownership, no-op attribution, and programmatic write counters.
- Normalized native-pane crosshair events to UTC timestamps before publishing
  chart store state.
- Added pane plot-width measurement after autoscale/resize with performance
  mismatch counters and a development semantic test harness.
- Added Edge/Playwright interaction coverage for cross-pane crosshair time,
  wheel zoom ownership, pane widths after autoscale/resize, and history prepend
  timestamp/zoom preservation.
- Deleted the unmounted per-indicator chart bridge, transparent time-anchor
  utility, and their stale regression tests; chart tests now clean compiled
  output before running so removed cases cannot survive as artifacts.

### Changed - Lightweight Charts 5 native indicator panes (2026-07-11)
- Upgraded Lightweight Charts from 4.2.3 to 5.2.0 and migrated built-in series
  creation to the unified `addSeries()` API.
- Moved trade execution markers to the v5 `createSeriesMarkers()` plugin with
  lifecycle cleanup when the active chart changes.
- Replaced mounted per-indicator chart instances with native panes in
  `PriceChart`, giving candles and separate indicators one time scale,
  crosshair, viewport, resize transaction, and right-whitespace projection.
- Preserved empty hidden-indicator panes and stable store ordering so visibility
  toggles do not reorder neighboring panes.
- Kept pure viewport/profile regression helpers runtime-independent from the
  ESM-only v5 package so the existing CommonJS Node test harness remains usable.
- Expanded the zoom/viewport, indicator, and visual-profile documentation with
  v5 ownership rules, synchronization policy, failure modes, and primary
  references.

### Added - TradingView-style current-candle countdown (2026-07-11)
- Rendered the existing candle-close countdown as visible text in the current
  price marker instead of exposing it only through the marker tooltip.
- Matched TradingView's asymmetric badge: symbol occupies the left top row,
  while price and a darker countdown form a two-row column on the right.
- Kept the price row centered on the series coordinate and reserved lower chart
  space so the countdown cannot be clipped when price is near the viewport edge.
- Extracted and tested pure `M:SS` / `H:MM:SS` countdown formatting, including
  safe handling for unavailable and non-positive values.

### Fixed - Replay Pause race and responsive controls (2026-07-11)
- Made Pause an idempotent safety command that can apply to the latest backend
  session state when a clock transaction advances beyond the request's
  `expectedVersion`; cursor-dependent and trading commands retain strict
  optimistic-version validation.
- Pausing during a high-speed candle burst now freezes the exact rendered frame
  instead of canceling animation and then revealing the remainder with a full
  authoritative `setData()` replacement.
- Added narrow optimistic status/speed overrides with acknowledgment, stale
  response protection, failure refresh, lifecycle cancellation, and inactive
  session response guards.
- Added a 300 ms trailing input window across floating controls, the Replay
  panel, and hotkeys: speed/playback use the final value, Step counts accumulate,
  repeated Restart clicks coalesce, and Exit remains immediate.
- Added detailed incident and maintenance documentation in
  `frontend/docs/REPLAY_CONTROL_INCIDENTS.md` plus regression tests for stale
  Pause versions, optimistic reconciliation, final-value debounce, and Step
  accumulation.

### Fixed - TradingView-style Replay pacing and timeframe lifecycle (2026-07-11)
- Changed fast playback to one elapsed-time-aware batch transaction per second,
  with an immediate first tick and bounded catch-up instead of one database
  transaction per revealed interval.
- Added ordered `track.bars.batch` projection, identity-preserving candle mapping,
  and `requestAnimationFrame` OHLC interpolation through Lightweight Charts'
  incremental `series.update()` path.
- Fixed batches that finalize the previous forming candle being mistaken for a
  structural series replacement; both one-candle and multi-candle updates now
  animate without reloading the whole chart.
- Restored Auto interval semantics for every timeframe and synchronized layout,
  and fixed Replay session replacement/loading when symbol, timeframe, layout,
  or scope changes while Replay remains active.
- Coalesced speed-slider commands, prevented stale speed requests from delaying
  Play, and added authoritative snapping on pause/completion/reconnect.
- Removed the no-trade N+1 ledger path by checking active orders/positions once
  per track before processing a batch. Active trading retains deterministic
  per-source-row evaluation.
- Added regression tests for clock batching/catch-up, immediate Play, batch
  events, Auto intervals, projection merging, finalized candle overlap, and
  smooth candle interpolation.

### Changed - Backend Replay Phase 6 cutover and cleanup (2026-07-11)
- Enabled backend-owned Replay by default for authenticated users; the remaining
  public flag is a UI kill switch and cannot restore local replay logic.
- Deleted the legacy frontend clock, cursor store, replay engine, MTF/history
  replay paths, replay trade feed, shadow controller, and their obsolete tests.
- Rewired chart, indicators, SMC, controls, synchronized layouts, and isolated
  trading to the ordered server projection and versioned REST/WebSocket client.
- Added stale-snapshot protection, backend fork/seek rewind handling, auth and
  loading gates, and disabled new alert creation while Replay is active.
- Fixed transport/trading commands returning `409 version_conflict` while the
  backend clock advances by retrying with the server's `currentVersion` (or a
  refreshed snapshot) and a fresh idempotency key.
- Added ESLint restrictions, `check:replay-client-boundary`, and CI enforcement.
  Verified 16 Replay client tests, typecheck, lint with zero errors, production
  build, `go test ./...`, and `go vet ./...`.

### Added - Backend Replay Phase 5 synchronized layouts (2026-07-10)
- Added `single_chart`/`all_charts` session validation with up to four ordered
  tracks and configurable `REPLAY_MAX_TRACKS_PER_SESSION` quota.
- Added a shared simulated-time barrier that advances and persists every track,
  progressive aggregate, and replay ledger in one command transaction without
  fabricating candles across sparse MT5 calendar gaps.
- Added shared auto-interval resolution, multi-track seek/restart/fork, per-track
  market calendar metadata, and track-scoped replay trading commands.
- Added Layout-menu replay scope controls and typed frontend session creation for
  one-, two-, and four-slot layouts.
- Verified all Go tests/vet, 20 frontend replay tests, TypeScript, lint (zero
  errors), and the production frontend build.

### Added - Backend Replay Phase 4 isolated trading (2026-07-10)
- Added migration `0014_replay_trading` with session-scoped accounts, orders,
  fills, net positions, equity points, ownership constraints, and audit fields.
- The replay actor now processes every revealed base row through deterministic
  market/limit/stop/stop-limit and bracket rules in the cursor transaction.
- Added order/cancel/close/bracket/reset commands, execution events, replay
  report JSON/CSV, clean session forks, and the backward-rewind reset guard.
- Added a dedicated read-only frontend replay trading projection and wired the
  ticket, position table, chart levels, account header, and report export to it.
  Normal simulator feeding and MT5 execution are disabled during backend replay.
- Verified schema `version=14 dirty=false`, all Go tests, 18 replay client
  tests, TypeScript typecheck, and the production frontend build.

### Added - Backend Replay Phase 3 intervals and aggregation (2026-07-10)
- Replay datasets now load `1m` intraday or `1D` calendar source rows and keep
  replay interval independent from the displayed chart timeframe.
- Added deterministic progressive intraday/day/week/month aggregation,
  persisted aggregate state, ordered bar upsert/reset events, and explicit
  unsupported-interval/availability errors.
- Added ownership-scoped revealed-bars and server MTF recovery APIs; the
  feature-flagged chart, indicators, SMC, and MTF panel consume only these
  revealed aggregates.
- Verified a real FTMO MT5 `EURUSD` flow with 5,000 `1m` rows building a `15m`
  chart and `4H` MTF series without exposing a future source row.

### Added - Backend Replay Phase 2 single-chart clock (2026-07-10)
- Added PostgreSQL command, ordered event, and checkpoint persistence in
  migration `0013_replay_clock`, including optimistic versions and idempotency.
- Added the Go replay actor and deterministic clock with play, pause, bounded
  step, seek, restart, speed, close, disconnect pause, and restart recovery.
- Added pooler-safe durable actor ownership with heartbeat/expiry so only one
  API instance can advance a playing session.
- Added auth-only REST command/event recovery and WebSocket snapshot/event APIs.
- Added a frontend read-only projection, ordered socket recovery, and
  feature-flagged development shadow comparison while retaining legacy replay
  as the Phase 2 rollback path.
- Verified the migration, real MT5 clock flow, WebSocket ordering, version
  conflict details, checkpoint checksum, no-subscriber pause, and server-restart
  recovery in the local PostgreSQL environment.

### Added - Backend Replay Phase 1 persistence and dataset preparation (2026-07-10)
- Added auth-only replay session create/get/close APIs; Phase 1 sessions are
  immutable, paused snapshots and do not yet run a backend clock.
- Added PostgreSQL replay dataset/session/track schema, generated sqlc queries,
  transactional checksum-based dataset reuse, and bounded retention cleanup.
- Added validated MT5 history pinning with deterministic SHA-256 checksums and
  explicit first/last available bounds for reconnect inspection.
- Added backend/frontend feature flags and a typed frontend Phase 1 snapshot
  client without changing the active legacy playback authority.
- Added dataset normalization, checksum, selection, service validation, and
  feature-flag regression tests. Operational details and API examples live in
  `docs/REPLAY_BACKEND_PHASE1.md`.

### Added - Backend Replay Phase 0 executable contracts (2026-07-10)
- Replaced the replay source-regex guard with 12 executable TypeScript behavior/known-gap tests
  under `npm run test:replay`, while preserving the compatibility `check:replay-logic` command.
- Added shared versioned replay fixtures consumed by both TypeScript and Go contract tests.
- Added explicit reproductions for partial-MTF look-ahead, skipped intermediate trade fills,
  rewind with open positions, cross-symbol fills, hidden-tab catch-up, and unavailable timeframe
  remapping; these remain known gaps for later backend phases, not production fixes.
- Extracted replay-bound clamping into a pure tested helper without changing legacy runtime
  behavior, and removed the obsolete `scripts/check-replay-logic.mjs` regex scanner.

### Planned - Backend-owned deterministic replay architecture (2026-07-10)
- Designed the Go/PostgreSQL replay target: durable sessions, immutable dataset snapshots,
  serialized commands, sequenced events, checkpoints, replay intervals, progressive MTF
  aggregation, and synchronized multi-chart tracks.
- Designed an isolated replay-trading ledger for accounts, orders, fills, positions, equity, and
  reports, with deterministic intrabar rules and explicit fork/reset behavior on rewind.
- Added detailed database SQL, REST/WebSocket contracts, ownership boundaries, migration phases,
  tests, observability, security, retention, rollout, and rollback gates in
  `docs/REPLAY_BACKEND_MIGRATION_PLAN.md`; the repository now contains the Phase 1
  persistence subset while later clock, aggregation, trading, and synchronization
  tables remain planned.
- Added a mandatory frontend deletion contract covering the legacy replay clock/store/engine,
  history and MTF loaders, replay trade processing, replacement client-only modules, CI boundary
  enforcement, deletion order, and rollback rules that cannot restore local replay authority.

### Fixed - Drawing drag frame pacing and render culling (2026-07-10)
- Coalesced common move/resize pointer samples to animation frames while preserving immediate first
  feedback and the exact pointerup position for the final store/history commit.
- Reused the static drawing spatial index during live drag and substituted only actively moved
  geometry, avoiding a full adapter bounding-box rebuild for every pointer sample.
- Added regression coverage for pointer-frame collapse, final-position flushing, and live rectangle
  viewport substitution; manually verified dense automated rectangle drags without console errors.
- Fixed the coalescer's default browser scheduler to retain the `globalThis` receiver for
  `requestAnimationFrame`/`cancelAnimationFrame`, preventing an `Illegal invocation` runtime error
  on the first rectangle drag; added a receiver-sensitive regression test.

### Fixed - Push notification click opened default EURUSD chart (2026-07-10)
- Added alert-symbol deep links to Firebase `webpush.fcmOptions.link` and the
  generated messaging service worker.
- Notification clicks now post `OPEN_ALERT_SYMBOL` to and focus an existing app
  window, or open `/?symbol=<id>&source=alert` when no window exists.
- Added a client deep-link runtime that validates the symbol, waits for MT5
  catalog hydration, changes the chart, and removes consumed query parameters.
- Added regression coverage for query/message normalization and invalid symbol
  payloads; the app also requests a service-worker update on runtime mount.

### Fixed - Closed-browser wick crossings missed between worker polls (2026-07-10)
- Added a bounded 512-tick ring per MT5 symbol in the Go stream service and
  extended `/api/v1/mt5/ticks` with `since=<unix-ms>` ordered replay reads.
- Added backend `received_at` cursors so broker timestamps several hours ahead
  of the API clock cannot make valid MT5 prices look unavailable or leak
  pre-arm ticks into an alert's replay window.
- Changed the Next alert worker from latest-snapshot comparison to sequential
  replay after each alert's evaluation cursor, preserving the exact first tick,
  price, and timestamp that satisfies the condition.
- Closed-browser alerts now catch a price that crosses an alert line and returns
  before the next 15-second worker run, without reintroducing candle high/low
  ambiguity or pre-arm wick false positives.
- Added backend ordering/retention coverage and a frontend regression for
  `1.14388 -> 1.14393 -> 1.14388` crossing a `1.14392` alert line.

### Fixed - Alert line lifecycle audit hardening (2026-07-10)
- Added arming revisions so create/edit/drag/enable/re-arm operations cannot
  reuse a market tick observed before the current alert definition existed.
- Gave every active alert symbol its own reference-counted ticker subscription
  and fixed MT5 ticker/kline ownership so deleting an alert cannot disconnect a
  chart or leave off-watchlist alerts without live prices.
- Frozen previous prices per symbol for each worker pass, preventing multiple
  same-symbol alerts from producing loop-order-dependent crossing results.
- Rejected historical candle fallback, stale worker snapshots, invalid MT5
  Bid/Ask, and out-of-order realtime ticks from alert evaluation.
- Reset recurring trigger stamps only for semantic arming changes and synced
  browser-open recurring triggers into worker state to suppress duplicate push,
  Telegram, or Discord delivery for the same crossing.
- Rejected disabled and duplicate one-time triggers in the Go transaction,
  preserved `updatedAt` across trigger-only lifecycle changes, and refreshed
  native line labels when condition changes without a price change.
- Expanded alert regression coverage to 16 tests for direction, revisions,
  drag behavior, stale data, subscription ownership, and bootstrap gating.

### Fixed - Closed-browser triggered alert line restored on reopen (2026-07-10)
- Added a workspace readiness gate so push alert sync and closed-browser trigger
  reconciliation cannot run while Firebase identity, backend session exchange,
  or workspace bootstrap is still in flight.
- Reconcile confirmed worker triggers immediately after the backend snapshot is
  applied and whenever the active-alert snapshot changes, instead of allowing a
  later `active` bootstrap row to restore a one-time alert line for up to the
  next 60-second poll.
- Kept worker state intact until reconciliation can consume it, then persisted
  the trigger/event through the normal per-alert Go API queue before debounced
  push sync removes the one-time worker alert.
- Added a regression test for identity changes closing the push runtime gate and
  documented the reopen lifecycle ordering in the Phase 10 guide.

### Fixed - Alert lines triggering before MT5 price crossed (2026-07-10)
- Replaced candle high/low range recovery with strict consecutive-tick rules:
  `crossUp` requires `previous < target && current >= target`, while `crossDown`
  requires `previous > target && current <= target`.
- Standardized MT5 historical candles, realtime chart quotes, and closed-browser
  alert evaluation on Bid instead of mixing Bid candles with Bid/Ask midpoint or
  fallback OANDA/TwelveData prices.
- Made the push evaluator skip unavailable MT5 ticks instead of switching market
  data providers, preventing cross-feed spread differences from firing alerts.
- Added final wrong-side trigger guards in the Jotai store and Go repository, so
  invalid records such as `crossDown 1.14372 @ 1.14412` cannot be persisted or
  restored through push reconciliation.
- Added regression tests for all four price conditions, first-observation
  crossing behavior, MT5 Bid normalization, and frontend/backend trigger-price
  validation.

### Added - Phase 10 alert and push-token API sync (2026-07-10)
- Added PostgreSQL alert/event migration and protected Go CRUD, trigger,
  history, and FCM token endpoints with user ownership and validation.
- Made trigger updates transactional, capped history at 200, and retained event
  audit rows after alert deletion through stable frontend alert references.
- Connected Alert Center and chart alert actions to per-alert optimistic API
  queues, hydrated active/triggered/history state through workspace bootstrap,
  and migrated legacy local alerts on first backend sign-in.
- Dual-registered authenticated FCM tokens with the Go API while preserving the
  existing Next closed-browser evaluation/delivery flow.
- Added backend route/model/bootstrap tests, frontend DTO/API contract tests,
  and detailed Phase 10 architecture documentation.
- Added frontend/backend env templates and configuration guidance that separates
  PostgreSQL token ownership from Next-based FCM evaluation and delivery.

### Added - Favorite timeframe API sync (2026-07-10)
- Added protected `GET`/`PUT /api/v1/settings/chart/favorite-timeframes` endpoints backed by
  `user_settings.chart.favoriteTimeframes`.
- Validated supported chart intervals, de-duplicated favorites into chart order, retained an
  explicit empty list, and preserved unrelated chart settings during updates.
- Connected the top interval selector to load and save authenticated users' favorites, with
  optimistic queued writes and `localStorage` retained as the offline/cache fallback.
- Documented the API contract, persistence mapping, and frontend synchronization flow.

### Fixed - Signed-out Pine workspace controls (2026-07-09)
- Removed the public Store favorite-looking star marker for signed-out users so
  public indicators no longer appear as user favorites before authentication.
- Hid chart legend source-code controls for CUSTOM indicators unless the user is
  authenticated, keeping `{}` source access aligned with the private Pine
  workspace.
- Added UI access-rule tests for signed-out Pine source and favorite controls.

### Fixed - Pine 10-in-1 moving average parity (2026-07-09)
- Extended the Go Pine runtime for the public `10 in 1 Different Moving Averages`
  script: multiline `=>` functions, nested `if`/`else if`, `switch` expressions,
  `ta.wma`, `ta.hma`, `ta.vwma`, `hlcc4`, and nested `request.security()` calls.
- Added Pine `shorttitle` metadata to `/api/v1/pine-runtime/meta` and frontend
  metadata types so chart legends and settings dialogs can show TradingView-style
  short indicator names such as `10 in 1 MAs`.
- Reworked custom indicator Inputs settings rows to honor Pine `inline`, so grouped
  MA controls render horizontally as checkbox, MA type, length, source, and color
  instead of stacked one-control rows.
- Added backend regression coverage for the multi-moving-average script shape and
  frontend UI grouping coverage for Pine inline input rows.

### Fixed - Backend session recovery for API calls (2026-07-09)
- Added shared frontend API-client recovery for authenticated backend calls: a `401` now attempts
  `/api/v1/auth/refresh`, falls back to Firebase ID-token exchange through `/api/v1/auth/google`,
  then retries the original request once.
- Applied the recovery path across `getJson`, `postJson`, `putJson`, `patchJson`, and `deleteJson`
  so Pine scripts, watchlists, drawings, indicators, settings, and bootstrap calls use the same
  session behavior.
- Made Pine Editor publish reconnect the backend session before saving/publishing and mapped raw
  `unauthorized` API errors to the existing expired-session user message.
- Added UI tests covering read/write retry preservation, Firebase exchange fallback, auth endpoint
  recursion guards, and backend `401` error messaging.

### Fixed - Indicator pane right-offset gaps (2026-07-09)
- Projected Pine `hline()` and `fill()` reference series against the visible
  logical viewport, including right-offset whitespace after the latest candle,
  so Better RSI bands no longer stop early in separate panes.
- Extended the transparent indicator-pane time anchor with synthetic
  right-offset slots while keeping dynamic plots and `linebr` helper segments
  unchanged.
- Added frontend chart tests for right-offset pane anchors and reference-series
  projection.

### Fixed - MT5 bridge event-loop blocking (2026-07-09)
- Moved Python MT5 tick snapshots, live tick polling, and on-demand
  `stream.subscribe` symbol selection onto the single MT5 worker thread so the
  asyncio WebSocket loop can still accept Go reconnects and send symbol catalogs.
- Added Python bridge unit tests with a stubbed `MetaTrader5` module covering
  tick de-duplication, timestamp normalization, symbol selection, and the
  non-blocking worker wrapper.

### Fixed - Pine line-break plots (2026-07-09)
- Compiled Pine `plot(..., style=linebr)` output into independent line segments
  at `na` gaps so Better RSI no longer draws diagonal bridges across hidden
  oversold/overbought ranges.
- Preserved backend-hidden price-label flags through the frontend common style
  pass and excluded helper line-break segments from indicator status-line text.
- Marked Pine `hline()`/`fill()` reference outputs with `extendToVisibleRange`
  and normalized them in both chart renderers so Better RSI bands/levels no
  longer leave a right-side gap when the visible candle range changes.

### Fixed - Indicator pane time-scale sync (2026-07-09)
- Added a transparent per-candle time-anchor series to separate indicator panes so sparse Pine
  outputs with `na` gaps, including Better RSI, stay aligned with the main chart logical range.
- Strengthened Better RSI backend runtime tests to assert visible RSI/cycler plots, bounded
  oscillator values, and enough retained plot points.

### Fixed - Private Pine workspace auth gating (2026-07-09)
- Hid `Favorites`, `My scripts`, and the bottom Pine Editor from anonymous/loading/authenticating
  users while keeping the public indicator Store available without auth.
- Hid private bottom-panel tabs (`Trade`, `Journal`, `Analytics`, `Logs`) before login; anonymous
  users now keep only the public `Replay` tab visible.
- Added a shared `privateWorkspaceAccess` rule and UI tests so indicator modal tabs, bottom-panel
  tabs, and Pine Editor mount behavior stay aligned.

### Changed - Public Indicator Store and Pine publishing (2026-07-09)
- Simplified the `Indicators, metrics, and strategies` modal to `Favorites`, `My scripts`, and
  `Store`; removed the old TradingView catalog scraping route, parser, fallback tests, and unused
  sidebar categories.
- Added Pine Editor `Publish script` action and removed the redundant cloud upload icon.
- Added backend `public_pine_scripts`, public `GET /api/v1/indicator-store`, and protected
  `POST /api/v1/pine-scripts/:id/publish` so public Store indicators come from backend data.
- Added frontend Store model tests and backend publish/public-store handler tests.

### Changed - Drawing interaction preview performance (2026-07-09)
- Changed DrawingInteractionManager live creation previews to update the mutable interaction
  machine ref and rAF render loop without publishing React state on every pointermove.
- Throttled drawing hover hit-testing to one rAF pass per frame and reused the live drag-point map
  across pointermoves.
- Changed hit-testing to track the best candidate directly, preserving TradingView priority without
  allocating and sorting all hit candidates on every pointer event.
- Added a pure `interaction/machine.ts` factory so every drawing gesture receives isolated mutable
  state containers.
- Cached `CanvasRenderer` drawing hashes by drawings-array identity during live drag/resize frames,
  avoiding repeated full-object hashing when only `livePointsRef` changes, and kept render drawing
  arrays copy-on-write for idle frames.
- Added drawing tests for interaction machine isolation and hit-test priority, then updated drawing
  architecture docs.

### Fixed - Watchlist stale MT5 symbols (2026-07-09)
- Sanitized backend watchlist layouts against the live MT5 catalog during bootstrap and catalog
  refresh, then sync the cleaned layout back to the backend.
- Added legacy symbol resolution for older rows such as `BTCUSDT`/`ETHUSDT` only when the resolved
  MT5 symbol exists in the catalog.
- Blocked Watchlist row selection for symbols missing from the MT5 catalog so chart, history, and
  drawing APIs are no longer called with unsupported symbols such as `ETCUSD`.
- Added watchlist layout tests covering catalog sanitization, alias migration, dedupe, and section
  index repair.

### Fixed - Firebase Google popup COOP warning (2026-07-09)
- Set the frontend `Cross-Origin-Opener-Policy` header to `same-origin-allow-popups` so Firebase
  Google popup sign-in can observe the popup lifecycle without Chrome blocking `window.closed`.
- Documented the auth popup header requirement in `frontend/docs/AUTH_UI.md`.

### Changed - MT5 history request scheduling (2026-07-09)
- Added Go-side MT5 history single-flight and a bridge concurrency slot so duplicate
  `symbol/timeframe/limit/before` requests share one Python bridge call.
- Changed latest-window MT5 history loads to return cached candles immediately and refresh stale
  data in the background, while older `before` pagination still waits for MT5 rates.
- Wired frontend MT5 history loads to `AbortSignal` cleanup on symbol/timeframe changes so stale
  browser requests can be canceled before they queue behind the single-threaded MT5 bridge.
- Added backend WebSocket bridge harness tests covering coalesced history requests and canceled
  queued requests that must not be sent to Python/MT5.

### Added - Frontend API error reporting (2026-07-09)
- Added a shared frontend error formatter/reporter for backend API, Firebase Auth, timeout, and
  network failures.
- Replaced the vague toolbar `Auth error` label with clearer sign-in failure handling and toast
  messages for Google sign-in/backend session exchange.
- Applied the common reporter to sign-out, workspace bootstrap, watchlist sync, and MT5 symbol
  catalog loading; chart/drawing/indicator/Pine sync logs now use the shared formatter text.

### Changed - Workspace defaults for SMC and bottom panel (2026-07-09)
- Changed the default workspace to start with the bottom panel collapsed and every SMC overlay
  toggle disabled.
- Added frontend default-state tests and backend settings normalization tests so `{}` settings rows
  backfill to `ui.bottomOpen=false` and all SMC toggles `false`.
- Moved SMC browser persistence to `smc-settings-v2` and clear the legacy `smc-settings` key during
  hydration to avoid restoring the old all-on default after refresh.

### Fixed - Pine ADR runtime stability across MT5 refreshes (2026-07-09)
- Added a backend Pine runtime warm-up path for lagged higher-timeframe SMA expressions such as
  `request.security(..., "D", ta.sma(high - low, length)[1])`, so ADR-style scripts do not render
  blank on 1m/5m windows when the supplied daily context is shorter than TradingView's preloaded
  history.
- Added frontend higher-timeframe compile context for custom Pine scripts using
  `request.security()`, and limited object-heavy output to the latest few emitted segments per
  object handle to keep ADR overlays readable across M5/M15/H1.
- Changed custom Pine cache keys for `request.security()` scripts to track the candle window instead
  of every OHLC tick, and kept the latest successful result while a new compile is pending. This
  prevents MT5 same-window refreshes from temporarily removing/re-adding ADR series and making the
  chart look like it reloads.
- Added backend coverage for partial-daily `request.security()` warm-up and frontend chart tests for
  Pine cache-key stability, scoped fallback behavior, and whitespace replacement viewport stability.

### Added - Backend Pine runtime API and frontend async compile cache (2026-07-09)
- Added `backend/internal/pineruntime` with metadata/input/style extraction and a Go Pine subset
  compiler for plot/hline/fill scripts and object-heavy ADR-style scripts.
- Added `/api/v1/pine-runtime/meta`, `/inputs`, `/styles`, and `/compile`; compile runs in a
  goroutine with a request-scoped timeout and returns structured errors.
- Added Go runtime support for daily `request.security()` aggregation plus Pine drawing objects:
  `line.new/set_*`, `box.new/set_*`, `label.new/set_*`, and `table.new/cell`.
- Added backend tests for VSA Volume colored histograms, Better RSI bands/plots, ADR object
  runtime rendering, and the HTTP compile route.
- Added frontend `pineRuntimeApi` and `pineRuntimeCache`; CUSTOM indicators now request backend
  compile asynchronously and render cached `IndicatorResult` output instead of synchronously
  compiling in `computeIndicator()`.
- Removed the browser-side `pineScript.ts` compiler fallback. The frontend now only keeps Pine API
  contract types/default editor source in `pineRuntimeTypes.ts`.

### Added - Backend Phase 9 Pine scripts API and frontend indicator flow (2026-07-09)
- Added `GET/POST/PUT/DELETE /api/v1/pine-scripts`, including metadata-only list/bootstrap,
  full-source fetch, idempotent `clientId` save, favorite patching, delete, and 64 KB source
  validation.
- Wired `sync/bootstrap` to hydrate Pine script metadata before indicator presets so CUSTOM
  indicators can resolve saved scripts predictably.
- Connected Pine Editor save/load/add/delete/favorite actions to the backend through the shared
  `ky` API layer while keeping optimistic local editor state.
- Kept CUSTOM indicator configs carrying a source copy, so active indicators render after reload even
  before the script source is lazily opened in the editor.
- Added backend handler tests for Pine script create/list/get/favorite/delete and bootstrap metadata.

### Added - Backend Phase 8 indicators API and frontend sync (2026-07-09)
- Added `pine_scripts` FK target and `indicator_presets` persistence for TradingView-style
  indicator presets.
- Added `GET/POST/PUT/DELETE /api/v1/indicators` with idempotent `clientId` upsert semantics, plus
  bootstrap hydration through `/api/v1/sync/bootstrap`.
- Wired the frontend indicator store to apply backend presets on login and optimistically sync
  add/remove/toggle/settings changes through the shared `ky` API layer.
- Kept `indicators` localStorage as anonymous/cache fallback only; authenticated users now restore
  indicator state from backend Phase 8.
- Added backend tests covering indicator handler save/list/delete and bootstrap indicator hydration.

### Fixed - Drawing render culling and hover redraw (2026-07-08)
- Changed drawing viewport culling to use each tool adapter's `boundingBox()`
  instead of raw anchor points, so extended/ray/fib/position-style geometry is
  not dropped while panning or zooming.
- Added hover and multi-select state to the drawing render memo guard, and
  schedule redraws when the hovered drawing changes.
- Cached the right-side whitespace `toX()` projection fallback by viewport
  version and candle anchors to reduce repeated candle scans while keeping
  future-time drawings pinned to the chart.
- Updated rectangle `Extend` hit-test and bounding-box logic so the visible
  extended region can be selected and is not culled.
- Added TypeScript drawing regression tests for adapter-owned viewport culling,
  rectangle extend geometry, and hover/multi-select render memo keys.

### Fixed - Auth workspace reset boundary (2026-07-08)
- Reset user-scoped frontend workspace state when auth resolves to anonymous, so sign-out no longer
  leaves the previous user's watchlist, settings, drawings, indicators, alerts, Trade prefill, or
  tool favorites visible.
- Kept login restore backend-owned: once the backend session is established, `sync/bootstrap` loads
  the signed-in user's settings/watchlists and drawing resources are loaded through their Phase 7
  APIs.

### Added - Backend Phase 7 drawings API and frontend sync (2026-07-08)
- Added `drawings` and `drawing_templates` migrations plus Go Fiber handlers for
  `GET/POST/PUT/PATCH/DELETE /api/v1/drawings`, `POST /api/v1/drawings/batch`, and
  `GET/POST/PUT/DELETE /api/v1/drawing-templates`.
- Added `drawing_tool_favorites` persistence plus `GET/PUT /api/v1/drawing-tool-favorites`, so
  the drawing toolbar star list no longer depends on `tv:favTools` localStorage for signed-in users.
- Wired `/api/v1/sync/bootstrap` to include global drawing templates while keeping per-symbol
  drawings lazy-loaded.
- Added the frontend `drawingsApi` ky resource and connected `chartStore` to load drawings by
  symbol and flush drawing create/update/delete mutations through a debounced batch sync keyed by
  `clientId`.
- Kept `drawings:<symbol>` and `drawingTemplates` localStorage only as anonymous/cache fallback,
  not as the authenticated source of truth.
- Added backend handler tests for drawing batch idempotency, drawing template CRUD, API error
  mapping, and bootstrap drawing-template hydration.

### Fixed - Watchlist Sort by action (2026-07-08)
- Added backend migration `0006_watchlist_sort_preferences` so each watchlist
  persists `sortKey` and `sortDir` with the server-owned Phase 6 data model.
- Extended `PATCH /api/v1/watchlists/:id` and bootstrap responses with sort
  metadata, so refreshes restore the selected Sort by mode.
- Fixed the frontend row renderer so Sort by applies even when the active
  watchlist has section rows; symbols are sorted inside each section group.
- Stopped realtime quote ticks from re-sorting the entire watchlist parent on
  every update. Sort now uses a quote snapshot at selection/layout time while
  row prices continue updating live.

### Changed - Watchlist Phase 6 backend-owned layout (2026-07-08)
- Added backend migration `0005_watchlist_layout` for `watchlist_sections`,
  `watchlist_preferences`, and `watchlists.shared`, so TradingView-style sections,
  active list, and shared flag persist server-side.
- Added `PUT /api/v1/watchlists/active` and `PUT /api/v1/watchlists/:id/layout`.
  The layout endpoint atomically replaces ordered symbols and section dividers and
  is now the common write path for add/remove/clear symbol, section edits, and
  drag/drop reorder.
- Updated the frontend watchlist API/store so authenticated watchlist actions use
  backend Phase 6 APIs. Browser localStorage is no longer used as a watchlist
  source of truth; Jotai keeps only an optimistic in-memory cache.
- Stopped MT5 symbol catalog refresh from overwriting user watchlists with the
  full symbol catalog. The catalog now only updates symbol search/metadata.

### Changed - Screenshot and watchlist menu parity (2026-07-08)
- Changed the top-toolbar camera button to open a TradingView-style snapshot menu
  with `Download image` (`Ctrl+Alt+S`) and `Copy image` (`Ctrl+Shift+S`) actions.
- Hid the watchlist delete-list icon when only one watchlist exists, so the list
  selector no longer shows a disabled trash affordance.

### Fixed - Watchlist create-list flow keeps existing lists selectable (2026-07-08)
- Replaced the browser `window.prompt` used by "Create new list..." with an in-app
  TradingView-style dialog so watchlist actions do not escape the terminal UI.
- Added active watchlist switching in the title dropdown, showing every saved list
  with its symbol count so a newly created empty list no longer feels like it
  deleted the previous list.
- Added a per-list trash action in the title dropdown; deleting the active list
  selects the nearest remaining list and syncs the delete to the backend when
  the list has a server id.
- Removed `Share list` and `Make a copy...` from the watchlist title menu to
  match the requested TradingView clone surface.
- Preserved the current active watchlist during backend watchlist bootstrap when
  that list still exists in the server response.

### Added - Lazy-load older chart candles on left pan (2026-07-07)
- Added MT5 history pagination end-to-end: frontend requests older pages with
  `before=<first loaded candle time>`, Go forwards that cursor to the Python bridge,
  and the bridge uses MT5 `copy_rates_from` to load bars strictly before the cursor.
- Merged older MT5 history pages into the backend cache instead of replacing the
  latest window, so repeated left-pan loads extend the chart history like TradingView.
- Reduced the initial chart history window and added near-left viewport prefetch
  with in-flight/cursor guards. The chart preserves the current logical range after
  prepending candles, avoiding a visible jump when older bars arrive.

### Changed - Optimized candle render churn (2026-07-07)
- Updated the main chart candle lookup cache to follow the realtime update plan:
  update/append paths now touch only the changed candle entries instead of rebuilding
  the full `Map<time, candle>` on every tick.
- Skipped no-op MT5 history refresh publishes when the merged candle values are
  unchanged, preventing periodic 3-second refreshes from forcing chart, indicator,
  and overlay re-renders.
- Added a chart-store same-reference guard so downstream mirror effects do not
  re-emit the same candle array during realtime updates.

### Fixed - MT5 history requests no longer cascade-timeout chart loads (2026-07-07)
- Moved Python MT5 history loading onto a single dedicated history worker so a slow
  `copy_rates_*` call for `1D`/`1W` does not block the WebSocket event loop and cause unrelated
  history requests to return `candles: []` after a timeout.
- Raised the Go MT5 history request/HTTP budgets to match cold MT5 history downloads and return
  cached candles on timeout when a usable cache exists instead of dropping to an empty chart.
- Reduced frontend initial history limits for high timeframes (`1D`, `1W`, `1M`) and stopped
  retrying immediately after a backend timeout, preventing long spinner loops.

### Fixed - Chart right-whitespace pan/zoom no longer snaps back (2026-07-07)
- Fixed a delayed viewport reset where dragging or zooming the chart into right-side whitespace
  would snap back after the next structural candle refresh. `PriceChart` no longer calls
  `keepLatestBarInView()` for non-replay history refreshes or gap backfills; only replay's blank
  viewport recovery may realign the logical range.
- Updated replay and zoom/viewport docs, plus `check:replay-logic`, to guard against reintroducing
  structural-refresh viewport hijacks.

### Fixed - Replay timeframe changes keep the selected replay time (2026-07-07)
- Fixed Bar Replay losing its selected past region when switching timeframe, e.g. selecting a replay
  bar on `15m` and then changing to `5m`. Replay now stores absolute `anchorTime`/`cursorTime` and
  remaps those timestamps to the new timeframe's candle index instead of treating the old index as
  valid for the new candle array.
- `useMarketData()` now disarms replay only when the symbol changes. Timeframe changes keep replay
  armed, load history around the replay cursor when needed, and reconcile the new history through
  `reconcileReplayToCandlesAtom`.
- Extended `npm run check:replay-logic` to guard timeframe remapping and prevent regression back to
  index-only replay state.

### Fixed - MT5 stock quote snapshots and rejected stream symbols (2026-07-07)
- Fixed blank watchlist rows for slower MT5 symbols such as `AAPL`: the Python sidecar now sends the
  current tick snapshot for every active stream symbol immediately when the Go backend connects, so
  Go does not have to wait for a new broker tick before caching Last/Chg/Chg%.
- Fixed an optimistic stream-state bug where the Go backend marked a requested symbol as
  `streamSymbols` before the Python bridge confirmed `symbol_select()`. Symbols rejected by MT5,
  such as an unavailable `ABBV` in the current terminal, now remain catalog/search-only instead of
  being presented as live streamable data.

### Changed - MT5 watchlist realtime quotes use browser WebSocket (2026-07-07)
- Added backend browser WebSocket `GET /api/v1/mt5/stream` for MT5 quote fan-out. The Go API still
  keeps the single Python MT5 sidecar connection, caches ticks, and now pushes subscribed
  `snapshot`/`tick` envelopes to browser clients.
- Reworked the frontend `Mt5Provider` to use one shared WebSocket with `set_symbols`, `subscribe`,
  `unsubscribe`, reconnect, and automatic resubscribe. Watchlist quote updates no longer poll
  `/api/v1/mt5/ticks` every interval.
- Kept `GET /api/v1/mt5/ticks` as a one-off snapshot/debug endpoint and compatibility path.
  MT5 candles still come only from `/api/v1/mt5/history`; bid/ask ticks are not synthesized into
  chart OHLC bars.

### Fixed - MT5 history gap before the realtime candle (2026-07-07)
- Fixed a gap between loaded history and the live forming candle: MT5 history could lag the live
  tick by many bars (18-2800), leaving the realtime candle floating far to the right. Two causes:
  - **Python bridge** (`bridge/mt5_stream/mt5_server.py`): `copy_rates_from_pos` returns cached
    bars and MT5 only downloads recent history in the background. Added `copy_rates_synced()`, which
    forces the terminal to fetch up-to-now bars (a future-anchored `copy_rates_from`) and retries
    until the last bar is current. Fresh symbols return immediately with no added latency.
  - **Go backend** (`internal/mt5stream/service.go`): the per-symbol history cache was never
    invalidated, so a symbol cached stale at startup (e.g. the default chart symbol requested before
    MT5 synced) was served stale forever. `History()` now re-requests when the cached last bar lags
    the latest streamed tick (`historyIsFresh`); pagination (`before>0`) still uses the cache.
- Added `1M` (monthly) to the timeframe-seconds maps on both sides (using the 31-day upper bound so
  a valid current-month bar passes the freshness check while a months-behind cache is refetched),
  since the chart timeframe selector offers 1 Month. `1m` (minute) and `1M` (month) are distinct.
- Changed the Python bridge retry delay from blocking `time.sleep` to `await asyncio.sleep`, so a
  cold MT5 history sync no longer freezes the WebSocket event loop long enough for Go requests to
  time out. Go history request headroom was raised to cover the Python retry window.
- Fixed the frontend MT5 catalog/history race: the chart now waits for `/api/v1/mt5/symbols` to
  hydrate before deciding a symbol has no route, then reloads history when the catalog becomes ready.
- Raised the browser timeout for `/api/v1/mt5/history` and added one short history retry. MT5 daily
  and higher-timeframe cold loads can exceed the generic 15s API timeout even when the backend
  eventually returns valid candles.
- Removed MT5 tick-to-candle aggregation from the chart path. MT5 ticks now update quotes/watchlist
  only; chart candles refresh from MT5 OHLC history/rates with `refresh=true`.
- Corrected MT5 time handling: `copy_rates_*` bar times are already UTC per MetaQuotes docs, so the
  bridge now leaves candle timestamps unchanged and normalizes only tick timestamps when the
  terminal exposes a broker/workstation offset. This fixes a false 7-hour gap where EURUSD M15
  history appeared to end well before the live tick.
- Verified live against the FTMO MT5 terminal: every streamed symbol's history now ends on the
  current forming bar (gap ~0.4 bars) instead of lagging by up to ~29 days (GBPUSD).
- Fixed MT5 watchlist live quotes when both `MT5_SYMBOLS` and `MT5_STREAM_ALL_VISIBLE=true` are set:
  the bridge now streams every visible Market Watch symbol and treats `MT5_SYMBOLS` as extra
  explicit symbols, instead of accidentally limiting live ticks to only the comma-separated list.
- Added on-demand MT5 tick streaming: when the frontend polls `/api/v1/mt5/ticks?symbols=...` for a
  catalog symbol that was not in the initial bridge stream set, the Go API asks the Python sidecar
  to `symbol_select()` and add that symbol to the tick loop. This prevents watchlist rows such as
  manually-added stocks from staying at `--` until the bridge is restarted.

### Fixed - MT5 chart candles and watchlist live prices (2026-07-07)
- Added backend `GET /api/v1/mt5/ticks` and `GET /api/v1/mt5/history` on top of the local MT5
  Python bridge cache/request path.
- Added frontend `Mt5Provider` so MT5 symbols receive live quotes from the Go API.
- MT5 chart history now loads on demand from backend/Python `copy_rates_from_pos`, so the chart is
  seeded with historical candles instead of showing only one realtime candle.
- MT5 catalog hydration now uses the full catalog for symbol search, but defaults the watchlist to
  `streamSymbols` so rows have live `Last/Chg/Chg%` values.
- Backend workspace/watchlist bootstrap now also uses streamable MT5 symbols instead of overwriting
  the live watchlist with the full MT5 catalog.
- Removed the legacy `MT5_SYMBOL` fallback from the Python stream sidecar; use
  `MT5_STREAM_ALL_VISIBLE=true` to stream visible MT5 Market Watch symbols, and use `MT5_SYMBOLS`
  only for explicit extras.

### Changed - MT5 catalog as frontend symbol source of truth (2026-07-07)
- Removed the frontend hardcoded market symbol seed list. The runtime registry now starts empty and
  is replaced by `GET /api/v1/mt5/symbols`.
- Watchlist, symbol search, and alert symbol pickers now read from the hydrated MT5 catalog instead
  of static local data.
- The active watchlist is replaced with MT5 `streamSymbols` after catalog refresh; the full catalog
  remains available in symbol search.
- MT5 symbols no longer fall through to Binance, TwelveData, or OANDA client-side routes.

### Added - Backend Phase 6 MT5 tick streaming (2026-07-07)
- Added `backend/bridge/mt5_stream/mt5_server.py`, a localhost Python WebSocket sidecar that
  initializes MetaTrader 5 through the `MetaTrader5` package, sends the MT5 symbol catalog on
  connect, and streams de-duplicated ticks for visible Market Watch symbols plus any explicit
  `MT5_SYMBOLS` extras.
- Added `backend/cmd/mt5-stream`, a Go consumer using `github.com/gorilla/websocket` with typed
  `Mt5Tick` decoding, formatted terminal logs, reconnect backoff, and graceful shutdown.
- Added a Go API MT5 catalog cache service and `GET /api/v1/mt5/symbols` so the frontend can read
  the MT5 symbol list from the backend instead of connecting directly to the Python sidecar.
- Added frontend typed API resource `getMt5Symbols()` for that endpoint.
- Added MT5 stream requirements and README under `backend/bridge/mt5_stream/`.
- Updated backend Phase 6 docs so Phase 6 now includes both watchlists and MT5 tick streaming.

### Added - Frontend Phase 6 watchlist API write-through (2026-07-07)
- Expanded the frontend `ky` API client with a shared `deleteJson` helper.
- Added typed Phase 6 watchlist resource calls for create/update/delete lists and add/remove
  symbols.
- `useWorkspaceBootstrap()` now creates a server-side default Watchlist when authenticated backend
  bootstrap returns no watchlists, avoiding local seed symbols being shown as remote data.
- Watchlist create, copy, rename, clear, add-symbol, and remove-symbol actions now optimistically
  update the UI and write through to backend Phase 6 APIs when `backendSession` is active.
- Documented that watchlist sections, section drag/drop, symbol reorder, and sharing remain
  frontend-only until backend exposes those contracts.

### Fixed - TwelveData fallback for OANDA-primary symbols (2026-07-07)
- Fixed OANDA-primary forex/metals/indices fallback so `NEXT_PUBLIC_TWELVEDATA_API_KEY` works even
  when no OANDA key is configured.
- Added common TwelveData symbol mapping (`EURUSD -> EUR/USD`, `XAUUSD -> XAU/USD`, `SPX500 -> SPX`)
  instead of reusing OANDA underscore instruments such as `EUR_USD`.
- Historical REST loading now falls back from OANDA to TwelveData when only the TwelveData key is
  configured, matching the realtime provider routing.
- Added tests for TwelveData fallback symbol mapping.

### Fixed - Chart one-candle viewport race on local WebSocket failures (2026-07-07)
- Added a chart auto-fit policy so a single realtime/forming candle can be shown temporarily without
  permanently locking the viewport before REST history finishes loading.
- `PriceChart` now refits when REST history expands a partial realtime window, preventing the chart
  from staying zoomed into one giant candle after local WebSocket failures/reconnect races.
- Switched the default Binance WebSocket endpoint from `:9443` to standard WSS port 443
  (`wss://stream.binance.com/ws`) to reduce blocked-socket failures in local/dev networks.
- Added chart tests for the partial-realtime-to-history auto-fit path.

### Fixed - Watchlist section drag/drop parity (2026-07-07)
- Made watchlist section rows draggable divider tokens, matching TradingView's section behavior.
- Added shared `moveSectionInList()` token-layout logic so section movement changes group
  boundaries without manually mutating symbol order in the UI.
- Added watchlist tests for moving section dividers before symbols, to the unsectioned top boundary,
  and around other sections that share the same symbol index.
- Updated `frontend/docs/WATCHLIST_ARCHITECTURE.md` with the section-divider drag/drop rules.

### Added - Frontend backend bootstrap read path (2026-07-07)
- Added typed `ky` resource modules for `/api/v1/settings`, `/api/v1/watchlists`, and
  `/api/v1/sync/bootstrap`.
- Added `useWorkspaceBootstrap()` in `GlobalRuntime`; after backend auth succeeds, the frontend now
  loads server settings/watchlists and applies them into Jotai atoms.
- Remote bootstrap currently hydrates UI theme/panels, SMC overlay settings, alert notification
  defaults, and watchlist lists/symbols. Anonymous/local mode remains unchanged.
- Added shared `putJson`/`patchJson` helpers to the backend API client for the next write-sync phase.

### Added - Backend Phase 6: Watchlists (2026-07-06)
- Migration `0004_watchlists` — `watchlists` + `watchlist_symbols` (DATABASE.md §7.1) with the
  shared `set_updated_at()` trigger and `UNIQUE (watchlist_id, symbol)`.
- `internal/watchlists`: `model.go` (`Watchlist{id,name,position,symbols}` + `ErrNotFound`/
  `ErrBadRequest`), `repo.go` (hand-written pgx `Store`, all queries scoped by `user_id`, ownership
  enforced in SQL, cross-user → `ErrNotFound`; single symbol-load query avoids N+1; idempotent add
  via `ON CONFLICT DO NOTHING`), `handler.go` (Fiber CRUD behind `RequireAuth`).
- Endpoints: `GET/POST /api/v1/watchlists`, `PATCH/DELETE /api/v1/watchlists/:id`,
  `POST /api/v1/watchlists/:id/symbols`, `DELETE /api/v1/watchlists/:id/symbols/:symbol`.
- `sync/bootstrap` now fills the `watchlists` slice (via a narrow `WatchlistLister`); wired in
  `httpserver`/`cmd/api`.
- Tests: `handler_test.go` (CRUD flow, cross-user 404, empty-name 400) via `app.Test` + a fake store.
- Verified live against Neon: migrate up to version 4, then login → create → add/dup symbol
  (idempotent) → list → rename → remove symbol → bootstrap (populated) → unknown id 404 → delete.
  Test data cleaned up afterward.

### Changed - Refresh frontend docs for current architecture (2026-07-06)
- Rewrote `frontend/README.md` to match the current Next 16/Jotai/live-market-data frontend instead
  of the old Zustand/mock-data structure.
- Replaced stale `frontend/docs/ARCHITECTURE.md` content with the current monorepo, auth, backend
  API, market-data, persistence, and runtime-loop architecture.
- Updated `frontend/docs/ALERT_ARCHITECTURE.md` to reflect implemented push and external alert
  dispatch channels.
- Corrected active drawing docs that still referred to Zustand selectors/state after the Jotai
  migration.

### Fixed - Google login action after frontend split (2026-07-06)
- Added a monorepo env fallback in `frontend/next.config.mjs` so local frontend builds can read
  missing Firebase/API values from the repository root `.env.local` after the source moved under
  `frontend/`.
- The shared `ky` backend client now defaults to `http://localhost:8080` in local development while
  keeping production explicit via `NEXT_PUBLIC_API_BASE_URL`.
- The Google sign-in button now surfaces missing Firebase config in the toolbar state instead of
  only writing an internal log entry, making failed clicks visible.

### Changed - Frontend auth uses Go backend session API (2026-07-06)
- Added a shared `ky` backend API client and auth resource module for `/api/v1/auth/me`,
  `/auth/refresh`, `/auth/google`, and `/auth/logout` with httpOnly-cookie credentials.
- Updated the Firebase auth bridge so Google sign-in reuses an existing backend session, refreshes
  cookies when possible, and falls back to exchanging the Firebase ID token through the Go backend
  login/register endpoint.
- Updated frontend auth/sync docs to mark backend auth as implemented and wired.

### Fixed - Chart gap backfill preserving full series (2026-07-06)
- Fixed a remaining chart gap case where a targeted REST backfill could replace the store with only
  the fetched window plus newer bars, dropping older live candles around the visible area. History
  merges now preserve live candles outside the fetched history window while letting closed history
  repair the gap inside that window.
- Added chart regression coverage for preserving live candles before and after a backfill window.

### Added - Backend Phase 5: Settings & sync bootstrap (2026-07-06)
- Added `0003_settings` migration for `user_settings` and `layouts`.
- Added `internal/settings` repo/handler for protected `GET/PUT/PATCH /api/v1/settings`.
  `GET` auto-creates a default row, `PUT` replaces all sections, and `PATCH` deep-merges JSON object
  sections.
- Added `internal/workspace` with protected `GET /api/v1/sync/bootstrap`, returning persisted
  settings plus empty arrays for watchlists, drawing templates, indicators, Pine scripts, alerts,
  and layouts until later backend phases fill them.
- Wired Phase 5 routes from `cmd/api` when DB + Firebase auth are configured, and added unit/handler
  coverage for settings merge semantics and bootstrap response shape.

### Fixed - Realtime candle continuity gaps (2026-07-06)
- Fixed a chart gap where candles could disappear until a hard refresh after WebSocket reconnects,
  tab sleep, or out-of-order realtime delivery. `marketDataStore.updateCandleAtom` now upserts
  realtime candles by timestamp instead of dropping every candle older than the latest bar.
- Added `upsertMarketCandleIntoSeries()` and `findRecentCandleGap()` in
  `frontend/src/services/market-data/candleSeries.ts` so candle ordering, delayed corrections, and
  short-gap detection are covered by pure tests.
- `useMarketData()` now triggers a bounded REST history backfill for short gaps in the active
  symbol/timeframe, matching the "reload fills the missing candles" behavior without requiring F5.
- Added chart tests for delayed candle insert, delayed correction replacement, max-window trimming,
  and short-gap backfill detection.

### Added - Backend Phase 4: Auth endpoints & middleware (2026-07-06)
- **Google login/register works end-to-end** (pending a live Postgres to exercise it).
- `internal/users/repo.go`: `Repo.UpsertFromIdentity` (transactional) — finds `auth_identities` by
  `(google, provider_uid)` → login (refresh profile + `last_login_at`); else links a new google
  identity to an existing user by email; else registers a new user + identity. Returns
  `(user, isNewUser)`. Plus `GetUser`. Implements `auth.UserUpserter`.
- `internal/auth/service.go`: `User` DTO + `UserUpserter` interface + `Service` orchestrating
  `LoginWithGoogle` (verify → upsert → create session → mint access), `Refresh` (rotate → mint),
  `Logout`, `RevokeAllSessions`, `GetUser`. (`CreatedSession` now carries `UserID` so refresh can
  mint without a second lookup.)
- `internal/auth/middleware.go`: `RequireAuth` — reads the `access_token` cookie, `ParseAccess`,
  puts `user_id`/`session_id` in `c.Locals`; 401 on failure.
- `internal/auth/handler.go`: Fiber routes `POST /api/v1/auth/google`, `POST /auth/refresh`,
  `POST /auth/logout` 🔒, `GET /auth/me` 🔒, `DELETE /auth/sessions` 🔒. Handlers return
  `fiber.NewError` so the central ErrorHandler renders the standard envelope (no httpserver import →
  no import cycle). Reuse/expired refresh clears cookies.
- `httpserver/server.go`: CORS middleware (`CORSAllowedOrigins`, `AllowCredentials: true`) +
  `/api/v1` group; mounts the auth handler when present. `cmd/api` assembles the auth stack only when
  **both** a DB pool and a Firebase service account are configured (otherwise the routes stay
  unmounted, logged clearly).
- Tests (`handler_test.go` via `app.Test`, no DB/Firebase): full google→me→refresh→logout flow +
  cookie assertions; `/me` without cookie → 401; bad/missing idToken → 401/400; refresh w/o cookie →
  401. 17 auth tests total.
- Verified: `go build/vet/test` pass; real Firebase creds (`tradingview-b36a5`) initialize the Admin
  SDK; server boot with Firebase-but-no-DB disables auth routes as designed. **Verified live
  end-to-end against a Neon Postgres** (2026-07-06): minted a real Firebase ID token and ran
  `/auth/google` (first call `isNewUser:true` → user row created; second call `isNewUser:false`),
  `/auth/me`, `/auth/refresh`, `/auth/me` again, `/auth/logout` — all pass. (Required enabling
  Firebase Authentication in the console first; before that the Identity Toolkit returned
  `CONFIGURATION_NOT_FOUND`.) Test user cleaned up afterward.

### Added - Backend Phase 3: Sessions & tokens (2026-07-06)
- `internal/auth/jwt.go`: `TokenService` — `MintAccess(userID, sessionID)` HS256 JWT
  (`sub`/`sid`/`iat`/`exp`, `AUTH_JWT_SECRET`/`AUTH_ACCESS_TTL`) + `ParseAccess` with
  `WithValidMethods(["HS256"])` (alg-confusion guard). Any failure → `ErrUnauthorized`.
- `internal/auth/session.go`: `SessionService` over a pgx-free `SessionStore` interface —
  `Create` (256-bit crypto refresh token, only its SHA-256 hash stored), `Rotate` (single-use;
  unknown/expired → `ErrUnauthorized`; **reuse of a revoked token → revoke the whole session family
  + `ErrSessionReuse`**; else revoke old + issue new), `Revoke`, `RevokeAll`. Injected clock for
  testable expiry.
- `internal/auth/session_pgstore.go`: `PgSessionStore` adapts the sqlc `gen.Queries` to
  `SessionStore` (pgtype/UUID/timestamptz/inet conversions) — the production store, ready for Phase 4.
- `internal/auth/cookies.go`: `SetAuthCookies`/`ClearAuthCookies` — HttpOnly, SameSite=Lax, Secure
  gated by `APP_ENV` (off only in development); access cookie at `/`, refresh scoped to
  `/api/v1/auth`; Max-Age from each TTL.
- Dep: `github.com/golang-jwt/jwt/v5`.
- Tests (`jwt_test.go`, `session_test.go`): mint→parse round-trip, expired rejected, wrong-secret
  rejected, none-alg rejected; session create, rotate happy path, **reuse revokes the family**,
  unknown/expired rejected. `go build/vet/test` all pass (13 auth tests).

### Added - Backend Phase 2: Firebase ID-token verification (2026-07-06)
- `internal/auth/firebase.go`: `NewVerifier(ctx, cfg)` initializes the Firebase Admin SDK
  (`firebase.google.com/go/v4`) from the `FIREBASE_*` service-account env (builds the minimal
  service-account JSON and passes it via `option.WithCredentialsJSON`), exposing an `*auth.Client`
  behind a small `idTokenVerifier` interface.
- `internal/auth/verify.go`: `VerifyGoogleToken(ctx, idToken) (Identity, error)` calls
  `VerifyIDToken` and maps claims → `Identity{ UID, ProviderUID, Email, EmailVerified, Name,
  PhotoURL }` (ProviderUID = Google `sub` from `firebase.identities["google.com"]`, falling back to
  the Firebase uid). Every failure (empty/malformed/expired/wrong-audience) returns `ErrUnauthorized`
  wrapping the cause — never a partial identity.
- Unit tests (`verify_test.go`, no network/creds via a fake verifier): empty token → unauthorized;
  verification error → unauthorized + zero identity; full claim mapping; ProviderUID uid-fallback.
- Deps: `firebase.google.com/go/v4`, `google.golang.org/api/option` (+ transitive Google SDK).
- Verified: `go build ./...`, `go vet ./...`, `go test ./...` (auth tests pass). Real-token check
  deferred to Phase 4 wiring (needs a live Firebase project + a real ID token).

### Added - Backend Phase 1: Database layer (2026-07-06)
- `internal/db/pool.go`: `pgxpool`-backed pool built from `DatabaseURL`, pings on startup, exposes
  `Ping`/`Close` (sensible pool defaults).
- Migrations `backend/migrations/0001_extensions.(up|down).sql` (pgcrypto, citext) and
  `0002_auth.(up|down).sql` (`users`, `auth_identities`, `sessions`, `push_tokens` + `user_status`/
  `auth_provider`/`push_platform` enums + shared `set_updated_at()` trigger on the mutable auth
  tables), from `DATABASE.md` §5.
- `cmd/migrate`: golang-migrate runner (embedded `iofs` source → cross-platform, no `file://` path
  issues; rewrites `postgres://` → `pgx5://`) supporting `up [N]`, `down [N|all]`, `version`,
  `force V`. Added `backend/Makefile` (`migrate-up`/`migrate-down`/`migrate-version`/`sqlc`).
- sqlc: `sqlc.yaml` (pgx/v5, `citext`→`string` override, pointers for nullables) + typed queries for
  users/identities/sessions in `internal/db/queries/*.sql`; generated `internal/db/gen/*` (models +
  query methods). Enums, `inet`→`*netip.Addr`, `jsonb`→`[]byte` all resolved.
- Readiness: `GET /health/ready` pings the pool (`200 {ready:true,database:"up"}` /
  `503 {..."down"|"unconfigured"}`); liveness `GET /health` stays DB-free. Server/main now build an
  optional pool (dev without `DATABASE_URL` boots and reports `unconfigured`; typed-nil interface
  trap guarded in `httpserver.New`).
- Files: `backend/{go.mod,go.sum,sqlc.yaml,Makefile}`, `backend/migrations/*`,
  `backend/cmd/migrate/main.go`, `backend/cmd/api/main.go`,
  `backend/internal/{db/pool.go,db/queries/*.sql,db/gen/*,health/handler.go,httpserver/server.go}`.
- Verified: `go build ./...`, `go vet ./...`, `sqlc generate` (compiling Go), live `/health` 200 +
  `/health/ready` 503 unconfigured, and the migrate runner aborting cleanly without `DATABASE_URL`.
  **Not yet run against a live Postgres** (none available locally) — `migrate up`/`down` +
  `/health/ready` 200 need a DB to fully verify.

### Added - Backend Phase 0: Fiber foundation & framework (2026-07-06)
- Migrated the Go backend HTTP surface from stdlib `net/http`/`http.ServeMux` to
  `github.com/gofiber/fiber/v2`. `GET /health` returns the same JSON as before.
- `internal/httpserver/server.go` now builds a `*fiber.App` with `requestid` → `recover` →
  zerolog logging middleware, and graceful shutdown via `app.ShutdownWithContext`.
- `internal/httpserver/response.go`: `WriteError(c, status, code, message)` + a central Fiber
  `ErrorHandler` producing the standard `{ "error": { "code", "message" } }` envelope from
  `API.md` (status→slug map: 400 bad_request, 401 unauthorized, 404 not_found, 5xx internal, …).
- `internal/health/handler.go` and `internal/middleware/logging.go` ported to Fiber handlers;
  the logger emits `request_id` and derives the true status from the returned error for error
  responses.
- `internal/config/config.go` extended with `DatabaseURL`, `AuthJWTSecret`, `AuthAccessTTL`,
  `AuthRefreshTTL`, `FirebaseProjectID`, `FirebaseClientEmail`, `FirebasePrivateKey` (un-escapes
  `\n`), and `CORSAllowedOrigins`. `Load()` now returns `(Config, error)` and fails fast when a
  required secret is missing and `APP_ENV != development`; `cmd/api/main.go` handles the error.
- Added `backend/.env.example` documenting every var (mirrors `AUTH.md` §8) and `godotenv`
  best-effort dev loading.
- Files: `backend/{go.mod,go.sum,.env.example}`, `backend/cmd/api/main.go`,
  `backend/internal/{httpserver/server.go,httpserver/response.go,health/handler.go,
  middleware/logging.go,config/config.go}`.
- Verified: `go build ./...`, `go vet ./...`, `/health` 200 with unchanged body, 404 returns the
  error envelope, and production boot with missing secrets aborts with a clear log line.

### Changed - Documentation restored after monorepo split (2026-07-06)
- Restored the pre-`9691bd1` memory docs instead of replacing them with short summaries.
- Moved frontend-specific restored docs into `frontend/docs/`; older milestone, audit, and parity
  reports now live under `frontend/docs/archive/`.
- Kept root `docs/` for cross-project memory: changelog, current state, handoff, next tasks,
  known issues, operations, and project structure.
- Clarified backend status after the split: Fiber is the selected framework, but the current Go
  scaffold still uses stdlib `net/http` until backend Phase 0.
- Added Watchlist architecture notes for the TradingView-style list menu, rename mode, sections,
  and localStorage compatibility.

### Changed - Watchlist menu and section parity (2026-07-06)
- Added TradingView-style Watchlist title menu actions: Share list, Make a copy, Rename, Add
  section, Clear list, and Create new list.
- Removed unsupported actions requested by the user: Upload/Open list and Add alert on the list.
- Added header rename mode with focused selected text and blue outline.
- Added full-width blue section rows with chevron behavior, inline double-click rename, and section
  delete.
- Added symbol drag/drop before a section or inside a section through shared Watchlist layout
  helpers.
- Fixed drag/drop when two section headers share the same symbol index, so dropping DOGE into
  `SECTION 1` is distinct from dropping it into `SECTION 2`.
- Fixed dragging symbols into an empty trailing section by treating most of the section header as
  an inside-section target instead of a before-section target.
- Fixed Section 1 -> Section 2 drops by resolving the final target from the pointer release
  coordinates, not stale React state from the previous pointermove.
- Expanded section hit-testing so the empty body below a trailing section header is still treated as
  that section, matching the way users drag into TradingView watchlist sections.
- Added an unsectioned top drop target so symbols can be dragged out of a section and back into the
  ungrouped Watchlist area.
- Replaced native HTML row dragging with pointer-based Watchlist drag/drop to avoid the browser
  ghost dragging a whole visual cluster and to make section targets deterministic.
- Smoothed Watchlist dragging by moving the ticker ghost with `requestAnimationFrame()` +
  `transform` instead of re-rendering the list on every pointermove.
- Added TradingView-style horizontal insertion lines for unsectioned, section, and symbol drop
  targets so the exact drop position is visible while dragging.
- Expanded the local watchlist store to preserve list metadata while keeping the legacy `watchlist`
  localStorage symbol array synchronized for existing code paths.
- Added `npm run test:watchlist` coverage for section rename/delete, symbol removal index repair,
  and drag/drop index rules.

### Fixed - Chart realtime candle integrity and render batching (2026-07-06)
- Added shared candle-series helpers for normalizing OHLC, merging delayed REST history with
  already-received live candles, and deciding when chart updates are safe to apply incrementally.
- Fixed the race where a history response could overwrite newer realtime/forming candles, leaving
  the chart visually missing candles until a hard refresh.
- Hardened `PriceChart` so Lightweight Charts `series.update()` is used only when the candle-array
  prefix is unchanged; structural history/replay/window changes now use `setData()`.
- Batched chart context version bumps through `requestAnimationFrame()` to reduce duplicate overlay
  renders during rapid candle and viewport updates.
- Added `npm run test:chart` coverage for the realtime/history merge and update-plan rules.

### Changed - Backend docs reconciled with the real frontend data model (2026-07-06)
- Audited the frontend's actual persistence model and updated backend planning docs so implementation
  can match the real app instead of guessing from old mock-era assumptions.
- Added `drawing_templates` to the backend schema plan.
- Expanded user settings, alerts, journal entries, screenshots, simulated trading, Pine scripts, and
  indicator preset contracts.
- Updated `backend/docs/DATABASE.md`, `backend/docs/BACKEND_IMPLEMENTATION_PLAN.md`, and
  `backend/docs/API.md`.

### Changed - Backend phases 6-13 expanded (2026-07-06)
- Expanded persistence phases for watchlists, drawings, indicators, Pine scripts, alerts, journal
  and screenshots, layouts, and simulated trading.
- Added per-phase goals, tables, implementation steps, endpoints, acceptance criteria, and
  complexity notes.

### Added - Frontend Google auth UI (2026-07-06)
- Added Firebase Google sign-in/sign-up UI.
- Added auth store, auth session hook, toolbar sign-in control, and user menu.
- Added best-effort backend session exchange that remains a no-op until backend auth endpoints ship.
- Added `frontend/docs/AUTH_UI.md`.

### Added - Backend auth and database planning (2026-07-06)
- Added Google auth plan using Firebase Auth as identity provider and Go backend sessions.
- Added PostgreSQL schema planning.
- Expanded backend API contracts.
- Added phased backend implementation plan.

### Changed - Python MT5 bridge moved under backend (2026-07-06)
- Moved the Python FTMO/MT5 bridge from root `bridge/` into `backend/bridge/`.
- Treated the bridge as backend-owned sidecar infrastructure.
- Updated backend docs and operations notes for the new path.

### Changed - Monorepo split (2026-07-05)
- Moved the Next.js frontend under `frontend/`.
- Added a minimal Go backend under `backend/`.
- Added root documentation for package ownership and operations.

### Changed - Top interval selector popup (2026-07-05)
- Replaced the always-visible top timeframe strip with a TradingView-style
  interval selector: only favorited intervals show on the toolbar, while the
  full grouped list opens in a scrollable popup.
- Added persisted interval favorites under `tv:favoriteTimeframes`; default
  favorites are `1m`, `5m`, and `15m`.
- The active interval remains visible even when it is not favorited, matching
  TradingView's current-resolution affordance.
- Added the `Add custom interval` modal with Type/Interval fields and a
  disabled Add button until the entry maps to a supported chart timeframe.
- Added UI model tests for favorite normalization, toggle order, and active
  interval visibility.

### Fixed - Chart range shortcut viewport and active state (2026-07-05)
- Bottom range shortcuts (`1D`, `5D`, `1M`, `3M`, `6M`, `YTD`, `1Y`, `5Y`,
  `All`) now update the chart viewport and keep the clicked button highlighted.
- Shortcuts now follow TradingView's `time_frames` model by switching to a
  target resolution before applying the range (`All -> 1M`, `5Y -> 1W`,
  `1Y/YTD -> 1D`, `6M -> 2H`, `3M -> 1H`, `1M -> 30m`, `5D -> 5m`,
  `1D -> 1m`), so long-range buttons are no longer constrained to the
  currently loaded `15m` data.
- Added TradingView-style shortcut hover tooltips such as
  `All data in 1 month intervals` and `6 months in 2 hours intervals`.
- Non-`All` shortcuts now use `shortcutLogicalRange()` and
  `setVisibleLogicalRange()` anchored to the latest loaded candle, matching the
  TradingView-style behavior shown in the bottom toolbar.
- `All` still calls `fitContent()`, while Go-to Date/Custom Range clear the
  active shortcut because they are manual navigation modes.
- Added chart tests for shortcut logical-range conversion.

### Changed - Indicator browser API-only catalog (2026-07-05)
- Refactored the `Indicators, metrics, and strategies` popup toward the
  TradingView sidebar layout: Personal, Built-in, and Community sections, with
  the Store tab removed.
- Added `GET /api/indicators/tradingview` plus
  `services/tradingViewIndicatorCatalog.ts` to load and normalize rows from
  TradingView public script pages.
- Removed local hardcoded technical/fundamental/community fallback datasets.
  When TradingView data is unavailable or unparseable, the route now returns
  `source: "pending"` with an empty list so the task remains explicit instead
  of showing fabricated rows.
- Added `npm run test:indicator-catalog` to guard parser behavior and ensure
  unparseable upstream HTML stays empty rather than falling back to local data.

### Fixed - Replay past-jump blank viewport (2026-07-05)
- Added shared replay viewport helpers that detect when the visible logical
  range no longer intersects the replay-visible candle slice.
- `PriceChart` now realigns to the latest replay candle whenever replay is
  active and the viewport is stuck in future/past whitespace, covering Select
  date, Random bar, scrubber jumps, restart/re-select, and backward stepping.
- Replaced the old `scrollToRealTime()` fallback with deterministic
  `setVisibleLogicalRange()` realignment, preserving zoom width while avoiding
  blank chart states after data-window replacement.
- Added chart tests for replay viewport intersection and fallback range math.

### Changed - Default chart volume visibility (2026-07-05)
- Removed the default volume histogram from `PriceChart`, matching the
  TradingView-style expectation that volume is an explicit study/indicator
  rather than part of a clean default candle chart.
- Main chart price-scale margins no longer reserve a bottom volume band, so the
  candle area uses the chart height more naturally.
- Crosshair candle data still preserves OHLCV volume internally for indicators
  and data consumers.

### Changed - Drawing favorites floating toolbar (2026-07-05)
- Drawing tool favorites now render in a separate floating chart toolbar instead
  of being inserted above the main left drawing toolbar.
- The favorite star in every drawing flyout still writes to the shared
  `tv:favTools` set; the floating toolbar reads the same set, supports
  drag-to-move, one-click tool activation, and right-click removal.
- Fixed the floating toolbar's initial-position callback so adding the first
  favorite no longer triggers a render/effect loop and breaks page loading.

### Fixed - Trade ticket formatted price metrics (2026-07-05)
- Trade ticket inputs now parse prefilled prices with thousands separators such
  as `62,751.61`, so Limit/Stop tabs no longer show `Size: NaN` after a
  Long/Short Position fills the ticket.
- Simulator risk math now ignores invalid numeric drafts instead of propagating
  `NaN`, keeping Size, Reward, and R:R stable while the user edits the ticket.
- Added `npm run test:trade` with coverage for formatted price parsing and
  finite Limit-ticket metrics.

### Fixed - Dialog close icon click reliability (2026-07-05)
- Updated the shared draggable dialog hook so nested SVG/icon targets inside
  buttons are treated as no-drag controls. Close buttons and other icon buttons
  no longer have their click swallowed by the drag handler.
- Added UI coverage for SVG icon targets in draggable dialog controls.

### Changed - Long/Short price label and scale-panel parity (2026-07-05)
- Long/Short Position now renders absolute target, entry, and stop prices as
  right-edge price badges, matching TradingView's price-scale treatment.
- The right price-scale strip is now tinted across the take-profit and
  stop-loss zones, so the TP/SL color context continues through the price
  panel instead of stopping at the chart body.
- Target/Stop in-box chips are back to TradingView-style metrics: distance,
  percent, ticks, amount, and hit status instead of duplicating the absolute
  level price.
- Legacy Long/Short drawings without explicit stats or account/risk values now
  use the same default stats/account/risk fallback as newly created positions,
  keeping labels consistent after reloads.

### Added - Chart timezone selector (2026-07-05)
- Added a TradingView-style timezone selector to the bottom-right chart clock.
  The menu includes `UTC`, `Exchange`, and common city/IANA zones with live UTC
  offsets.
- The selected timezone is persisted in `localStorage` and now drives toolbar
  clock formatting, `Go to` dialog defaults, Date/Custom Range parsing, and the
  temporary Go-to marker chip.
- Added timezone parser/formatter coverage to `npm run test:chart`.

### Added - Long/Short position lot sizing prefill (2026-07-05)
- Added `positionLotSizing.ts` as the shared contract for converting
  Long/Short `SL-entry` distance, account risk, symbol tick value, and lot
  step/min/max into a normalized lot quantity.
- Long/Short Position prefill now includes `quantity` when symbol lot metadata
  is available, so the bottom `Trade` panel can fill the `Lot` field directly
  from the drawing.
- The `Trade` ticket now uses the same lot-sizing helper for MT5 risk metrics
  instead of keeping a separate local formula.
- Added `npm run test:position` coverage for risk-to-lot sizing and
  Long/Short prefill quantity.

### Fixed - Go to date jump parity (2026-07-05)
- Widened and tuned the `Go to` dialog to better match TradingView's Date /
  Custom range popup and prevent the date/time input row from overflowing.
- Date mode now jumps to the first loaded candle at or after the selected local
  date/time, matching the expected `2026-07-01 00:00 -> first candle of that
  day` behavior instead of choosing whichever candle is merely nearest.
- Date mode now zooms into a bounded TradingView-like candle window around the
  resolved candle when the current chart is too far zoomed out.
- Added a temporary TradingView-style vertical marker and date chip after a
  successful date jump.
- The temporary marker/chip now dismisses immediately when the user clicks,
  drags, wheels, touches the chart, or presses `Escape`, matching the
  TradingView-style "return to chart interaction" behavior.
- Added chart tests for first-candle date lookup, marker label formatting, and
  bounded Go-to zoom behavior.

### Changed - TradingView-like chart visual profile (2026-07-05)
- Added `chartVisualProfile.ts` as the shared visual contract for main chart and
  indicator pane layout, grid, crosshair, price scale, time scale, candlestick,
  right-offset, and volume overlay options.
- Tuned the chart baseline toward the TradingView reference: neutral dark
  background, fainter grid, stable right price scale width, shallower volume
  overlay, dotted current price line, compact one-line price marker, and
  lightweight indicator legend controls.
- Updated `IndicatorPane` to use the same visual profile as the main chart and
  added re-theme support.
- Added `docs/CHART_VISUAL_PROFILE.md` and
  `tests/chart/chartVisualProfile.test.ts`.

### Added - Shared draggable dialog behavior (2026-07-04)
- Added `useDraggableDialog` as the common TradingView-style drag contract for
  modal/settings dialogs. Dialogs can now be moved by dragging their
  header/title/tab strip while form controls remain editable.
- Applied the shared behavior to indicator settings, drawing object settings,
  Long/Short Position settings, indicator library, delete-script confirmation,
  chart `Go to`, save-template, alert edit, and live-order confirmation dialogs.
- Added viewport clamping so moved dialogs remain reachable after drag or
  browser resize.
- Added `docs/DRAGGABLE_DIALOG_ARCHITECTURE.md` and `npm run test:ui` coverage
  for draggable dialog positioning math.

### Fixed - Go to time navigation placement (2026-07-04)
- Anchored the chart `Go to` dialog to the bottom toolbar calendar button
  instead of the viewport's right edge, preventing it from opening over the
  watchlist/right panel.
- Cleared the Lightweight Charts crosshair after shortcut/date/range navigation
  so the old floating time label does not remain on the chart after a jump.
- Added `goToDialogPosition` coverage to `npm run test:chart`.

### Added - Chart time navigation toolbar (2026-07-04)
- Added a TradingView-style bottom time toolbar with `1D`, `5D`, `1M`, `3M`,
  `6M`, `YTD`, `1Y`, `5Y`, and `All` range shortcuts plus a local clock with
  UTC offset.
- Added a `Go to` date/range dialog with `Date` and `Custom range` modes. Date
  mode pans to the nearest loaded candle while preserving zoom; Custom range
  applies the requested visible time window.
- Added `chartTimeNavigation.ts` as the pure helper contract and
  `tests/chart/chartTimeNavigation.test.ts` under `npm run test:chart`.
- Added `docs/CHART_TIME_NAVIGATION_ARCHITECTURE.md` as the maintainer guide for
  shortcut ranges, date jumps, replay clamping, and viewport ownership.

### Fixed - Chart drag coasting too far (2026-07-04)
- Disabled mouse kinetic scrolling in the main chart so desktop drag-to-pan
  stops when the mouse is released, matching TradingView-style chart behavior.
  Touch kinetic scrolling remains enabled for mobile/tablet gestures.
- Stopped re-applying default `barSpacing` / `rightOffset` on theme/grid option
  updates; those viewport defaults are now re-applied only when timeframe
  changes.

### Changed - Line tools TradingView parity (2026-07-04)
- Updated the Lines flyout to the 9-tool TradingView reference set:
  Trendline, Ray, Info line, Extended line, Trend angle, Horizontal line,
  Horizontal ray, Vertical line, and Crossline. `Channel` remains registered for
  saved drawings but is no longer shown in that flyout.
- Added shared `lineGeometry` helpers for endpoint hit-testing, Ray/Extended
  Line extension hit-testing, Horizontal Ray start-gated hit-testing, full
  viewport bounds, and axis-constrained Horizontal/Vertical Line dragging.
- Added `tests/drawing/lineGeometry.test.ts` coverage under `npm run
  test:drawing`.

### Fixed - Shape tool behavior parity (2026-07-04)
- Added shared `shapeGeometry` helpers for shape plugins and aligned hit-testing
  across Path, Polyline, Triangle, Ellipse, Curve, Arc, and Double Curve.
- Fixed Ellipse selection using the rectangular bounding box, Triangle missing
  closed-edge/interior hits, Curve body selection, and curve-tool viewport
  bounds for Arc/Double Curve.
- Added `tests/drawing` plus `npm run test:drawing` coverage for the shared
  shape-geometry contract.

### Changed - TradingView-style combined shapes flyout (2026-07-04)
- Merged Brush, Highlighter, Arrows, and Shapes into one geometry flyout with
  `BRUSHES`, `ARROWS`, and `SHAPES` sections, matching TradingView's drawing
  toolbar structure.
- Added viewport-aware scrolling for long drawing-tool flyouts.

### Added - Brush and arrow drawing tools (2026-07-04)
- Added TradingView-style Brush flyout coverage for `Highlighter`, `Arrow
  marker`, `Arrow`, and Arrow Mark Up/Down/Left/Right.
- Added shared arrow drawing plugins so the new toolbar entries render, hit-test,
  move, select, and persist through the common drawing engine.

### Fixed - Drawing settings viewport fit (2026-07-04)
- Fixed Fib retracement settings overflowing the viewport by making object
  settings dialogs use viewport-aware max height, responsive width, and a
  shrinkable scroll body so the footer stays visible.

### Added - Responsive architecture research and plan (2026-07-04)
- Added `docs/RESPONSIVE_ARCHITECTURE.md` with TradingView/Binance/tablet UI
  research notes, breakpoint policy, shared viewport state plan, component
  migration phases, and responsive test matrix.

### Changed - Settings popup color sync (2026-07-04)
- Synced drawing, Long/Short position, and indicator settings popups to the Text
  settings palette: dark neutral background, neutral borders, white active tab
  underline, and white `Ok`/outlined `Cancel` footer buttons.
- Rectangle, line, shape, fib, position, indicator, and text setting surfaces now
  share one visual color system instead of mixing terminal-blue and Text-popup
  themes.

### Changed - Text tool settings and selection parity (2026-07-04)
- Standalone Text drawing settings now use the TradingView-style `Text` and
  `Visibility` tabs with the same header/footer shell as the other drawing
  settings popups.
- The Text tab now owns color, font size, bold, italic, text content,
  background, border, and text-wrap controls.
- Selected Text drawings now render a blue bounding box around the text content
  instead of only selecting the invisible anchor point.

### Added - Bottom panel collapse control (2026-07-04)
- Added a TradingView-style collapse button on the bottom-panel divider and a
  small restore button when the panel is hidden, so the chart can reclaim the
  full workspace height.
- Double-clicking the bottom-panel divider also collapses the panel.

### Added - Position drawing to Trade ticket prefill (2026-07-04)
- Placing a new Long/Short Position now opens the bottom `Trade` tab and fills
  the order ticket with entry, stop loss, take profit, risk percent, planned
  side, and inferred limit/stop order type.
- Added `positionTradePrefill.ts` as the shared conversion contract between
  position drawings and order-ticket payloads so future position workflows do
  not duplicate side/target/stop logic in UI components.
- Replaced transient chart-menu prefill events with a versioned
  `orderPrefillAtom`, so prefill still works when the Trade panel was not
  mounted before the action.
- Prefill payloads are now scoped by source `drawingId`; selecting, dragging,
  or editing one Long/Short Position updates the ticket for that position
  without arbitrary overwrites from other Long/Short drawings on the chart.
- Expanded `npm run test:position` coverage for Long/Short prefill payloads.

### Changed - Long/Short position TradingView parity pass (2026-07-04)
- Added `positionGeometry.ts` as the shared contract for Long/Short Position movement, six virtual
  handles, tick snapping, and long/short side clamping.
- The selected position tool now exposes six interactive handles, matching the six handles it
  renders: target/entry/stop on both left and right edges.
- Body drag now uses the same shared geometry helper and preserves box width while snapping prices
  to the active symbol tick.
- Position labels now better match TradingView's risk/reward projection labels: target/stop show
  distance, percent, ticks, and projected account amount; entry shows Open P&L, Qty, and R/R.
- New positions now default to a symmetric 1:1 risk/reward box and enable percent, ticks, amount,
  and risk/reward stats by default.
- Added `docs/POSITION_TOOL_ARCHITECTURE.md` and expanded `npm run test:position` coverage for
  six-handle movement and side clamping.

### Fixed - Long/Short position numeric input editing (2026-07-03)
- Fixed `Ticks`, `Price`, and `Entry price` fields jumping while typing in the Long/Short Position
  settings dialog.
- Position level fields now allow draft text and commit on blur/Enter, so partial values are not
  mirrored around entry or snapped to tick before the user finishes typing.
- Added `positionInput.ts` and typed tests to ensure empty/incomplete numeric drafts are not
  committed as zero.

### Fixed - Long/Short position tick and price settings parity (2026-07-03)
- Replaced Long/Short Position tick calculations with shared `positionMetrics.ts` helpers that use
  the active symbol's `tickSize` instead of inferring ticks from price magnitude.
- `PositionSettingsDialog` now keeps `Ticks`, `Price`, and `Entry price` synchronized with
  TradingView-style tick snapping for both long and short positions.
- `PositionTool` now uses the same helpers for label prices and tick-count stats.
- BTCUSDT tick metadata now matches the app's displayed perpetual-contract behavior (`tickSize:
  0.1`).
- Added typed tests in `tests/position/` and `npm run test:position`.

### Fixed - Drawing viewport repaint on chart zoom (2026-07-03)
- Fixed drawings visually lagging behind candles during wheel zoom until a later repaint.
- `CanvasRenderer` now keeps a short forced repaint window after viewport changes so drawing
  projections follow Lightweight Charts while wheel zoom/autoscale settles across frames.
- Added a shared `chartViewportEvents` helper so `PriceChart` and `DrawingLayer` invalidate overlays
  from the same TradingView-style interaction set: visible logical range, time-scale size, wheel
  zoom, pinch/touch, active axis/pan pointer drags, and double-click scale reset.
- Added `npm run check:drawing-viewport` to guard the repaint contract.
- Added `docs/ZOOM_VIEWPORT_SYNC_ARCHITECTURE.md` as the maintainer guide for chart zoom/pan,
  projection invalidation, drawing repaint, and replay viewport replacement.

### Fixed - Replay jump viewport reset (2026-07-03)
- Fixed Bar Replay date/random/scrubber jumps leaving the chart pointed at empty future whitespace
  after the replay-visible candle slice was replaced.
- `PriceChart` now preserves the current zoom width but moves the logical right edge to the newest
  candle of the replacement data window. One-by-one playback still uses the incremental append path
  and keeps the user's pan/zoom intact.
- Hardened `indexNearestByTime()` so dates before the loaded history clamp to the first candle and
  dates after loaded history clamp to the last candle, while `indexAtOrBefore()` keeps `-1`
  semantics for no-look-ahead MTF snapshots.
- Extended `npm run check:replay-logic` to guard replay date clamping and viewport realignment.
- Added `docs/REPLAY_ARCHITECTURE.md` with the replay state machine, visibility gate, viewport
  contract, no-look-ahead rules, and maintenance checklist.

### Changed - Shared Pine input settings runtime (2026-07-03)
- Replaced the built-in-only indicator settings modal with a shared TradingView-style
  `Inputs / Style / Visibility` dialog for every active indicator.
- CUSTOM indicator settings are now generated from the script's `input.*()` declarations via
  `extractPineInputDefinitions()`. The settings key is the assigned Pine variable name, so each
  active indicator instance can keep its own values without hardcoding VSA, ADR, RSI, or future
  scripts.
- `IndicatorConfig.inputValues` stores per-instance Pine input overrides. `compilePineScript()`
  passes those values through `EvalContext.inputOverrides`, including nested contexts such as
  `request.security`, helper functions, and self-referential series evaluation, then re-executes the
  script with the updated values.
- The indicator legend settings gear now opens the shared settings dialog for CUSTOM indicators.
  The `{}` legend action remains the source-code route into the bottom Pine Editor.
- Pine legend title parameters now come from the parsed input schema plus current overrides instead
  of a regex over raw source.
- Added `docs/SETTTING_ARCHITECTURE.md` as the source-of-truth guide for maintaining common
  settings without per-indicator hardcoding.
- Added common Style-tab schema/runtime support. CUSTOM scripts now extract style rows from
  `plot`, `hline`, `fill`, `line.new`, `box.new`, and `label.new`, persist per-instance
  `styleValues`, and apply visibility/color/line-width/line-style overrides during Pine compile.
- Built-ins now consume the same `styleValues` model through `builtin:primary` and
  `builtin:secondary` keys, so exposed built-in style controls are backed by render logic.
- Added TradingView-style common Style sections for `Output Values` and `Input Values`: precision,
  labels on price scale, values in status line, and inputs in status line.

### Changed - Common Pine object runtime (2026-07-03)
- Added a shared TradingView-style indicator legend for chart overlays and indicator panes with
  show/hide, settings, source-code, and remove controls. Remove deletes the indicator instance
  from the chart without a confirmation dialog.
- Replaced the ADR-specific object adapter with a shared Pine runtime subset for object-style
  scripts using `request.security`, `line.new`, `box.new`, `label.new`, and `table.cell`.
- The runtime now evaluates Pine inputs, one-line custom functions, `time("D")`, `str.*`,
  `color.new`, `ta.crossover/crossunder`, and daily `request.security` values before emitting
  overlay lines, zones, labels, and dashboards.
- Expanded the runtime research pass to cover generic higher-timeframe aggregation for
  `request.security`/`timeframe.change`, broader `barstate.*` identifiers, multi-argument
  one-line helper functions, compound assignments, and object drawing coordinates using
  `x1/y1/x2/y2`, `xloc`, and `extend`.
- Fixed object overlay label placement so `label.style_label_left` labels on the active segment
  follow the right edge of the emitted object line and use a readable fallback background when the
  Pine label background is fully transparent.
- Fixed ADR labels from off-screen historical levels stacking at the left edge by clipping labels
  whose line endpoint is outside the visible chart area.

### Changed - TradingView-style indicator browser (2026-07-03)
- Replaced the compact toolbar indicator dropdown with a TradingView-style modal titled
  `Indicators, metrics, and strategies`, including search, Favorites, My scripts, built-ins,
  author/boost columns, favorite stars, active checkmarks, and settings routing.
- Updated the toolbar trigger to use a chart-combined icon next to `Indicators`.
- Aligned the `My scripts` tab with TradingView: a `SCRIPT NAME` list with favorite star,
  source-code `{}` action, trash action, and a destructive delete confirmation dialog.

### Fixed - Pine Better RSI v3 rendering (2026-07-03)
- Added Pine v3 compatibility needed by `Better RSI`: bare `integer`/`source` inputs, legacy
  functions such as `rsi(...)` and `color(base, transp)`, `hline(...)`, `fill(...)`, and
  indentation-based `if ... else` expressions with self-referential history like `cycler[1]`.
- Custom indicator panes now render horizontal lines, dashed/solid line styles, background fill
  bands, line widths, and per-bar line colors, so RSI, overbought/oversold segments, and the
  cycler line display closer to TradingView.
- Fixed a separate-pane performance regression by reusing Lightweight Charts series between candle
  updates and emitting hline/fill bands as two-point series instead of full-history data.
- Extended Pine hline/fill bands into the chart's right-offset whitespace so Better RSI horizontal
  levels and purple fill continue across the pane like TradingView.
- Fixed a compiler performance regression for self-referential Pine assignments such as
  `cycler[1]` by evaluating them point-by-point instead of rebuilding full series for each bar.
- Fixed Pine call-argument parsing so comparison operators such as `>=` and `<=` inside `plot()`
  expressions are not mistaken for named arguments.

### Fixed - Pine VSA/Wyckoff volume histogram rendering (2026-07-03)
- Fixed Pine source indicators such as `VSA Wyckoff Volume` rendering as a single blue line.
- `IndicatorResult` now supports `type: "histogram"` and per-point `color`, and both
  `IndicatorPane` and `PriceChart` render histogram series with per-bar colors.
- Fixed separate-pane histogram color fallback precedence so Pine per-bar colors are preserved
  instead of being coerced to the pane's bullish fallback color.
- Fixed Pine v4 named call argument handling so `input(defval=20, type=input.integer)` uses the
  `defval` value instead of depending on positional parsing.
- Aligned Pine color constants used by VSA palettes (`color.purple`, `color.red`, `color.orange`,
  `color.green`, `color.blue`, `color.silver`) with TradingView-style colors.
- The Pine compiler now supports the subset needed by the VSA script: typed declarations
  (`float volumeMA = 0`), recursive Wilder-style assignments using `[1]`, comparisons,
  logical `and`/`or`, ternary palettes, Pine enum identifiers such as `input.integer`, and
  `plot(..., style=plot.style_columns)`.
- Guard: extended `npm run check:pine-indicator` to cover VSA-style columns, ternary palettes,
  comparisons/history, and histogram render support.

### Added - Pine Script editor + CUSTOM source-code indicators (2026-07-03)
- New **Pine Editor** bottom-panel tab (`src/components/pine/PineEditor.tsx`): TradingView-style
  layout with a "My scripts" sidebar (search, favorite star, Add/Edit/Delete per script), script
  name field, line-numbered code editor, and New / Run ("Save and add to chart") / Save actions.
  Opening the tab auto-expands the bottom panel to at least 320px.
- New mini Pine interpreter `src/services/pineScript.ts`: parses `indicator()/study()` metadata
  (title, `overlay=`), top-level variable assignments (`=`/`:=`), arithmetic expressions with
  precedence/unary minus/parentheses, source series (`open/high/low/close/volume/hl2/hlc3/ohlc4`),
  and functions `ta.sma/ema/rma/rsi/vwap/highest/lowest/change/atr`, `math.abs/max/min`, `nz`,
  `input.*` passthrough. Each `plot()` becomes one line series with title + color
  (`color.*` names, hex literals, `color.new()`). Compile errors are reported per line/plot and
  block adding the script to the chart.
- New indicator type `CUSTOM` (`IndicatorType = BuiltInIndicatorType | 'CUSTOM'`) carrying
  `name`/`scriptId`/`sourceCode`; `computeIndicator()` routes it through
  `computeCustomIndicator()`. `overlay=true` scripts render on the price chart, `overlay=false`
  in a separate `IndicatorPane` — both reuse the existing multi-series render paths unchanged.
- Scripts persist under the `pineScripts` localStorage key (`CustomIndicatorScript` type) with
  new chartStore atoms: `pineScriptsAtom`, editor atoms, `savePineScriptAtom`,
  `addCustomIndicatorFromScriptAtom`, `addCustomIndicatorFromSourceAtom`, `loadPineScriptAtom`,
  `deletePineScriptAtom`, `togglePineFavoriteAtom`, `newPineScriptAtom`. Saving a script also
  syncs name/source/pane into any chart indicators using it.
- `IndicatorMenu` gained an "Open Pine Editor" entry. CUSTOM indicator source opens through the
  `{}` action, while the settings gear is reserved for the shared input settings dialog.
  `addIndicatorAtom`/`toggleIndicatorAtom` are typed to `BuiltInIndicatorType`.
- Naming: the untouched default editor title ("Untitled script") is treated as a placeholder, so
  a new script takes its name from the source's `indicator("…")` title until the user names it
  explicitly.
- Files: `src/components/pine/PineEditor.tsx` (new), `src/services/pineScript.ts` (new),
  `src/components/layout/BottomPanel.tsx`, `src/components/toolbar/IndicatorMenu.tsx`,
  `src/components/toolbar/IndicatorSettingsDialog.tsx`, `src/components/chart/IndicatorPane.tsx`,
  `src/services/indicators.ts`, `src/store/chartStore.ts`, `src/store/uiStore.ts`,
  `src/types/indicators.ts`, `scripts/check-pine-indicator.mjs`, and
  `docs/INDICATOR_ARCHITECTURE.md`.
- Guard: added `npm run check:pine-indicator` to lock the no-popup bottom-panel contract,
  `pineScripts` persistence, CUSTOM compiler routing, whitelist safety, and source-code routing
  back to the Pine Editor.
- type-check pass, lint pass, build pass, and `npm run check:pine-indicator` pass. End-to-end
  browser verification remains a manual follow-up for this source-code indicator flow.

### Fixed - Path/freeform drawing TradingView parity (2026-07-03)
- Aligned the click-to-add `path` flow with TradingView-style multi-point drawing semantics:
  double-click, right-click, and `Esc` finish an open drawing when enough points exist.
- Fixed multi-point vertex dragging for `path`, `polyline`, and `curve` by carrying explicit
  `anchorIndex` values through hit-testing. This prevents the last point of an N-point path from
  resolving to the second point and lets middle vertices drag as real handles instead of moving the
  whole body.
- Added `npm run check:path-tool` to guard the open path/terminal arrowhead contract, freeform
  `Esc` finish behavior, and explicit vertex-index hit-test flow.

### Changed - Fibonacci tools TradingView parity pass (2026-07-03)
- Expanded the shared Fibonacci preset beyond `0..1` so retracement includes common external
  levels (`1.272`, `1.414`, `1.618`, `2`, `2.618`, `3.618`, `4.236`).
- Added the TradingView-style Fib settings surface to `ObjectSettingsDialog`: Style,
  Coordinates, and Visibility tabs; trend/level line controls; 24 per-level enable/value/color
  rows; extend/background/reverse/prices/levels/labels/text/font/log-scale controls; and
  `#1/#2 (price, bar)` coordinate rows.
- Reworked `FibRetracementTool` to render the source trend line, horizontal level lines,
  subtle background bands, level+price labels, and hit-test each level instead of only the broad
  anchor box.
- Fixed Fib labels overflowing into the chart's right edge/price-scale area by measuring label
  text and clamping it inside the viewport, following the same principle used for the Info Line
  panel overflow fix. Default retracement label placement is now `Left / Middle`, matching the
  TradingView settings reference.
- Follow-up: Fib retracement, legacy fib, and trend-based fib extension now reserve and clip away
  from the right price-scale/current-price label strip, so level lines/background bands cannot draw
  underneath the price axis.
- Follow-up: Fib level labels now match TradingView's left-label layout more closely: default
  labels render outside the left edge of the fib body, use `level (price)` formatting, and keep the
  source trend line on the TradingView-style gray dashed default instead of the drawing accent blue.
- Reworked `FibExtensionTool` into a three-click trend-based extension: A-B is the impulse, C is
  the projection origin, and level price is `C + ratio * (B - A)`. Existing two-point extension
  drawings still render by treating B as C.
- Updated legacy `fib` to mirror modern retracement rendering for saved drawings and old toolbar
  paths.
- Double-clicking a drawing now opens its settings dialog, so fib objects can be edited from the
  chart like TradingView.
- Added `docs/FIBONACCI_TOOLS_MAINTENANCE.md` and `npm run check:fibonacci-tools`.

### Fixed - SMC overlay live visibility and chart readability (2026-07-02)
- Fixed the SMC canvas stacking order so overlays that appear in screenshots are also visible on
  the live chart.
- Added UI-level caps for structure, swings, FVGs, order blocks, liquidity, displacement, sessions,
  and kill zones so enabling every SMC toggle does not flood the chart with historical zones.
- SMC render now prioritizes active/fresh objects, nearby untaken liquidity, and only a few recent
  mitigated/swept objects.
- Cleaned SMC menu checkmarks with a `lucide-react` `Check` icon and replaced fragile canvas glyph
  markers with ASCII labels.
- Added `docs/SMC_OVERLAY_MAINTENANCE.md` and `npm run check:smc-overlay`.

### Fixed - Brush tool continuous freehand drawing (2026-07-02)
- `brush` now uses a TradingView-style pointer-drag flow: press, draw continuously, release to
  commit the full stroke. It no longer behaves like a two-click trendline.
- Added a generic `continuous` tool adapter flag so this behavior is opt-in and does not affect
  trendline, polyline/path click-to-add tools, or single-click tools.
- Selected brush strokes now show endpoint handles, and the brush bounding box includes hit padding
  so thin freehand strokes are not culled too aggressively.
- Added `npm run check:brush-freehand` to guard the continuous pointer-drag contract.

### Changed - Vertical line TradingView date label parity (2026-07-02)
- Replaced the selected vertical line's old center handle with a TradingView-style blue date/time
  chip pinned to the bottom time axis.
- The label format now matches the TradingView reference shape (`Thu 02 Jul 26 19:30`), uses UTC
  chart time, and clamps inside the chart viewport near the left/right edges.
- Added `npm run check:vertical-line` to guard against reintroducing the old center handle or
  removing the date-label path.

### Changed - Info Line measurement panel matches TradingView (2026-07-02)
- Replaced the old one-line blue `InfoLineTool` chip with a TradingView-style dark measurement panel.
- The panel now shows three rows: price change / percent / tick span, bar count + elapsed time +
  pixel distance, and line angle.
- Bar count is derived from the active chart timeframe, while pixel distance and angle are computed
  from the projected canvas geometry.
- The panel now measures its row text, grows within the chart viewport, and ellipsizes only when the
  viewport is too narrow, preventing right-to-left drags from overflowing the panel background.
- Follow-up: the panel now reserves and clips away from the right price-scale/current-price label
  strip, and when the measured segment is near the right edge it prefers opening to the left of the
  segment instead of covering the price axis.
- Added `npm run check:infoline-panel` to prevent the old generic chip from returning.

### Fixed - Trendline text parity with TradingView (2026-07-02)
- Plain `trendline` no longer renders the measurement chip with price change, percent change, and
  angle. Those measurements belong to `infoLine` / `trendAngle`, not the normal Trend Line tool.
- Selected empty trendlines now render a TradingView-style `+ Add text` placeholder along the line;
  clicking it opens the inline text editor and saves text onto the same drawing so it moves and
  rotates with the line.
- Added `npm run check:trendline-text` to guard against reintroducing trendline measurement chips
  or removing the attached-text editor path.

### Fixed - Replay floating toolbar controls receive clicks (2026-07-02)
- Marked the floating replay toolbar and shared dropdown as `data-chart-ui`, so capture-level chart
  drawing/replay handlers no longer treat toolbar clicks as chart clicks before the button action
  can run.
- Removed `overflow-hidden` from the floating replay toolbar container; the compact `Select bar`
  timing dropdown was opening below the toolbar but being clipped, making it look like the button did
  nothing.
- Added `npm run check:replay-toolbar-events` to guard the toolbar/dropdown event contract.

### Changed - Save drawing template uses TradingView-style dialog (2026-07-02)
- Replaced the native browser `window.prompt("Save drawing template as:")` in both the floating
  drawing toolbar and object settings footer with an in-app dark modal matching TradingView's
  `Save drawing template` flow.
- The dialog has `New template name`, focused input, Cancel/Save actions, disabled Save for empty
  names, and a dropdown of existing template names; selecting an existing name overwrites that
  same name within the current style family through the existing `saveTemplateAtom` replace logic.
- Added `npm run check:template-save-dialog` to prevent the native prompt from returning.

### Fixed - Shape add-text editor stays bound to drawing interaction (2026-07-02)
- `TextEditor` is now marked as chart UI and commits/cancels on outside `pointerdown`, so clicking
  `+ Add text` inside a Rectangle/Circle/etc. then dragging the shape no longer leaves the input
  floating at the old location.
- `DrawingLayer` now owns the shape-text edit lifecycle: the first chart `pointerdown` outside the
  inline input commits the text and consumes that event before the drawing drag manager can move the
  rectangle. The editor position is derived from the current shape bounding box instead of a stale
  click-time `x/y` snapshot.
- Added a completion guard so the outside `pointerdown` and native `blur` path cannot double-save
  the same edit.
- Added `npm run check:shape-text-editor` to lock the overlay/drawing-interaction contract.

### Fixed - Replay engine TradingView date/total semantics (2026-07-02)
- `Select date...` and dashboard date jump now choose the candle closest to the requested timestamp,
  matching TradingView's Bar Replay behavior instead of always snapping to the bar at or before the
  timestamp.
- Replay chart-click selection now uses the same nearest-candle helper as date selection, while
  multi-timeframe replay snapshots intentionally keep at-or-before semantics to avoid higher-TF
  lookahead.
- `setTotalAtom` now sanitizes total history length and clamps `anchor`/`cursor` when history
  shrinks; empty history fully disarms replay and resets cursor state.
- Added `npm run check:replay-logic` to guard closest-date selection, MTF no-lookahead behavior, and
  replay total clamping.

### Changed - Replay mode TradingView timing controls (2026-07-02)
- Added a TradingView-style floating Bar Replay toolbar over the chart with replay timing menu,
  play/pause, forward-one-bar, speed slider, latest-bar jump, and exit controls.
- Replaced the old `Quick start (70%)` path with a shared Replay timing menu supporting
  `Select bar`, `Select date...`, `Random bar`, and first-available-day selection.
- Aligned replay speeds to TradingView's visible timing scale: `0.1x`, `0.3x`, `0.5x`, `1x`,
  `3x`, and `10x`; default speed is now `1x`.
- Added TradingView hotkeys `Shift+Down` for play/pause and `Shift+Right` for forward one bar.
  Existing Space and arrow controls remain available.
- Fixed replay date parsing so both `YYYY-MM-DD HH:mm` and `YYYY-MM-DDTHH:mm` inputs work.

### Fixed - Reset chart view TradingView parity (2026-07-02)
- Changed the toolbar `Reset chart view` action to use the same `resetChartView()` flow as the
  chart context menu instead of `timeScale().fitContent()`. Reset now returns to the realtime edge,
  restores the active timeframe's default bar spacing/right offset, and re-enables right price-scale
  autoscale.
- `PriceChart` now publishes the current timeframe viewport defaults to `chartRegistry`, so reset
  view remains consistent after timeframe changes rather than using a stale zoom baseline.

### Changed - Long/Short position settings dialog parity (2026-07-02)
- Reworked the Long/Short position settings dialog shell to more closely match TradingView:
  compact 380px dark panel, larger title, tab underline, scrollable content, and footer controls
  with `Template`, `Cancel`, and `Ok`.
- Removed the custom computed summary card from the Inputs tab so the dialog follows the
  TradingView layout: account size, lot size, risk, entry, leverage, profit level, stop level, and
  QTY precision.
- Double-clicking an existing Long/Short position on the chart now opens the same settings dialog.
  Single-click selection, body drag, handle resize, and the recent TP/SL hit-state drag fixes stay
  on the existing interaction path.

### Fixed - Short/Long position body drag preserves visible width (2026-07-02)
- Fixed a regression where dragging a hit-frozen Long/Short position body could make the box
  widen while moving right or left. TP/SL hit state now changes labels/fill only; it no longer
  extends the drawing's right edge to the hit candle.
- Added `npm run check:position-drag`, a focused regression check that rejects hit-freeze geometry
  patterns and simulates repeated body drags to the right and left while asserting width stays
  constant.

### Fixed - Position hit status survives hard refresh with partial history (2026-07-02)
- Added `resolvePositionHit()` so persisted TP/SL status is preserved when the candle window loaded
  after F5 does not cover the drawing's entry time. This prevents an earlier SL from being
  overwritten by a later visible TP when the chart initially reloads with incomplete history.
- `DrawingLayer` now only clears a persisted hit when the loaded candle data covers the entry time
  and the resolver confirms the position no longer hits anything.
- Added `npm run check:position-hit` to simulate the F5 partial-history case and assert persisted
  SL remains SL even when later visible candles touch TP.

### Fixed - Long/Short position hit-state selection parity (2026-07-02)
- Updated `PositionTool.ts` so selected position labels and the user-defined box are included in
  `hitTest()` and `boundingBox()` without extending the drawing geometry to TP/SL hit candles.
- Position label chips are included in the body hit zone, so clicking `Stop:`, `Target:`, or
  `Entry:` selects the drawing instead of falling through to the chart.
- Position labels now use TradingView-style `Entry:`, `Target:`, and `Stop:` prefixes, and target/
  stop percentages are rendered as absolute distances so short-position target stats do not show as
  negative profit.
- Selected long/short positions now render TradingView-like blue square handles around the position
  box. Dragging still edits the existing three anchors: entry price, target/right edge, and
  stop/right edge.

### Fixed - Chart realtime motion and zoom parity (2026-07-02)
- Tuned `PriceChart.tsx` interaction options toward TradingView behavior: enabled mouse/touch
  kinetic panning, kept the hovered bar stable during wheel zoom/scroll, and preserved live-edge
  shifting when a new realtime bar is appended.
- Added explicit right-offset and minimum-bar-spacing constants so chart creation and theme/
  timeframe option re-application use the same values.
- Kept the existing O(1) `series.update()` realtime path for forming/appended candles; no
  unsupported candlestick animation option is used.

### Fixed - Current price marker uses tick direction (2026-07-02)
- Reworked `PriceChart.tsx` current-price marker to render a TradingView-style DOM marker at
  `candleSeries.priceToCoordinate(price)`.
- Hid the native Lightweight Charts black current-price chip with `lastValueVisible: false`.
- Marker now shows symbol + price + countdown in one bull/bear marker instead of relying on native
  axis labels.
- Marker color compares current price to previous marker price. It no longer uses
  `lastQuote.change`, which is aggregate session/24h change and can show green during a falling
  latest tick.

### Added - Python FTMO MT5 service adapter (2026-07-02)
- Added `bridge/ftmo_mt5/`, a standalone Python WebSocket bridge service for FTMO MT5 copy trading.
  It uses the same Phase 6B protocol as the web app and the Node dry-run bridge, so the frontend can
  connect to either service via `NEXT_PUBLIC_MT5_BRIDGE_URL`.
- Added a real MT5 adapter path using the official `MetaTrader5` Python package:
  terminal initialize/login, account/position/order/symbol snapshots, `order_check` before
  `order_send`, SL/TP modify, single-position close, close-all, and pending cancel.
- Live mode is gated by both `FTMO_BRIDGE_DRY_RUN=false` and `FTMO_BRIDGE_ALLOW_LIVE=true`; dry-run
  remains the default. FTMO credentials stay bridge-only.
- Added `bridge/ftmo_mt5/requirements.txt`, `bridge/ftmo_mt5/README.md`, and `npm run
  ftmo-mt5-python`.

### Added - FTMO MT5 dry-run copy trading bridge (2026-07-02)
- Added `scripts/ftmo-mt5-bridge.mjs`, a standalone FTMO-focused bridge process that speaks the
  Phase 6B MT5 WebSocket protocol and is started with `npm run ftmo-mt5-bridge`.
- The bridge is disabled and dry-run by default. When enabled, it streams FTMO readiness/risk
  snapshots, account/position/order/symbol snapshots, validates order volume, stop loss,
  per-trade risk, daily/max loss guard, daily order count, and message rate limits, then emits
  dry-run `order.ack`, `execution.report`, and position/account updates.
- Added append-only audit JSONL support at `.data/ftmo-mt5-audit.jsonl` by default; `.data/` is
  gitignored so runtime audit evidence and secrets-adjacent operational data are not committed.
- Live FTMO execution is intentionally blocked with `LIVE_ADAPTER_NOT_CONFIGURED` until a real MT5
  adapter is implemented and demo-validated.
- Updated `.env.example` with bridge-only FTMO variables and expanded
  `docs/PHASE6B_FTMO_COPY_TRADING_PLAN.md` with implementation status, dry-run quickstart, and
  milestone checkboxes.

### Added - Multi-broker MT5 copy trading plan (2026-07-02)
- Added `docs/PHASE6B_MULTI_BROKER_MT5_COPY_TRADING_PLAN.md`, a broker-agnostic plan for copying
  web terminal orders to MT5 accounts at brokers such as Exness, IC Markets, Pepperstone, or other
  MT5-compatible brokers.
- The plan covers broker/account profiles, bridge-only secrets, account routing, symbol discovery,
  broker-specific lot sizing, execution differences, dry-run validation, audit logging, QA matrix,
  rollback, and live-mode hardening.

### Added - FTMO MT5 copy trading plan (2026-07-02)
- Added `docs/PHASE6B_FTMO_COPY_TRADING_PLAN.md`, a bridge-side plan for copying live web terminal
  orders into an FTMO MT5 account without exposing FTMO credentials to the browser.
- The plan covers FTMO readiness checks, bridge-only secrets, symbol/lot mapping, dry-run and demo
  validation, loss/risk guards, audit logging, failure handling, rollback, and acceptance criteria.

### Added - Phase 6B MT5 bridge implementation scaffold (2026-07-02)
- Added the original build-wide, default-off MT5 bridge runtime switch (retired on 2026-07-19 in
  favor of per-user verification):
  typed MT5 protocol models, WebSocket client, runtime hook, Jotai `mt5Store`, command logging,
  heartbeat/stale state, reconnect handling, and client-side order validation.
- Added `npm run mock-mt5`, a dependency-free local mock WebSocket bridge for auth/account/symbol
  snapshots, order ack/reject, execution reports, position updates, close, close-all, and reconnect
  testing.
- Added Trade Panel MT5 UI: Simulator/MT5 execution switch, connection/account status, compact
  MT5 command log, live-order confirmation dialog, MT5 positions table, and MT5 chart entry/SL/TP
  price levels. Simulator mode remains the default and still uses the existing `tradeStore`.
- Order Ticket now routes orders through simulator or MT5 based on explicit execution mode. Chart
  context menu quick orders remain simulator-only unless MT5 mode is active, where they prefill the
  ticket instead of sending a live command automatically.

### Added - Phase 6B MT5 bridge protocol contract (2026-07-02)
- Added `docs/MT5_BRIDGE_PROTOCOL.md`, the browser-to-bridge JSON/WebSocket contract for Phase 6B
  live execution: envelope, auth, heartbeat, snapshots, order commands, execution reports, error
  codes, client risk gates, mock bridge requirements, and rollback behavior.
- Updated Phase 6B planning/status docs to point implementation at the protocol first, then the
  MT5 bridge client/store/mock bridge milestones.

### Changed - Watchlist rebuilt as a 1:1 TradingView clone (2026-07-02)
- **Layout/1:1 parity:** panel header is now "Watchlist ⌄" (list menu stub) + `+` add-symbol /
  grid (visual, disabled) / `⋯` sort menu, matching TradingView's panel header; column header row
  is `Symbol | Last | Chg | Chg%` and every column is click-to-sort with an ▲/▼ indicator (new
  `changeAbs` `SortKey` for the absolute-change column). Rows are 30px with circular symbol logos:
  overlapping country-flag pairs for FX (base in front, quote behind), metal icon + quote flag for
  XAU/XAG, coin logos for crypto, index logos for SPX500/NAS100 — served from TradingView's public
  logo CDN (`s3-symbol-logo.tradingview.com`) with a lettered-circle fallback on load error (new
  `SymbolLogo.tsx`). FX/metal prices render the last (fractional-pip) digit as a raised superscript
  (`1.1379⁴`), negatives use a true minus sign (−), and Chg/Chg% drop the leading "+", all like
  TradingView. The active chart symbol row gets TradingView's rounded outline instead of the old
  blue left border. Numbers now use tabular-nums in the UI sans font (new `.tnum`) instead of the
  mono font. The exchange sub-line was removed (TV shows the symbol only).
- **Tick animation fixed to match TradingView:** the old animation flashed the whole row with a
  translucent tint; TradingView flashes only the **Last cell** with a solid bull/bear block +
  white text that fades out. New `wl-flash-up/down` keyframes (replacing `animate-watch-flash-*`),
  and the flash now re-triggers correctly on consecutive same-direction ticks (the flashing span is
  keyed by a tick sequence number so the CSS animation restarts; the old timeout-based approach
  couldn't restart on same-direction ticks).
- **Both themes:** everything is token-driven so dark/light work; dark-theme `--bull`/`--bear`
  updated from the legacy `#26a69a`/`#ef5350` to TradingView's current `#089981`/`#f23645` (same
  pair as light), and `chartTheme.ts` candles/volume now use that palette in both themes so the
  chart matches the watchlist.
- Files: `src/components/watchlist/Watchlist.tsx` (rewritten),
  `src/components/watchlist/SymbolLogo.tsx` (new), `src/store/watchlistStore.ts` (`changeAbs`),
  `src/app/globals.css` (tokens + flash keyframes + `.tnum`),
  `src/components/chart/chartTheme.ts`.
- Verified via Playwright screenshots against a fresh `next dev` in both themes; type-check ✅
  lint ✅ build ✅.

### Added - "+ Add text" for fillable shapes (2026-07-02)
- Selecting a Rectangle/RotatedRect/Circle/Ellipse/Triangle now shows a TradingView-style
  "+ Add text" affordance centered inside it; click opens the same inline editor the Text tool uses
  and patches the shape's `text` in place. `Circle`/`Ellipse` render `d.text` for the first time
  (only `Rectangle` did before); `Circle`/`Ellipse` also now render their `fillColor` (silently
  missing despite already being settable from the toolbar). New `renderShapeText()` shared helper
  in `plugins/shared.ts`.

### Fixed - every new/duplicated/pasted drawing was inserted twice (2026-07-02)
- `addDrawingWithHistory` (and the Text tool's save handler) called `addDrawing(d)` directly *and*
  ran a `CreateDrawingCommand` for the same `d` — `CommandManager.execute()` already calls
  `addDrawing` internally, so every created drawing was inserted twice under the identical id.
- Ctrl+D and Ctrl+V had the same bug one level up: calling both the `duplicateDrawing` store action
  and `DuplicateDrawingCommand` created two independent copies with two different ids.
- A third, separate cause of the same Ctrl+D symptom: `useHotkeys.ts` and
  `DrawingInteractionManager.ts` are two independent `window.keydown` listeners that both handled
  Delete/Ctrl+A/Ctrl+D — removed the redundant (and non-undo-tracked) versions from `useHotkeys.ts`.
  This also fixes single-selection Delete not being undoable (the non-undo-tracked listener usually
  won the race and removed the drawing before the undo-tracked one saw it).
- Verified via a scripted Playwright repro: create → 1 entry; Ctrl+D → 2; Ctrl+D + Ctrl+V → 3.

### Fixed - hitTest() bounding-box pre-filter (2026-07-02)
- `HitTestEngine.hitTest()` ran every drawing's full per-tool `hitTest()` on every cursor-mode
  pointerdown/hover, even ones nowhere near the click. Added a cheap `adapter.boundingBox()`
  pre-filter (padded by `HANDLE_RADIUS` for safety, since adapters pad their own boxes
  inconsistently) that skips the full test when it can't possibly hit. Purely additive; verified
  via Playwright that miss/hit selection, body drag, and endpoint drag are unaffected.

### Added - Server→client push-trigger reconciliation (2026-07-02)
- A real server-confirmed closed-browser trigger could stay invisible to the client (alert still
  "Active", line still on chart) when the crossing happened inside a chart-timeframe candle that
  started before the alert was armed — the client's own candle-bounded rescan has no way to see a
  sub-candle post-arm crossing, unlike the server's 1-minute-resolution evaluation.
- Server now persists the real `triggerPrice` per alert; new `POST /api/push/alerts/status` returns
  confirmed triggers for a device token (signature-guarded against stale/edited alerts); new
  `usePushTriggerReconcile` hook polls it (mount / tab-visible / 60s) and applies confirmed triggers
  via the existing `triggerAlertAtom`, without re-sending notifications.
- Extracted the shared external-sync-token logic into `useExternalSyncToken.ts`.

### Fixed - Alert falsely triggered from a full-history rescan (2026-07-02)
- `observedSinceArm()` (`src/hooks/useAlertEngine.ts`) re-derived its rescan cutoff from the
  previous tick's candle time; if that was ever `undefined` (candle history not loaded yet, e.g.
  right after creating a fresh alert), the cutoff collapsed to epoch 0 and every later tick rescanned
  the *entire* loaded candle series instead of just what happened since the alert was armed — a past
  dip anywhere in history read as a live crossing, firing a false trigger (+ a real push notification
  for it).
- Fixed by tracking the cutoff as its own field, only ever advanced forward from a real candle time,
  so a tick with missing candle history no longer resets it to 0.

### Fixed - Push TTL too short + duplicate-trigger race (2026-07-02)
- FCM webpush TTL was 300s; if the browser reconnected to the push service after that, the message
  was already dropped, so a closed browser could easily miss a push for good even though the
  server-side send succeeded. Bumped to 86400s (24h) in `src/server/firebaseAdmin.ts`.
- Overlapping `evaluatePushAlerts()` calls (in-process worker interval vs. a manual/cron call
  landing at the same time) could each read Firestore before the other's write landed, firing a
  one-time alert more than once (reproduced live: 3x for one crossing). Added an in-process
  `inFlight` promise lock in `src/server/pushAlertEvaluator.ts` so overlapping calls share one
  evaluation.
- Confirmed Telegram delivery works independently of the browser/service worker (plain server-side
  HTTP call) via `/api/notifications/test` — recommended as the more reliable closed-browser
  channel, since browser push fundamentally requires the browser's background process to stay
  alive, which is outside this codebase's control.

### Fixed - Closed-browser push never fired because no evaluator was running (2026-07-01)
- Closed-browser alert delivery always required a separate always-on process
  (`npm run push-worker` or an external cron hitting `/api/push/evaluate`); with neither running,
  alerts were never evaluated while the tab was closed, even though the FCM send path itself was
  correct.
- Added `src/instrumentation.ts`, which starts the same `evaluatePushAlerts()` loop in-process via
  Next's `register()` hook when the server boots, so `npm run dev`/`npm run start` alone delivers
  closed-browser push. Skipped on Vercel (`process.env.VERCEL`) or with `DISABLE_PUSH_WORKER=true`;
  `scripts/push-alert-worker.mjs` remains for that external-cron case.

### Added - Telegram and Discord alert notifications (2026-07-01)
- Added server-side Telegram Bot API and Discord webhook delivery for alert notifications.
  Browser-open alerts now fan out through `/api/notifications/send`; closed-browser worker alerts
  now send external messages from `/api/push/evaluate`.
- Added `/api/notifications/capabilities` and `/api/notifications/test` so setup can be checked
  without exposing bot tokens or webhook URLs to the browser.
- Added global Alert Center toggles and per-alert edit flags for Telegram and Discord. Existing
  saved alerts/settings migrate both channels to disabled.
- Added external-only alert snapshot sync, so Telegram/Discord closed-browser delivery can run
  without Firebase Messaging being configured.

### Added - Phase 6A Telegram/Discord alert channel plan (2026-07-01)
- Added `docs/PHASE6A_TELEGRAM_DISCORD_PLAN.md`, a detailed implementation plan for server-side
  Telegram Bot API and Discord webhook alert delivery in both browser-open and closed-browser worker
  paths.
- Added `.env.example` placeholders for Telegram/Discord alert delivery and webhook hardening.
- Updated Phase 6 status docs to treat Telegram/Discord as a Phase 6A external-channel extension,
  separate from the already implemented Firebase push channel.

### Fixed - Alert line "jumps" when dragged near the current price (2026-07-01)
- `AlertLines`' reconciliation effect was keyed on `symbolAlerts`, a freshly-allocated array on
  *every* render — including every price tick, since `useChartCtx()` changes reference on each
  tick. That tore down and recreated every alert's native price line dozens of times per second
  regardless of whether anything actually changed, which is what produced the visible "jump"/flicker,
  most noticeable when an alert sits close to the live price (more ticks touching that region).
  Fixed by keying the effect on a stable primitive derived from `id:price` pairs instead of the
  array reference.
- Separately, `AlertLines` could also destroy and recreate an alert's native line *while it was
  being dragged* in `AlertOverlay` (which moves the line imperatively, before the price is
  committed to the store) if the effect happened to re-run for an unrelated alertStore change —
  snapping the line back to its pre-drag position. Added a `draggingAlertIds` guard
  (`alertLineRegistry.ts`) so the reconciliation skips alerts currently mid-drag.
- Files: `src/components/chart/AlertLines.tsx`, `src/components/chart/AlertOverlay.tsx`,
  `src/components/chart/alertLineRegistry.ts`.
- Verified with a scripted Playwright repro (create alert → drag near live price → hold) against a
  clean dev server; confirmed the native price line no longer flickers/reverts.

### Fixed - Alert line stays after price visibly crosses it mid-session (2026-07-01)
- `observedSinceArm`'s "continuing" branch (the normal, browser-still-open path) only ever widened
  the observed high/low forward from the single most-recent tick's candle. Any candle that closed
  during a missed tick — a websocket reconnect, a backgrounded/throttled browser tab, or a brief
  gap in the kline stream — was silently dropped, so a real crossing could go undetected even while
  the tab stayed open and the chart visibly showed the candle piercing the alert line.
- `observedSinceArm` (`hooks/useAlertEngine.ts`) now uses one unified rule for every observation,
  first or continuing: rescan the loaded candle series for anything at/after the last-known point
  and fold it in. Walks the series backward from the newest candle and stops at the cutoff, so the
  common per-tick case only touches 1-2 candles instead of scanning the whole array.
- Files: `src/hooks/useAlertEngine.ts`.

### Fixed - Alert stays "pending" after reopening if the touch happened in an older candle (2026-07-01)
- On reopen/reload, `useAlertEngine`'s recovery only inspected the single most-recent (currently
  forming) candle's high/low. If the price actually crossed the alert level while the browser was
  closed but that touch happened in an already-closed candle (not the latest one), the alert never
  saw it and stayed armed/pending indefinitely, even after the level had clearly been crossed.
- `observedSinceArm` (`hooks/useAlertEngine.ts`) now scans every loaded candle since the alert was
  last armed (`alert.updatedAt`) for alerts that predate the current browser session, aggregating
  high/low across the full gap instead of just the latest bar. Added a guard so the very first
  observation for a pre-existing alert waits for candle history to finish loading rather than
  locking in a single-point range from a live quote that arrived before the REST candle backfill.
- Files: `src/hooks/useAlertEngine.ts`.

### Fixed - Closed-browser push notifications not displaying (2026-07-01)
- `sendFirebasePush` still set `webpush.notification.title/body` even after the earlier "data-first"
  fix (ca600cc). Any FCM message carrying a `notification` payload (top-level or nested under
  `webpush`) is auto-displayed by the browser's built-in FCM handling, which bypasses the custom
  `onBackgroundMessage` handler in `firebase-messaging-sw.js/route.ts` — leaving background delivery
  inconsistent/silent depending on browser. `sendFirebasePush` now sends a pure data-only message
  (no `notification` key anywhere), so the service worker's existing `onBackgroundMessage` handler
  reliably calls `showNotification()` itself for closed-browser delivery.
- File: `src/server/firebaseAdmin.ts`.

### Fixed - Closed-browser push crypto price fetch blocked in production (2026-07-01)
- `fetchBinancePrice` in `pushAlertEvaluator.ts` now calls `data-api.binance.vision` instead of
  `api.binance.com`. The latter returns HTTP 451 for requests from US-hosted server IPs (e.g. Vercel
  serverless functions), which caused every crypto push alert to be silently skipped with
  "price unavailable" even though `errors` stayed empty.
- Binance fetch failures (non-OK response, empty candle set) now throw instead of returning
  `undefined`, so `/api/push/evaluate` surfaces the real failure reason in its `errors` array
  instead of an unexplained skip.

### Fixed - Firestore push sync strips undefined fields (2026-07-01)
- Push alert Firestore writes now remove nested `undefined` values before `.set()`, fixing sync
  failures such as `alerts.0.note` being undefined.

### Fixed - Background FCM payload is data-first (2026-07-01)
- Server push now sends a data-first Web Push payload with `title` and `body` mirrored into `data`,
  an absolute `fcmOptions.link`, TTL/urgency headers, and debug `messageId` reporting from
  `/api/push/evaluate?debug=1`.

### Fixed - Reopened sessions catch existing alert range (2026-07-01)
- Alerts that existed before the current browser session now use the current candle's full high/low
  on first evaluation, so reopening the app after closed-browser time can clear alerts that crossed
  while the browser was closed.

### Fixed - Existing alerts recover range after reload (2026-07-01)
- Browser-open alert evaluation now uses the current candle's full high/low on first evaluation when
  the alert already existed before that candle opened. This prevents a reload/deploy from losing a
  valid crossing that happened while the alert was armed.
- Crossing checks are inclusive at the target line, so exact touches count.

### Fixed - Crossing alerts trigger from observed range (2026-07-01)
- `crossUp` and `crossDown` now evaluate the observed price range, not only the previous tick.
  This fires alerts when candles move through a line and then close back away from it, for both
  browser-open and closed-browser worker evaluation.

### Fixed - Closed-browser worker catches first-minute touches (2026-07-01)
- Server-side push evaluation now includes the first Binance one-minute candle that overlaps the
  alert evaluation window, so cron can catch a touch that happens shortly after the browser closes.
- `/api/push/evaluate?debug=1` now returns per-alert evaluation diagnostics for troubleshooting
  closed-browser push without exposing full FCM tokens.

### Fixed - Alert touches use post-arm candle range (2026-07-01)
- Browser-open alerts now track per-alert observed high/low after the alert is armed. This catches
  a new wick touch without falsely triggering from high/low that existed before the alert was
  created or moved.

### Fixed - Alerts no longer fire from old candle wicks (2026-07-01)
- Browser-open alert evaluation no longer reuses the current candle's historical high/low, preventing
  a newly created or moved alert from firing because of a wick that happened before the alert was
  armed.
- Closed-browser Binance evaluation now looks back 60 one-minute candles and ignores the partial
  candle portion before the alert's server evaluation window.

### Fixed - Push alert sync flushes before tab close (2026-07-01)
- Push-enabled alert snapshots now flush with `fetch(..., { keepalive: true })` on `pagehide` and
  hidden visibility, so the closed-browser worker has the latest alerts even if the user closes the
  tab immediately after creating or editing an alert.

### Fixed - Existing alerts sync when Push is enabled (2026-07-01)
- Turning global Push on now enables Push for existing active alerts, so the closed-browser worker
  receives them instead of evaluating `alerts=0`.
- If an FCM token already exists while global Push is off, pressing Push now re-enables push sync
  instead of unregistering the token.

### Fixed - Alert touches trigger from live candle high/low (2026-07-01)
- Browser-open alert evaluation now uses the latest kline OHLC together with ticker last price, so
  alert lines trigger when the live candle wick touches the level instead of only when the current
  last/close stays beyond it.
- Alert push sync now preserves each alert's persisted `updatedAt` timestamp instead of stamping the
  sync request time, preventing closed-browser worker windows from being reset by opening the app.

### Fixed - Closed-browser push can catch Binance touches between cron runs (2026-07-01)
- Server-side push evaluation now fetches the latest 10 Binance one-minute
  candles for crypto symbols and aggregates high/low from each alert's last
  server evaluation time. `above`/`below` and `crossUp`/`crossDown` alerts can
  now trigger when price touches the level between external cron runs. Vercel
  Cron config was removed; use an external scheduler such as cron-job.org for
  `/api/push/evaluate` on plans without Vercel Cron.

### Fixed - Screenshot overlay clipping (2026-07-01)
- `captureChart()` now crops each overlay canvas to the actual Lightweight Charts
  screenshot bounds before compositing. This prevents SMC/drawing/alert overlays
  from spilling outside the captured chart area or appearing heavier/misaligned
  in exported screenshots.
  File: chartRegistry.ts.

### Fixed - Push subscription waits for active service worker (2026-07-01)
- Fixed Firebase push registration failing with
  `Subscription failed - no active Service Worker` after deployment/service
  worker refreshes. The client now waits for `/firebase-messaging-sw.js` to
  activate before requesting an FCM token, and the service worker uses
  `skipWaiting()` / `clients.claim()` during install/activate.

### Changed - Push alert sync uses Firestore in production (2026-07-01)
- `pushAlertStore` now stores FCM tokens and push-enabled alert snapshots in
  Firestore collection `pushAlertDevices` whenever Firebase Admin env is
  configured. The `.data/push-alerts.json` file remains only as a local fallback
  for development without Firebase Admin.

### Added - Phase 6B MT5 bridge plan docs (2026-07-01)
- Added `docs/PHASE6B_MT5_BRIDGE_PLAN.md`, a detailed MT5 bridge implementation
  plan covering topology, protocol, frontend modules, store design, risk
  controls, symbol mapping, milestones, test plan, rollback, and acceptance
  criteria.

### Added - Closed-browser push alert worker (2026-07-01)
- Added server-side token/alert sync plus `/api/push/evaluate`, allowing FCM
  alert notifications to be sent while the browser/app is closed when a Next
  server and push worker/cron are running.
- Added `npm run push-worker`, backed by `scripts/push-alert-worker.mjs`, which
  polls `/api/push/evaluate`. Push alert snapshots are stored in
  `.data/push-alerts.json`.
- Server-side evaluator supports public Binance crypto prices and OANDA /
  TwelveData server credentials for forex/metals/indices. See
  `docs/PHASE6A_PUSH_NOTIFICATIONS.md`.

### Added - Phase 6A Firebase push notifications (2026-07-01)
- Added an optional FCM push notification channel for price alerts. Alert Center
  now supports Push enable/disable, token registration, permission/error states,
  and per-alert Push flags in the edit dialog.
- Added server-side `/api/push/send` FCM dispatch through `firebase-admin` and a
  dynamic `/firebase-messaging-sw.js` route that injects public Firebase config
  without hardcoding it into `public`.
- Push delivery is failure-safe: alert history, toast, sound, and browser
  notifications continue even when Firebase env, permission, token registration,
  or send fails. Full setup/test docs: `docs/PHASE6A_PUSH_NOTIFICATIONS.md`.
  Files: alertStore.ts, notificationStore.ts, notify.ts, push.ts,
  usePushNotifications.ts, AlertCenter.tsx, AlertEditDialog.tsx.

### Fixed - Alert-line drag still jumped the view near the current price (2026-07-01)
- Follow-up: freezing `handleScroll`/`handleScale`/`autoScale` via
  `chart.applyOptions` was not sufficient. Root cause matches the earlier
  position-tool "view jump" fix: the alert canvas is `pointerEvents:"none"`, so
  the *native* mousedown/mousemove/wheel/touch events the browser dispatches
  alongside pointer events fall straight through to lightweight-charts' own
  canvas underneath and still drive its internal pan/rescale, regardless of the
  applyOptions flags. Added the same document-level capture-phase blocker used
  by `DrawingInteractionManager` — swallows those events for the duration of
  the alert drag so they never reach LWC.
  File: AlertOverlay.tsx.

### Fixed - Chart view jumped while dragging an alert line near the price (2026-07-01)
- Dragging an interactive alert line froze pan/zoom but not the right price
  scale's auto-scaling, so each forming-bar tick re-fit the price range and the
  whole view jumped under the cursor — worst near the current price where the
  live bar moves. The drag now also sets `autoScale: false` on the right price
  scale and restores the prior mode on pointer-up (restoring to the same range
  doesn't move the view). Also disabled the leftover per-tick `ALERT_DEBUG`
  console logging.
  File: AlertOverlay.tsx.

### Fixed - Position stop zones overlapping volume pane (2026-07-01)
- Long/Short position rendering is now clipped to the price pane above the
  volume overlay. Far-away SL/TP levels still show their line and label at the
  nearest visible price-pane edge, but fills, borders, guides, labels, selection
  outlines, and handles no longer draw over the volume bars.
  File: PositionTool.ts.

### Fixed - Position SL labels and side normalization (2026-07-01)
- Stop/target labels on Long/Short position drawings are now clamped inside the
  chart viewport, so an SL near or outside the visible bottom edge no longer
  renders as a clipped chip over the lower pane.
- Editing Entry price now preserves the existing TP/SL distances on the correct
  side for the position direction. Editing Profit/Stop price from the Inputs tab
  normalizes the entered price to the correct side of Entry for Long vs Short,
  preventing inverted green/red zones after changing SL.
  Files: PositionSettingsDialog.tsx, PositionTool.ts.

### Changed - Long/Short Position settings UI parity (2026-07-01)
- Rebuilt the Long/Short Position settings dialog to match TradingView's
  Inputs/Style/Visibility layout from the user reference. Inputs now use compact
  TradingView-like fields and selectors, including Default account currency and
  Default QTY precision.
- Added Style controls for line style/width, stop color, target color, label
  text color/font size, Price labels, Stats multi-select, Compact stats mode,
  and Always show stats.
- `PositionTool` now applies those settings on the canvas: custom line style,
  target/stop colors, configurable label font/text color, percent/ticks/RR/amount
  stats, compact labels, and always-visible stats. Shared label chips now accept
  font size and text color.
- New long/short drawings default to the reference workflow values: account
  `1000`, risk `25%`, lot size `1`, leverage `10000`, Default currency,
  visible price labels, default target/stop/text colors, and percent stats.
  Files: PositionSettingsDialog.tsx, PositionTool.ts, shared.ts, chartStore.ts,
  types/drawing.ts.

### Fixed - Position counted TP/SL before the entry was ever filled (2026-07-01)
- The TP/SL detector evaluated levels from the entry time even if price never
  traded through the entry. A long limit placed below market that first spiked
  UP to the target (without retracing to the entry) was wrongly marked a
  take-profit, even though the order was never filled — and the later crash that
  filled the entry and hit the stop was ignored. Now `detectPositionHit` models
  the order in two phases: (1) it stays *pending* until a bar's range straddles
  the entry (market fill on the entry bar, or a later limit fill), then (2)
  evaluates TP/SL from the fill onward (stop-before-target on ambiguous bars).
  The renderer and the `DrawingLayer` candle subscription now share this single
  detector, so they can never diverge; the old duplicated scan + live-price
  fallback in `DrawingLayer` were removed.
  Files: PositionTool.ts (new exported `detectPositionHit`), DrawingLayer.tsx.

### Fixed - Stale persisted TP hit never corrected to SL (2026-07-01)
- Follow-up to the stop-first fix below: a position whose `tradeStatus` was
  saved as `tp_hit` by the OLD logic stayed wrong forever, because both the
  renderer and the candle subscription **skipped re-checking any position that
  already had a hit status**. Now the candle data is the single source of truth:
  `PositionTool.render` re-derives the outcome via `findHitCandle` on every paint
  (overriding stale persisted status; persisted value used only as a fallback
  when no candles are loaded), and the `DrawingLayer` subscription re-detects
  even resolved positions and rewrites the store only when the value changes
  (clearing it if nothing is hit). Existing wrong positions self-correct on the
  next repaint — no need to re-place them.
  Files: PositionTool.ts, DrawingLayer.tsx.

### Fixed - SL hit lost to TP when one bar pierces both levels (2026-07-01)
- The TP/SL hit scan checked the target before the stop within a single bar, so
  a wide bar that pierced both levels was reported as a take-profit hit even
  though the outcome is ambiguous. Now the stop is evaluated first in all three
  detection sites, so an ambiguous bar conservatively resolves to a stop hit
  (TradingView / standard backtest convention); chronological order across
  separate bars is unchanged.
  Files: PositionTool.ts (`findHitCandle`), DrawingLayer.tsx (candle scan + live
  price fallback).

### Fixed - Chart screenshot failed to save / errored (2026-07-01)
- The download anchor was never attached to the DOM (Firefox/strict browsers
  ignore `click()` on a detached anchor) and `URL.revokeObjectURL` ran
  synchronously right after `click()`, which can abort the download. The anchor
  is now appended/removed around the click and the object URL is revoked after a
  delay. `screenshot()` also wraps `captureChart()` in try/catch and logs.
- `captureChart` now wraps the final `shot.toBlob` (it was outside the
  compositing try) and retries with a clean chart-only screenshot if it throws,
  so a tainted/oversized composite can't reject the whole capture.
  Files: TopToolbar.tsx, chartRegistry.ts.

### Fixed - TP/SL hit status overridden by live price after reversal (2026-06-30)
- When SL was hit first but price later reversed and reached TP, the renderer
  showed both zones as bright and both labels displayed HIT simultaneously.
  Root cause: reachedTarget/reachedStop (live-price) had equal priority to
  isTpHit/isSlHit (persisted) via ||. Reordered ternaries so confirmed hit
  status takes absolute priority. Label HIT badges now only reflect confirmed
  hits, never live price.
  File: PositionTool.ts.

### Changed - Position tool visual parity with TradingView (2026-06-30)
- Replaced alpha-blended bright teal/red fills (`#26a69a` / `#ef5350`) with
  TradingView's pre-mixed dark palette: profit fill `#0E2B26`, loss fill
  `#3C171A`. This avoids stacking alpha every frame and produces the correct
  subtle tint on both dark and light charts.
- Entry line changed from gray `#b2b5be` to teal `#089981` (TradingView's
  entry line colour). TP dashed line now `#089981`, SL dashed line `#F23645`.
- Removed the 2 px glow outline on TP/SL hit zones — TradingView indicates
  hits via label badges (`✓ HIT` / `✕ HIT`) and fill alpha changes only.
- Fills aligned to integer pixels (`Math.round`) and lines offset by 0.5 px
  for odd-integer widths to eliminate canvas anti-alias blur.
- Default line width reduced from 1.5 to 1 px (user-adjustable via
  PositionSettingsDialog still respected).
- Centralised all position colours in an exported `POSITION_COLORS` constant
  at the top of `PositionTool.ts`.
- Removed dead `BULL`/`BEAR` constants from `drawingRenderer.ts`.
- TP/SL/RR labels right-aligned at the box right edge with pre-measured text
  widths instead of the previous hardcoded `midX - 60` centre guess.
- Added TradingView-style dashed selection outline (`#9598a1`, 4 px padding)
  around the entire position when selected.
- Label chip background opacity increased from 0.85 to 0.92 for closer
  TradingView match (new optional `bgAlpha` param on shared `chip()` helper).
- Pixel-aligned the hit-overlay dashed diagonal trajectory line.
- Added 1 px dashed borders on profit/loss rectangles (alpha 0.18).
- Added pre-hit diagonal guide lines (alpha 0.12) from entry right edge to
  TP/SL levels, visible even before a hit occurs.
- Changed TP/SL dash pattern from [5,3] to [4,4] (TradingView ~4 on/4 off).
- Compacted label chips: height 18 to 15 px, horizontal padding 5 to 3 px,
  border radius 4 to 2. Labels now sit ON their respective lines.
- Hit icon spacing reduced from double to single space.
- Added optional weight param to canvasFont(); chip text now weight 500.
- Fixed render order: fills, borders, lines, guides, labels, selection.
  Files: chart/drawing/tools/plugins/PositionTool.ts,
  chart/drawing/tools/plugins/shared.ts,
  chart/drawing/drawingRenderer.ts,
  chart/PositionSettingsDialog.tsx.

### Fixed — Canvas text ignored font size / bold / italic (2026-06-30)
- Changing a text/emoji or rectangle-text object's **font size, Bold or Italic**
  had no visible effect. Root cause: canvas `ctx.font` cannot resolve CSS custom
  properties — `"28px var(--font-sans)"` is an unparseable font string, so the
  whole assignment was silently ignored and the context kept its previous/default
  font. Size + bold + italic therefore never applied.
- Added `fontFamily()` (resolves `--font-sans` once, cached) and `canvasFont(size,
  {bold, italic})` in `plugins/shared.ts`; `TextTool`, `RectangleTool`, `EmojiTool`
  and `chip()` now build valid font strings through it (emoji also honours
  `fontSize`). `SmcLayer` / `ReplaySelectionLayer` label fonts switched to a concrete
  family for the same reason.
  Files: chart/drawing/tools/plugins/{shared,TextTool,RectangleTool,EmojiTool}.ts,
  smc/SmcLayer.tsx, replay/ReplaySelectionLayer.tsx.

### Changed — ObjectSettingsDialog redesigned for TradingView parity (2026-06-30)
- Reworked the generic settings dialog to match TradingView's object dialog
  (user-reported mismatch). Tabs are now **Style · Text · Coordinates · Visibility**
  with a **Template ▼ · Cancel · Ok** footer; edits apply **live for preview** and
  **Cancel reverts** to the snapshot captured on open (full revert, including fields
  added during editing), **Ok** commits.
- **Style tab (rectangle):** _Extend_ (none/left/right/both), _Border_ (colour swatch
  + width/style line widget), _Middle line_ (checkbox + colour + style), _Background_
  (checkbox + colour swatch with an opacity slider). Other shapes show Border +
  Background; lines show a single Line widget.
- **Text tab (rectangle + text/emoji):** colour swatch, font-size select, **Bold** /
  **Italic** toggles, an "Add text" textarea, and (rectangle) vertical + horizontal
  **Text alignment** dropdowns.
- **Rendering wired (not fake UI):** new `Drawing` fields `bold`, `italic`, `textColor`,
  `textHAlign`, `textVAlign`, `extend`, `showMiddleLine`, `middleLineColor`,
  `middleLineStyle`. `RectangleTool` now draws the extension, the middle line, and
  inner aligned/bold/italic text; `TextTool` honours bold/italic + `textColor`. All
  new fields are in `drawingsHash()` (immediate repaint) and `TEMPLATE_STYLE_KEYS`
  (templates capture them).
  Files: chart/ObjectSettingsDialog.tsx, chart/drawing/tools/plugins/RectangleTool.ts,
  chart/drawing/tools/plugins/TextTool.ts, chart/drawing/renderer/CanvasRenderer.ts,
  types/drawing.ts, store/chartStore.ts.

### Added — Drawing toolbar Settings (hexagon) + Style Templates (2026-06-30)
- **⬡ Settings (every object):** the floating `DrawingSettingsToolbar` now shows a
  hexagon settings button for **all** drawings (was previously only the long/short
  gear). New `ObjectSettingsDialog` opens for non-position tools with tabs picked
  by family — line/shape → _Style · Coordinates · Visibility_, text/emoji → _Style ·
  Visibility_. Style tab: colour, line width, line style, and (shapes) fill + opacity;
  update 2026-07-04: standalone Text now uses _Text · Visibility_ to match the
  current TradingView text-object settings dialog.
  Coordinates tab: editable price + date/time per point; Visibility: show/hide on
  chart. The long/short `PositionSettingsDialog` is untouched (still wins for
  positions, so the two dialogs never collide). Plan §1.
- **▦ Templates (style presets):** a templates button saves the selected object's
  style as a named, **global**, family-scoped preset and re-applies it to another
  object of the same family (style-only — never points/id, so a template can't move
  or duplicate objects). New `DrawingTemplate` type + `drawingTemplatesAtom` /
  `saveTemplateAtom` / `applyTemplateAtom` / `deleteTemplateAtom`, persisted via
  `localStore` under `drawingTemplates` and hydrated in `hydrateAtom`. Plan §2.
- **Repaint correctness:** `CanvasRenderer.drawingsHash()` now folds in the style
  fields (`color`, `lineWidth`, `lineStyle`, `fillColor`, `opacity`, `showLabels`,
  `visible`) so toolbar / dialog / template edits repaint immediately instead of
  waiting for the next pan/zoom. Cross-cutting note in the plan.
- **Anchor (plan §3) intentionally deferred** — it needs viewport dimensions threaded
  through the hit-test/drag pipeline (adapters only receive scalar projectors), a high
  blast radius for marginal value; documented in `DRAWING_TOOLBAR_PLAN.md`. No dead
  button was added.
  Files: chart/ObjectSettingsDialog.tsx (new), chart/PositionSettingsDialog.tsx
  (export shared NumberField/Row/SectionTitle), chart/DrawingSettingsToolbar.tsx,
  store/chartStore.ts, types/drawing.ts, components/Terminal.tsx,
  chart/drawing/renderer/CanvasRenderer.ts.

### Added — Drawing toolbar "⋯ More" overflow menu (2026-06-30)
- Added a `⋯` button to the floating `DrawingSettingsToolbar` that opens the same
  action list as the right-click menu (Settings, Clone, Lock/Unlock, Show/Hide,
  Bring to Front, Send to Back, Delete) — TradingView object-toolbar parity
  (plan §4 in `docs/DRAWING_TOOLBAR_PLAN.md`).
- Extracted a single source of truth, `useDrawingActions(drawing, onAfter)`, now
  shared by both `DrawingContextMenu` and the toolbar popover (no duplicated menu
  code). The context menu also gains a "Settings" entry.
  Files: chart/drawing/useDrawingActions.tsx (new), chart/DrawingContextMenu.tsx,
  chart/DrawingSettingsToolbar.tsx.

### Fixed — Screenshot now includes drawings & positions (2026-06-29)
- The chart screenshot only contained candles/axes — drawing tools, long/short
  positions and SMC overlays were missing. Cause: `IChartApi.takeScreenshot()`
  renders only lightweight-charts' own canvases, but those overlays live on
  separate `<canvas>` elements stacked over the chart.
- `captureChart` now composites every overlay canvas onto the base screenshot at
  its on-screen position (scaled to the screenshot's pixel resolution, drawn in
  ascending z-index order). Falls back to the chart-only shot if compositing
  throws. Covers both the toolbar screenshot button and the journal capture.
- Note: `chartElement()` returns LWC's own `div.tv-lightweight-charts` (a child
  of the createChart container); the overlays are siblings one level higher, so
  the implementation walks up ancestors until it finds the scope that actually
  contains the non-LWC canvases.
  Files: chart/chartRegistry.ts.

### Fixed — Can't finish a freeform draw (Path / Polyline) (2026-06-29)
- Double-clicking never finished a Path/Polyline: the finish check relied on
  `PointerEvent.detail >= 2`, but `detail` is 0 on `pointerdown` in most
  browsers, so the second click just dropped another point.
- Now double-click is detected manually (a second primary press within 350ms and
  <6px of the previous), which commits the in-progress freeform draw. Right-click
  still finishes via the contextmenu handler, and non-primary mouse buttons no
  longer drop a stray point first (`hD` ignores `button > 0`).
  Files: chart/drawing/interaction/DrawingInteractionManager.ts.

### Fixed — Path tool now matches TradingView (open + arrowhead) (2026-06-29)
- The Path tool was rendering a **closed, filled polygon**. TradingView's Path is
  a series of connected straight segments that is **open** (never closed/filled)
  with a **single arrowhead at the final point**, aimed along the last segment.
- Rewrote `PathTool.render`: stroke the open polyline, drop `closePath`/fill, and
  draw a filled triangular arrowhead at the terminal point (size scales with line
  width). Added a reusable `arrowHead()` helper in `shared.ts`.
- Hit-testing now also covers the segment bodies (via `distToSegment`), so the
  path line itself is grabbable/movable, not just its vertices.
  Files: chart/drawing/tools/plugins/PathTool.ts, chart/drawing/tools/plugins/shared.ts.

### Fixed — Position box "grows / pins to SL bar" while dragging (2026-06-29)
- When dragging a long/short position *fast* and the live geometry crossed its
  own stop/target, the box suddenly **enlarged and looked pinned at the SL/TP
  candle** mid-drag. Cause: on drag start `handleDown` clears `tradeStatus` +
  `hitTime`, so `PositionTool.render` took the fresh-detect branch every frame;
  the moment `findHitCandle` matched it extended the box's right edge (`geo.xR`)
  to the hit candle.
- Fix: the renderer now marks the live-drag clone with a transient `_dragging`
  flag (set in `CanvasRenderer` when applying `livePoints`), and `PositionTool`
  skips the TP/SL hit-freeze entirely while `_dragging` is set. The freeze is
  re-evaluated normally once the drag commits (the box snaps to the stop-out bar
  only after release, as intended). `_dragging` is render-only, never persisted.
  Files: types/drawing.ts (+`_dragging`), chart/drawing/renderer/CanvasRenderer.ts,
  chart/drawing/tools/plugins/PositionTool.ts.

### Fixed — Residual "view jump" when dragging a position tool fast (2026-06-29)
- Follow-up to the trendline/alert fix below. Dragging or resizing an existing
  drawing (notably the long/short **position tool**, especially within a dense
  candle cluster, and most visibly when dragging right→left which reveals
  history) *fast* still jumped/zoomed the view.
- **Real root cause**: lightweight-charts pans/scales off **mouse events**
  (`mousedown`/`mousemove`), but the interaction manager only ever stopped
  *pointer* events (`pointerdown`). Because the drawing canvas is
  `pointerEvents:"none"`, the raw mouse events flowed straight through to the
  chart underneath. The option-only freeze (`handleScroll`/`handleScale → false`)
  was a band-aid that raced against the first leaked move.
- **Fix**: while a body-move / handle-resize drag is active, swallow the raw
  `mousedown`/`mousemove`/`wheel`/`touchstart`/`touchmove` events in the
  capture phase so they never reach LWC's handlers at all. Gated by a
  synchronous `dragActiveRef` set on pointerdown and cleared on release
  (pointerup / pointerleave / reset). The chart pan/zoom option-freeze
  (`freezeChart(busy)`, threaded from `DrawingLayer`) is kept as a second line
  of defence.
  Files: chart/DrawingLayer.tsx, chart/drawing/interaction/DrawingInteractionManager.ts.

### Added — Replay "Select Bar" feature (TradingView parity) (2026-06-29)
- Added a **Select Bar** button to the replay transport controls that enters a
  dedicated re-select mode while replay is already active. Matches TradingView's
  Bar Replay → Select Bar behaviour.
  - **State machine**: New `reSelectingAtom` boolean creates a 5th replay state
    (`ReSelecting`) — replay remains armed, playback is auto-paused, cursor/anchor
    unchanged during hover.
  - **Transient preview**: Hover data stored in refs (`hoverIdxRef`, `dirtyRef`),
    never React state. Mouse move triggers only a lightweight canvas repaint — zero
    store updates, zero React re-renders, zero candle rebuilds.
  - **Snap-to-candle**: Binary search (`indexAtOrBefore`) snaps to existing candles
    only, never empty pixel positions. Shows vertical guide line + date label chip +
    shaded "future" region (orange tint to distinguish from initial selection).
  - **Click confirms**: Moves replay `anchor` + `cursor` to the chosen bar, rebuilds
    visible candles. Remains paused (TradingView does NOT auto-play).
  - **Cancel**: ESC, Right-click, or pressing Select Bar again cancels without
    changing replay position. Repeatable unlimited times.
  - **Full candle access**: During re-select the overlay reads the FULL candle list
    from `candlesAtom`, so the user can pick any bar including "future" ones past
    the current cursor.
  Files: store/replayStore.ts (+`reSelectingAtom`, `beginReSelectAtom`,
  `cancelReSelectAtom`, `confirmReSelectAtom`), components/replay/ReplayControls.tsx
  (+Select Bar button + re-select UI), components/replay/ReplaySelectionLayer.tsx
  (ref-based hover, dual-mode draw, right-click cancel), hooks/useHotkeys.ts
  (ESC priority: reSelect > select > drawing), components/toolbar/TopToolbar.tsx
  (reSelect toggle + Cancel select label).

### Fixed — Chart "view jump" when dragging a trendline / alert fast (2026-06-29)
- Dragging a drawing (e.g. trendline) or an alert line quickly made the chart
  pan/scroll ("view jump"). Cause: `handleScroll.pressedMouseMove` is on, and on
  a fast drag the pointer/mouse events leak through to the chart's pan handler
  (the drawing canvas is `pointerEvents:none` and the manager can't use pointer
  capture). Fix: **freeze the chart's pan & zoom for the duration of the drag**
  (`handleScroll`/`handleScale` → false) and restore on release.
  - `DrawingLayer`: toggled whenever the interaction machine is not `Idle`
    (covers create, move, and resize).
  - `AlertOverlay`: toggled around the alert-line drag.
  Files: chart/DrawingLayer.tsx, chart/AlertOverlay.tsx.

### Added — Favorites quick-access bar (2026-06-29)
- Starred drawing tools now show as a **quick-access bar** at the top of the
  `DrawingToolbar` (above the tool groups, with a brand-coloured divider). Each
  favorite is a one-click tool button; **right-click removes** it. Driven by the
  same persisted `tv:favTools` set as the flyout stars, so the two stay in sync.
  A module-level `TOOL_BY_ID` lookup resolves icons/labels. File:
  toolbar/DrawingToolbar.tsx.

### Added — Shapes (rectangle) group: multi-point engine + TradingView parity (2026-06-29)
Brought the Shapes toolbar group to TradingView parity (UI + function). See
`docs/SHAPES_GROUP_IMPLEMENTATION.md` for the full design/impact write-up.
- **Multi-point drawing engine** (`DrawingInteractionManager`): added an
  additive, opt-in flow for tools with >2 points. Two new optional plugin fields
  (`maxPoints`, `freeform`) in `ToolRegistry`. First click starts, each click
  appends, fixed-count tools auto-commit at `maxPoints`, freeform tools finish on
  double-click / right-click; pointer-move previews to the cursor; Escape/tool
  change cancels. **1-point and 2-point tool paths are unchanged** (low blast
  radius).
- **Fixed previously-broken tools:** `triangle` & `curve` (needed 3 points but
  only ever got 2 → invisible) now work; `polyline` & `path` are true
  multi-segment; `rotatedRect` is now a **real rotated rectangle** (3-point:
  edge + perpendicular width) with 3 draggable handles.
- **New tools:** `arc` (3-point quadratic through a peak) and `doubleCurve`
  (4-point cubic S-curve). Added to the `DrawingTool` union + `DRAWING_TOOLS`.
- **Toolbar flyout** (`DrawingToolbar`): section headers ("SHAPES"), favorite
  **stars** persisted in `localStorage` (`tv:favTools`), hotkey labels, and the
  Shapes group reordered to TradingView's full SHAPES list (Rectangle, Rotated
  rectangle, Path, Circle, Ellipse, Polyline, Triangle, Arc, Curve, Double
  curve). Brush moved to its own "Brushes" group.
- `HitTestEngine` target union extended with `p3` (4th handle for double curve).
- Deferred (documented): Brushes/Highlighter & Arrows sections; a favorites
  quick-access bar.

### Added — Text font-size control (TradingView-style) (2026-06-29)
- Text/emoji annotations gain a `fontSize` property (default 13). The floating
  toolbar shows a font-size button (current size) with a size-picker popover
  (10–40px), matching TradingView's "16" control. `TextTool` renders at the chosen
  size and scales its hit box / bounding box accordingly; `CanvasRenderer` hashes
  `fontSize` so size changes repaint. Files: types/drawing.ts, chart/drawing/tools/
  plugins/TextTool.ts, chart/drawing/renderer/CanvasRenderer.ts,
  chart/DrawingSettingsToolbar.tsx.

### Changed — Drawing settings toolbar icons match TradingView (2026-06-29)
The floating `DrawingSettingsToolbar` now mirrors TradingView's object toolbar:
- **Line color** uses a **pencil** icon (was a generic palette) with the colored
  underline bar; for text/emoji tools it switches to a **"T"** (text color).
- **Background/fill** uses a **paint-bucket** icon with a colored underline (was a
  plain square swatch).
- **Line width** renders an actual line of the selected thickness next to the
  "Npx" label (was a static dash icon).
File: chart/DrawingSettingsToolbar.tsx.

### Fixed — Long/Short position resizing/disappearing in whitespace (2026-06-29)
Two reported bugs where the position box changed size or vanished when dragged:
1. **Box collapsed/disappeared dragging into whitespace, then snapped larger
   coming back over candles.** Root cause: the `toX` whitespace fallback in
   `DrawingLayer` never extrapolated past the last bar — its extrapolation branch
   only ran for non-last candles (`i + 1 < candles.length`), but the loop hit the
   last candle first and returned that candle's X verbatim. So every whitespace
   time mapped to the last candle's X, pinning the right (and eventually left) edge
   onto it → width collapsed; releasing the pin on the way back → sudden enlarge.
   `toX` now finds the nearest two candles that still project and extrapolates
   linearly with the uniform bar spacing (matching `fromEvent`'s inverse), so the
   box keeps its size everywhere. Fixes all drawings dragged into whitespace, not
   just positions. File: chart/DrawingLayer.tsx.
2. **Entry line is now an independent draggable handle** (TradingView parity).
   Previously only the target/stop handles were grabbable; the entry could only be
   moved by dragging the whole body. Added a `p0` anchor at the entry/left edge —
   dragging it adjusts the entry price only (left-edge time fixed, box width kept).
   Anchor hits dominate body hits, so the small entry dot resizes while the rest of
   the entry line still moves the box. Files: chart/drawing/tools/plugins/
   PositionTool.ts, chart/drawing/hittest/HitTestEngine.ts (added `"p0"` target).

### Fixed — Position/drawing-tool bug pass (2026-06-28)
Four reported bugs around the Long/Short position tool and drawing tools:
1. **Settings toolbar was hard-pinned next to the drawing.** The floating
   `DrawingSettingsToolbar` projected the selection's points and floated directly
   above them. It is now **draggable** — a `GripVertical` handle lets the user move
   it anywhere on the chart; the position is remembered (only clamped into view)
   until the selection clears. Files: chart/DrawingSettingsToolbar.tsx.
2. **Settings toolbar now defaults to the TOP-CENTRE of the chart** (TradingView's
   floating object toolbar) regardless of where the drawing was placed, instead of
   hugging the object. Auto-positions to top-centre on select; user drags override.
   File: chart/DrawingSettingsToolbar.tsx.
3. **TP/SL zones now highlight when price reaches them.** `PositionTool` reads the
   latest price from `candlesAtom` and, direction-agnostically (Long & Short),
   brightens the profit zone when the target is reached and the risk zone when the
   stop is reached (stronger fill + glow outline + "✓ HIT" / "✕ HIT" on the label).
   `DrawingLayer` adds a **non-React** `candlesAtom` subscription that force-repaints
   the canvas on each tick *only when a long/short tool is present* (so idle charts
   stay cheap and the per-tick React-render optimisation is preserved). `RenderLoop.
   markDirty` now accepts an optional `force` flag. Files: chart/drawing/tools/
   plugins/PositionTool.ts, chart/DrawingLayer.tsx, chart/drawing/renderer/CanvasRenderer.ts.
4. **Rectangle (and any tool) dragged smoothly into chart whitespace.** Dragging
   stalled the instant the pointer left the data range because
   `timeScale().coordinateToTime()` returns `null` past the last bar — common when
   placing supply/demand rectangles at the right edge. `DrawingLayer.fromEvent` now
   falls back to extrapolating the time from the fractional logical index and the
   bar interval (mirroring how `timeToCoordinate` maps future times), so drags stay
   smooth everywhere. File: chart/DrawingLayer.tsx.

### Fixed — Single-click tools kept duplicating instead of selecting (2026-06-28)
- Horizontal / Horizontal-ray / Vertical / Cross / Info line / Text / Emoji stayed armed
  after placing one object, so clicking the placed object spawned another endlessly instead
  of selecting it. Now every tool returns to the cursor after one placement (TradingView
  behaviour) — the new object is auto-selected and immediately drag-and-droppable.
  Removed `SINGLE_CLICK_TOOLS`; `addDrawingAtom` always switches to `cursor`.
  File: store/chartStore.ts.

### Added — Position tool settings dialog (TradingView-style) (2026-06-28)
- New `PositionSettingsDialog.tsx` — modal with Inputs / Style / Visibility tabs for the
  Long/Short position tool, opened from a gear button on the floating drawing toolbar.
- Inputs: Account size + currency, Lot size, Risk (% or amount), Entry price, Leverage,
  Profit level (Ticks + Price), Stop level (Ticks + Price), QTY precision — plus a live
  computed summary (Quantity, Risk, Profit, Risk/Reward). Editing prices moves the
  corresponding point; editing Ticks recomputes price from the inferred min-tick on the
  correct side for long/short. Changes apply live.
- Style: line width + zone opacity. Visibility: show/hide on-chart labels.
- `Drawing` gained position fields: `accountSize`, `accountCurrency`, `lotSize`,
  `riskValue`, `riskUnit`, `leverage`, `qtyPrecision`, `showLabels`.
- `PositionTool` render now honours `opacity` (zones), `showLabels`, and prints Qty +
  profit/risk money amounts on the labels when account/risk are set.
- `chartStore` adds `editingDrawingIdAtom` / `setEditingDrawingAtom`; dialog mounted in
  `Terminal`; Escape is guarded in `useHotkeys` so it closes the dialog without deselecting.
  Files: chart/PositionSettingsDialog.tsx (NEW), chart/DrawingSettingsToolbar.tsx,
  chart/drawing/tools/plugins/PositionTool.ts, store/chartStore.ts, types/drawing.ts,
  Terminal.tsx, hooks/useHotkeys.ts.

### Changed — Long/Short position tool rebuilt TradingView-style (2026-06-28)
- The old position tools defaulted `stop`/`target` to `entry`, so the box was invisible and
  there was no way to set risk/reward. Rebuilt as a points-based 3-point box that works with
  the standard drag engine: points[0]=entry, points[1]={rightEdge,target}, points[2]={rightEdge,stop}.
- `chartStore.addDrawingAtom` auto-initialises a single click into a full box — entry at the
  click, target/stop at ±1%×(2:1 R/R) defaults, ~20-bar width derived from the candle interval.
- New `PositionTool.ts` (replaces `LongPositionTool.ts` + `ShortPositionTool.ts`): green profit
  zone (entry→target), red risk zone (entry→stop), entry/target/stop lines, and labels for
  entry / target (+%) / stop (+%) / Risk-Reward ratio. Direction-agnostic renderer shared by
  long & short.
- Draggable handles: target ("p1") and stop ("p2") set their price + the right-edge time;
  dragging the body/entry line moves the whole box. Long/Short now return to the cursor after
  one click (removed from `SINGLE_CLICK_TOOLS`) so handles are immediately adjustable.
  Files: drawing/tools/plugins/PositionTool.ts (NEW), drawing/tools/adapters.ts, store/chartStore.ts;
  removed drawing/tools/plugins/{LongPositionTool,ShortPositionTool}.ts.

### Fixed — Phantom drawing created when picking a tool from the flyout (2026-06-28)
- With an armed single-click tool (e.g. Horizontal ray, which stays active after use),
  clicking a tool in the left toolbar's flyout — which overlays the chart — fired the
  document-capture `pointerdown` first and created a phantom drawing under the menu before
  the button's onClick switched tools. Symptom: "select Cursor → a horizontal ray appears".
- `isOverDrawingUI` now also matches `[data-chart-ui]`; the toolbar flyout (backdrop + menu)
  is tagged with it, so clicks there no longer reach the chart drawing handler.
- Switching the active tool now cancels any in-progress multi-point draw (resets the
  interaction machine) so a half-placed anchor can't bleed into the next tool.
  Files: drawing/interaction/DrawingInteractionManager.ts, toolbar/DrawingToolbar.tsx.

### Added — Floating drawing settings toolbar (2026-06-28)
- Selecting any drawing on the chart now pops a **TradingView-style floating toolbar**
  above it (`DrawingSettingsToolbar.tsx`) for inline editing — no separate dialog needed.
- Controls: stroke colour (palette + custom picker), fill colour (shapes only, with
  "No fill"), line width (1–4px), line style (solid / dashed / dotted), clone, lock/unlock,
  delete. Each control writes via `updateDrawingAtom` / store actions; changes persist.
- Auto-positions above the selection's projected anchor points (falls back below when
  there's no room) and follows the drawing on pan / zoom / resize via `ChartContext.version`.
- `DrawingInteractionManager` now ignores pointer events that originate on the toolbar
  (`isOverDrawingUI` / `[data-drawing-toolbar]`) so clicking a control no longer deselects
  the drawing or starts a drag.
  Files: chart/DrawingSettingsToolbar.tsx (NEW), chart/DrawingLayer.tsx,
  drawing/interaction/DrawingInteractionManager.ts.

### Added — Trend Angle tool + TradingView-style line suite parity (2026-06-28)
- **New `trendAngle` drawing tool** — two-point trend line that always renders the
  visual angle (degrees) between the line and a horizontal baseline, drawn with a
  dashed reference baseline + sweep arc + degree chip at the first anchor. Mirrors
  TradingView's "Trend angle" tool. Files: drawing/tools/plugins/TrendAngleTool.ts (NEW),
  drawing/tools/adapters.ts, types/drawing.ts (`trendAngle` added to `DrawingTool` +
  `DRAWING_TOOLS`).
- **TrendLine stats chip** — the basic trend line now shows a TradingView-style label
  (price change, % change, angle°) while drawing (`__pending`) and when selected.
  File: drawing/tools/plugins/TrendLineTool.ts.
- **Shared helpers** `angleDeg()` + `angleArc()` added to drawing/tools/plugins/shared.ts.
- **Toolbar LINES group** consolidated to match TradingView's "LINES" menu: Trend line,
  Ray, Info line, Extended line, Trend angle, Horizontal line, Horizontal ray, Vertical
  line, Cross line, Channel — with inline hotkey labels. The separate "horizontals"
  group was merged in. File: components/toolbar/DrawingToolbar.tsx.
- **Hotkeys** Alt+T (trend line), Alt+H (horizontal), Alt+J (horizontal ray),
  Alt+V (vertical), Alt+C (cross line). File: hooks/useHotkeys.ts.

### Fixed — InfoLine tool drag not smooth during rubber-band preview (2026-06-27)
- InfoLine's price/percentage chip label is now skipped during rubber-band preview
  (`id === "__pending"`), matching TrendLine smoothness. Chip renders only after
  the drawing is placed.
- Replaced native `g.roundRect()` in `chip()` with cross-browser `arcTo` path.
  Files: drawing/tools/plugins/InfoLineTool.ts, drawing/tools/plugins/shared.ts.
- Text tool now opens an inline `<input>` on the chart at the click position
  instead of `window.prompt()`. TradingView-style: click → type → Enter/Escape.
- Empty placeholder drawing created without auto-selection to avoid the handle
  circle while typing. On save, placeholder replaced with fresh drawing.
- `TextTool` plugin: removed selection handle circle (text annotations don't
  show handles in TradingView).
- `CanvasRenderer.drawingsHash`: now includes `d.text` so text-only updates
  invalidate the render memo.
- `DrawingInteractionManager`: added optional `onTextPlace` callback for
  inline editing; falls back to `window.prompt()` when not provided.
  Files: drawing/TextEditor.tsx (NEW), drawing/tools/plugins/TextTool.ts,
  drawing/renderer/CanvasRenderer.ts, drawing/interaction/DrawingInteractionManager.ts,
  chart/DrawingLayer.tsx.
- New `AlertLines` component using lightweight-charts' built-in `createPriceLine` API
  instead of custom canvas overlay. This guarantees alert lines are always visible
  immediately after creation — same mechanism as `TradeLevels` entry/SL/TP lines.
- Lines reposition automatically on zoom/pan (no recreate needed).
- Shows right-axis label with alert symbol, condition, and target price.
- Dual-layer design: `AlertLines` for visibility, `AlertOverlay` for interaction.
  Files: chart/AlertLines.tsx, chart/ChartArea.tsx, chart/AlertOverlay.tsx.

### Fixed — Alert trendline not appearing on chart after creation (2026-06-27)
- Creating an alert via right-click context menu saved the alert but showed no
  horizontal line on the chart. Two root causes:
  1. `AlertOverlay`'s `draw` callback depended on `symbolAlerts` (new array every
     render via `.filter()`), causing perpetual `useCallback` recreation and rAF
     cancellation. Refactored to read data from refs (`alertsRef`, `symbolRef`).
  2. `useAlertEngine` used a `prev` price recorded BEFORE the alert existed for
     cross detection, causing spurious immediate `crossUp`/`crossDown` triggers
     that moved the alert to `triggeredAlerts` before the user saw the line.
     Added `seenAlertIds` first-evaluation gate.
  Files: chart/AlertOverlay.tsx, hooks/useAlertEngine.ts.

### Fixed — Alert trendline delete button not working (2026-06-27)
- Delete (X) button and Delete/Backspace key had three issues:
  1. Click-outside deselect handler fired on hit strips + delete button because
     they were moved outside `containerRef`. Added `data-alert-strip` /
     `data-alert-delete` attributes and `e.stopPropagation()` to prevent this.
  2. Delete button was inside `pointer-events:none` container → moved outside
     with `z-index:50`.
  3. Native `pointermove`/`pointerup` listeners could interfere with click
     events → removed `onPointerDown` from delete button.
  Files: chart/AlertOverlay.tsx.

### Fixed — Alert lines disappearing on chart zoom (2026-06-27)
- `AlertLines` effect depended on `ctx` (which changes on every zoom/pan via
  `ctx.version`), causing all native price lines to be removed and recreated
  on every zoom step. Moved `candleSeries` to a stable `seriesRef` so the effect
  only runs when alert data actually changes — native lines reposition
  automatically with the price scale.
  Files: chart/AlertLines.tsx.

### Added — Chart right-click: Reset view / Remove drawings / Remove indicators (2026-06-27)
- Added the three TradingView chart context-menu actions:
  - **Reset chart view** — `chartRegistry.resetChartView()` calls `resetTimeScale()` +
    `scrollToRealTime()` and re-enables right price-scale `autoScale`.
  - **Remove drawings** — `chartStore.clearDrawings()` (existing); disabled when none.
  - **Remove indicators** — new `chartStore.clearIndicators()`; disabled when none.
  - Menu items support a `disabled` state (greyed, non-interactive) like TradingView.
  Files: store/chartStore.ts (clearIndicators), chart/chartRegistry.ts (resetChartView),
  chart/ChartContextMenu.tsx.

### Docs — Refreshed stale drawing-engine architecture docs (2026-06-27)
- Updated the current-architecture drawing docs to match the implemented plugin/adapter
  engine (they described an obsolete `switch(d.tool)` / `drawingHitTest.ts` design):
  - `DRAWING_ENGINE_ARCHITECTURE.md`: rewrote Architecture layers, Data flow, SSOT, and
    Extensibility around `ToolRegistry`/plugins; added the Render loop & repaint contract.
  - `TOOL_REGISTRY.md`: the doc previously said the engine used decentralized switches and
    had no registry — inverted to document the actual `DrawingAdapter` registry.
  - `DRAWING_OBJECT_MODEL.md`: "add a tool" steps now describe writing a plugin + importing
    it in `adapters.ts` (no engine-file edits).
  - `SELECTION_ENGINE.md`: marked multi-select (Shift+click), Ctrl+A, move-multiple, and
    hover as implemented; corrected hit-test path to `hittest/HitTestEngine.ts`.
  - Historical/point-in-time docs (PHASE/MILESTONE/ROADMAP/audits) left as-is by design.

### Fixed — Live rubber-band preview froze while drawing a two-point tool (2026-06-27)
- After the first click of a two-point tool (trend line, etc.), moving the pointer toward
  the second point showed no live preview — the line only appeared on the second click.
  Root cause: the render-loop memo guard tracked the in-progress machine anchors by COUNT
  (`machineAnchorsLen`) only. After the first move the count stops changing (stays 2) while
  the pointer keeps moving, so the guard skipped every subsequent repaint and the preview
  froze. Replaced the count with a signature that includes anchor POSITIONS
  (`machineAnchorsSig`), so the rubber-band tracks the cursor in real time.
  Files: renderer/CanvasRenderer.ts.
  Regression risk: Low. Same memo mechanism, finer-grained key.

### Fixed — Deleted drawing lingered for seconds before disappearing (2026-06-27)
- Deleting a drawing (keyboard/context menu), undo/redo, color change, lock/hide, and
  selection changes updated the store but the canvas only repainted seconds later (on
  the next pan/realtime tick). Root cause: the drawing render loop is dirty-driven
  (`markDirty()`), and only the interaction manager's own transitions + pan/zoom/resize
  triggered it — store mutations that bypass the interaction manager had no repaint
  trigger. Added a `useEffect` in `DrawingLayer` that calls `markDirty()` whenever any
  render-relevant store state changes (`drawings`, selection, hidden, color, active tool).
  Files: DrawingLayer.tsx.
  Regression risk: Low. One coalesced rAF repaint per store change.

### Fixed — Endpoint grab moved the whole line instead of the anchor (2026-06-27)
- Clicking a trend-line endpoint dragged the entire line instead of resizing/rotating
  around the opposite anchor (TradingView grabs the endpoint). Root cause: `fromEvent`
  in `DrawingLayer.tsx` rescaled the pointer X by `timeScale().width() / canvas.width`
  before `coordinateToTime`. But `timeScale().width()` excludes the right price axis,
  so the scaling COMPRESSED every click's X — an error that grows toward the right edge
  (~30–45px on a wide chart). For a near-horizontal line the offset stayed within body
  TOL but exceeded HANDLE_RADIUS from the endpoint, so the body hit won. Now the local X
  maps 1:1 to a time-scale coordinate (`coordinateToTime(lx)`), matching the chart's own
  `onContextMenu` and the unscaled `timeToCoordinate` used for rendering/hit-testing.
  Files: DrawingLayer.tsx.
  Note: prior TOL(8→20) / HANDLE_RADIUS(10→24) bumps were compensating for this same
  coordinate error; left as-is (generous hit zones are fine), but the X bug is now fixed at source.
  Regression risk: Low. Hit-testing now matches the rendered geometry exactly.

### Fixed — Drawings drift off candles when panning the chart (2026-06-27)
- Drawings were not staying pinned to their (time,price) anchors on pan/zoom; they
  appeared frozen at a screen pixel and drifted off their candles (not TradingView-like).
  Two compounding bugs:
  1. `CoordinateCache.nextFrame()` only cleared its time/price→pixel maps when they
     exceeded 100 entries; otherwise it bumped an unused `generation` counter. With a
     few drawings the cache was never cleared, so every frame reused the pixel computed
     on the FIRST frame. Now it clears both maps every frame (cache is frame-local only).
  2. `CanvasRenderer` render loop early-returned via a data-only memo guard (drawing hash
     + canvas size). Neither changes on pan/zoom, so the `markDirty()` fired by
     `subscribeVisibleLogicalRangeChange` was a no-op. Added a `forceNext` flag set by the
     viewport subscription (`markDirty(true)`) that bypasses the guard so the canvas
     repaints — and re-projects — on every pan/zoom/resize frame.
  Files: renderer/CoordinateCache.ts, renderer/CanvasRenderer.ts.
  Root cause: stale per-frame coordinate cache + viewport changes not invalidating the
  render memo. Either alone unpins drawings from candles.
  Regression risk: Low. One repaint per rAF on pan (intended); cache still dedupes within a frame.

### Fixed — Endpoint handles not detected; body hit won instead (2026-06-27)
- Increased HANDLE_RADIUS from 10px to 24px. Handle radius was smaller than
  body tolerance (TOL=20), so clicking near an endpoint always triggered
  body-drag instead of anchor-resize. Now HANDLE_RADIUS > TOL guarantees
  endpoint hits take priority. Also removed debug instrumentation.
  Files: geometry/helpers.ts, DrawingInteractionManager.ts.
  Root cause: HANDLE_RADIUS(10) < TOL(20) caused handle-hit to fail silently.
  Regression risk: None. Larger radius only improves endpoint detection.

### Fixed — Infinite React re-render loop on chart pan (2026-06-27)
- Throttled version-bump callback via requestAnimationFrame. ResizeObserver
  and subscribeVisibleLogicalRangeChange could fire synchronously during
  React renders, creating setVersion → render → bump → setVersion loop.
  rAF coalesces multiple bumps to one per frame, breaking the cycle.
  Files: PriceChart.tsx.
  Root cause: synchronous bump during render triggers cascade.
  Regression risk: Low. Version updates delayed by at most one frame.

### Fixed — Hit-test tolerance too small for line body selection (2026-06-27)
- Increased TOL from 8px to 20px. Users clicking on drawn TrendLines were
  consistently getting MISS because the perpendicular distance (~16.6px)
  exceeded the 8px threshold despite visual alignment. TradingView uses
  12-16px typically; 20px gives comfortable click-target for line bodies.
  Files: geometry/helpers.ts.
  Root cause: TOL=8 too small for practical hit-testing.
  Regression risk: None. Larger TOL only affects body hit radius.

### Fixed — pointerEvents:none canvas blocks drag interaction (2026-06-27)
- Removed setPointerCapture from handleDown. Canvas has pointerEvents:none
  CSS which prevents the browser from dispatching captured pointermove/pointerup
  events to any listener. Document-level capture-phase listeners already fire
  for all pointer events without needing pointer capture. Fix enables body drag,
  endpoint resize, and all cursor-mode interactions.
  Files: DrawingInteractionManager.ts.
  Root cause: pointerEvents:none on canvas silences captured events.
  Regression risk: None. releaseCapture silently handles no-capture state.

### Added — Clipboard + polish (2026-06-26)
- Ctrl+C copies selected drawing to in-memory clipboard. Ctrl+V pastes as
  duplicate at same position with new ID. Escape cancels drawing, Delete
  removes selection. Z-order aware hit testing, smooth hover glow, context
  menu hooks already in place. Files: DrawingInteractionManager.ts.
n### Added — Multi-selection with shift-click (2026-06-26)
- Shift-click toggles drawing selection. Multi-drag moves all selected drawings
  by same delta. Anchor editing restricted to primary selection. Delete removes
  all selected. Renderer uses Map-based livePoints for multi-drag. One history
  entry per drawing on mouse up. Files: DrawingInteractionManager.ts,
  CanvasRenderer.ts, DrawingLayer.tsx.
n### Added — TradingView-style hit testing system (2026-06-26)
- Hits now follow TradingView priority: anchor > body > none. Topmost drawing
  (highest zIndex) wins for same priority level, then closest distance.
  HitResult now carries anchorIndex for direct anchor resolution. HitTestEngine
  enriches tool results with anchor indices — tools unchanged. Interaction
  manager uses hit.anchorIndex directly.
  Files: HitTestEngine.ts, DrawingInteractionManager.ts.
n### Added — Universal DrawingAdapter interface (2026-06-26)
- Introduced DrawingAdapter with move(), moveAnchor(), getAnchors(). Every tool
  implements the adapter via polymorphism. registerTool auto-wraps simple tools
  with default implementations derived from existing movePoints. Selection and
  dragging no longer depend on tool type — all interaction dispatches through
  adapter methods. Zero tool files changed.
  Files: ToolRegistry.ts, DrawingInteractionManager.ts, DrawingEngine.ts.
n### Refactored — Separate rendering from interaction (2026-06-26)
- Moved keyboard shortcuts from DrawingLayer into DrawingInteractionManager.
  All interaction (pointer events, keyboard, context menu) consolidated in one
  module. Added hover detection via hitTest on cursor-mode pointermove. Added
  selectedDrawingId to getState closure. DrawingLayer is now pure orchestration.
  CanvasRenderer unchanged (already pure). Regression risk: Low.
  Files: DrawingInteractionManager.ts, DrawingLayer.tsx.
### Removed — Dead code cleanup (2026-06-26)
- Removed unused livePoints field from Machine interface. The renderer reads
  livePointsRef for drag preview; machine.livePoints was set but never consumed.
  No behavioral change. File: DrawingInteractionManager.ts.
  Build: type-check passed, lint passed.
n### Fixed — Drawing engine stabilization (2026-06-26)
- **Ctrl+D duplicate:** DuplicateDrawingCommand generates valid uid internally. chartStore.addDrawing() guards empty IDs. Files: CommandManager.ts, chartStore.ts, DrawingLayer.tsx.
- **Store safety:** addDrawing deep-copies points, generates uid fallback. File: chartStore.ts.
- **Right-click drag:** Added e.button === 0 guard. Right-clicks select without starting drags. File: DrawingInteractionManager.ts.
- **DrawingContextMenu restored:** Moved contextmenu listener to document capture phase. File: DrawingInteractionManager.ts.
- **Pointer capture release:** Explicit releasePointerCapture on drag completion and Escape. File: DrawingInteractionManager.ts.
- **Adapter resolution:** Machine state stores drawingTool from hit.drawing.tool. File: DrawingInteractionManager.ts.
- **Undoable drags:** commitMove wired to handleUp. Files: DrawingLayer.tsx, DrawingInteractionManager.ts.
- **Render loop crash fix:** minPoints guard in CanvasRenderer prevents 15 multi-point tool crashes. File: CanvasRenderer.ts.
- **Drawing cancellation fix:** handleUp reset moved inside MovingDrawing guard. File: DrawingInteractionManager.ts.
- **Hit-test vocabulary:** All 25 tools return canonical p1/p2/body targets. Files: HitTestEngine.ts, 9 plugins.
- **ESLint:** Fixed pre-existing warning in useCommandHistory.ts.
- Build: type-check passed, lint passed. Regression risk: Low.

### Changed — Milestone 3: tool plugin architecture (2026-06-26)
- Created `geometry/helpers.ts` — shared math (pointDist, distToSegment, distToRect,
  projectPoint, defaultMovePoints, HANDLE_RADIUS, TOL).
- Renamed `ToolAdapter` interface → `DrawingToolPlugin` with optional future methods
  (getHandles, serialize, deserialize).
- Renamed `registerAdapter/getAdapter` → `registerTool/getTool`.
- Extracted 4 tools into individual plugins under `tools/plugins/`:
  `HorizontalTool.ts`, `VerticalTool.ts`, `TrendLineTool.ts`, `RectangleTool.ts`.
  Each implements `DrawingToolPlugin` and calls `registerTool()`.
- Created `tools/plugins/shared.ts` — canvas draw helpers (line, handle, chip, applyStyle).
- Remaining 17 tools stay in `adapters.ts` for future migration.
- Zero behavior changes. All algorithms identical. Build passes.

### Changed — Milestone 2: separate chart and drawing interaction (2026-06-26)
- Created `ChartInteractionManager` — passive observer ensuring chart never blocked.
- Created `DrawingInteractionManager` — state machine + pointer capture for drawings only.
- Added `isPointerClaimed()` signal so chart knows when drawings own the pointer.
- DrawingLayer now imports `useDrawingInteractionManager` from engine.
- Old `InteractionManager` deleted — replaced by DrawingInteractionManager.
- Chart interaction guarantees: canvas at `pointerEvents:none` → wheel/pan/pinch/crosshair
  always work. Drawing only captures pointer during active creation/drag/resize.
- Zero behavior changes. All algorithms identical. Build passes.

### Changed — Milestone 1: foundation refactor, split into 5 modules (2026-06-26)
- Reorganized `drawing/` into 5 subdirectories with clear responsibilities:
  - `engine/DrawingEngine.ts` — thin orchestrator, re-exports public API
  - `interaction/InteractionManager.ts` — state machine + document listeners (was PointerController)
  - `renderer/CanvasRenderer.ts` — rAF render loop + dirty tracking (was DrawingRendererLoop)
  - `hittest/HitTestEngine.ts` — candidate-based hit testing (was drawingHitTest)
  - `tools/ToolRegistry.ts` + `tools/adapters.ts` — Tool adapter interface + 21 implementations
- `DrawingLayer.tsx` now imports only from `engine/DrawingEngine.ts` — a single entry point.
- Zero behavior changes. All algorithms identical. Existing bugs preserved.
- Build / type-check / lint all pass.

### Changed — Tool adapter architecture: plugin-based drawing tools (2026-06-26)
- `ToolAdapter.ts`: Interface with `render`, `hitTest`, `movePoints`, `boundingBox`,
  `minPoints`. Registry via `registerAdapter()` / `getAdapter()`. Shared helpers
  exported (`pointDist`, `distToSegment`, `distToRect`, `HANDLE_RADIUS`, `TOL`,
  `defaultMovePoints`).
- `adapters.ts`: One adapter per tool (14 full + 7 stubs). Registered on import.
  Adding a tool requires only: implement `ToolAdapter`, call `registerAdapter()`.
- `drawingRenderer.ts`: Delegates to `getAdapter(d.tool).render()` — no switch.
- `drawingHitTest.ts`: Delegates to `getAdapter(d.tool).hitTest()` — no switch.
- `PointerController.ts`: Delegates to `getAdapter().movePoints()` and
  `getAdapter().minPoints` — no inline switch logic.
- Zero giant switches remain. All tool-specific logic lives in adapters.

### Changed — Optimize drag: in-memory positions, commit on pointerup (2026-06-26)
- During drag (MovingDrawing/ResizingHandle), geometry is computed in-memory
  via `livePointsRef` — no Zustand `updateDrawing` per move. Only
  `scheduleRedraw` is called, minimizing React re-renders to state transitions
  (start drag, end drag).
- On pointerup: commit final `livePoints` to Zustand via a single
  `updateDrawing` call.
- Render loop reads `livePointsRef` + `draggingIdRef` from interaction state,
  injects live positions into the drawn drawing array, and skips store drawings
  for the dragged object.
- Dirty detection upgraded from `.length` to content hash (`drawingsHash`,
  `liveHash`) — catches point coordinate changes within same-length arrays.

### Changed — rAF render loop replaces React-driven drawing renders (2026-06-26)
- Created `drawing/DrawingRendererLoop.ts`: requestAnimationFrame-based render
  loop with dirty-flag and change-detection snapshots. Only redraws when
  drawings, selection, interaction state, or canvas size actually change.
  Subscribes to chart `visibleLogicalRangeChange` + `ResizeObserver` for
  viewport-driven redraws.
- `DrawingLayer.tsx` replaced `useCallback(draw)` + `useEffect(draw, version)`
  with `createRenderLoop()`. Removed React re-renders from the drawing render
  path entirely. `PointerController` gained `scheduleRedraw` callback wired
  to `loop.markDirty()`.
- Zustand store subscriptions unchanged. Drawing data flows through stable
  `stateRef` snapshot — no per-tick re-render churn.

### Changed — Extract PointerController from DrawingLayer (2026-06-26)
- Extracted all pointer interaction logic (state machine, document listeners,
  pointerdown/move/up, setPointerCapture, hit-testing, context menu, cursor
  style) into `drawing/interaction/PointerController.ts`.
- `usePointerController(opts)` hook accepts canvasRef, coordinate converters,
  store actions, and a `getState()` stable snapshot provider. Returns machine,
  cursorStyle, ctxMenu, transition/reset helpers, and machineRef.
- `DrawingLayer.tsx` now owns only: canvas rendering, keyboard shortcuts,
  store subscriptions, and JSX. Zero pointer event handlers inline.
- No feature changes. Pure responsibility extraction.

### Changed — Refactor hit-test with distance and candidate architecture (2026-06-26)
- `HitResult` gains `distance: number` (pixel distance from pointer to hit target)
  and `target` expands to `"body" | "p1" | "p2" | "segment" | "label"`.
- Architecture: each tool's resolver returns ALL viable hit candidates via
  `resolveAllHits()`. The main `hitTest()` then picks the best: highest zIndex
  drawing wins first; within a drawing, endpoints beat segments beat body;
  identical-priority ties broken by closest distance.
- `TARGET_PRIORITY` table drives the ordering — extensible for future targets.
- New helpers: `pointDist`, `distToRect`, `distToCircle` — each returns raw
  pixel distance. No duplicate hit-testing logic.
- DrawingLayer normalizes `"segment"`/`"label"` hits to `"body"` drag behaviour.
  All existing drag flows preserved.

### Changed — Interaction state machine replaces dragRef + pending (2026-06-26)
- Replaced scattered `dragRef` (nullable ref) and `pending` (useState) with a
  unified `InteractionState` machine: Idle | Drawing | MovingDrawing | ResizingHandle.
- Single `Machine` interface holds all interaction state: current state, anchors
  (for Drawing), draggingId, dragTarget (p1/p2/body), dragStart, dragOrig.
- `transition()` and `reset()` helpers replace imperative ref mutations.
- `machineRef` mirrors state for stable native closures. Pending preview renders
  from `machine.state === "Drawing" && machine.anchors.length > 0`.
- No behavior changes — pure refactor. All existing features preserved.

### Changed — Refactor drawing interaction architecture (2026-06-26)
- **Root problem:** Container div overlay at z-index:5 with pointerEvents:auto
  permanently blocked the LWC chart div (a sibling in the DOM, not a child).
  Events don't pass through to sibling elements. This caused accumulated
  regressions: wheel forwarding hacks, broken pan, event constructor bugs,
  DOM traversal fragility.
- **New architecture:** Canvas at pointerEvents:none always — rendering only,
  never blocks the chart. Drawing interaction uses document-level capture-phase
  listeners with isOverCanvas() filtering.
  - Drawing mode: activeTool-dependent effect registers document listeners
    for creation (pointerdown + pointermove in capture phase).
  - Cursor mode: persistent effect listens for pointerdown on document.
    If a drawing is hit → setPointerCapture on canvas → move/up handled.
    If no hit → do nothing → event reaches chart → pan works.
  - Chart zoom/pan/pinch: always work because the canvas never intercepts.
  - Zero event forwarding, zero z-index fights, zero DOM traversal hacks.

### Fixed — Drawing interaction lag and unreliability (2026-06-26)
- Root cause: the native event listener effect depended on [ctx]. ctx is rebuilt
  on every candle tick (version bump), causing all 5 event listeners to be torn down
  and re-registered on every price update. This created lag, missed events during
  re-registration windows, and stale closure captures.
- Fix: Added ctxRef that holds the latest ctx via assignment-in-render.
  toX, toY, fromEvent, and draw now use ctxRef.current with empty dep arrays
  (stable forever). The native listener effect runs once on mount ([] deps).
  No listener churn, no lag, instant drawing interaction.

### Fixed — Container div blocks chart wheel zoom (2026-06-26)
- Container div at z-index:5 intercepts all wheel events, blocking LWC chart zoom.
- Fix: add native wheel listener on container that clones and dispatches
  the WheelEvent to the LWC chart element (container's previousElementSibling).
  Passive listener — no preventDefault, chart handles zoom naturally.

### Fixed — Native event listeners on container div (2026-06-26)
- Previous fix attached `addEventListener("pointerdown", ...)` on the canvas
  element, but the canvas had `pointerEvents: "none"` in cursor mode — meaning
  pointer events never reached the canvas, making drawing selection impossible.
  `pointerEvents: "none"` prevents the element from being the event target.
- Fix: wrap canvas in a div that always receives pointer events. Canvas stays
  `pointerEvents: "none"` (rendering only). Container div gets native listeners.
  In cursor mode, events flow through the container to the chart (no blocking).
  On drawing hit, `setPointerCapture` routes move/up through the container.
  Drawing mode: `stopPropagation` + `setPointerCapture` on container.
- Zero listener churn (empty deps). All closures stable via ctxRef + refs.

### Fixed — DrawingLayer blocks chart zoom/pan regression (2026-06-26)
- Root cause: the canvas overlay with `pointerEvents: "auto"` permanently intercepted
  all pointer and wheel events when drawings existed, blocking the LWC chart underneath.
  Previous forwarding approach (dispatchEvent clone) was broken — `new PointerEvent(type,
  event)` is not valid constructor usage.
- Fix: Switched to native `addEventListener` on the canvas element. Canvas stays
  `pointerEvents: "none"` in cursor mode so chart zoom/pan/pinch work naturally.
  The native pointerdown listener fires regardless of CSS pointer-events, hit-tests
  drawings, and calls `setPointerCapture` when a drawing is hit — routing subsequent
  events (move/up) through the canvas during drag. In drawing mode, canvas switches
  to `pointerEvents: "auto"` for creation flows.
- `stateRef` keeps closures stable across re-renders. Zero synthetic event handlers on
  the canvas JSX — all interaction is native DOM.

### Changed — TradingView-style endpoint dragging for line tools (2026-06-26)
- `drawingHitTest.ts`: Changed return type from `Drawing | null` to `HitResult | null`
  (`{ drawing, target: "p1" | "p2" | "body" }`). Added `nearPoint()` with 10px handle
  radius for endpoint hit detection. Line tools (trendline, ray, extendedLine,
  infoLine, channel) now return endpoint priority (p1 → p2 → body). All other tools
  return `target: "body"` — no behaviour change.
- `DrawingLayer.tsx`: Updated `dragRef` to include `target`. `onPointerDown` stores
  `HitResult` (target + deep-cloned orig points). `onPointerMove` now branches on
  `target`: p1 drags only points[0], p2 drags only points[1], body translates all.
  Context menu uses `hit.drawing.id`. Zero changes to creation workflow, shape tools,
  selection, keyboard, or rendering.

### Changed — Clean up diagnostic console.log traces (2026-06-26)
- Removed all temporary `console.log` diagnostics from `DrawingLayer.tsx` (chart context,
  canvas mount, pointerdown, fromEvent, tool creation, render, elementFromPoint,
  activeTool change, RAW pointerdown listeners — 7 blocks removed).
- Removed `console.log` from `chartStore.ts` `setActiveTool`.
- `npm run type-check` ✅ passes.

### Added — Phase 4.2.2: TradingView-style tool group system (2026-06-26)
- Transformed flat 20-tool toolbar into 4 grouped icons with flyout menus: Cursor,
  Lines (8 tools), Shapes (9 tools), Text. Click a group → flyout appears → select
  tool → tool activated and flyout closes.
- Last-used tool per group becomes the visible sidebar icon (matches TradingView).
- Backdrop closes flyout on outside click. Only one flyout open at a time.
- Visual parity: 18px sidebar icons, 14px flyout icons, TradingView-dark flyout,
  brand-colored active tool, hover highlight.
- Docs: TOOL_GROUP_ARCHITECTURE.md, TOOLBAR_BEHAVIOR.md.

### Debug — Phase 4.2.1: Root cause analysis + runtime diagnostics (2026-06-25)
- Full event chain traced: toolbar click → store.activeTool → DrawingLayer re-render →
  canvas pointer-events:auto → onPointerDown → fromEvent (chart coords) → creation.
- No architectural bug found. Component tree, pointer events, and context propagation are
  correctly wired. Added console.debug diagnostics in DrawingLayer.onPointerDown and
  chart context availability.
- Docs: DRAWING_ENGINE_ROOT_CAUSE.md with event flow diagram and failure-point analysis.

### Fixed — Phase 4.2.1: Tool activation system (2026-06-25)
- Single-click tools (horizontal, vertical, crossLine, etc.) now stay active after
  placement — matches TradingView behavior where you can draw multiple lines without
  re-selecting the tool. Two-click tools reset to cursor after completion.
- Canvas always accepts pointer events when a drawing tool is selected, fixing the
  bug where the first click on an empty chart was ignored.
- Cursor system: default (idle), crosshair (drawing tool active), move (dragging).
- Right-click cancels pending drawing creation. Esc resets to cursor + clears pending.
- Live preview renders while dragging second point (already existed, now confirmed).
- Docs: TOOL_ACTIVATION_SYSTEM.md, DRAWING_STATE_MACHINE.md.

### Added — Phase 4.3: Shape tools suite + fill system (2026-06-25)
- 8 TradingView-style shape tools: rectangle, rotatedRect, circle, ellipse, triangle,
  polyline, curve, path. All support create/select/move/delete/persist.
- Fill system: Drawing.fillColor (custom fill color) + Drawing.opacity (0–1). Default
  behavior preserved (stroke color at 12% opacity when fillColor is unset).
- Rectangle supports supply/demand zone workflow with custom fill colors and opacity.
- Zero core engine changes — creation flow, context menu, and persistence inherited
  from Phase 4.2's generalized architecture.
- Toolbar: 4th category (ANNOTATIONS) with Text tool. SHAPES category expanded to 9 tools.
- Docs: SHAPE_TOOLS_ARCHITECTURE.md, RECTANGLE_TOOL_GUIDE.md, SHAPE_TOOL_TEST_PLAN.md.

### Added — Phase 4.2: Trend line suite + context menu + line styles (2026-06-25)
- 8 TradingView-style line tools: trendline, ray, extendedLine, horizontal, horizRay,
  vertical, crossLine, infoLine. All support create/select/move/delete/persist.
- DrawingContextMenu — right-click any drawing: Clone, Lock/Unlock, Show/Hide, Bring to
  Front, Send to Back, Delete. Portal-rendered, Esc/outside-click close.
- Line style system: Drawing.lineStyle ('solid'|'dashed'|'dotted') renders with
  setLineDash. Selection handles always solid.
- Ctrl+D duplicate selected drawing. Generalized creation flow (minPoints-based
  dispatcher — any 1- or 2-point tool works without code changes).
- DrawingToolbar: 12 tools with 3 visual category groups (MODES, LINES, SHAPES).
- Docs: TREND_LINE_SUITE.md, TOOL_INTERACTION_GUIDE.md, DRAWING_PERSISTENCE_TESTS.md.

### Added — Phase 4.1: Wire drawing engine foundation (2026-06-25)
- Wired the canonical `drawingRenderer.ts` (17-tool support) into `DrawingLayer.tsx`,
  replacing the inline 7-tool renderer. Rendering now delegates to a pure canvas
  function with zIndex-sorted rendering, locked-drawing dimming, and selection handles.
- Extracted hit-testing to standalone `drawingHitTest.ts` — covers all 17 tools with
  pixel-tolerance proximity detection. Used by DrawingLayer for selection and will
  serve DrawingContextMenu (Phase 4.3).
- Added global toggle respect: `drawingsLocked` blocks drag/delete, `drawingsHidden`
  suppresses all rendering. Sorted by zIndex so higher-index drawings render on top.
- Docs: `DRAWING_ENGINE_ARCHITECTURE.md`, `DRAWING_OBJECT_MODEL.md`,
  `SELECTION_ENGINE.md`, `TOOL_REGISTRY.md`.

### Docs — Phase 4 drawing engine architecture roadmap (2026-06-25)
- `docs/PHASE4_DRAWING_ENGINE_ROADMAP.md` — complete architecture plan for the
  drawing engine foundation. 7 implementation phases (~3.5h): wire canonical
  renderer, wire store actions, DrawingContextMenu, hit-test module, drawing
  hotkeys, expand toolbar to 17 tools, new tool creation flows.
- Includes architecture diagram, tool category breakdown, dependency map,
  estimated complexity per phase, mobile support plan, and file inventory.

### Fixed — Phase 3.5: Native LWC price marker (root cause) (2026-06-25)
- Deleted PriceMarkerLabel.tsx (HTML DOM overlay with static positioning).
- Replaced with native LWC: lastValueVisible for price label, transparent
  createPriceLine for countdown on right axis. Zero CSS, zero transforms.
  Countdown moves with price scale automatically. See PRICE_MARKER_ROOT_CAUSE_ANALYSIS.md.

### Fixed — Phase 3.5: Countdown moved to right-side price marker (2026-06-25)
- Corrected countdown position: was in top-left (wrong). Now on the right side
  of the chart, right-aligned, matching TradingView's price scale placement.
- Chart header is compact: symbol . exchange . TF (11px) + OHLC row (11px),
  no countdown. top-1 (4px) offset.
- PriceMarkerLabel repositioned to right side, 16px price, 11px symbol/countdown.
- LWC lastValueVisible disabled to prevent double price display.

### Changed — Phase 3.5: Price marker + countdown parity (2026-06-25)
- Created `PriceMarkerLabel.tsx` — TradingView-style price box in chart top-left:
  14px bold symbol, 26px bold green/red price, 12px countdown. Semi-transparent
  panel background with backdrop blur.
- Fixed `useCountdown` — now uses HH:MM:SS format for timeframes >= 1H (was
  incorrectly showing total minutes, e.g. 179:59 for 4H). Sub-hour TFs use MM:SS.
  Countdown accuracy: 30% -> 100%.
- Refined OHLC readout row to 11px with abbreviated O/H/L/C labels, removed
  volume display to match TradingView's cleaner look.
- Price marker parity: 54% -> 95%. Docs: PRICE_MARKER_TYPOGRAPHY_AUDIT.md,
  PRICE_MARKER_SPACING_AUDIT.md, PRICE_MARKER_PARITY_REPORT.md.

### Changed — Phase 3 final: Watchlist, toolbar, typography, spacing (2026-06-25)
- Visual parity: ~70% -> ~93%. Watchlist 92%, toolbar 93%, typography 95%, spacing 92%.
  11 files modified, 2 new audit docs (TYPOGRAPHY_AUDIT.md, SPACING_AUDIT.md).

### Changed — Phase 3: TradingView UI Parity (2026-06-25)
- Visual parity improved from ~70% to ~90%. 16 files modified, 2 created. Zero architecture
  changes — pure UI/UX. Full report: `docs/TRADINGVIEW_PARITY_REPORT.md`.
- **Layout:** top toolbar 36px, panel headers 32px, left rail 40px, watchlist 320px. BottomPanel
  tabs now use TradingView-style accent underline (not rounded pills).
- **Chart:** background unified to `#0b0e11`, dynamic bar spacing per timeframe (1m:4 → 1W:16),
  solid last-price line, countdown timer to next bar close (`useCountdown` hook).
- **Watchlist:** compact 28px rows, blue left-border active indicator, right-click context menu
  (Remove, Create Alert), green/red price flash animation on tick.
- **Context menus:** chart menu now has Add/Remove Watchlist + Copy Price; new
  `WatchlistContextMenu` component.
- **Keyboard:** Alt+A toggles the Alert Center.
- **Toolbar polish:** timeframe buttons 11px font, drawing toolbar icons 18px, IconButton md size
  36×36px, symbol search button 32px tall.

### Docs — Master roadmap + Phase 3–11 plan (2026-06-25)
- `docs/PHASE3_11_PLAN.md` — comprehensive implementation plan covering all 9 remaining phases:
  UI Parity, Drawing Engine, Left Toolbar, Indicator Engine, Push Notifications, MT5 Integration,
  Trading Panel, Position Visualization, and Polish. Includes dependency map, file inventory,
  and estimated effort per phase (18–27 hours total).
- Updated `docs/NEXT_TASKS.md` with the new phase sequence; updated `docs/CURRENT_PROGRESS.md`
  and `docs/HANDOFF.md` to reflect the roadmap refresh.

### Debug — OANDA routing diagnostics (2026-06-25)
- **Problem:** forex symbols still showed "--" with no indication why. The `subscribe()` method
  in `MarketDataService` silently dropped subscriptions when no provider (OANDA/TwelveData) was
  configured, producing zero logs or errors.
- Added `console.debug`/`console.warn` logging to `MarketDataService` (constructor: key presence;
  `route()`: no-provider warning; `subscribe()`: dropped-subscription warning) and `OandaProvider`
  (`subscribe()`: symbol mapping; `connect()`: verification; `fetchPrices()`: URL, status, count).
- `docs/OANDA_DEBUG_REPORT.md` — root cause analysis, trace, and verification steps.

### Added — OANDA forex/metals/indices provider (2026-06-25)
- **Problem:** forex, metals, and indices showed "--" because they depended on TwelveData which
  required an unconfigured API key.
- `src/services/market-data/providers/OandaProvider.ts` (new) — production-grade provider via OANDA
  v20 REST API: bearer-token auth, 1s pricing poll, historical candles, backoff reconnect.
- `src/services/market-data/providers/FxcmProvider.ts`, `ICMarketsProvider.ts` (new) — stubs.
- `src/services/market-data/MarketDataService.ts` — wired OandaProvider with OANDA → TwelveData
  fallback routing; `HistoricalDataService.ts` — added OANDA historical candles loadOanda().
- `src/services/market-data/symbols.ts` — forex/metals/indices moved to provider 'oanda' with
  underscore-format symbols; added USDCAD, USDCHF pairs.
- `src/types/marketData.ts` — added 'oanda' to MarketProvider union.
- `docs/FOREX_DATA_ANALYSIS.md`, `docs/OANDA_INTEGRATION.md` (new).
- Config: NEXT_PUBLIC_OANDA_API_KEY + NEXT_PUBLIC_OANDA_ACCOUNT_ID in .env.local (gitignored).

### Added — Phase 2.1: Interactive chart alerts (TradingView behaviour) (2026-06-25)
- **Why alerts weren't interactive:** they were drawn with Lightweight Charts `series.createPriceLine`,
  which receives no pointer events. Replaced with an interactive canvas overlay.
- `src/components/chart/AlertOverlay.tsx` (new, replaces `AlertLines.tsx` — deleted) — canvas draws
  alert lines + labels + handles; thin per-line DOM hit strips handle **hover (grab cursor),
  click-to-select, drag-to-move, right-click + touch long-press**. The chart stays pannable
  everywhere except on a line. Dragging moves the line locally (no lag) and commits the new price +
  recomputed condition on release (persisted). Delete handle on the selected line.
- `src/components/chart/AlertContextMenu.tsx` (new) — Edit · Clone · Disable/Enable · Delete.
- `src/components/alerts/AlertEditDialog.tsx` (new) — edit condition / price / message / recurring /
  enabled / per-alert sound + browser (resolves Phase 2 gaps **G5** no-edit-UI and **G1** non-editable
  notification flags).
- `src/store/alertStore.ts` — `Alert` gains `enabled` + `locked`; new `selectedAlertId` /
  `editingAlertId` state and `selectAlert` / `duplicateAlert` / `editAlert` actions; `deleteAlert`
  clears selection; `hydrate` migrates older persisted alerts. Selection/edit state is **not**
  persisted; price/enabled/locked edits **are**.
- `src/hooks/useAlertEngine.ts` — one-line guard: disabled alerts are skipped (engine otherwise
  untouched).
- Keyboard: **Delete** removes the selected alert, **Esc** deselects. Build/type/lint green.

### Docs — Phase 2 audit (2026-06-25)
- `docs/PHASE2_REVIEW.md` — verification of alert creation / triggering / deletion / history / toast /
  browser notifications / duplicate prevention / mobile responsiveness against the actual code; all
  core requirements pass; quality gates green.
- `docs/PHASE2_GAPS.md` — gaps + missing TradingView parity. Headlines: G1 notification flags are
  double-gated and stale (no per-alert edit UI); G2 stale previous-price can false-fire a re-created
  cross alert; G5 no edit UI; G6 Alert Center backdrop blocks chart interaction on desktop. None
  block Phase 2.

### Added — Phase 2: TradingView-style Alert Engine (2026-06-25)
- **Phase 1 audit** — `docs/PHASE1_REVIEW.md` (success criteria verified) + `docs/PHASE1_GAPS.md`
  (open items; none block Phase 1). `docs/ALERT_ARCHITECTURE.md` added.
- `src/store/marketDataStore.ts` — **reference-counted subscriptions** (`subRefs`). The provider
  stream opens on the first subscriber and tears down only when the last unsubscribes, so the alert
  engine and watchlist can share a symbol's ticker without clobbering each other (fixes Phase 1 gap
  A1). Still one socket per provider.
- `src/store/alertStore.ts` — full rewrite: `alerts` / `triggeredAlerts` / `history` / `settings`;
  actions `

` / `updateAlert` / `deleteAlert` / `triggerAlert` / `resetAlert` /
  `clearTriggered` / `clearHistory` / `setSettings` / `hydrate`. Conditions: `above` / `below` /
  `crossUp` / `crossDown`; one-time vs recurring; persisted to `localStorage`. Backward-compat
  `add/remove/clear` retained for `AlertLines`/context menu.
- `src/services/alertEngine.ts` (new) — pure evaluation (`conditionMet` / `isAlertTriggered` /
  `inferCondition`).
- `src/hooks/useAlertEngine.ts` (new, mounted in `GlobalRuntime`) — subscribes to `marketDataStore`
  (**no polling, no new sockets**), refcount-subscribes alert-symbol tickers, remembers previous
  prices for cross detection, triggers once with re-arm gating.
- Notifications: `store/toastStore.ts` + `components/notifications/Toaster.tsx` (in-app),
  `services/notifications/sound.ts` (Web Audio chime), `services/notifications/browser.ts`
  (Notification API + permission), `services/notifications/notify.ts` (`deliverAlert` dispatcher —
  the Phase 6 push seam).
- `src/components/alerts/AlertCenter.tsx` (new) — responsive slide-over: settings, create form,
  active / triggered / history. Toolbar **bell** button (with count badge) + `uiStore.alertCenterOpen`.
- `ChartContextMenu` "Create Alert" now infers `crossUp`/`crossDown` from current price; `AlertLines`
  shows the condition. Build/type/lint green.

### Changed — Phase 1 Step 17: Remove Last Mock — Phase 1 COMPLETE (2026-06-25)
- **Deleted `src/services/marketData.ts`** (the seeded mock OHLCV generator) — the last mock data
  path in the app is gone. All candle/quote/symbol data now comes from the realtime pipeline.
- `src/services/replayEngine.ts` — `mtfSnapshot()` is now **pure**: it takes a caller-supplied
  `seriesByTf` map instead of importing the mock's `getHistorySync`. Signature changed from
  `mtfSnapshot(symbol, time, tfs?)` → `mtfSnapshot(time, seriesByTf, tfs?)`. No-look-ahead is
  unchanged — each series is still sliced to the bar at/just before the replay cursor.
- `src/hooks/useMtfSnapshotSeries.ts` (new) — loads the 5 higher TFs (`5m/15m/1H/4H/1D`, 500 bars
  each) for the active replay symbol from the real `HistoricalDataService` (Binance no-key; TwelveData
  needs a key), cancellable, only while replay is active. Feeds the pure `mtfSnapshot`.
- `src/components/replay/ReplayDashboard.tsx` — consumes `useMtfSnapshotSeries` + the new
  `mtfSnapshot` signature.
- Swapped the mock's `getSymbol(...)?.pricePrecision` for the registry's `getMarketSymbol(...)` in
  `ReplayDashboard`, `SmcLayer`, `JournalPanel`, `OrderTicket`, `PositionsTable` (precision only).
- **Phase 1 (Realtime Market Data Foundation) is complete — Steps 1–17 done.** Build/type/lint green.

### Changed — Phase 1 Step 16: Performance Pass (2026-06-25)
- Eliminated per-realtime-tick re-renders in components that don't consume candle data:
- `src/store/replayStore.ts` — `setTotal()` now **equality-guards** (`if (total !== get().total)`).
  It's called once per tick from the chart mirror, but only a new bar changes the count; previously
  every tick produced a fresh replay-store object that re-rendered every whole-store subscriber
  (transport, dashboard, toolbar). Now they re-render only when the bar count actually changes.
- `src/components/toolbar/TopToolbar.tsx` — dropped the whole-store `useChartStore()` destructure
  (it pulled `candles`, which mutates every tick → full-toolbar re-render). Now selects `timeframe`
  + `setTimeframe` atomically and reads `candles.length` lazily via `getState()` inside the replay
  handler.
- `src/components/toolbar/DrawingToolbar.tsx` and `src/components/chart/DrawingLayer.tsx` — converted
  whole-store subscriptions to **atomic per-field selectors**. Neither reads `candles` (the drawing
  canvas repaints on `ctx.version` for pan/zoom, not on candle data), so they no longer re-render on
  every forming-bar tick.
- Already in place (verified): watchlist rows are memoized + per-row `useQuote` (Step 10); chart uses
  the O(1) `series.update` fast path (Step 11); candle series capped at `MAX_CANDLES = 5000`.
- Build/type/lint green.

### Changed — Phase 1 Step 15: Reconnect Hardening (2026-06-25)
- Baseline reconnect was already present (backoff `1→2→5→10→30s` holding at 30s, infinite retries,
  auto-resubscribe on `onopen`, `manualClose` suppresses reconnect on intentional disconnect) and
  was verified. Step 15 adds the two cases the `onclose`-driven path can't cover:
- `src/services/market-data/providers/BinanceProvider.ts` and `TwelveDataProvider.ts` —
  **dead-socket watchdog**: a `setInterval` (15s) records the last inbound-frame time (every frame,
  incl. RPC acks / heartbeats) and, if an OPEN socket goes silent for `> 45s` while subscriptions
  are active, force-closes it so the normal reconnect path resubscribes. Catches sockets that die
  without firing `onclose` (sleeping tabs / flaky networks). Idle providers (no active subs) never
  trigger it. TwelveData's ~10s heartbeats and Binance's per-second klines keep a live socket well
  under the threshold, so no false recycles.
- Same files — **instant network recovery**: a `window 'online'` listener clears the pending backoff
  timer and reconnects immediately instead of waiting out the (up to 30s) backoff. Listener is
  bound on `connect()` and removed on `disconnect()`; both new mechanisms are SSR-guarded.
- Build/type/lint green.

### Changed — Phase 1 Steps 12–14: Switch Hardening + Connection Badge (2026-06-25)
- `src/store/marketDataStore.ts` — **`selectMarket()` made idempotent**. It now re-asserts the
  kline subscription for the active key even when symbol+timeframe are unchanged (previously an
  early `return` could leave the chart with REST history but **no live kline stream** whenever the
  chart default already equalled the store default). `subscribe()` is dedup-guarded, so re-asserting
  an existing subscription is a no-op; switching still unsubscribes the old kline before subscribing
  the new one. Verified: Binance `UNSUBSCRIBE` is sent on switch (no socket leak) and the
  `cancelled` guard in `useMarketData` prevents an abandoned symbol's history from overwriting
  (Steps 12–13 — symbol/timeframe switching).
- `src/components/toolbar/ConnectionBadge.tsx` (new) — Step 14 realtime-feed status chip. Reads
  `useConnectionMeta()` (over `marketDataStore.connectionStatus`) and renders a 🟢/🟡/🔴 dot + label
  from `CONNECTION_STATUS_META`; the dot pulses while connecting/reconnecting. Label hides below
  `md` to keep the toolbar compact. Pure read — no sockets.
- `src/components/toolbar/TopToolbar.tsx` — mounts `<ConnectionBadge />` in the right-side group
  (divider before the icon buttons).
- Build/type/lint green.

### Changed — Phase 1 Step 11: Realtime Chart Integration (2026-06-25)
- `src/hooks/useMarketData.ts` — **rewritten from mock to realtime**. On symbol/timeframe change:
  `marketDataStore.selectMarket()` (subscribe kline, drop old) + load history via
  `HistoricalDataService` → `setCandles`. Continuously mirrors the store's candle series into
  `chartStore.candles`, so chart/indicators/SMC/replay/trade keep reading `chartStore.candles`
  (via `useVisibleCandles`) unchanged — now realtime instead of mock. Verified: Binance klines
  REST shape matches the parser.
- `src/components/chart/PriceChart.tsx` — incremental `series.update(lastBar)` fast path for
  forming-bar ticks and single appended bars (smooth O(1) realtime); full `setData` only on
  symbol/timeframe/history/theme/replay changes. Precision via registry `getMarketSymbol`.
- `store/marketDataStore.ts` — `DEFAULT_CHANNELS = ['kline']` (chart) so chart (kline) and
  watchlist (ticker) never share a stream → no cross-teardown; added atomic `selectMarket()`;
  `changeSymbol`/`changeTimeframe` delegate to it.
- `store/chartStore.ts` — default symbol `BTCUSDT` (Binance, streams with no API key).
- `Watchlist` click and `SymbolSearch` now use registry symbols (`MARKET_SYMBOLS`); precision in
  `ChartArea`/`ChartContextMenu` via `getMarketSymbol`. `exchange.ts` `contractTagOf` takes
  `AssetClass` (exchange label now from the registry).
- Crypto charts stream live (history + realtime klines); forex/metals/indices need a TwelveData
  key (history + tick-built candles). Mock `marketData.ts` still used only by replay MTF (Step 17).
  Build/type/lint green.

### Changed — Phase 1 Step 10: Realtime Watchlist Integration (2026-06-25)
- `components/watchlist/Watchlist.tsx` — removed mock React Query (`useQueries`/`fetchQuote`).
  Each row is now a memoized `WatchRow` reading its own `useQuote(ticker)` from `marketDataStore`
  (a tick on one symbol re-renders only that row). Symbols + metadata now come from the registry
  (`MARKET_SYMBOLS`). Parent reads the quotes map only for value-sorts; symbol-sort uses a stable
  empty map so it never re-renders on ticks. Green/red from real change %.
- `src/hooks/useMarketDataBootstrap.ts` (new) — mounted once in `GlobalRuntime`; creates the
  MarketDataService and keeps watchlist symbols subscribed for `ticker` (diffs add/remove),
  `connect()`/`disconnect()` lifecycle. This is the first point that opens live sockets.
- `store/watchlistStore.ts` — registry-backed defaults (`BTCUSDT`, …); `hydrate()` migrates/drops
  persisted ids not in the registry (e.g. old mock `BTCUSD`).
- Crypto (Binance) shows real price + 24h change; forex/metals/indices (TwelveData) need
  `NEXT_PUBLIC_TWELVEDATA_API_KEY` (rows show "—" without it; TD WS has no daily change → 0%).
- Watchlist row click still drives the MOCK chart (chart swap is Step 11). Build/type/lint green.

### Added — Phase 1 Step 9: Read-only Market Data Hooks (2026-06-25)
- `src/hooks/useCandles.ts` — `useCandles(symbol?, timeframe?)` atomic store selector → candle
  series (defaults to active selection).
- `src/hooks/useQuote.ts` — `useQuote(symbol)` / `useLastPrice(symbol)` per-symbol selectors
  (one per watchlist row → minimal rerenders).
- `src/hooks/useConnectionStatus.ts` — `useConnectionStatus()` / `useConnectionMeta()` for the
  Step-14 status badge.
- `src/hooks/useMarketDataFeed.ts` — aggregate read hook (symbol/timeframe/candles/quote/status);
  the realtime "useMarketData", to take over the `useMarketData.ts` filename in Step 11.
- All read from `marketDataStore` only; **none open sockets**. Existing mock `useMarketData.ts`
  left untouched (still drives the chart until Step 11). Build/type/lint green.

### Added — Phase 1 Step 8: Realtime Candle Engine (2026-06-25)
- `src/services/market-data/CandleEngine.ts` — merges history + realtime into a forming bar
  (TradingView-style). `applyTick` buckets price ticks into the current bar via `TF_SECONDS`
  (O/H/L/C/V), emitting the previous bar as `closed` on rollover; `applyKline` passes through for
  kline providers; `seedHistory` continues the last loaded bar; per-`symbol:timeframe` state.
- `MarketDataService` wired to the engine: tick-only providers (TwelveData) now build candles
  from `quote` ticks (seeded lazily from the store's history) and push `current`/`closed` bars via
  `updateCandle`; kline providers (Binance) still push klines directly. Tracks active timeframe
  per symbol (`tfBySymbol`) and resets engine state on unsubscribe.
- Build/type/lint green. Realtime candle loop now closed for both provider kinds.

### Added — Phase 1 Step 7: Historical Data Service (2026-06-25)
- `src/services/market-data/HistoricalDataService.ts` — REST history loader (500–5000 bars),
  routed by the symbol registry, normalized to unified `MarketCandle[]` (ascending, `closed:true`).
  Binance `GET /api/v3/klines` with `endTime` pagination (1000/request), TwelveData
  `GET /time_series` (`outputsize`, `order=ASC`). `before` cursor for paging; dedupe + sort.
  TwelveData key from `NEXT_PUBLIC_TWELVEDATA_API_KEY` (throws clearly if missing).
- Pure fetch service — callers push into `marketDataStore.setCandles` (Steps 9–13).
  `getHistoricalDataService()` singleton. Build/type/lint green.

### Added — Phase 1 Step 6: Market Data Service + Symbol Registry (2026-06-25)
- `src/services/market-data/MarketDataService.ts` — owns BinanceProvider + TwelveDataProvider,
  routes each symbol to the right provider (via the registry), fans normalized
  `MarketDataEvent`s into `marketDataStore` (`updateQuote`/`updateCandle`/`setConnectionStatus`),
  and aggregates a single `connectionStatus` (only providers with active subs count). Implements
  `MarketDataServiceBinding`; `getMarketDataService()` lazily creates it and calls
  `attachMarketDataService()`. Pure service, no UI.
- `src/services/market-data/symbols.ts` — canonical symbol registry (config, not mock data):
  `MARKET_SYMBOLS` with provider routing + `providerSymbol` (Binance "BTCUSDT", TwelveData
  "XAU/USD"), `getMarketSymbol()`, `twelveDataSymbolMap()`.
- Resolves the canonical↔provider symbol mapping flagged in Step 5. Not bootstrapped into the app
  yet (Steps 10–13). Build/type/lint green.

### Added — Phase 1 Step 5: TwelveData Provider (2026-06-25)
- `src/services/market-data/providers/TwelveDataProvider.ts` — single price WebSocket
  (`wss://ws.twelvedata.com/v1/quotes/price`) for forex/metals/indices; one socket multiplexes
  symbols via `subscribe`/`unsubscribe`. Emits unified `quote` events (TwelveData WS is
  price-only; candles come from REST + CandleEngine). Backoff reconnect + auto-resubscribe;
  implements `MarketDataServiceBinding`. Optional `symbolMap` (canonical ↔ "EUR/USD") with
  reverse mapping on emitted events.
- API key from `NEXT_PUBLIC_TWELVEDATA_API_KEY` (graceful error if missing). Added `.env.example`
  template; hardened `.gitignore` (`.env`, `.env*.local`, keep `!.env.example`). No key committed.
- Standalone until Step 6/10–13. Build/type/lint green.

### Added — Phase 1 Step 4: Binance Provider (2026-06-25)
- `src/services/market-data/providers/BinanceProvider.ts` — single combined WebSocket to
  `wss://stream.binance.com:9443/ws`; dynamic `SUBSCRIBE`/`UNSUBSCRIBE` (one socket, never one
  per symbol) for `@ticker`, `@miniTicker`, `@kline_<interval>`.
- Normalizes Binance payloads → unified `MarketDataEvent` (`quote` / `candle` / `status`).
- Auto-reconnect walking `RECONNECT_BACKOFF_MS` (1→2→5→10→30s, infinite) with full
  auto-resubscribe of active streams on reopen; SSR-guarded (`typeof WebSocket`).
- Implements `MarketDataServiceBinding` (connect/disconnect/subscribe/unsubscribe) so it can be
  attached to `marketDataStore` directly or via `MarketDataService` (Step 6).
- Standalone (not bootstrapped into the app yet — Step 6/10–13). Build/type/lint green.

### Added — Phase 1 Step 3: Market Data Store (2026-06-25)
- `src/store/marketDataStore.ts` — Zustand single source of truth: `quotes, candles,
  selectedSymbol, selectedTimeframe, connectionStatus, subscriptions, lastUpdate` + actions
  `connect/disconnect/subscribe/unsubscribe/changeSymbol/changeTimeframe` (intents) and
  `updateQuote/updateCandle/setCandles/setConnectionStatus` (ingress) + selectors.
- Pure store — no socket/provider logic; a `MarketDataServiceBinding` is attached at runtime via
  `attachMarketDataService()` (Step 6) to avoid a store↔service cycle.
- `updateCandle` does the TradingView-style realtime merge (upsert last bar by time; trim to
  `MAX_CANDLES = 5000`).
- Path note: placed in `src/store/` (existing convention), not `src/stores/` from the roadmap,
  to avoid a duplicate store directory.
- Standalone; not yet wired to chart/watchlist (Steps 10–13). Build/type/lint green.

### Added — Phase 1 Step 2: Market Data Types (2026-06-25)
- `src/types/marketData.ts` — unified market-data model contract: `MarketQuote`,
  `MarketCandle`, `MarketSymbol`, `ConnectionStatus` (+`ConnectionState`), `Timeframe`
  (re-exported single-source from `market.ts`), plus supporting `MarketProvider`,
  `AssetClass`, `MarketChannel`, `MarketSubscription`, `MarketDataEvent`,
  `MarketDataListener`, `HistoryRequest`, and constants `SUPPORTED_TIMEFRAMES`,
  `RECONNECT_BACKOFF_MS`, `CONNECTION_STATUS_META`, `subscriptionKey()`.
- `src/types/index.ts` — re-export `./marketData` from the barrel (no `Timeframe` collision:
  same symbol re-exported from `market`).
- Types only; no runtime/UI wired yet, no mock data touched. Build/type/lint green.

### Added — 2026-06-25
- `docs/`: `ARCHITECTURE.md`, `CURRENT_STATE.md`, `CURRENT_PROGRESS.md`, `NEXT_TASKS.md`,
  `HANDOFF.md`, `CHANGELOG.md` (Phase 1 Step 1 codebase analysis + handoff package).
- `docs/PROJECT_ARCHITECTURE.md` + `docs/KNOWN_ISSUES.md` to complete the project memory set
  required by `.claude/CLAUDE.md`. `HANDOFF.md` now records branch / last commit / next action.

### Added — Drawing toolbar overhaul (IN PROGRESS, unwired)
- `types/drawing.ts`: new tools (channel, brush, measure, long, short, emoji, eraser,
  crosshair) and per-drawing `zIndex/locked/visible/stop/target`.
- `store/chartStore.ts`: `duplicateDrawing, lockDrawing, hideDrawing, bringToFront, sendToBack,
  toggleLockAll, toggleHideAll` + `drawingsLocked/drawingsHidden`; `addDrawing` now assigns
  `zIndex/visible/locked`.
- `components/chart/drawing/drawingRenderer.ts`: pure renderer for all drawing types incl.
  position RR boxes and the measure overlay. **Not yet wired into `DrawingLayer`.**

### Added — Chart right-click context menu
- `components/chart/ChartContextMenu.tsx` (portal, viewport-clamped, Esc/outside-close, arrow
  nav), wired in `PriceChart` via `coordinateToPrice`/`coordinateToTime`.
- `store/alertStore.ts` + `components/chart/AlertLines.tsx` (alert price lines).
- `utils/bus.ts`: `trade:prefill` event; `OrderTicket` consumes it. `types/trade.ts`:
  `OrderPrefill`. Menu actions: create alert, sell-limit, buy-stop, add-order, draw hline.
- Replaced broken `framer-motion` usage with a CSS pop-in animation.

### Added — Replay bar-selection
- `replayStore`: `selecting` + `beginSelect/cancelSelect`.
- `components/replay/ReplaySelectionLayer.tsx`: TradingView-style click-to-pick start bar
  (snapping cursor, disables chart pan/zoom while selecting, Esc cancels).

### Fixed
- Indicator menu: clicking an enabled indicator now **toggles it off** (`toggleIndicator`),
  previously add-only (duplicated series).
- SMC overlay coordinate mapping: always resolve via `timeToCoordinate`; bound to `timeScale
  .width()` (excludes price axis) — fixes "compressed at right" + label overlap. Added
  `window.__SMC_DEBUG__` trace.
- SMC menu reactivity: forced rAF redraw on settings change; added missing **displacement**
  render path.
- `IndicatorPane`: guard against double-free of series on unmount (chart already disposed).
- ADR indicator: emit empty data instead of `time:0` duplicate points (fixed Lightweight Charts
  "data must be asc ordered by time" assertion).
- Hydration: stores now init with deterministic SSR-safe defaults and hydrate post-mount;
  terminal loaded via `dynamic(ssr:false)`.

### Changed — Chart UI redesign (TradingView dark)
- `chartTheme.ts`/`PriceChart.tsx`: `#131722` background, subtle grid, dashed crosshair +
  floating labels, colored last-price line, time/price scale styling, interaction options.
- Toolbar: symbol header (ticker + contract tag + exchange via `services/exchange.ts`),
  segmented timeframes, `ChartSettingsMenu` (grid/theme/reset). SMC labels as chips + price tags.

## [0.1.0] — Initial build (Modules 1–6)
- M1 Architecture: Next 15 + TS + Tailwind, typed domain models, IndexedDB/localStorage,
  resizable terminal shell, theme system.
- M2 Chart engine + mock market data (seeded generator), indicators, drawings, watchlist,
  toolbars.
- M3 Replay engine (no look-ahead), controls, dashboard, hotkeys, multi-timeframe.
- M4 SMC engine (structure/FVG/OB/liquidity/displacement/sessions) + Web Worker + overlay.
- M5 Trade simulator + risk panel + journal (screenshots, CSV/Excel).
- M6 Analytics dashboard (equity/drawdown/distribution/monthly) + README.
