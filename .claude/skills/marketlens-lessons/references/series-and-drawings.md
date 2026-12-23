# Indicator series, primitives and drawings

Key files: `frontend/src/components/chart/PriceChart.tsx`,
`referenceExtensionPrimitive.ts`, `services/indicatorSeriesProjection.ts`,
`chart/drawing/**`, `types/drawingToolManifest.ts`, `chartRegistry.ts`.

### Carry a label in templates outside `templateKeys`
- Symptom: a template saved from a line with text gave the next line everything but the text.
- Cause: `text` is in `NON_TEMPLATE_KEYS`. `templateKeys` also drives "Apply defaults", so adding it
  there would clear labels.
- Do: handle `text` in `pickDrawingTemplateStyle` / `applyDrawingTemplateStyle` only, and not for the
  `annotations` group, where the text is the object.
- Where: `drawingSettingsSchema.ts`, `drawingSettingsSchema.test.ts`. Added: 2026-12-22.

### Separate multi-indicator range preparation from the pane swap
- Symptom: eight built-ins at 240 ms between clicks produced 51–67 ms frame gaps. Long animation frames included both the click or batch continuation and chart paint.
- Cause: a scheduler yield could resume before paint. The drawing layer also measured the canvas and followed a changing viewport with no drawing or preview to project.
- Do: warm the same merged plot projections used by PriceChart, then yield from the input animation frame before committing panes together. Recheck selection and cancellation. Clear the final drawing once, stop following empty scenes and remeasure on resize. Report individual gaps over 50 ms and final selection latency separately.
- Where: `useChartSymbolSwitch.ts`, `CanvasRenderer.ts`, `DrawingLayer.tsx`, `canvasRendererCache.test.ts`, `dateRangeChart.ts`. Added: 2026-12-21.

### Keep the live indicator fallback through an exact range hit
- Symptom: after returning to 1D with eight built-ins, 11 status values fell to two for about 300 ms on a tail refresh.
- Cause: revisiting a window refreshed only the exact cache. The separate 64-entry fallback cache could evict the same scope as another interval finished. The next tick had a different exact key.
- Do: update recency of the live fallback on an exact hit using the stored scope. Keep Replay cutoffs and corrected history isolated. Fill eight intervals of eight indicators, revisit the first, finish a ninth and then change the last close to check both reads.
- Where: `indicatorRuntimeCache.ts`, `indicatorRuntimeScheduler.ts`, `indicatorRuntimePrepare.test.ts`. Added: 2026-12-21.

### Place primitive x from whole logical indexes
- Symptom: session-break lines all drew at x = 0 although their times and indexes were right.
- Cause: `timeScale().logicalToCoordinate(index - 0.5)` answered 0 for a fractional index on
  our chart build; whole indexes map correctly.
- Do: for a position between bars, average the coordinates of two whole indexes
  (`(x(i - 1) + x(i)) / 2`). Check the drawn columns with a canvas pixel scan, not by eye.
- Where: `chart/sessionBreaksPrimitive.ts`. Added: 2026-12-21.

### Reuse the allocation for Pine line coordinates across paints
- Symptom: a rapid EURUSDm interval run had 50 ms gaps. Profiling 18 switches
  showed time in line rendering and garbage collection.
- Cause: each line draw created one object per visible point and accumulated
  dash distances even when the line was solid.
- Do: keep a per-primitive array, recompute every coordinate, break and colour,
  and truncate after the last visible item. Only accumulate distances for dashed
  strokes. Verify a shorter broken run and a return to the full interval.
- Where: `pinePlotLinePrimitive.ts`, `pinePlotLine.test.ts`. Added: 2026-12-21.

### Move closed candle rows when a page shifts the active axis
- Symptom: every prepend allocated fresh OHLC tuples for thousands of existing candles.
- Cause: reusing time points alone left the candle column to be rebuilt.
- Do: transfer only unopened rows whose source object matches the previous immutable prefix.
  Invalidate the prior row cache before shifting indexes. Rebuild corrections, opened maps
  and the forming bar. Check both library builds with a same-time correction and a live append.
- Where: `chart-time-scale-loader.cjs`, `chartTimeScaleLoader.spec.ts`. Added: 2026-12-21.

### Keep only the time axis when returning to cached history
- Symptom: returning to a paginated interval still rebuilt thousands of timestamp entries and tick marks. A switch with 120 drawings and eight indicators took 87 ms including the time before pointerdown.
- Cause: native series replacement discarded the index and tick groups even when the immutable candle window was unchanged. Pine batches also set up the bitmap transform for each object.
- Do: detach only intact numeric axes at the full market reset. Clear every opened owner map and all columns before parking an axis. Bound the number of idle axes and require the same validated window and time zone to restore one. Publish the new tail. Test identity, historical corrections, sparse owners, zone changes and screenshots against both library builds. Share the price projection and bitmap transform only within one Pine draw.
- Where: `chart-time-scale-loader.cjs`, `chartTimeScaleLoader.spec.ts`, `pineProjection.ts`, `pineDrawingPrimitive.ts`, `indicatorDrawingBatch.test.ts`. Added: 2026-12-18.

### Count pane invalidations as well as React renders
- Symptom: a multi-indicator switch could take 59 ms to process and paint. A chart paint also scheduled a second paint after a time-scale reset.
- Cause: each native series write refreshed every pane. The layout pass repeated the refresh after setting each pane height and the common width. The reset requested another light update while already painting.
- Do: keep rows synchronous, flush pane recalculation once in a finally block for a batch, and recalculate after the common width is known. Suppress only the internal light updates already covered by the current paint. Keep real resizes and external callbacks live. Count primitive updates and draws separately, and compare pixels with both stock builds after resize, reset, nested and interrupted writes.
- Where: `chart-time-scale-loader.cjs`, `PriceChart.tsx`, `chartTimeScaleLoader.spec.ts`. Added: 2026-12-18.

### Keep a market switch from rebuilding retired plot ownership
- Symptom: first return to a paginated 15m chart occasionally took 66.7 ms. A second benchmark recorded a 59 ms long animation frame even when the gaps between animation callbacks were shorter.
- Cause: new indicator columns opened native maps for thousands of omitted timestamps. Native setData also filtered every dense row again and drawing follow frames could paint before the pending scale reset.
- Do: skip omitted-owner checks only when no prior native series rows exist. Verify the full timeline and logical indexes before sharing an immutable prefix. Keep sparse owners by index until an edit needs a map. Drop the window stamp on native insert and pop. Preserve whitespace filtering and a separate mutable native array. Queue the drawing paint behind the pending chart paint on market change. Test short columns with gaps, append, correction and removal against both stock builds.
- Where: `chart-time-scale-loader.cjs`, `chartTimeScaleLoader.spec.ts`, `DrawingLayer.tsx`, `CanvasRenderer.ts`. Added: 2026-12-18.

### Avoid drawing projection work on pointer-only frames
- Symptom: a hover frame immediately after loading eight indicators took nearly 50 ms on a chart with no user drawings.
- Cause: hover ran hit testing even with an empty drawing list. Table and label projection measured the chart even when no labels needed coordinates.
- Do: only request a hit test for visible drawings. Compute pane tables on a result change and subscribe to viewport projection only for labels. Cache the sampled median bar interval by immutable bar times and retain the per-call fallback for short windows.
- Where: `DrawingInteractionManager.ts`, `drawingCoordinates.ts`, `PriceChart.tsx`. Added: 2026-12-18.

### Keep the volume median independent of forming-bar updates
- Symptom: switching back to a deep chart sorted thousands of volume values again.
- Cause: autoscale mapped, filtered and sorted the entire window even for a tail replacement.
- Do: partition a scratch sample once per immutable closed prefix. Keep the count and three middle ranks. Clamp an eligible tail between adjacent ranks and check both parities, zero volume and historical corrections against a full sort.
- Where: `frontend/src/components/chart/chartVisualProfile.ts`, `frontend/tests/chart/chartVisualProfile.test.ts`. Added: 2026-12-18.

### Never add series points after the last candle
- Symptom: Pine `hline()` / `fill()` (e.g. Better RSI 70/30 bands) had gaps, and the chart could
  be scrolled endlessly to the right.
- Cause: the projection followed a stale viewport and added future whitespace points; any
  point after the last candle extends the time scale.
- Do: project indicator series from the first to the last candle
  (`indicatorSeriesDataForCandles(series, candles)`). To paint to the right edge, attach a
  series primitive (`ReferenceExtensionPrimitive`, one per series in a `WeakMap`) and call
  `update(...referenceExtensionFor(series, projected))` for `extendToVisibleRange` series.
- Where: `indicatorSeriesProjection.ts`, `referenceExtensionPrimitive.ts`. Added: 2026-12-02.

### Replay must keep the hline/fill guide flag (`ExtendToVisibleRange`)
- Symptom: in Replay the Better RSI background (fill 30-70) and the hline guides vanished;
  only a stub right of the last bar was left (user report 2026-12-16).
- Cause: `clampIndicatorResultToReplay` (Go) set `ExtendToVisibleRange=false` on every series.
  `chartBarsOnly` then treated the guides as plots and dropped their warm-up point, so they
  reached the chart with one point and `ReferenceExtensionPrimitive` had no span to paint.
- Do: the Replay clamp clips points only; guides are constant levels computed on candles already
  cut at the cutoff, and the chart paints them with a primitive, never with future points.
  To check, log the compute-batch response with and without `replayCutoff`: a guide must keep
  `extendToVisibleRange: true` and two points.
- Where: `backend/internal/pineruntime/replay_cutoff.go`,
  `replay_cutoff_test.go` (`TestReplayKeepsReferenceGuidesThroughChartBarsOnly`). Added: 2026-12-16.

### The Replay clamp must not cut what a script puts after the last bar
- Symptom: in Replay `plotshape(offset = 3)` and `label.new(bar_index + 3, …)` appeared three bars late. Kept by the server, they were
  still out of view for most of each step at 10x.
- Cause: the clamp took "time after the cutoff" for "from the future", but the script had run on the bars up to the cutoff only. And a fast Replay
  computes a step of several bars at once and draws them one by one: `last bar + 3` of the step's end is up to 13 bars after the bar drawn.
- Do: compare the live answer on N bars with the Replay answer cut at the same bar, they must be equal byte for byte. Send how far after the script's
  last bar a thing stands (`labels[].ahead`, `mark.offset`, `futureExtension.bars`), not its time alone, and count from the last bar drawn.
  Check every new kind of drawing for it: `polyline.new` came later, hung on one point at its last bar and blinked at 10x (`seriesThroughCutoff`).
  In a browser test look at every frame of a batch: a check after it passes with the fault.
- Where: `replay_cutoff.go` (`noteLabelsAhead`), `barPlace.ts` (`drawnBars`), `TestReplayAnswersLikeALiveChartOfTheSameBars`,
  `tests/browser/replayPause.spec.ts`. Added: 2026-12-23.

### Compare two answers to know what a script draws for its last bar alone
- Symptom: `if barstate.islast` with `label.new(bar_index, …)`, `plotshape(barstate.islast)` and `show_last = 1` blinked once a step in Replay at
  2x and more (56 of ~170 frames).
- Cause: such a label looks like a signal that happens to stand on the last bar. A signal must wait for its bar, the label must not, and one
  answer cannot tell them apart.
- Do: compare with an answer for another last bar, earlier or later (`withLastBarDrawings`): gone from its bar and as far from the other last bar
  means it moves (`movesWith`). Note it in both answers: Replay shows cached ones again, also those made on the way back. First pair what stayed by start bar, price and look, or a signal exactly one step before the last bar takes the label's place, and a
  line with a fixed start that goes on to the last bar counts as moved.
- Where: `services/lastBarDrawings.ts`, `barPlace.ts` (`movedTime`), `tests/chart/lastBarDrawings.test.ts`. Added: 2026-12-23.

### Change bars and indicators of a step back in one frame, and ask at the click
- Symptom: Previous bar and Rewind in Replay left the chart without any indicator for ~0.4 s.
- Cause: the answer at hand knows later bars, so it may not be drawn over the earlier chart; the right one was asked for only after the server
  had moved and the bars were read again. The store also published the bars before the cursor.
- Do: keep the whole old frame (bars and cursor, `useChartSeries`) until the indicators of the new one are there, with a limit counted from the
  last change on screen; publish bars and cursor in one step (`replaceBars`); request at the click for the bars cut at the target
  (`seekingTo`), whose cache key is the same later. Not when a chart bar takes several Replay steps (`stepIsBar`): the bar at hand is
  further formed than the one at the target. Never relax `canUseLatestIndicatorRuntimeResult` for it. With quick clicks show the newest
  step that is ready: waiting for the last one alone keeps the chart still, dropping the wait shows it bare.
- Where: `hooks/useChartSeries.ts`, `tests/browser/replayPause.spec.ts` (every frame is checked). Added: 2026-12-23.

### Room in px for labels needs a limit: `autoscaleInfo().margins` can eat a low pane
- Symptom: with the bottom panel open the price scale of BTCUSDT ran from 10,000 to 70,000 and the candles were a flat line, as soon as a script
  had labels or marks with text. At the usual height nothing was wrong.
- Cause: lightweight-charts takes the largest `margins` of all primitives from the pane's height without a limit; next to nothing was left for prices.
- Do: the limit belongs to the price scale, not to a label or a mark: `above` and `below` come from different series. Ours has TradingView's rule
  since 2026-12-23: both together at most 0.7 × the height between the scale's margins, else each its share. Try new things over the chart in a
  pane of 200 px too.
- Where: `pixelMarginShare` in `chart-time-scale-loader.cjs` (both builds), `chartTimeScaleLoader.spec.ts`. Added: 2026-12-23.

### Read bars from the chart that owns the drawing
- Symptom: the drawing coordinates editor was disabled / showed wrong times.
- Cause: it read the global candle store, which can hold another symbol/interval.
- Do: use the main chart's bars (`getMainChartBarTimes()` in `chartRegistry.ts`).

### Hover affordances come from the tool's own painter
- Do: the renderer collects the handles a tool paints when selected (`collectHandles`) and draws them thin; a
  new tool needs nothing. `DrawingAdapter.renderHoverOverlay` is only for extra hover content (position stats).
  Do not draw hover state from React, and do not repaint the drawing on hover: translucent fills get darker.

### Report the true distance in a tool's `hitTest`
- Symptom: clicking 20 px beside a drawing selected it, and shapes could not be panned under.
- Cause: adapters answered with made-up distances (1, 2) inside padded boxes, so no shared rule could apply.
- Do: return pixels to what is painted (`distToRect`, `distToSegment`: 0 inside a box) up to `TOL`;
  `HitTestEngine` holds the mouse to TradingView's reach. Added: 2026-12-22.

### Look for a drawing under the pointer, not on the nearest bar
- Symptom: with wide bars (zoomed in) the pointer stood on a steep line and nothing was hovered; beside the line it was. At the
  usual 6 px bars the click zone was 3 px off, which a comparison with horizontal or flat lines does not show.
- Cause: `fromEvent(e)` returns a bar's time, meant for placing points. The hit test projected that time back to pixels.
- Do: hit tests go through `hitAt` (`fromEvent(e, { subBarTime: true })`), one lookup for hover, press, eraser and menu with the
  same options. The eraser had its own call without `pointerType` and so a finger's 20 px reach with the mouse.
- Where: `DrawingInteractionManager.ts`, "on wide bars a steep line is hit where it is painted" in
  `tests/browser/drawingInteractions.spec.ts`. Added: 2026-12-22.

### Clear hover when the pointer leaves the window; make hover handles grabbable
- Symptom: Long/Short stats (Open PnL, Target, Stop) and handles stayed on screen after the
  mouse left the browser window; the handles visible on hover only moved the whole position, so
  resizing felt "stuck" (TradingView resizes from a hovered handle without selecting first).
- Cause: hover only follows `pointermove`, which stops outside the window. For touch, `HitTestEngine`
  turns anchor hits on unselected drawings into body hits (the mouse resizes any hovered handle).
- Do: `DrawingInteractionManager` clears hover on a document `pointerout` with
  `relatedTarget == null` and on window `blur` (Idle state only). An adapter whose hover
  overlay paints handles sets `hoverHandles: true`, and its anchor hits count as selected.
- Where: `DrawingInteractionManager.ts`, `HitTestEngine.ts`, `ToolRegistry.ts`,
  `positionRenderer.ts`. Added: 2026-12-09.

### Never build an Intl formatter per label per frame
- Symptom: dragging a position spent most script time in `toLocaleString` and
  `zonedTimeParts` (CPU profile of a 4 s drag).
- Cause: `Number#toLocaleString(locale, options)` and `new Intl.DateTimeFormat` build a
  formatter on every call; canvas renderers and axis formatters call them many times a frame.
  `getComputedStyle` per frame for the pane colour adds more.
- Do: cache formatters in a module `Map` keyed by their options (`positionRenderer.ts`
  `formatNumber`, `chartTheme.ts` `zonedFormat`, `chartLegendFormat.ts` `fixed`, which the
  legend's change text runs on every crosshair move); read the pane colour via
  `paneBackground()` (`plugins/shared.ts`, cached per theme).
- Where: profile with Playwright CDP `Profiler` while dragging. Added: 2026-12-09.

### Palette visibility comes from the manifest
- Do: `isDrawingToolListedInPalette` (`types/drawingToolManifest.ts`) decides what both
  `DrawingToolbar` and `MobileDrawingPalette` show. Do not filter tool lists locally.
- "87 drawing tools" in the READMEs = `ALL_DRAWING_TOOL_IDS` minus 5 cursors, eraser and
  measure; update the README if that count changes.

### Arrow keys must not fight a selected drawing
- Do: Left/Right scroll the chart only when no drawing is selected (check both
  `selectedDrawingIdAtom` and `selectedDrawingIdsAtom`); a selected drawing owns the arrows.

### Tool variants are data, not branches
- Symptom: Trendline / Ray / Extended line / Info line / Trend angle, the axis lines, the
  channels and the four Pitchforks each had their own plugin and drifted apart from TradingView
  (different handles, labels, stats, defaults).
- Cause: per-tool files copied and modified behaviour instead of sharing it.
- Do: declare differences in `types/drawingToolManifest.ts` (`defaultProperties`, `axisLine`,
  `lineDecoration`, `channelSecondLine`, `coordinateRows`, `settingsFeatures`) and read them with
  `resolveDrawingProperty(drawing, key)`. One factory registers all variants
  (`LineFamilyTools.ts`, `AxisLineTools.ts`, `ChannelTools.ts`, `PitchforkTools.ts`).
  Selection chrome (blue handles, axis badges and bands) is shared: `shared.ts` `handle` /
  `squareHandle`, `axisLabels.ts` `drawSelectionAxisMarkers`.
- Where: 2026-12-02 TradingView parity pass for the Trend tools group.

### Append indicator panes without replaying earlier series
- Symptom: adding MACD after volume and RSI caused a long chart frame even when its
  runtime request finished later. Canvas geometry reads forced repeated layout.
- Cause: an order change disposed all series, even for a pure append. Each canvas resize
  wrote CSS and immediately read client rectangles to round both ends in device pixels.
- Do: keep existing series only when the old pane order is an exact prefix and the live
  count matches. Rebuild on reorder. For integral device spans use the assigned size,
  keeping native geometry reads for fractional spans and the native observer for DPR changes.
- Where: `PriceChart.tsx`, `chart-time-scale-loader.cjs`, `tests/browser/chartTimeScaleLoader.spec.ts`.
  Added: 2026-12-21.

### Keep drawing gesture locks separate from chart paints
- Symptom: consecutive two-point placements requested a full chart paint on each lock
  and unlock, even when the data and viewport had not moved.
- Cause: the native model invalidates the entire chart for input-only option patches.
- Do: keep the model merge and the widget's wheel listener. Skip model invalidation
  only for a paired handleScroll and handleScale patch with no other keys. Keep the
  actual pointer image in DrawingLayer and share identical full crosshair options.
- Where: `PriceChart.tsx`, `chart-time-scale-loader.cjs`, `chartTimeScaleLoader.spec.ts`.
  Added: 2026-12-21.

### Keep immutable drawing work out of the next placement
- Symptom: placing the next Fibonacci drawing repeatedly encoded and repainted earlier levels.
- Cause: the synchronous writer parsed the prior registry and cloned all rows per edit.
  The canvas also discarded the static prefix between finishing and starting a drawing.
- Do: validate and serialize a changed drawing once. Compare the stored JSON before reuse
  so edits from another tab survive. Keep handles outside the painted prefix, compare
  drawing identities in paint order and invalidate on viewport or pane changes.
- Where: `drawingRegistryWriter.ts`, `CanvasRenderer.ts`, `drawingSyncScope.test.ts`,
  `canvasRendererCache.test.ts`. Added: 2026-12-21.

### The canvas render memo compares drawings by identity
- Symptom: a new setting changed the store but the canvas did not repaint until pan/zoom.
- Cause: the memo hashed a hand-written list of drawing fields; new fields were missing.
- Do: drawings are immutable, so `CanvasRenderer.drawingsHash` uses per-object identity
  tokens. Never mutate a drawing in place; never build a fresh copy per frame (DrawingLayer
  caches its `_textEditing` copy by input).
- Where: `renderer/CanvasRenderer.ts`, `DrawingLayer.tsx`. Added: 2026-12-02.

### Migrate stored drawings by shape
- Do: when a tool's anchors change meaning, add an entry to `LEGACY_POINT_MIGRATIONS` in
  `persistence/drawingCodec.ts` that matches only the legacy shape (e.g. 4-point Disjoint
  channel -> 3 points) and returns `migrated: true` so the store persists it once. Do not bump
  `CURRENT_DRAWING_SCHEMA_VERSION` for this (it would mark every drawing migrated).
- Where: `tests/drawing/drawingCodec.test.ts`. Added: 2026-12-02.

### Settings dialog has two render branches
- Symptom: a Coordinates change worked for one tool family only.
- Cause: `ObjectSettingsDialog` renders a text-profile branch and a general branch.
- Do: shared tab bodies are built once (`coordinatesTab`, `visibilityTab`); style controls
  for the line profile live in `settings/LineStyleSections.tsx` keyed on settings features.
  After a scripted edit, grep that it landed in every copy.

### Indicator history context is warm-up only, and series stay on chart bars
- Symptom: in fixture/Replay-like views MA/VWAP/RSI/VSA described other prices and dates than
  the candles (fixture at 111, indicators at 0.25), the time scale jumped months ahead, the
  candles vanished and the drawing harness never reached a "paintable viewport" (all drawing
  Playwright specs failed while the local Go API was running).
- Cause: `resolveRuntimeCandles` merged provider history over the whole range, including bars
  newer than or overlapping the chart's series; `indicatorSeriesDataForCandles` passed every
  runtime point through, so foreign times became new time-scale slots.
- Do: only bars strictly older than the chart's first candle are merged
  (`services/indicatorRuntimeCache.ts`), and non-reference series are clipped to the chart's own
  bar times (`services/indicatorSeriesProjection.ts`). TradingView has indicator values only on
  chart bars.
- Where: `tests/chart/indicatorSeriesProjection.test.ts`. Added: 2026-12-02.

### Indicator panes are sized by stretch factor, not pixels
- Symptom: with two indicator panes and the bottom panel open, VSA collapsed to a ~10px strip and
  its legend overlapped the RSI pane.
- Cause: `pane.setHeight(124)` per pane converts to stretch factors at that moment; later panes
  and container resizes squeezed earlier ones.
- Do: stretch factors from `chartVisualProfile.ts`: each indicator pane 1, price pane
  `mainPaneStretch(n, desktop)`: desktop 2 for any n (measured on tradingview.com 2026-12-10:
  503/252 px with one pane, 377/189/188 with two; the old "one pane = 25%" was never measured),
  mobile max(3, 2n) so mobile legend cards do not cover the tap area.
  Guarded by `tests/chart/chartVisualProfile.test.ts`, `tests/browser/mobileDrawing.spec.ts`.
  Added: 2026-12-02, corrected 2026-12-10.
- A pane rebuild that is only a reorder (Move pane up / down) must keep each pane's factor
  (`paneStretchFactors`): a separator drag changes the factors, and TradingView moves a
  resized pane with its height (measured 2026-12-10, 261/133 px swapped places).

### Observe pane rows when they exist, not when the layout effect runs
- Symptom: after dragging a pane separator the indicator legend (and pane buttons) stayed at
  the old pane top, 60 px off (found 2026-12-10 by `indicatorPaneOrder.spec.ts`).
- Cause: `chart.addPane()` does not create the pane's `<tr>` yet; `pane.getHTMLElement()`
  returned null when the effect wired its ResizeObserver, so only the container was observed.
  ResizeObserver does fire for the rows once they are observed.
- Do: observe pane rows from inside the (rAF) measurement (`observePaneRows` in
  `PriceChart.tsx`); never capture `getHTMLElement()` results right after `addPane`.
- Where: `PriceChart.tsx` pane legend effect; `tests/browser/indicatorPaneOrder.spec.ts`.
  Added: 2026-12-10.

### A maximized pane hides the other panes' rows and is drawn even when collapsed
- Symptom (user, 2026-12-14): Better RSI above the price pane, collapsed, then Maximize: an
  empty pane (no lines, no scale) with a strip of squashed candles at the bottom; maximized
  panes always had a 2 px candle strip and a separator at the edge.
- Cause: a collapsed pane's series are removed (legend row only) and Maximize changed only
  stretch factors. Lightweight Charts 5.3 keeps every pane at least 2 px (`Math.max(h, 2)`)
  plus 1 px separators even at stretch factor 0, and rounds `chart.resize` heights down to even.
- Do: the series filter uses `drawnCollapsedPanes(collapsed, maximizedPaneId)`
  (`indicatorPaneLayout.ts`), never `collapsedPaneIds` directly. `chartMaximizedPane.ts`
  hides the other rows (`showMaximizedPaneRows`, table height `auto` so the browser does not
  spread the hidden height over the shown rows) and grows the chart by
  `maximizedPaneExtraHeight` (separators, plus 2 px per pane when the maximized pane is last).
  Re-apply after every `chart.resize` (it rewrites the table height) and after measurements
  (pane rows appear a render after `addPane`).
- Where: `PriceChart.tsx`, `tests/chart/chartMaximizedPane.test.ts`,
  `tests/browser/indicatorPaneOrder.spec.ts` (collapse + maximize step). Added: 2026-12-14.

### Move a pane right after addPane() with swapPanes, not IPaneApi.moveTo
- Symptom: reload with the price pane moved below an indicator pane crashed the chart
  ("Assertion failed: Invalid pane index" in PriceChart's layout effect).
- Cause: lightweight-charts 5.3 `IPaneApi.moveTo(i)` checks `i` against the pane *widgets*,
  which are created on the next render after `chart.addPane()`; `chart.swapPanes` checks
  the model panes and works at once.
- Do: reorder freshly added panes with adjacent `chart.swapPanes` (PriceChart rebuild).
- Where: `PriceChart.tsx` pane rebuild; `tests/browser/indicatorPaneOrder.spec.ts` (reload
  step). Added: 2026-12-10.

### Offset every HTML overlay by the left price axis
- Symptom: with a left axis visible, drawings, alerts, labels and legends would sit one axis
  width left of their bars (LWC x coordinates start after the left axis).
- Cause: `timeToCoordinate`/`coordinateToTime` are plot coordinates; the chart element
  starts at the left axis. Its visibility is chart-wide (`leftPriceScale.visible`, read
  from pane 0) and its width changes with the values shown.
- Do: lay overlays out inside frames that start at `paneLegendLayout.leftInset` (price
  pane frame, Pine pane overlays, pane legends, `--chart-plot-left`); anything that adds
  an x to the chart element's rect adds `chartPlotLeft(chart)`. Re-measure on
  `timeScale().subscribeSizeChange`. Canvas overlays measuring their own rect need nothing.
- Where: `PriceChart.tsx`, `chartRegistry.ts`; `indicatorPaneOrder.spec.ts` "left price axis".
  Added: 2026-12-10.

### Paint an indicator's labels and tables with a primitive of its own last series
- Symptom: Pine labels and tables vanished when an overlay moved to its own pane; as HTML over the chart they were set on every
  viewport frame, stood over the crosshair and were missing in chart snapshots.
- Cause: they were projected outside the chart, with the candle series, and drawn by React.
- Do: add one output after the others (`withTextLayer`) and attach the primitives to its series: pane, scale, clipping, paint order and
  removal come with the series. The scale asks a series for its range and the place of a price only while it has a point in view or to
  the right of it. So give the host one point at the last label, on a bar of the chart, never after the last one: with it at the first
  label all labels vanished once that one was scrolled out to the left. Take prices from a plot of the script, else from the host. Return the room for labels as pixel margins in `autoscaleInfo`.
- Where: `indicatorTextLayer.ts`, `pineTextLayer.ts`, `pineLabelPrimitive.ts`; `indicatorPaneOrder.spec.ts` "Pine labels". Added: 2026-12-22.

### Keep a painted table as a picture, by the identity of its data
- Symptom risk: every tick brings a new result object and repaints the pane; laying out and painting all cells each time costs more
  than the candles.
- Do: compare the new tables with the drawn ones by value once per result (`plainDataEqual`) and keep the old objects when equal; key the
  picture by the object. Only a cell sized in per cent depends on the pane's size (`followsPaneSize`). Count paints
  (`pine.table.painted`) and assert 0 for a tick and a zoom.
- Where: `pineTablePrimitive.ts`, `tests/browser/pineVisuals.spec.ts`. Added: 2026-12-22.

### Set an overlay price scale through its series
- Symptom: Move to (second indicator in a pane) crashed the chart: "Trying to apply price
  scale options with incorrect ID: indicator:<id>".
- Cause: `chart.priceScale(id, pane)` throws for an overlay scale id no series uses yet (an
  indicator whose result has no series yet).
- Do: `series.priceScale().applyOptions(...)` / `.setAutoScale(true)` on the created series.
- Where: `PriceChart.tsx` indicator series effect; `indicatorPaneOrder.spec.ts` "Move to".
  Added: 2026-12-10.

### Never assume pane 0 is the price pane
- The user can move the price pane (TradingView "Move pane down"). Get the candle series with
  `chartPriceSeries(chart)`, its pane with `chartPricePaneIndex(chart)` and its top with
  `chartPricePaneTop(chart)` (`chartRegistry.ts`); coordinates from `priceToCoordinate` are
  relative to that pane. Price-pane overlays go inside PriceChart's `[data-price-pane-frame]`
  (it follows the pane); outside PriceChart use `--chart-price-pane-top`. Added: 2026-12-10.

### Read live bars from `proj.market.candles`, not only the creation snapshot
- Symptom: Anchored VWAP stopped at the bar where it was created; ranges could not show volume.
- Cause: data tools rendered `drawing.dataSnapshot` (captured once at creation, never refreshed
  on edits), and `DrawingMarketContext.candles` was typed without `open`/`volume` although
  `DrawingLayer` passes full chart candles.
- Do: render from `proj.market.candles` when they cover the anchor, fall back to the snapshot.
  Hit tests get no projector market data, so cache the series computed in `render` in a
  `WeakMap<Drawing, ...>` (`liveVwapSeries`) and reuse it in `hitTest`/`boundingBox`.
- Where: `tools/plugins/DataDrivenTools.ts`, `tools/plugins/measureLabels.ts` (`volumeBetween`),
  `drawing/drawingRenderer.ts`. Added: 2026-12-03.

### A tool's plugin and manifest must change point counts together
- Symptom: after changing Forecast from 3 to 2 points, the dev page threw "Drawing adapter
  creation contract disagrees with manifest: forecast" until both files were saved.
- Cause: `registerTool` checks the adapter's min/max points against the manifest at import.
- Do: change the manifest entry and the plugin in the same edit; keep reading only the first
  points so stored drawings with more points still render (Position forecast ignores the old
  third point).
- Where: `tools/ToolRegistry.ts`, `tools/plugins/PositionForecastTool.ts`. Added: 2026-12-03.

### Derive a drawing's alert target from what the renderer draws
- Symptom: a trend line extended right crossed the price on the chart, no alert fired, and
  after point B the toolbar had no "Add alert".
- Cause: `dynamicLineTargets` chose the domain from the tool name (`ray`, `extendedLine`)
  and ignored the drawing's `extend` setting, so every trend line was a segment that
  expired at B.
- Do: resolve `extend` with `resolveDrawingProperty` (own value, then tool default) and map
  it like `extendSegment` does: right = ray A->B, left = ray B->A, both = infinite.
  Reuse `drawnLineTarget` in `drawingAlertCapabilities.ts` for any new line-like target.
- Where: `drawingAlertCapabilities.ts`, test "line alerts follow the extension the line
  draws" in `tests/drawing/dynamicAlerts.test.ts`. Added: 2026-12-04.

### Let the paint say where a text is
- Symptom: "Add text" buttons and editors over the canvas lagged a price-axis rescale and sat 1-2 px off the painted text.
- Cause: DOM overlays computed the position a second time, from their own copy of the geometry.
- Do: a tool calls `attachText`, which reports its place during the paint (`reportPlacedText`). Hit test, cursor, editor and test
  harness (`placedText(id)`) read `CanvasRenderer.placedTexts()`. Never compute a text's position outside the paint.
- An editor can be ended by the chart press, its own document listener and blur: all go through `commitTextEdit`, which
  clears the session ref first, so the second one finds nothing.
- Where: `attachedText.ts`, `CanvasRenderer.ts`, `DrawingLayer.tsx`. Added: 2026-12-22.

### Hand every inline editor's draft to the transform session
- Symptom: typing in a new Text drawing and clicking the chart deleted the text (production, 2026-12-04).
- Cause: the standalone editor never reported its draft, so the outside pointerdown committed the
  session with the empty initial text and the empty-text rule removed the drawing.
- Do: pass `onDraftChangeAction` to every editor DrawingLayer renders (`TextBoxEditor` and the legacy
  `TextEditor`); a press outside, blur and Escape all commit the latest draft through one guarded path.
- A new Text is one history step: `TextEditSession` with `isNew` creates it when the typing ends. A Text left empty stays selected until
  it is deselected and then goes without a step (`emptyTextRef`).
- Where: `chart/DrawingLayer.tsx`, `drawing/TextBoxEditor.tsx`, `interaction/TextEditSession.ts`. Added: 2026-12-04, 2026-12-23.

### Pixel-sized tools settle their size on commit
- Symptom: resizing an Image by a corner moved it or jumped by a bar; the stored box drifted.
- Cause: the picture has one time/price anchor and a CSS-px size, but the transform session only knows
  points snapped to bar times.
- Do: mark the tool `pixelSized` in the manifest (drag projection keeps sub-bar time), let `moveAnchor`
  return live `[centre, pointer]` points, and turn them back into `{points:[centre], imageSize}` in the
  adapter's `settleTransform`; the manager merges that patch into the undoable commit.
- A drag that compares the pointer with where it began (scale, turn) needs both read by the same projection: `dragStart` taken at whole bars and
  the pointer between bars made an icon jump at the first pixel.
- Where: `tools/plugins/{ImageTool,IconTools}.ts`, `DrawingInteractionManager.handleUp`, `tests/drawing/{textImageTools,iconTools}.test.ts`.
  Added: 2026-12-04, 2026-12-23.

### Scale one font on the canvas instead of setting a new font size every frame
- Symptom: scaling an Icon by its corner took 4.4 ms a frame, moving it 0.2 ms.
- Cause: every fractional `ctx.font` size is a new font for the browser, with its own outlines.
- Do: draw at one size and `g.scale()` (0.3 ms). Measure a glyph's ink once per glyph at that size.
- Where: `tools/plugins/IconTools.ts` (`FONT_PX`, `inkOf`). Added: 2026-12-23.

### Handle clipboard pictures in the `paste` event, never in the Ctrl+V keydown
- Symptom: Ctrl+V of a screenshot did nothing.
- Cause: the keydown handler called `preventDefault()` for drawing copy/paste, which cancels the browser
  `paste` event and its clipboard files.
- Do: let Ctrl+V's keydown pass and handle a document `paste` listener: a picture file goes to the
  Image tool (`onImagePaste`), otherwise the drawing clipboard is pasted.
- Where: `interaction/DrawingInteractionManager.ts`. Added: 2026-12-04.

### Drawing bodies are clipped to the pane; scale badges go through `paintOnAxis`
- Symptom: a trend line with Extend right, or a ray, kept going through the price-axis column
  to the canvas edge (production USDCHFm 4H). TradingView stops it at the pane edge.
- Cause: the drawing canvas covers pane + price scale + time scale, and `renderDrawing`
  called `adapter.render` without a clip.
- Do: `renderDrawing` clips to `paneRight(proj)` x `paneBottom(proj)` whenever the scale
  sizes are known. Anything a tool paints on a scale from inside `render` must go through
  `paintOnAxis(g, proj, paint)` (`tools/plugins/axisLabels.ts`): it queues on
  `proj.axisPaints` and `renderDrawing` runs the queue after the clip is lifted.
  `drawPriceAxisValueLabel`/`drawPriceAxisLabel`/`drawTimeAxisLabel` and the position
  tool's `drawAxis` already do; a new badge drawn straight onto `g` will be clipped away.
  In-pane text clamps should use `paneRight`/`paneBottom`, not `proj.width`/`proj.height`,
  or the label is cut at the scale. `drawSelectionAxisMarkers` runs outside
  `renderDrawing` and needs nothing.
- Indicator panes (2026-12-12): the canvas sits in `data-price-pane-frame`, which starts at the
  price pane's top and reaches down over every pane below it to the time scale. With VSA/RSI/MACD
  below, Fib levels and position zones were drawn over the VSA pane. `paneBottom(proj)` is now
  the price pane's bottom (`proj.paneHeight` = `chart.paneSize(chartPricePaneIndex(chart))`,
  also a render-memo key so a pane added under existing drawings repaints the clip); anything
  placed on the time scale uses `timeScaleTop(proj)`, never `paneBottom`.
  Exception: a manifest `spansPanes` tool (Vertical line, measured on TradingView) is clipped
  at `timeScaleTop(proj)` and its stroke runs through the panes below; Crossline is not.
- Where: `drawing/drawingRenderer.ts`, `tools/plugins/axisLabels.ts`,
  `tools/positionRenderer.ts`, `DrawingLayer.tsx` (`paneHeight`); test
  `tests/drawing/drawingPaneClip.test.ts`. Added: 2026-12-04. Updated: 2026-12-12.

### Clamp in-pane labels only while their drawing is in view, and never on top of each other
- Symptom: production ETHUSDm 1m (2026-12-07): a closed Long with "Always show stats" far
  above and left of the visible range drew its Target, Stop and PnL/RR labels piled on each
  other in the pane's top-left corner, over the legend.
- Cause: `drawStats` always drew, and `statsLabel` clamped each label to the pane on its own,
  so every label of an off-screen box landed on (2, 2).
- Do: skip stats when the box (plus the label gap) does not touch the pane (`sceneInPane`);
  when a label had to be pinned, lay the labels out with `stackStatsLabels` so they stack
  instead of overlapping. Labels of a box inside the pane keep their exact places. Any other
  tool that clamps text to the pane needs the same "in view?" check first. The same holds for
  price-axis badges: a level outside the visible price range gets no badge (the position
  tool's `axisLabel`), otherwise a far-away stop reads as the top price of the scale.
- Where: `tools/positionRenderer.ts`; tests in `tests/drawing/drawingPaneClip.test.ts`.
  Added: 2026-12-07.

### The indicator status line is one value per Pine output at the crosshair bar
- Symptom: AUDJPY SMA read "106.2" next to TradingView's "106.234"; values never followed the
  crosshair; hlines and constant plots were hidden by guessing ("constant series" filter),
  linebr plots (split into many series) vanished, and ADR showed one "∅" per drawing.
- Cause: the legend formatted with `toFixed(1)` and filtered series by heuristics instead of
  carrying Pine's own rules in the runtime contract.
- Do: the backend says what belongs in the status line: `statusLineVisible: false` for
  `hline()`, every drawing object (vector `object_runtime.go` and stateful `lineSeries` /
  `boxSeries`) and plots whose `display` drops `display.status_line` (`pine_display.go`, both
  engines); linebr segments share `statusLineKey`. The frontend only formats:
  `indicatorStatusLineValues` / `formatStatusLineValue` / `statusLineBarTime`
  (`services/indicatorStyle.ts`) read each output at the crosshair bar of this chart (else the
  latest bar), print na as "∅", colour each value with its point colour, use script precision
  else the symbol `pricePrecision` with thousands separators, volume "892" / "12.35 K",
  percent 2 decimals. `IndicatorLegend` subscribes to `crosshairAtom` itself so a mouse move
  re-renders the legend rows, not `PriceChart`.
- Where: `tests/chart/indicatorStyle.test.ts`, `backend/internal/pineruntime/pine_display_test.go`.
  Added: 2026-12-10.

### Pine helpers shared by both engines live in one file each
- Symptom: `str.tostring(70, "#.#")` printed "70.0" (TradingView: "70"), and the two engines
  formatted differently (`format.percent` had 1 decimal in the stateful VM); `request.security`
  daily buckets and `ta.vwap` anchored on UTC days while TradingView uses the symbol session.
- Cause: the vector evaluator (`expression.go`, `object_runtime.go`) and the stateful VM
  (`stateful_eval.go`) each had their own copy of formatting and time bucketing.
- Do: number text goes through `formatPineNumber` / `formatPineMessage` (`pine_format.go`),
  display flags through `pineDisplayFlag` (`pine_display.go`), every day/week/month/intraday
  bucket through `tradingCalendar.periodStart` / `dayStart` (`trading_calendar.go`). A new Pine
  rule gets one helper and both engines call it; add the measured TradingView cases to the
  helper's test table.
- Where: `pine_format_test.go`, `trading_calendar_test.go`. Added: 2026-12-10.

### syminfo.timezone is the exchange zone, never the chart display zone
- Symptom: with the calendar honouring `timezone`, a user who picks "Asia/Ho_Chi_Minh" on the
  chart would have moved VWAP resets and daily `request.security` buckets to Vietnamese
  midnight.
- Cause: `PriceChart` sent the chart display zone as the runtime `timezone`.
- Do: send no zone (the MT5 bars' calendar is the UTC epoch base: `timenavigation` reports
  `TimeZone.Data = "UTC"`; "Exchange" is only a display zone). Send `timezone`/`session`/
  `weekStart` only from real exchange metadata (TradingView OANDA forex: America/New_York,
  "1700-1700", Monday weeks).
- Where: `PriceChart.tsx` (`indicatorRuntimeContext`), `trading_calendar.go`. Added: 2026-12-10.


### Pine drawings past the last bar carry futureExtension, never future points
- Symptom: the newest FVG box stopped at the last bar (TradingView draws it 20 bars further);
  extend.right lines used to emit 12 synthetic future points.
- Cause: the frontend drops points that are not on a chart bar (rule 1: future points add
  time-scale slots), so anything right of the last bar was lost or created empty slots.
- Do: clip the drawing with `clipObjectToChartBars` (both Pine engines) and send
  `futureExtension {bars, value, toEdge}`; `ReferenceExtensionPrimitive` paints it using
  `timeToIndex` + `logicalToCoordinate`.
- Where: `backend/internal/pineruntime/object_extension.go`, `frontend/src/components/chart/referenceExtensionPrimitive.ts`,
  `object_extension_test.go`, `tests/chart/referenceExtension.test.ts`. Added: 2026-12-10.

### request.security needs the requested timeframe's own history
- Symptom: ADR levels on the oldest loaded days differed from TradingView (partial or na
  daily averages), even with identical chart bars.
- Cause: we aggregated only the chart's bars into daily bars; TradingView loads the daily
  series with its own history. Also the stateful VM returned na for `expr[n]` on any
  non-identifier expression, so `ta.sma(high - low, n)[1]` was na in that engine.
- Do: go through `securityHistorySource.withHistory` (older MT5 bars, only those on the
  calendar's period boundary) in both engines; test both engines (force the VM with an
  array) whenever you touch request.security.
- Where: `pineruntime/security_history.go`, `cmd/api/pine_security_history.go`,
  `security_history_test.go`, `stateful_eval.go` expressionHistoryAt. Added: 2026-12-10.

### Send per-bar Pine visuals as ordinary aligned series, and give the series a steady colour
- Symptom: with `bgcolor`, `barcolor` or `plotcandle` on, a tick restyled the series (`applyOptions` is a full repaint), and a return
  to a cached interval wrote all candles twice.
- Cause: the series' key colour was the last bar's, which changes with the forming bar; and the effect that applies `barcolor` did not
  know that the candle write just before it had used the new colours already.
- Do: take the key colour from the first bar when points have their own. Every full candle write notes the colours it used
  (`writtenBarColorsRef`). A point type with new fields must be compared in `pointsEqual`, or its changes are never written.
  A series without values (`indicatorHasValues`) must be left out by whatever reads prices, like the magnet: its value is 0.
- Where: `stateful_output.go` (`markSeries`), `barColors.ts`, `PriceChart.tsx`, `tests/browser/pineMarks.spec.ts`. Added: 2026-12-22.

### A flag that moves one output to another pane splits the result, not the renderer
- Symptom risk: `force_overlay` could be a check in every place that picks a pane, a scale, a magnet value or a primitive.
- Do: split the result once into parts with a pane and a scale each (`indicatorDrawnParts`), key series stores by part and legends by
  indicator. A result without the flag stays the same object, so nothing is written again.
- Where: `indicatorDrawnParts.ts`, `PriceChart.tsx` (`writePart`). Added: 2026-12-22.

### Read each argument of a Pine built-in once
- Symptom: `plotcandle(o, f(), l, c)` drew highs four steps ahead of the script.
- Cause: every accessor of `pineArguments` (`number`, `text`, …) evaluates its expression, and `newPlot` took argument 1 for the title,
  which is the high there. A function that keeps state (`var`, `ta.*`) counts each evaluation as a call.
- Do: read an argument into a variable and pass the value on (`location(index)` / `zone(value)`). To check a new table entry, count the
  evaluations per call and index in a temporary copy of the package while its tests run: on 2026-12-22 none were left.
- Where: `builtins_plot.go`, `TestMarksCalculateTheirArgumentsOnce`. Added: 2026-12-22.

### Keep isolated plot.style_linebr values; split linebr on both engines
- Symptom: Better RSI "Oversold color" missed every single-bar RSI >= 70 / <= 30 (23 of 152
  bars on AUDJPYm 15m) and the legend showed ∅ on those bars; in the stateful VM a linebr
  plot was one series that bridged na gaps like plot.style_line.
- Cause: `lineBreakPlotSeries` dropped segments shorter than 2 points; the VM's
  `plotSeries` never looked at the style.
- Do: build per-bar points and call `lineBreakSegments` (one series per run, one-point runs
  kept, shared `StatusLineKey`). The frontend draws a one-point plot as TradingView's
  half-bar dash (next lesson). Cap only
  drawing objects in `statefulLimitSeries`, never plot segments.
- Where: `pineruntime/compiler.go`, `stateful_runtime.go`, `linebr_segments_test.go`.
  Added: 2026-12-10.

### Draw Pine plot() lines with PinePlotLinePrimitive, not the LineSeries stroke
- Symptom: line ends and isolated linebr values were a few px off TradingView at most zooms
  (isolated value s wide instead of s/2 + w; runs ended flush on the bar; dashes too short).
- Cause: lightweight-charts strokes with butt caps, draws a one-point series as ±barWidth/2
  and can put bar centres on x.5. TradingView (PaneRendererLine): round cap/join, isolated
  point x ± 0.25·barSpacing, colour change starts a new stroke at the previous point
  (segment ending at bar i has bar i's colour), dashes [w,3w] dotted / [5w,6w] dashed with
  offset P - (D % P) - dash[1], x rounded to whole pixels.
- Do: series with `plot: true` (set by both Pine engines on plot() only) get
  `lineVisible: false` plus `PinePlotLinePrimitive` (`walkPinePlotLine`), so data, autoscale,
  crosshair, last value and price line stay with the LineSeries. Fills and drawings keep LWC
  butt caps (TradingView's line.new is butt-capped too). hlines: next lesson. Measure at 3/6/14/30 px
  spacing and widths 2/8 with transparent lo/hi plots so the line is not at the pane edge.
- Where: `chart/pinePlotLinePrimitive.ts`, `PriceChart.tsx`, `tests/chart/pinePlotLine.test.ts`,
  `pineruntime/plot_line_contract_test.go`. Added: 2026-12-10.

### Stroke an hline across the whole pane in one path
- Symptom: hline dashes were LWC's [2w, 2w] and restarted at the first bar and at the last
  bar (three strokes: left extension, series, right extension).
- Cause: TradingView draws hline as one butt-capped stroke from the pane's left edge with
  the plot dash patterns (measured w2: dashed 10/12, dotted 2/6; w8: 40/48).
- Do: `paintsWholeGuideLine(series)` hides the hline's series line; `ReferenceExtensionPrimitive`
  strokes [0, pane width] with `pinePlotDashPattern` scaled by the pixel ratio, offset 0.
- Where: `chart/referenceExtensionPrimitive.ts`, `tests/chart/referenceExtension.test.ts`.
  Added: 2026-12-10.

### Stroke Pine drawings with PineDrawingPrimitive and TradingView's drawing dashes
- Symptom: line.new dashes were LWC's [2w, 2w] / [w, w]; box.new borders were not drawn at
  all (the runtime sent fill only).
- Cause: drawings use their own dash table on TradingView: dashed [5w, 6w], dotted [w, 2w]
  (plot/hline dots are [w, 3w]), butt caps, dash from x1; a box outline is one closed path
  clockwise from the top-left corner. Defaults: border color.blue, width 1, solid; na = none.
- Do: the runtime sets `drawing: "line" | "box"` and `border` (both engines);
  `pineDrawingShapeFor` + `PineDrawingPrimitive` stroke the whole drawing (future part too),
  the series keeps data/autoscale with `lineVisible: false`, `referenceExtensionFor` skips
  drawing lines. Measure with a separate-pane probe and transparent lo/hi plots.
- Where: `chart/pineDrawingPrimitive.ts`, `tests/chart/pineDrawing.test.ts`,
  `pineruntime/drawing_border_test.go`. Added: 2026-12-10.

### Carry drawing extend/arrow/text as runtime fields, oriented before clipping
- Symptom: extend.left/both, arrow styles and box text were ignored; extend.both did not even
  extend right; the VM failed on box.set_*/line.set_* other than x2.
- Cause: the runtime only knew extend.right; arrows and text were never sent.
- Do: `drawingExtendLeft/Right`, `drawingArrow` + `orientedArrow` (swap left/right when
  x1 > x2, before `clipObjectToChartBars`) and `boxDrawingText` (`drawing_style.go`) are
  shared by both engines; VM members go through `drawingObjectCall` for both
  `box.set_x(b, ...)` and `b.set_x(...)`. Frontend draws them in `PineDrawingPrimitive`;
  a borderless box still gets a shape when it has text or extend.left.
- Where: `pineruntime/drawing_style_test.go`, `tests/chart/pineDrawing.test.ts`. Added: 2026-12-10.

### Give line.new no price-scale label and a 1 px default width on both engines
- Symptom: on the VM an extend.right line.new put a coloured label on the indicator scale;
  on the vector engine a line.new without width was 2 px.
- Cause: unmeasured defaults (VM: label while the line reaches past the last bar; vector:
  `objectLineWidth` fell back to 2). TradingView shows only plot labels and draws width 1.
- Do: keep drawings' `LastValueVisible` false and compare a probe's API output across both
  engines field by field (not only the data) during a live check.
- Where: `stateful_runtime.go` lineSeries, `object_runtime.go` objectLineWidth,
  `drawing_style_test.go`. Added: 2026-12-10.

### Keep Pine % and math.* in one table for both engines
- Symptom: the vector engine rejected `bar_index % 4` ("unsupported token '%'") and
  `math.floor(series)` returned nothing, so scripts silently fell to errors or blank plots.
- Do: operators go through `pineModulo` (math.Mod: -7 % 3 = -1, x % 0 = na, checked on
  TradingView); unary math functions live in `pineUnaryMath` (`pine_math.go`) used by
  `expression.go` and `stateful_eval.go`. Add new ones there, test both engines.
  `math.round(x, precision)` is `pineRound`: half away from zero on the shortest decimal
  text (TradingView: 1.005 -> 1.01, binary math.Round(100.4999...) would give 1.00).
- Where: `pineruntime/pine_math_test.go`. Added: 2026-12-10.

### Price-scale labels belong to plots only, in the symbol precision
- Symptom: Better RSI on XAUUSD showed labels 80.00/70.00/.../20.00 on its scale and the RSI
  label read 59.20 while the legend read 34.837; TradingView shows no hline labels, 3 decimals
  everywhere, and a red 25.496 label for "Oversold color" (a linebr plot that was na on the
  last bars).
- Cause: hline series had no `lastValueVisible`, so the frontend default (`true` in a separate
  pane) labelled them; outputs without a script precision got lightweight-charts' default 2
  decimals; every linebr segment had its label turned off.
- Do: the backend sets `LastValueVisible: false` on hlines (both engines) and leaves the newest
  linebr segment with the plot's own setting (`lineBreakSegments`). The frontend passes the
  symbol precision to `indicatorSeriesPriceFormatOptions(series, precision)` and keeps it in
  the style signature so a symbol change re-applies it.
- Where: `pineruntime/price_scale_label_test.go`, `tests/chart/chartVisualProfile.test.ts`.
  Added: 2026-12-10.

### A stored field the renderer starts honouring needs a migration for old payloads
- Symptom: user report 2026-12-11 (USDCHFm 1h): Long positions drew a blue entry line;
  new ones were grey.
- Cause: before 2026-12-03 every drawing, positions included, was created with the global
  draw colour (#2962ff) in `color`, which the position renderer ignored. 6c13deb made
  `color` TradingView's "Lines" colour, so every old position turned blue.
- Do: when a renderer starts reading a field it used to ignore, look at what old payloads
  hold in it and migrate that legacy shape in `drawingCodec.ts` (shape-based, like
  `LEGACY_POINT_MIGRATIONS`, no schema bump), keyed on fields only old payloads have
  (`positionStats` without `positionInfoBlocks`) so a colour picked later is kept.
- Where: `persistence/drawingCodec.ts` (`legacyPositionLineColor`); test
  `tests/drawing/drawingCodec.test.ts`. Added: 2026-12-11.

### Long/Short labels: centred PnL label, TradingView number formats
- Symptom: user report 2026-12-11: with a stop a few ticks from the entry, the PnL / Qty /
  ratio label covered the whole red zone; numbers read "1,021,079.21", "0.0008", "Open PnL: 0".
- Cause: the middle label was drawn from entry + 12px downwards; numbers used grouped
  `Intl` formats and `formatPriceByTick`, which trims trailing zeros.
- Do: centre the middle label on the entry line; target and stop labels touch the box (gap 0).
  When the widest label leaves <= 8 px of the box (after a 6 px anchor radius) move the middle
  label 0.5h + 14 px into the larger zone and stand target/stop 14 px off the box. Label height is
  `round((lines + 2/3) * fontSize)`, padding and radius 4, white border on the middle label only.
  Paint middle, stop, target: on a box of a few pixels TradingView's labels cover each other too, and
  this order keeps target and stop readable. Amounts and qty without digit grouping, tick offsets
  grouped, prices with `formatPriceFixedByTick`, PnL with the price formatter, percent 3
  decimals, Qty via `roundPositionQty` (Default floors, crypto 3 decimals).
- Do: for exact rules, read TradingView's own code, not only screenshots: load the charting
  library demo in headless Edge, save every `.js` response, create the tool
  (`createShape(..., { shape: "long_position", overrides })`) so its lazy chunk loads, then
  grep the chunk (`line-tool-risk-reward.*.js` holds `_roundQty`, `_createLabelsRenderers`).
- Trap (2026-12-22): a 12 px gap read on a narrow box was taken for the normal gap, and the narrow
  14 px was then added on top (26 px). Measure a wide and a narrow box before writing down one number.
- Where: `tools/positionRenderer.ts`, `tools/positionMetrics.ts`; tests
  `tests/drawing/drawingPaneClip.test.ts`, `tests/position/positionMetrics.test.ts`.
  Added: 2026-12-11, corrected 2026-12-22.

### Queue price-axis badges, never paint them directly
- Symptom (user report 2026-12-22): two small Long positions on USDCADm 1W showed only 2 of their 6 price
  badges; the others were under each other and under the last price.
- Cause: every drawing painted its badge at its own price, in drawing order.
- TradingView (measured, "No overlapping labels"): the last-price label with its countdown stays; badges
  above it stack upwards and badges below stack downwards, edge to edge; a selected drawing's badge
  keeps its place and is painted last.
- Do: call `drawPriceBadge` (`axisLabels.ts`). `CanvasRenderer` collects the badges of a frame, also from
  its cached layers, and places them once with `placePriceBadges`. Anything placed on a badge (the edit
  target) must ask `priceBadgeTop(id)`, not the price.
- Limit: labels lightweight-charts draws itself (trade level price lines) are not part of the stack.
- Where: `renderer/priceAxisBadges.ts`, `priceMarkerSlot.ts`; `tests/drawing/priceAxisBadges.test.ts`,
  `drawingInteractions.spec.ts` "price badges of neighbouring lines". Added: 2026-12-22.

### Every style change on the floating toolbar saves the tool's defaults
- Symptom: user report 2026-12-11: rectangle colours "chưa giống TradingView" - MarketLens
  fill dark (#FFA726 at 20%), TradingView bright (#FFA726 at ~75%) for the "same" setup.
- Cause: TradingView draws a new shape with the style last picked on the floating toolbar
  (measured on the charting library: orange line + 75% fill carried over to the next
  rectangle); MarketLens saved tool defaults only on the settings dialog's OK. Swatch picks
  keep the current opacity on both apps, the alpha maths is the same.
- Do: route toolbar style edits through `rememberStyle` / `applyStyle` in
  `DrawingSettingsToolbar.tsx` (saves `saveDrawingToolDefaultsAtom` with the patched drawing).
  When a user says colours differ, sample the screenshot pixels first: fill = colour x alpha
  on the #000 pane tells which setting differs.
- Where: `tests/browser/drawingInteractions.spec.ts` ("shared color picker ..."). Added: 2026-12-11.

### "Background off" is one flag: channelBackground, never a cleared fillColor
- Symptom: user report 2026-12-11 "No Fill cũng làm giống TradingView": our picker had a
  "No fill" swatch that cleared `fillColor`, so the colour was lost, the default for the next
  shape could not store "off", and callout/table kept painting a body.
- Cause: TradingView has no "No fill"; its Background checkbox is `fillBackground` and keeps
  `backgroundColor` (measured on the charting library). With it off the toolbar has no fill
  button and the next drawing is drawn with it off.
- Do: read and write the body through `shapeBackground` / `shapeBackgroundPatch`
  (`tools/plugins/shared.ts`) in renderers, the dialog and the toolbar. Old payloads without
  `fillColor` are migrated by `legacyClearedShapeFill` (`drawingCodec.ts`).
- Where: `tests/drawing/shapeBackground.test.ts`, `drawingCodec.test.ts`,
  `drawingInteractions.spec.ts` ("shared color picker ..."). Added: 2026-12-11.

### Style keys in the stateful VM come from parse order, not evaluation order
- Symptom: Style tab overrides (plot type, colour, hline level) did nothing for scripts the
  stateful VM runs; only the vector compiler read `styleValues`.
- Cause: the stateful AST has no source positions and calls run per bar (and inside branches),
  so counting plot() calls at evaluation time gives unstable `plot:N` keys.
- Do: each `statefulCallExpr` gets a global `seq` at parse; `statefulStyleOrdinals` walks the
  program once and numbers plot/hline/fill calls in seq order. An hline assigned to a variable
  keys as `hline:<var>` (`vm.assigningName` while `assigningExpr` is that call). Overrides apply
  to editable calls only; a per-bar coloured plot keeps its colours. The hline `.price` override
  replaces the values before fills are built so fills follow it.
- Where: `pineruntime/stateful_style.go`, `TestStatefulRuntimeAppliesStyleOverrides`. Added: 2026-12-11.

### Visibility rows keep what was typed; timeframes stay the drawing rule
- Symptom: typing Minutes 2 in the Visibility tab showed 3, and "to" jumped from 59 to 30.
- Cause: only `intervalVisibility.timeframes` (the chart's intervals) was stored and the row was
  re-derived from it. tradingview.com keeps the typed bounds.
- Do: `setDrawingIntervalUnitRange` also stores `ranges[unit]` for rows that differ from
  "all"; `drawingIntervalUnitRange` shows a stored row only while it still expands to the same
  timeframes (presets / toggles drop or outdate it). Filtering reads `timeframes` only.
- Where: `drawing/visibility/drawingIntervalVisibility.ts`,
  `tests/drawing/drawingIntervalVisibility.test.ts`. Added: 2026-12-11.

### Pine paint order is fills, plots, hlines; the series list order is the paint order
- Symptom: a Pine fill() covered the plots on the stateful VM, and hlines sat under the plots
  on the vector engine; tradingview.com shows the plots over the fill and the hline on top.
- Cause: each engine appended outputs in its own build order, and the chart paints indicator
  series in result order (a series' 'normal' primitives paint with it). Measured on TV with a
  Pine probe: fills < plots < hlines whatever the call order; later fills cover earlier ones.
  TV's built-in RSI band background (a legacy study) paints over the plot - don't copy that
  to Pine scripts.
- Do: keep the result order fills, plots, hlines in both engines (objects keep their place).
  Compare paint order with opaque colours on a light background and read pixel columns.
- Where: `pineruntime/compiler.go` (`guides`), `stateful_runtime.go` (`result`),
  `layer_order_test.go`. Added: 2026-12-11.

### fill(plot, plot) is a band with per-point edges, not a baseline per segment
- Symptom: fill(p1, p2) between two moving plots showed nothing on the stateful VM (one
  baselineFill per bar, each with a single point) and failed on the vector engine.
- Cause: a BaselineSeries has one base value; plot fills need both edges at every bar.
- Do: `pineBandFillSeries` (both engines) sends one series per run of bars with both values,
  points `{value, base, color}`, `band: true`, `bandEndColor` (the bar after the run); `PineBandFillPrimitive`
  paints it. TradingView's rules (its fill view read and compared 2026-12-23): segment i-1 -> i in the colour of
  row i; all areas of a colour are one path, in order of first use; an edge with a single bar in a colour becomes a
  column of a quarter bar to each side, not a stub to the right only. That column is what shows before an na bar of another colour.
- `fillgaps = true` is one run over all bars: each edge is a line through its own bars, so the two may have different
  bars. Bars with only the second edge are named in `secondEdge`. The colour of a segment is that of the row after the
  previous bar with a value, not that of the bar it ends on.
- Give every bar its own colour when probing a fill, otherwise segment ownership and columns are guesswork. hline fills
  keep the baseline path.
  The primitive's `autoscaleInfo` adds both edges (the host line holds plot1 only), so a
  band whose plot2 is hidden (Style tab or `display.none`) stays in the pane.
- Where: `pineruntime/fill_band.go`, `chart/pineBandFillPrimitive.ts`,
  `fill_band_test.go`, `tests/chart/pineBandFill.test.ts`. Added: 2026-12-11. Corrected: 2026-12-23.

### A local probe indicator needs no Pine editor save
- Do: to see a Pine script on the local chart without a DB, push a config with
  `sourceCode` into localStorage `indicators` and reload; run the API with
  `CORS_ALLOWED_ORIGINS=http://127.0.0.1:3000,http://localhost:3000` (the default allows
  only localhost:3000, so 127.0.0.1 gets 403 on every indicator call). Clear it afterwards.
- Where: `builtin_sources.go` `indicatorSourceCode`. Added: 2026-12-11.

### A plot's display flags decide drawing, price label and autoscale, not only the status line
- Symptom: `plot(x, display = display.none)` was drawn on the pane with a price label and
  moved the scale; tradingview.com shows nothing for it.
- Cause: only `display.status_line` reached the runtime contract.
- Do: `applyPlotDisplay` (`pine_display.go`, both engines) maps the flags measured on TV
  (2026-12-11): no `display.pane` -> `paneVisible: false` (not drawn; a columns plot is
  sent as a hidden line so its label keeps the plot colour), no `display.price_scale` ->
  `lastValueVisible: false`, neither -> `autoscale: false` (the chart returns a null
  autoscale). A `display.pane` plot and a price_scale-only plot still scale the pane. fill()
  still paints between hidden plots and the band scales the pane.
- Where: `pine_display.go`, `PriceChart.tsx` (`indicatorSeriesAutoscaleOptions`,
  `pinePlotLineStyleFor`), `pine_display_test.go`. Added: 2026-12-11.

### A saved Style colour must not flatten per-bar colours
- Symptom: on production a fill(plot, plot) coloured per bar showed one colour (bar 0's);
  locally, with a hand-made config without styleValues, it looked right.
- Cause: adding a script through the Pine editor stores every output's default colour
  (`fill:N.color` = bar 0's colour); the runtime put that colour over every bar.
- Do: the Style colour replaces an output's colour only when the script draws it in one
  colour (`uniformColor`), for plots and fills on both engines. Test probes the way users add
  scripts (editor "Save and add to chart"), or give the config the stored styleValues.
- Where: `compiler.go` readFills, `stateful_runtime.go` fillSeries, `fill_band_test.go`
  `TestFillStyleColourKeepsPerBarColours`. Added: 2026-12-11.

### A gesture that swallows pointer moves must move the crosshair itself
- Symptom: during a Demonstration Alt+drag stroke the crosshair stayed where the drag began;
  TradingView keeps it on the pointer.
- Cause: the overlay stops the pointer events (so lightweight-charts does not pan), so the
  chart never sees the moves.
- Do: call the owner's `followPointer(fromEvent(event))` for every swallowed move, as drawing drags do.
- Do: move it with `moveCrosshair`, never with `chart.setCrosshairPosition` alone: the library fires no
  `crosshairMove` for it (`skipEvent`), so the lines moved while the OHLC line and the legends kept the
  bar where the drag began. The library reports the position only when something else updates the chart,
  which can make a test pass by accident.
- Do: pass the pointer too. `setCrosshairPosition` puts every time outside the data on the first or last
  bar, so the vertical line stopped at the last candle in the empty space. There `moveCrosshair` sends the
  pane's upper canvas a `mouseenter` (does not bubble) and the library places the crosshair itself. Only
  there: it hit-tests the whole pane. Without `sourceCapabilities.firesTouchEvents = false` the pane
  ignores it for 500 ms after a touch.
- Where: `crosshairSynchronization.ts`, `CursorModeOverlay.tsx` `onStrokePointerMove`, `DrawingLayer.tsx`
  `followPointer`; `tests/chart/crosshairSynchronization.test.ts`, `drawingInteractions.spec.ts` "all cursor
  tools", "OHLC line follows" and "past the last bar". Added: 2026-12-11, corrected 2026-12-22.

### Hide a maximized-away pane's legend from the state, not from measured tops
- Symptom (user report 2026-12-12): AUDJPYm 1M with EMA + Better RSI showed the price pane at
  full height with the RSI legend floating in the middle of it, no RSI pane.
- Cause: with a pane maximized the others get stretch factor 0; their legends, Pine labels and
  pane buttons were hidden only through the measured legend tops, so a stale measurement could
  leave them drawn over the maximized pane.
- Do: `paneHiddenByMaximize(id)` in `PriceChart.tsx` decides from `maximizedPaneId` for
  every pane overlay. Restore with the pane's "Restore pane" button (top right).
- Where: `indicatorPaneOrder.spec.ts` "Collapse, maximize and delete panes". Added: 2026-12-12.

### Reuse an indicator's series by kind; never re-create them because outputs were renamed
- Symptom: with all eight catalog indicators an interval switch spent one 80-150 ms frame,
  most of it in `removeSeries`/`addSeries` (84-241 series re-created per switch).
- Cause: ADR's day boxes (`bxHigh_35`) and LuxAlgo FVG (`stateful:box:122`) name their outputs
  after the box index, so the structure signature changed on every switch; an empty result
  while the next interval computes also wiped every series. Removing or adding a series
  rebuilds the time scale and the pane.
- Do: `assignIndicatorSeries` (`chart/indicatorSeriesReuse.ts`) keeps a series for an output
  of the same kind (`indicatorSeriesKind`: line, histogram, baseline, band); surplus series
  become emptied spares (data and primitives cleared) reused before adding new ones. Only a
  pane or scale change removes them. Restore Pine paint order with `seriesOrderMoves`
  (`setSeriesOrder` splices, so place slot by slot from the top). A reused series that
  moved index loses its cached style/data so both are written again.
- Where: `PriceChart.tsx` indicator effect, `tests/chart/indicatorSeriesReuse.test.ts`;
  `?chartPerf=1` counters `series.indicator.created`/`reused`. Added: 2026-12-12.

### Hold the crosshair while a commit writes many series
- Symptom: after the series reuse, an interval switch still spent most of `setData` in
  `updateCrosshair` → `hitTestPane` while the mouse rested on the chart (keyboard switch).
- Cause: Lightweight Charts recomputes the crosshair after every `setData`/`applyOptions`
  (twice: in the series and in `recalculateAllPanes`): a hit test that builds the renderer
  of every series and primitive of the pane, plus a `crosshairMoved` event.
- Do: `holdCrosshairDuringWrites(chart)` (`chart/chartCrosshairBatch.ts`) before bulk writes:
  `clearCrosshairPosition()` (no event), then one synthetic `mousemove` on the element under
  the resting mouse in a microtask (after the layout effects, before paint), the chart's own
  input path, so the legend gets one event with the new data. The resting point comes from
  trusted mouse `pointermove`/`pointerup` (a click then a keyboard switch); a press, leave
  or touch forgets it. Do not hold for single-bar `update()` ticks.
- Where: `PriceChart.tsx` (candle `setData`, indicator re-create/applyOptions/replace),
  `tests/chart/chartCrosshairBatch.test.ts`, `chartViewportSync.spec.ts` "history prepend
  preserves ..." (harness `crosshairMoves`; the fixture ignores the interval, so test with a prepend). Added: 2026-12-12.

### Never ask Lightweight Charts for a full update that changes nothing
- Symptom: every tick, interval switch and viewport frame repainted all panes twice, in two
  consecutive frames (canvas `clearRect` probe on the pane canvases, 2026-12-12).
- Cause: in 5.3 a full invalidation runs `ChartWidget._adjustSizeImpl` during the paint; it
  calls `model.setPaneHeight()`/`setWidth()` for every pane unconditionally, which raise a
  light invalidation and schedule a second full repaint next frame. Light invalidations
  (series `setData`/`update`) paint once. Full ones come from `chart/priceScale/series
  .applyOptions`, a primitive's `requestUpdate()` and the markers plugin (on every write of
  its series, even with no markers). The library cannot be patched at runtime (production
  mangles the `_private__` names).
- Do: write options only when they differ (`optionsContain(target.options(), patch)`,
  `chart/plainDataEqual.ts`); primitives compare their shape by value (`plainDataEqual`) and
  never request an update for new points alone: the points are the host series' data and
  its write repaints the pane. Attach `createSeriesMarkers` only while there are markers.
  Check with the invalidation probe: hook `ChartModel.prototype._private__invalidate` on the
  dev build and group the stacks per frame; a tick must show light invalidations in one frame.
- Where: `PriceChart.tsx` (indicator scale options, `priceLineColor`), the four Pine
  primitives, `trade/TradeLevels.tsx`; `tests/chart/chartRepaintGuards.test.ts`. Added: 2026-12-12.

### Join plot.style_linebr runs into one chart series per Pine output
- Symptom: Better RSI alone made 83 chart series ("Oversold color" was 74 runs, many empty
  after the history cut); every series write recalculated the time scale and all panes.
- Cause: both Pine engines split a linebr output into a series per run (shared
  `statusLineKey`, see "Keep isolated plot.style_linebr values").
- Do: `renderedIndicatorSeries(result.series)` (`chart/indicatorOutputMerge.ts`) joins the
  runs of one output with the same style into one series; `runStarts` marks where the line
  breaks and `PinePlotLinePrimitive` puts a hole before a `runStart` point. Empty runs are
  dropped; the newest run's `lastValueVisible` wins. Status line keeps reading the raw runs.
- Where: `PriceChart.tsx` indicator effect, `pinePlotLinePrimitive.ts`;
  `tests/chart/indicatorOutputMerge.test.ts`. Pixel diff on fixed candles: only anti-aliasing
  of three isolated dashes (one path now, like TradingView's one plot). Added: 2026-12-12.

### Keep indicator controls independent of the crosshair and runtime results
- Symptom: moving between symbols with eight built-ins repainted all four legend controls
  on each change, including the buttons and menus.
- Cause: the legend accepted every result update and subscribed to the crosshair itself.
- Do: let the status text subscribe to bar time and results. When profiling, also move the
  pointer between bars and back to check the values still update. Reuse the candle time
  index only for immutable windows with identical times, including interior timestamps.
- Where: `IndicatorLegend.tsx`, `PriceChart.tsx`, `chartSwitchBenchmark.spec.ts`.
  Added: 2026-12-12.

### Advance Pine moving averages once per bar
- Symptom: stateful averages built an entire result slice for every bar in the history.
- Cause: a call site ran the vector evaluator again on every growing prefix.
- Do: save the accumulator before advancing to a new bar. Re-evaluate the current bar from
  that snapshot when a loop repeats the call. A period change needs a fresh seed. Skipped
  bars invalidate contiguous windows while recursive averages skip missing observations.
- Where: `backend/internal/pineruntime/{moving_average,stateful_eval}.go`,
  `moving_average_test.go`. Added: 2026-12-12.

### Batch consecutive Pine objects on the price pane
- Symptom: after reducing React renders, switching intervals with all eight built-ins still
  caused 885 indicator setData calls over 15 switches and occasional long frames.
- Cause: even a two-point Pine box had its own baseline series. Each replacement updated
  the time scale and recalculated every pane.
- Do: project eligible runs onto two invisible lines with the low and high at each actual
  timestamp, preserving native autoscale. Paint fills, borders and arrows together in
  source order. Keep the raw series for status values and snapping. Split at any other
  output and retain the per-series path for Replay cutoffs and independent panes.
- Where: `indicatorDrawingBatch.ts`, `pineDrawingPrimitive.ts`,
  `tests/chart/indicatorDrawingBatch.test.ts`. Added: 2026-12-12.

### Match native baseline coverage when combining price boxes
- Symptom: the batched version tinted different pixels at box edges and intersections.
- Cause: a solid rectangle lacks the native baseline gradient's colour stop and a box
  with just one visible timestamp had zero width.
- Do: use the same colour stop at the base and a full bar width for a one-point box.
  Extend from the actual last bar centre. Compare the whole chart on the same candle data.
- Where: `pineDrawingPrimitive.ts`. The 1,033 × 820 EURUSDm benchmark matched live pixel
  for pixel after the correction. Added: 2026-12-12.

### Keep viewport defaults independent of presentation changes
- Symptom: moving from one minute interval to another repeatedly refreshed every pane.
- Cause: the same effect updated the default viewport, chart theme and candle options
  on any interval or precision change.
- Do: update viewport defaults per interval. Refresh label formatting when crossing the
  intraday boundary or changing zones. Reuse projections only for the same immutable
  point data and break markers, and hand a copy to incremental native updates.
- Where: `PriceChart.tsx`, `indicatorSeriesProjection.ts`. Added: 2026-12-12.

### Prepare catalog results on intent and consume a preview ID only once
- Symptom: adding a built-in opened an empty pane while the server computed it. Removing
  and re-adding the same indicator repeated the request on unchanged candles.
- Cause: computation started after mount and the runtime key included the new instance ID.
  Even a pointer-down request could sit behind pane layout when the batch waited on a timer.
- Do: use `prepareCatalogIndicator` with the chart's keyed live candles. Join a matching
  preview on click. For another instance, substitute only the old ID in an exact cache
  lookup and copy the result with the new ID. Leave Replay to the chart's cutoff logic.
  Warm only catalog metadata at idle. Preparing three panes on menu open consumed
  about 58 KB instead of 15 KB for a single selection in the 15-minute browser test.
  Flush the batch in a microtask after the scheduler starts its jobs. Keep frame
  coalescing for multiple scopes and let a lone result render immediately.
- Where: `IndicatorMenu.tsx`, `indicatorRuntimeBatcher.ts`, `indicatorRuntimeCache.ts`,
  `PriceChart.tsx`, `indicatorRuntimePrepare.test.ts`, `indicatorAdd.spec.ts`. Added: 2026-12-13.

### Project a drawing through its owner pane, never straight through the candle series
- Symptom: drawing tools did nothing in indicator panes (RSI, volume): every drawing was
  projected with the candle series' price scale, so a click in RSI became a price far below the
  chart and the drawing landed in the price pane or nowhere.
- Cause: the drawing model had no pane; `toY` was always `candleSeries.priceToCoordinate`
  measured from the canvas top, while each indicator pane has its own scale and top.
- Do: a drawing with `ownerIndicatorId` lives in that indicator's pane. Get its projection from
  `drawingPanes.drawingCanvasToY(d, toY, panes)` (null = pane not shown: skip it), paint via
  `drawingRenderer.withDrawingPane` (translate + pane `toY`, plugins stay pane-agnostic), pass
  `panes` (`createChartPaneResolver(ctx, canvas)`) to `hitTest` and `SpatialIndex.rebuild`,
  and clamp pointer y to the owner pane with `clampToPane`. New overlays (hover, axis markers,
  text editors) must go through the same helpers or they draw in the wrong place.
- Where: `drawing/coordinates/{drawingPanes.ts,chartPaneResolver.ts}`,
  `tests/drawing/drawingIndicatorPanes.test.ts`, `tests/browser/drawingIndicatorPane.spec.ts`.
  Added: 2026-12-17.

### Read drawing pointer coordinates from the origin rect, not the canvas rect
- Symptom: nothing could be drawn in an indicator pane moved above the price pane (the user's
  Better RSI layout): the canvas started at the price pane, so the pane above had no canvas.
- Cause: the drawing canvas sat inside the price-pane frame; every y was "clientY - canvas
  top", so extending the canvas upward would have shifted every price drawing.
- Do: the canvas reaches up by `--drawing-canvas-above` (the price pane's top), but drawing
  coordinates still start at the price pane (negative above it). Read pointer origins with
  `getDrawingOriginRect(canvas)` and sizes with `canvasSizeOf` (both drop the part above);
  `isOverCanvas` keeps the full rect; the renderer translates by `drawingCanvasAbove` and
  passes `Projector.top` (vertical lines and spatial queries start there).
- Where: `drawing/interaction/FrameRectCache.ts`, `renderer/CanvasRenderer.ts`,
  `tests/browser/drawingIndicatorPane.spec.ts` ("pane above"). Added: 2026-12-17.

### Check the shared time axis before rebuilding it for each plot
- Symptom: switching back to a paginated chart with eight built-ins and 120 drawings produced
  a 133 ms frame even at 54 FPS.
- Cause: Lightweight Charts 5.3.0 rebuilt and sorted the shared timeline on series replacement
  even when every point survived. Raw views also searched for the color of rows already in hand.
- Do: skip the rebuild only when point objects and original times survive. Use precomputed rows
  only for raw bars. The Turbopack loader checks both upstream hashes and falls back to stock
  on upgrades. Recheck indexes and pixels before changing the hashes.
- Where: `tools/chart-time-scale-loader.cjs`, `tests/browser/chartTimeScaleLoader.spec.ts`,
  `chartSwitchBenchmark.spec.ts` with `CHART_SWITCH_DEEP=1`. Added: 2026-12-17.

### Let a React commit reclaim retained indicator requests
- Symptom: adding eight built-ins aborted pending calculations for unchanged indicators.
- Cause: effect cleanup releases the whole previous list before the new effect retains it.
- Do: recheck the reference count in a microtask before cancelling a released scope.
- Where: `services/indicatorRuntimeCache.ts`, `tests/chart/indicatorRuntimePrepare.test.ts`. Added: 2026-12-17.

### Check the neighbours of curved plots after panning and receiving a tick
- Symptom: screenshots differed from stock after panning a 5,000-bar chart and updating its last point.
- Cause: the curve renderer used coordinates left over from the previous viewport outside the visible range.
- Do: bound native paint items with a neighbour margin, keep full rows for data queries,
  and rebuild curved paths even for last-bar writes. Check straight lines, curves, histograms
  and candles after live ticks and after a historical correction.
- Where: `tools/chart-time-scale-loader.cjs`, `tests/browser/chartTimeScaleLoader.spec.ts`. Added: 2026-12-18.

### Share timestamp validation when restoring indicator history
- Symptom: returning to 5,000 bars took several extra milliseconds per dense plot before native setData.
- Cause: a history refresh could replace the window identity and force every indicator to traverse a forming-bar proxy.
- Do: check all timestamps once per immutable window pair, including the interior. Compare times on the underlying arrays because a forming bar keeps its time. Validate its live value independently and filter against the actual window on a mismatch.
- Where: `indicatorSeriesProjection.ts`, `indicatorSeriesProjection.test.ts`. Added: 2026-12-18.

### Avoid rebuilding crosshair and candle data on a warm interval switch
- Symptom: returning to a paginated 15m window with eight indicators occasionally took 66.7 ms.
- Cause: the click path allocated an extra timestamp map for crosshair volume and recreated native OHLC rows for unchanged bars.
- Do: read the current candle by logical index and check its timestamp, with an exact search for shifted indexes. Reuse native closed rows only for an immutable prefix with matching indexes and timestamps. Always insert the incoming last candle. Keep aligned ownership by series until a native mutation needs an individual timestamp map. Test reindexing, mixed sparse and dense plots, last-bar updates and removal against the stock chart.
- Where: `PriceChart.tsx`, `valuesTooltip.ts`, `tools/chart-time-scale-loader.cjs`, `cursorModes.test.ts`, `chartTimeScaleLoader.spec.ts`. Added: 2026-12-18.

### Retire the previous market as a group on a deep chart
- Symptom: moving from 5,000 bars to a shorter interval dataset could block a frame for over 100 ms.
- Cause: replacing the candle series before its indicators temporarily kept both timelines alive.
- Do: use bulk replacement only when the chart owns every series and the live market changes.
  Clear the projected data cache only after the loader acknowledges the reset. Check identical
  times, changed times, empty data and updating a retired plot at an earlier timestamp.
- Where: `PriceChart.tsx`, `tools/chart-time-scale-loader.cjs`, `chartTimeScaleLoader.spec.ts`. Added: 2026-12-18.

### Share Fibonacci level rows between hit testing and painting
- Symptom: sweeping across 40 retracements repeatedly allocated level rows and temporary point arrays.
- Cause: every bounds query resolved the same settings and flattened each segment to compute extrema.
- Do: cache enabled rows by immutable drawing identity. Reproject each viewport and accumulate
  bounds directly, including labels and both ends of each extension. For horizontal levels,
  project cached price extrema on each viewport. Fall back to exact segments for rejected
  prices and sloping channels. Check reversed levels, inverted axes and extended lines.
  Inspect raster worker time as well as JS on the first drag after zoom. Clip horizontal
  bands and solid butt-capped lines to the pane before drawing rectangles. Keep dash
  phase and channel paths intact. Key cached label text by price and formatting inputs
  so a drawing does not retain an entire market window.
- Where: `fibGeometry.ts`, `fibRetracementFamily.ts`, `fibGeometry.test.ts`. Added: 2026-12-18.

### Check the incoming history as well as the outgoing history on an interval change
- Symptom: switching back to the long interval still produced a 116.7 ms frame.
- Cause: resetting only when leaving a long interval left the opposite transition expensive.
- Do: check both lengths. Reuse time objects only for a verified dense suffix of numeric
  timestamps, with the original path for custom series, gaps and other time formats.
  For drawings that only need times, check shared closed bars before scanning a live view.
- Where: `PriceChart.tsx`, `chart-time-scale-loader.cjs`, `drawing/renderer/renderMemo.ts`. Added: 2026-12-18.

### Check row ownership before replacing dense plots after pagination
- Symptom: the first hover after pagination took 116.7 ms and returning to 15m took 100.1 ms.
- Cause: delayed indicator results rewrote shared timeline mappings and allocated native rows
  while each plotted value repeated a first-visible-price lookup.
- Do: verify numeric timestamps and check for omitted owners before overwriting mappings.
  Reuse a closed row only for the same immutable prefix, series and logical index. Rebuild
  the last row, and capture the price projector for one synchronous paint only. Compare
  both builds against stock after a historical edit, a truncated window and a warm restore.
- Where: `chart-time-scale-loader.cjs`, `pinePlotLinePrimitive.ts`, `chartTimeScaleLoader.spec.ts`. Added: 2026-12-18.

### Theme indicator colours on the result snapshot, not in each renderer
- Symptom: Better RSI's white line, bands, cycler and legend value vanished on the light theme.
- Cause: indicator colours come from the script; series, point colours, primitives and the legend
  each read them, and none knew the theme.
- Do: map the result once in `indicatorResultEntries` with `indicatorResultForTheme` (cached per
  runtime snapshot, untouched outputs keep their object and `data` array so projection reuse
  still works). Labels with their own background keep their text colour.
- Reordering a built-in's plots changes its compiled style keys (`plot:N`): keep the saved keys
  with `styleAliases` (MACD: histogram moved to plot 1, still saved as "plot:3").
- The forming-bar live plan (`pineruntime/forming_bar.go`) matches built-in plots by title and
  only moves values: renaming plots breaks it ("no live plan"), and a per-bar colour that
  follows the value needs a rule in the plan (`Columns`, applied in `continueLiveResult`).
- Where: `components/chart/indicators/indicatorThemeColors.ts`, `PriceChart.tsx`,
  `backend/internal/pineruntime/builtin_sources.go`; tests `tests/chart/indicatorThemeColors.test.ts`,
  `tests/browser/indicatorLightTheme.spec.ts`, `builtin_runtime_test.go` (MACD). Added: 2026-12-18.

### Migrate saved style snapshots once when a built-in's defaults change
- Symptom: after MACD took TradingView's defaults (Signal #ff6d00, 1 px), the user's chart still
  drew Signal #ff9800 and 2 px lines; a newly added MACD also drew 2 px lines.
- Cause: saved configs hold a full `styleValues` snapshot of the defaults at save time, which
  override the catalog. Separately, our runtime draws a `plot()` with no `linewidth` 2 px
  (`lineWidth(widthExpr, 2)` in `compiler.go`/`schema.go`), while Pine/TradingView draw 1 px.
- Do: give a built-in Pine source an explicit `linewidth = 1` where TradingView draws 1 px. Rewrite
  only the saved values that still equal the old defaults, once per instance (`styleRevision`
  marker), in `migrateIndicatorStyleDefaults`. It runs on all three load paths in `chartStore`
  (local, remote presets, layout snapshot), and migrated presets are upserted again.
- Where: `components/chart/indicators/indicatorStyleMigration.ts`, `store/chartStore.ts`
  (`migrateLoadedIndicators`), `backend/internal/pineruntime/sources/macd.pine`; tests
  `tests/chart/indicatorStyleMigration.test.ts`, `builtin_runtime_test.go` (MACD widths).
  Added: 2026-12-18.

### Continuous panning must start history reads and preserve existing plot ownership
- Symptom: history starts loading only when the pointer stops, then an indicator-heavy
  chart spends multiple frames applying one page.
- Cause: each range notification restarted a trailing timer. Prepending also revalidated
  the same candle suffix per plot and materialized per-time owner maps during reindexing.
- Do: sample the latest range on a bounded timer with the cursor and in-flight guards.
  Verify every retained timestamp before shifting columns. Shift sparse entries and opened
  corrections too, and use normal orphan cleanup if the candle column no longer owns the
  timeline. Reweight the new prefix and the join in the same zone. Recalculate panes once
  after publishing all shifted series. Compare both builds with stock after removing candles.
- Where: `components/chart/PriceChart.tsx`, `services/indicatorSeriesProjection.ts`,
  `tools/chart-time-scale-loader.cjs`, `tests/browser/chartTimeScaleLoader.spec.ts`. Added: 2026-12-18.

### Keep shared candle mappings on a warm interval catch-up
- Symptom: the first 5m to 1m switch could spend its click handler rebuilding per-time
  owner maps for the entire cached window just before replacing indicator data.
- Cause: a live candle appended to the cached interval invalidated the same indexes as
  an insertion in the middle, although no existing candle moved.
- Do: on an exact numeric tail append by the candle owner, keep the old columns and
  register the appended mapping as open. Drop the previous window stamp. Use native
  reindexing on interior edits and plot-only times. Test a live append before the first
  plot replacement, then page, correct historical points and compare with stock.
- Where: `tools/chart-time-scale-loader.cjs`, `tests/browser/chartTimeScaleLoader.spec.ts`.
  Added: 2026-12-21.

### Record the owner chart with every undo step
- Symptom: Ctrl+Z on chart 2 restored chart 1's deleted line on chart 2, or under chart 2's symbol,
  and it was gone from its own chart. After draw, move, delete a second Ctrl+Z removed the line.
- Cause: the shared history replayed commands through atoms that write to the active chart. Commands
  were also given `addDrawingWithHistory`, which records a step of its own.
- Do: write drawings through `editedDrawings` / `commitDrawings` in `chartStore`, never `drawingsAtom`
  directly, so a step run by `CommandManager` lands on its chart. Pass commands `insertDrawing`.
  Add a copy with `{ drawing, copy: true }` so it is bound to the chart it lands on.
- Where: `drawing/history/CommandManager.ts`, `store/chartStore.ts`;
  `tests/browser/multiChartDrawings.spec.ts`. Added: 2026-12-22.

### Read the cache after the server list arrives, not before
- Symptom: signed in, a line drawn right after switching charts vanished and a deleted one came back.
- Cause: `loadDrawingsForSymbolAtom` runs on every chart switch and merged the list with a cache read
  before the request.
- Do: read local state after the `await`, and let edits that were queued before or during the request
  win over the list (`unlistedDrawingEdits`). Guest browser tests never take this path; test it with a
  held response as in `tests/drawing/drawingLoadRace.test.ts`.
- Where: `store/chartStore.ts`, `persistence/drawingConflictPolicy.ts`. Added: 2026-12-22.

### Store results of a request on what it was for, not on the active chart
- Symptom: signed in, charts that were not selected had no drawings on a new browser, and a drawing
  saved just after switching charts kept no server revision (409 on the next edit).
- Cause: only the active symbol was loaded, and `acknowledgeDrawingBatch` patched `drawingsAtom` only.
  Both looked fine with one chart or a filled cache.
- Do: write the answer to the cache of the symbol that was asked for, and to `drawingsAtom` only when
  that symbol is active. Keep per-request state per request (`unlistedDrawingEdits` is a set of maps),
  and cancel requests on sign-out. Test with an empty `drawings:<symbol>` cache.
- Where: `store/chartStore.ts`, `ChartLayoutWorkspace.tsx`, `persistence/DrawingLoadGuard.ts`;
  `tests/drawing/drawingLoadRace.test.ts`. Added: 2026-12-22.

### Read drawings from the store in a candle subscriber
- Symptom: every symbol switch rewrote all drawings of the new symbol to localStorage in the click.
- Cause: a switch publishes new candles and drawings together, but the subscriber runs before the
  render, so a ref from the last render still held the old symbol's drawings.
- Do: read `drawingsAtom` and `candlesAtom` from the store together, and save the updates as one batch.
- Where: `DrawingLayer.tsx` lifecycle subscriber. Added: 2026-12-22.

### Compute data tools from the chart's bars, not from bars saved with the drawing
- Symptom: a moved Regression trend kept the channel of its first place; VWAP and profiles stood still while bars came in.
- Cause: they were calculated from `dataSnapshot`, copied once at creation.
- Do: read `drawingBars(d, toX)`. It returns the same array until one of the bars changes, so caches can hang on it. The snapshot
  is the fallback for bars that are not loaded and for alerts without a chart. Flag the adapter `readsCandleValues`.
- Where: `data/drawingBars.ts`, `CanvasRenderer.ts` (`bindDrawingMarket`), `tests/drawing/drawingBars.test.ts`. Added: 2026-12-22.

### Reduce drawing cost instead of moving the layer to a worker
- Measured (2026-12-22, pan and zoom, CPU four times slower): 0 drawings lose 0.8-1.6 s of frames,
  87 lose ~2.6 s, 261 ~6 s. The library alone keeps part of the cost, and its coordinates are only
  available on the main thread, so a worker layer would trail the candles by a frame.
- Do: project once per paint with `oncePerFrame` (inside `withGeometryFrame`), cache data that depends
  only on the drawing, and keep `Intl` formatters. A tool that keeps state from its last paint must
  not be served from `hitBounds` after a repaint (`sceneRevision`).
- Where: `renderer/{CanvasRenderer,frameGeometry}.ts`, `tests/drawing/{highlightRepaint,frameGeometry}.test.ts`.
  Added: 2026-12-22.

### Move the crosshair after the chart did, or do its job while a button is pressed
- Symptom: the crosshair would not stay on the magnet's point, and it stood still during a brush stroke or a press-drag.
- Cause: `pointermove` comes before `mousemove`, where Lightweight Charts puts the crosshair back on the pointer. After a
  cancelled `pointerdown` the browser sends no `mousemove` at all until release.
- Do: unpressed, correct it in a bubbling `mousemove` on `window` (same task, nothing painted in between); pressed, call
  `followPointer` from the `pointermove` path. Use a time on a bar: a time between bars takes the next bar.
- Where: `DrawingInteractionManager.ts` (`handleMouseMove`, `leadsCrosshair`). Added: 2026-12-22.

### Give plot marks their own series type; the host's data is what keeps the scale right
- Symptom: `plotshape()` and its like were text characters among the labels: no real shape, no size by bar spacing, no room on the scale.
- Do: one series of type `marks` per call with the look in `mark` and one point per mark; the primitive draws the bars in view only.
  Lightweight Charts asks a primitive for `autoscaleInfo` only when its series has data, and `autoscale: false` (used for
  `location.top` / `bottom`) drops the primitive's answer too. `priceToCoordinate` is null on a series without a point in view or right of
  it: ask the candle series of the same scale first.
- A mark of a bar to come (`offset`) must not be a point of the series (rule 1): it is in `mark.ahead` and drawn from the last bar.
- Where: `pineMarkPrimitive.ts`, `pineMarkShapes.ts`, `barPlace.ts`, `plot_marks.go`; `tests/chart/pinePlotMarks.test.ts`,
  `tests/browser/pinePlotShapes.spec.ts`. Added: 2026-12-23.

### A fixture that follows the forming bar repaints on every tick by right
- Symptom: a chart with scripts painted twice per tick, with the scripts hidden once.
- Cause: the test's polyline ended at the forming bar's close, so each tick changed its shape. With outputs that do not depend on that bar
  there was one paint.
- Do: for "a tick does nothing more" keep the outputs of the mock constant, count the paints of a pane (`clearRect` per canvas) and compare
  with the scripts hidden.
- Where: `tests/browser/pinePlotShapes.spec.ts`. Added: 2026-12-23.

### Make a paint loop refuse to start again after its teardown
- Symptom: once on production, 26 uncaught "Cannot read properties of undefined (reading 'Av')" in a row (`priceScale().width()`).
- Cause: `destroy()` cancelled the queued frame, but callers keep `markDirty` in refs. One late call queued a frame on a removed
  chart, and the follow window of a viewport change (450 ms) queued the next one from `finally`, about 27 times.
- Do: give the loop its own `destroyed` flag instead of clearing every ref to it, and ask `isChartRemoved` before reading the chart
  in a frame. A number of errors that fits a time window (27 frames = 450 ms) points at the loop, not at the caller.
- Where: `CanvasRenderer.ts`, `chartLifecycle.ts`, `tests/drawing/canvasRendererCache.test.ts`. Added: 2026-12-23.
