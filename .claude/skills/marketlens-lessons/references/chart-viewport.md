# Chart viewport, zoom and scroll

Key files: `frontend/src/components/chart/PriceChart.tsx`,
`chartViewportController.ts`, `chartRegistry.ts`, `ChartNavigationControls.tsx`,
`hooks/useHotkeys.ts`, `hooks/useMarketData.ts`. Tests: `tests/browser/chartViewportSync.spec.ts`,
`chartZoomAnchor.spec.ts`, `tests/chart/chartViewportController.test.ts`.

## lightweight-charts facts you will need (5.4.0 since 2026-12-22)

- The time scale is anchored to the right edge (`rightOffset`). A pure history prepend
  therefore keeps the visible bars in place by itself if you restore the right offset.
- The library applies a new last-bar index *after* your `requestAnimationFrame`, so logical
  indices read right after `setData` are stale.
- `timeScale().options().barSpacing` is the live bar spacing (not only the initial option).
- `rightBarStaysOnScroll` is read while the wheel zoom is handled: `true` keeps the right edge,
  `false` zooms around the cursor.
- Range getters can throw `"Value is null"` while the chart is mid-update; wrap reads (see
  `settled()` in `chartInteractionTestHarness.ts`).
- The package is ESM-only (affects the unit-test build, see `testing.md`).
- Every time-scale write (`applyOptions`, `resetTimeScale`, `scrollToPosition`) is queued
  and applied on the next frame, in call order. `resetTimeScale()` alone restores the
  default bar spacing *and* right offset (it also cancels a running scroll animation).
- 5.2 only: animated scrolls (`scrollToRealTime()`, `scrollToPosition(x, true)`) never
  reached their target (the last frame was dropped). 5.3.0 fixed it upstream; the
  controller's end-offset landing below is now a no-op safety net.

### Port the chart patch when lightweight-charts is upgraded
- `tools/chart-time-scale-loader.cjs` patches the library at build time, gated by the sha256 of the
  exact files. After an upgrade the hashes differ and the app silently runs the stock library:
  slower interval switches, and zooming out and in no longer returns to the same view.
- Do: diff the dev build of both versions first (the `_internal_` names are readable) and check that
  the patched functions still do the same. The minified names of the production build all change:
  align the tokens of both production files to translate them, then check by hand every name that
  is not part of a replaced string and every local variable of a changed function (5.4.0 needed
  two such fixes). Set the new hashes last.
- Check: `chartTimeScaleLoader.spec.ts` compares the patched library with the stock one for the dev
  and the production file; `chartZoomAnchor.spec.ts` fails on the stock library.
- Added: 2026-12-22.

### Upgrade lightweight-charts when its internals throw "Value is null" on every paint
- Symptom: production AUDJPYm with SMA 50: 15m -> 30m -> 15m threw `Value is null` from
  `SeriesBarColorer` on every frame until the tab died ("This page couldn't load"). Without
  an indicator nothing happened.
- Cause: lightweight-charts 5.2.0 bug. A second `setData` with the same times on the only
  series holding data rebuilt the time-point map but kept the old sorted time points
  (`_replaceTimeScalePoints` returned -1 early). The next `setData` of the candles then
  deleted the times shared with the indicator from the map, so candle rows kept stale indexes
  (unsorted PlotList). PriceChart does exactly that on an uncached interval switch (clear both
  series, candles twice, then the indicator). Fixed upstream in 5.3.0 (also lwc #2154).
- Do: when the library asserts inside its own paint, find the series write sequence first
  (CDP `Debugger.setPauseOnExceptions` + logpoints on `DataLayer._internal_setSeriesData`
  in the dev chunk of `localhost`), replay it against the standalone bundle, then check the
  upstream releases before patching around it. Read the release notes on every upgrade.
- Where: `tests/browser/lwcTimeframeSwitchDataLayer.spec.ts` (replays the writes against
  the shipped production bundle; fails on 5.2.0). Added: 2026-12-04.

### Never chain an animated scroll after `resetTimeScale()`, and finish animations yourself
- Symptom: "Reset chart view" landed at a right offset of ~7.7 / 9.2 bars instead of the
  default, and "Scroll to the most recent bar" after a long pan stopped at -0.6 bars, still
  left of the newest candle. TradingView lands exactly, in one frame.
- Cause: `reset()` called `resetTimeScale()` and then `scrollToRealTime()`; the latter
  queued an animation from the *old* offset that ends short (see the facts above).
- Do: `ChartViewportController.reset` uses `resetTimeScale()` only.
  `ChartViewportController.scrollToRealTime` keeps the animation but sets the end offset
  450 ms later through `scrollToPositionIfRevision` (skipped when the user moved
  meanwhile). Measure the landing as `actualLogicalRange.to - (candleCount - 1)`.
- Where: `chartViewportController.ts`; tests `chartViewportController.test.ts`,
  `chartZoomAnchor.spec.ts` (both fail on the old code). Added: 2026-12-04.

### Restore a history prepend by right offset, not by logical range
- Symptom: loading older history jumped the chart to the right edge / shifted it by the
  number of prepended bars.
- Cause: the logical range was restored before lightweight-charts applied the new last-bar
  index, so the shift was applied twice.
- Do: capture `timeScale().scrollPosition()` before `setData`; when the newest candle is
  unchanged and the count grew, call
  `viewport.scrollToPositionIfRevision(position, "history-prepend", revision)`. The rule for
  every replacement is `viewportAfterDataReplacement` (next lesson).
- Where: `PriceChart.tsx` (data replacement effect). Added: 2026-12-02.

### At the live edge, a data replacement keeps the right offset (never the old logical range)
- Symptom: switching 1m <-> 5m/15m quickly, the chart jolted one bar sideways for one frame
  ("khựng/giật khung hình 1 lượt", 2026-12-14). Probe: after the 1m switch the latest-bars
  refresh added a bar (900 -> 901), the view painted 758..910 and the next frame went back to
  757..909; the right offset stayed 9 instead of 10, so the next switch jolted again.
- Cause: the refresh carries the closing values of the old forming bar, so the plan was
  `replace` (append required the same object). LWC's `setData` keeps the right offset when the
  newest bar is on screen (`shiftVisibleRangeOnNewBar`) and paints; our rAF then restored the
  pre-replace logical range, one frame late and to the wrong place.
- Do: `viewportAfterDataReplacement` (`chartDataWindowPolicy.ts`): newest bar visible or pure
  prepend -> right offset; scrolled back -> same bars shifted by bars inserted before the old
  first; unrelated window -> nothing. `resolveRealtimeSeriesUpdatePlan` returns `append` when
  only the closed bar changed (the append path rewrites it first), so no `setData` at all.
- Measure: headless Playwright (Edge channel) probe recording
  `__chartInteractionTest.snapshot().actualLogicalRange` per rAF over 48 switches across minute
  boundaries; a range that changes and changes back within ~100 ms is the jolt.
- Where: `PriceChart.tsx` candle effect; `tests/chart/chartDataWindowPolicy.test.ts`,
  `candleSeries.test.ts`. Added: 2026-12-14.

### Guard deferred viewport writes with `mutationToken()`, not the range revision
- Symptom: changing symbol no longer reset the view; deferred restores overwrote user input.
- Cause: passive `visibleLogicalRangeChange` notifications bumped the revision used to detect
  user intent, so every deferred write looked stale (or never did).
- Do: take `viewport.mutationToken()` when scheduling, pass it to the `*IfRevision` write. The
  token only advances on real user interaction (`beginUserInteraction`) and programmatic
  `write()`.
- Where: `chartViewportController.ts`. Added: 2026-12-02.

### Programmatic zoom/scroll must go through the controller
- Do: hotkeys, on-chart buttons and registry helpers call `ChartViewportController.zoomBy`,
  `scrollByBars`, `scrollToRealTime` (via `zoomMainChart`, `scrollMainChart`,
  `resetChartView` in `chartRegistry.ts`, step `CHART_ZOOM_STEP = 1.2`), so they count as
  mutations and are not undone by a pending restore.

### Interval/symbol change keeps the zoom level
- Symptom: every interval switch reset the zoom, unlike TradingView.
- Do: `reset(defaults, "market-change")` keeps the current bar spacing; plain
  `reset(defaults)` (Reset chart view, Alt+R) restores the default: 6px bars, 10 bars of
  right offset (`DEFAULT_BAR_SPACING`, `RIGHT_OFFSET_BARS`, measured on TradingView
  2026-12-04; the old 16px / 8 bars was never TradingView's default).

### Ctrl/Cmd + wheel zooms around the cursor
- Symptom: every wheel zoom kept the right edge; TradingView keeps the bar under the cursor
  when Ctrl/Cmd is held (measured, see `tradingview-parity.md`).
- Do: a capture-phase, passive `wheel` listener on the chart container sets
  `rightBarStaysOnScroll = !(ctrlKey || metaKey)` before lightweight-charts handles the
  event. Trackpad pinch arrives as Ctrl + wheel, so it anchors at the fingers too.
- Where: `PriceChart.tsx` (`handleWheelAnchor`), `chartZoomAnchor.spec.ts`. Added: 2026-12-02.

### Zoom by a factor and its inverse, never by plus and minus a percentage
- Symptom: zooming out and back in by the same number of wheel steps left narrower bars (5 steps: 6 px
  became 5.71) and another view, more so with every round.
- Cause: lightweight-charts zooms with `barSpacing + scale * barSpacing / 10`: 1.1 one way, 0.9 back.
- Do: multiply by `1.1 ** scale`, patched in the dev and in the minified build of the library.
- Where: `tools/chart-time-scale-loader.cjs`, `chartZoomAnchor.spec.ts` ("returns to the same view").
  Added: 2026-12-22.

### Avoid invalidating every pane when switching to an already configured interval
- Symptom: switching from 5m to 1m after pagination occasionally took 50 ms with eight indicators.
- Cause: the viewport reapplied the same spacing and offset and enabled autoscale on already automatic axes. Each of these options writes can request a full chart layout. The first 900 bars also bypassed visible-window painting.
- Do: compare the requested zoom against the stored chart options, since wheel zoom changes the live spacing. Keep the scroll reset even when the options match. Restore manual axes once, and test scrolling both ways across the 900-bar paint window against the stock library.
- Where: `chartViewportController.ts`, `chartPriceScalePan.ts`, `PriceChart.tsx`, `chart-time-scale-loader.cjs`, `chartTimeScaleLoader.spec.ts`. Added: 2026-12-18.

### Never let the time scale grow past the last candle
- Symptom: the chart could be dragged endlessly to the right into black empty space.
- Cause: indicator projections added future whitespace points, which extend the time scale.
- Do: see `series-and-drawings.md` ("Never add series points after the last candle").

### Interval switch felt slow because of cold windows and a flashing loader
- Symptom: switching timeframe showed a loading pill, then the chart.
- Cause: the backend answered in 80-180 ms, but cold MT5 windows took 1.5-2 s and the loader
  appeared instantly even for fast loads.
- Do: `useMarketData` prefetches favourite intervals (localStore `tv:favoriteTimeframes`,
  default 1m/5m/15m) 1.5 s after the active series is ready, sequentially; `ChartArea` shows the
  loader only after 400 ms (`useDelayedFlag`). Skip non-publishable MT5 pages when prefetching.

### Clear "active" toolbar state from user intent, not from range notifications
- Symptom: the active date-range button stayed highlighted after the user panned, or cleared
  itself right after the shortcut applied its own range.
- Cause: `subscribeVisibleLogicalRangeChange` fires for programmatic writes, history prepends
  and settling too, so it cannot tell a user pan from our own viewport write.
- Do: subscribe to `ChartViewportController.subscribeUserIntent`. It fires for range changes
  within 400ms of real pointer/wheel/touch input (outside settling) and for `cause: "user"`
  writes (zoomBy, scrollByBars, scrollToRealTime) only.
- Where: `chartViewportController.ts`, `ChartTimeToolbar.tsx`; test "user intent fires for
  input-driven range changes and user writes only". Added: 2026-12-04.

### Keep range picks interactive and use the latest trading day
- Symptom: rapid 1D–All picks disappeared while history loaded. All then 1D requested minute bars from the first of the month.
- Cause: setting the interval directly cleared candles, disabling the buttons. The last weekly or monthly candle carries its opening timestamp. A 700 ms hold still released an empty window during a slow fill.
- Do: use `useChartRangeSwitch` to prepare the window and backend resolution together. Keep the current chart until the window arrives, limit indicator waiting separately, and use the live quote or the destination bars to refine a coarse anchor. Keep Replay on its own clock.
- Where: `ChartTimeToolbar.tsx`, `chartHistoryPrefetch.ts`, `tests/browser/dateRange*.spec.ts`. Added: 2026-12-21.

### Know where a date range starts before it is clicked
- Symptom (2026-12-22): on production the first pick of All / 5Y / 1Y waited 170-180 ms before it even
  asked for candles, although the local build looked fine.
- Cause: `POST /time-navigation/resolve` is cross-origin, so the browser sends a preflight first: two
  round trips. The local proxy is same-origin and answers in a millisecond.
- Do: `resolveStarts` in `ChartTimeToolbar.tsx` reads every start when the chart opens; a click uses the
  shared promise in `rangeCache`. "Today" is the newest time ever seen for the symbol (`newestSeen`):
  the open of a weekly or monthly bar is days old and would move the start back.
- Guard: `dateRangePaging.spec.ts` stops answering `resolve` once the starts were read. Hold a request in
  the test to show what depends on it; a fast local proxy hides round trips. Added: 2026-12-22.

### Merge a symbol pick with the range still being prepared
- Symptom: All → 1D → 5D → 1M followed quickly by a symbol pick opened monthly bars. The new symbol painted 60 bars from 2022 before another page expanded the price axis.
- Cause: the symbol picker cancelled the range generation and read the last committed interval. Pointer-down also prefetched the stale interval. Manual zoom could leave a visible span wider than the initial history window.
- Do: let the active live toolbar prepare the chosen range for the destination symbol. Read its proposed timeframe for prefetch too. After manual zoom, keep the spacing and load sufficient bars before autoscale. Exercise both a cold and a warm reversal and check requests as well as painted states.
- Where: `useChartSymbolSwitch.ts`, `ChartTimeToolbar.tsx`, `Watchlist.tsx`, `dateRangeSymbol.spec.ts`. Added: 2026-12-21.

### Check both cold and cached range changes
- Symptom: All waited for a calendar request even after the monthly window arrived. With eight indicators, rapid cached picks flashed through every interval.
- Cause: All used the dated shortcut path despite having no boundary. A cached pick could also finish all series writes before the next click could cancel it.
- Do: use the catalog interval for All. While the pointer is on the bar, `rangeWarmup.ts` reads the whole pick (window, calendar, older bars, plots), one range at a time; a click must join the running read, not start a second one. Never warm the displayed series: older bars would move the chart. Let the first pick through immediately and combine subsequent picks less than 125 ms apart before paging and preparing plots. End the rapid test on a different interval so it proves the last selection won.
- Where: `ChartTimeToolbar.tsx`, `useChartSymbolSwitch.ts`, `dateRangeViewport.spec.ts`, `dateRangeIndicators.spec.ts`, `dateRangeHover.spec.ts`. Added: 2026-12-21, read-ahead 2026-12-22.

### Prepare a date range before changing the axis
- A date-range fit can leave less than half a screen of history on the left. Skip
  the automatic pan prefetch for that cause until real input. Otherwise 5Y loads
  a second 260-week page and invalidates its indicator results. See
  `dateRangePaging.spec.ts` (including the wheel gesture that resumes paging).
- Symptom: a single All click zoomed out three times with no long frames. Even a warm 5Y selection could jump twice.
- Cause: every historical page was fitted on arrival. A tick on the previous interval could also evict the short monthly series before the selection committed.
- Do: prepare missing bars with `prepareRangeHistory` before switching intervals, then prepare indicators against that window. Keep the active symbol's flat-only intervals through repository commits. Check the axis during a delayed older page, since a frame-time benchmark misses jumps.
- Where: `useChartSymbolSwitch.ts`, `chartHistoryPrefetch.ts`, `dateRangeViewport.spec.ts`, `candleRepository.test.ts`. Added: 2026-12-21.

### Fit loaded bars when fallback pagination is necessary
- Symptom: on production 5Y/All showed a few bars squeezed right with empty space on the
  left for seconds (slow MT5 `before=` pages).
- Cause: the interval switch keeps the previous bar spacing; the range was applied only
  after every page arrived.
- Do: fit each window in the toolbar layout effect after PriceChart writes the candles.
  Wait for the matching history key before starting pagination. A loader captured on the
  previous key keeps returning retry. Stop on a new pick or user gesture.
- Where: `ChartTimeToolbar.tsx`, `useMarketData.ts`. Updated: 2026-12-21.

### Find daily bars by calendar date, not by instant
- Symptom: YTD on 1D started on the Dec 31 bar; Go to a date on 1D could land a day early.
- Cause: MT5 stamps daily/weekly/monthly bars at 00:00 of the data zone (UTC), while range
  starts and picked dates are midnight in the exchange/chart zone (UTC+7 = 17:00 UTC the day
  before), which falls inside the previous day's bar.
- Do: pass targets through `barLookupTime(time, intervalSec, targetZone, dataZone)` before
  `barIndexAtTime`; it maps the calendar date to the data-zone midnight for intervals of 1D+.
- Where: `chartTimeNavigation.ts`, `ChartTimeToolbar.tsx`; test "daily bars are found by the
  calendar date of the target". Added: 2026-12-04.

### Keep the active time axis synchronized on warm market switches
- Symptom: repeated 15m switches reprocessed thousands of time points. Reusing weights alone could leave the zone formatter attached to the previous axis.
- Cause: the zone behavior keeps the points passed to `fillWeightsForPoints` for formatting and zone changes.
- Do: key weights by immutable candle window and zone, and pass the current axis even on a cache hit. Recheck individual offset buckets on DST transition days.
- Where: `frontend/tools/chart-time-scale-loader.cjs`, `frontend/tests/chart/zonedTimeScaleBehavior.test.ts`. Added: 2026-12-18.

### Time-axis day marks come from tick weights, not from `tickMarkFormatter`
- Symptom: USDCHFm 1m in UTC+7 (production 2026-12-07) showed "7 Dec" at the Monday open and
  again at 07:00; local midnight was labelled as a time.
- Cause: lightweight-charts weighs marks (day/month/year) on UTC dates in
  `fillWeightsForPoints`; the formatter only receives the resulting `TickMarkType`. It also
  copies old weights for unchanged times, so weights never refresh after a zone change.
- Do: build charts with `createChartEx(container, createZonedTimeScaleBehavior(
  defaultHorzScaleBehavior(), zone), { localization: { dateFormat: "dd MMM 'yy" } })`; call
  `setTimeZone` before applying the new formatter. Do not shift candle timestamps to fake a
  zone (breaks drawings, alerts, replay). The library is ESM-only: unit tests load it with
  `new Function("return import('lightweight-charts')")`.
- Where: `components/chart/zonedTimeScaleBehavior.ts`, `PriceChart.tsx`;
  `tests/chart/zonedTimeScaleBehavior.test.ts`. Added: 2026-12-07.

### A plot drag never turns price auto-scale off
- Symptom: after an ordinary drag of the chart, the price pane stopped fitting: XAUUSDm 5m
  candles were cut off at the bottom of the main pane, and the VSA pane showed 0 at its top
  with -2K..-8K below (user screenshot 2026-12-07). Nothing on screen offered a way back.
- Cause: `chartPriceScalePan.ts` called `setAutoScale(false)` on the first 1px of any primary
  drag in a pane, so Lightweight Charts then panned that pane vertically. TradingView keeps
  auto-scale on for plot drags (measured: a 180px vertical drag left `isAutoScale()` true and
  only scrolled time); only a price-axis drag switches the pane to manual, after which plot
  drags pan vertically.
- Do: only the `price-scale` gesture kind calls `setAutoScale(false)`; plot drags are still
  tracked so overlays re-project each frame. Double-click on the axis, Reset view and
  symbol/interval changes restore auto-scale.
- Where: `chartPriceScalePan.ts`, `tests/chart/chartPriceScalePan.test.ts`,
  `tests/browser/chartViewportSync.spec.ts` ("a plot drag keeps auto-scale"). Added: 2026-12-07.

### Keep bar spacing when the plot width changes (`lockVisibleTimeRangeOnResize: false`)
- Symptom: `chartZoomAnchor` "Reset chart view" failed before any input: initial bar spacing
  5.987 instead of 6 (plot 958 -> 956px when the price-axis labels widened).
- Cause: `lockVisibleTimeRangeOnResize: true` rescales bar spacing by newWidth / oldWidth on
  every width change, including price-axis label width changes and window resizes.
  TradingView keeps 6px / 10 bars when the plot narrows 1263 -> 923px (measured 2026-12-07).
- Do: leave it false (`chartVisualProfile.ts` `timeScaleRuntimeOptions`).
- Where: `tests/browser/chartZoomAnchor.spec.ts`. Added: 2026-12-07.

### Replay playback follows the newest candle by LOGICAL index, from the burst clock
- Symptom: "nến chạy khi bấm replay không mượt, cảm giác lag", then "replay 10x ở m5 thì có
  hiện tượng rung chart mạnh", then "vẫn giật chart rung" with a clip (2026-12-09). Pixel
  diffs of the rendered canvas on production (62 fps, 1m 10x): the content slid left ~1.3 px
  per frame, jumped RIGHT ~6 px at every appended candle and LEFT ~70 px once per second.
- Cause: indicators (EMA/SMA) are computed from the whole Replay batch, so the time scale
  already reaches the batch's last bar while the candles are still growing into it. An append
  then does not shift the view, but our compensation assumed it did (right jump), and every
  batch moved the scale's last point 10 bars at once (left jump). `scrollPosition()` is
  relative to the scale's last point of ANY series, never to the candles. Earlier attempts
  (per-append glide with a 2-bar lag cap, per-step clocks) also lagged a frame per bar and
  were snapped forward; Lightweight Charts applies `scrollToPosition`/`setVisibleLogicalRange`
  only at its next render (`InvalidateMask`), which is fine as long as nothing reads the
  model in between and expects it applied.
- Do: in the PriceChart burst, follow with `setLogicalRangeIfRevision({from: edge - span, to:
  edge})` where `edge = replayFollowPosition(index - 1 + gap, index + gap, progress)` on the
  shared burst clock (`replayBurstClock`), written in the same frame as the append. `gap` and
  `span` are taken once from the visible range when the newest candle is on screen and kept
  in `replayFollowRef` with the viewport revision; any other write or user input ends the
  follow. Duration per bar = 960 ms / chart bars in the tick (M5 at 10x: 480 ms, not 96 ms).
  Backlogs over 20 bars (hidden tab) are shown at once. Indicators must not run ahead either:
  the burst sets `replayPresentedThrough` on every append and the indicator effect projects
  through `replayIndicatorCutoff(batchCutoff, presentedThrough)` (null outside a burst).
- Check: reproduce Lightweight Charts behaviour outside the app with a tiny page (standalone
  bundle, synthetic bars + a line series set to the whole batch) in headless Edge via
  Playwright (`chromium.launch({channel: "msedge"})`, the bundled Chromium is not installed),
  recording `logicalToCoordinate` inside a patched `CanvasRenderingContext2D.clearRect` (= at
  paint). Model reads taken in a rAF are NOT what is painted. The Browser pane runs ~1 fps
  when hidden, so production timing needs the pane on screen (`document.visibilityState`).
- Where: `PriceChart.tsx` candle effect (`ReplayFollow`, `REPLAY_MAX_ANIMATED_BARS`),
  `replayCandlePresentation.ts` (`replayBurstClock`, `replayFollowPosition`,
  `replayFollowStart`, `replayCandleAnimationDuration`); `useChartSeries.ts` memoizes the
  Replay series on its bars only (live ticks re-ran the effect and cut the burst).
  Added: 2026-12-09.
- Sharpened 2026-12-16: the drawing layer DOES read the model in between. With
  `shiftVisibleRangeOnNewBar: true` every append moved the view one bar at once, and the burst's
  range write landed only at the next library paint, so the drawing canvas painted the one-bar
  jump (user: "rung lắc chart", a Long position shook 6 px back and forth on every bar at 10x;
  the candle canvas itself was smooth). The burst now appends with the shift off while
  following (`appendRendered`), and an interrupted step starts from `ReplayFollow.edge` (the
  edge last written), not from `getVisibleLogicalRange()`, which can still be the frame before.
  Measure overlays too: production, left edge of the position box on the drawing canvas per
  rAF over 3 s, 28 backward 6 px jumps with the shift on, 0 with it off.
- Sharpened 2026-12-16 (user: "vẫn thấy hơi giật"): a burst that ends before the next batch
  leaves the chart still. The backend sends one batch per second at >= 1x; ending at 960 ms
  held the view 4-8 frames per batch (plus network jitter). Burst length is now
  `replayBurstMs(batch interval)` = 1.1 x the smoothed gap between batches
  (`nextReplayBatchInterval`, 1 s until measured, 960-1200 ms), so the next batch lands while
  it still moves; a followed step lasts the distance its edge travels
  (`replayBurstStepWeights` + weighted `replayBurstClock`), and the burst clock starts on the
  current frame (`document.timeline.currentTime`), not the next one. Local probe (10 bars per
  1 s batch, +-80 ms jitter): still frames 34-37 -> 0-1, speed SD 3.3 -> 0.7-0.95 bars/s.

### Replay candle body moves linearly, on the same clock as the scroll
- Symptom: at 1x and 3x Replay (one bar per ~1 s batch) the candles looked jerky: the body
  reached its final shape in about half a bar and then sat still while the view kept sliding
  (user, 2026-12-18: "animation chuyển động của candle replay ở 1x 3x không mượt"). At 10x the
  same easing was invisible because a bar lasts ~110 ms.
- Cause: `interpolateReplayCandle` used a quadratic ease-out, while the follow scroll
  (`replayFollowPosition`) is linear on the same burst clock. The two disagreed for the whole
  bar.
- Do: keep the candle interpolation linear (progress = t). Any new easing has to be matched by
  the scroll, or the candle and the view separate at slow speeds. Judge animation at 1x, not
  only at 10x.
- Where: `frontend/src/components/chart/replayCandlePresentation.ts` (`interpolateReplayCandle`),
  test `tests/chart/replayCandlePresentation.test.ts`. Added: 2026-12-18.

### Replay `completed` is not a pause
- Symptom: at 10x the panel said Completed at 10:29 while the chart ended at 10:20 (user,
  2026-12-22). The bars were in the store.
- Cause: the backend sends `completed` right after the last batch, while its burst is still drawing.
  The candle effect read "not playing" as "paused" and froze the burst on its first bar.
- Do: decide with `replayAnimates` (playing, or completed with a burst running). Test the status that
  follows a batch at once, not only play and pause in the middle.
- Check: compare the backend cursor with `paneSeriesPointCounts` of `__chartInteractionTest`;
  `candleCount` is the store's count and looks right while bars are missing on screen.
- Where: `replayCandlePresentation.ts`, `PriceChart.tsx` candle effect;
  `tests/chart/replayCandlePresentation.test.ts`. Added: 2026-12-22.

### A Replay pause finishes the animation, it does not freeze it
- Symptom: after Pause the chart's price was 1.09717, the panel and the backend had 1.09661; at 10x, 1.08534 against 1.08167.
- Cause: the burst animates bars the backend has already revealed. Freezing the frame kept a half-drawn candle, and the next step
  then showed all missing bars together.
- Do: on pause draw the burst at its end in the same frame (`finishCandleAnimationRef`, `showBurstAt(Infinity)`). Compare the
  price label with the panel after pausing in the middle of a batch.
- Where: `PriceChart.tsx` candle effect, `shouldFinishReplayCandleAnimation`; `tests/browser/replayPause.spec.ts`. Added: 2026-12-22.

### Scroll slowly in whole device pixels
- Symptom: Replay at 1x looked jerky at a steady 60 fps (user, 2026-12-22), after the candle easing
  and the batch timing had already been fixed.
- Cause: Lightweight Charts rounds each bar's x to a device pixel by itself. With a fractional bar
  spacing (958 px / 121 bars = 7.92) a scroll of 0.13 px per frame moved a few bars and not the rest
  in every frame, so the candles rippled (480 of 480 frames). Model reads (`logicalRange`) look
  perfectly smooth.
- Do: pass the edge through `snapReplayEdge` before writing the range, and keep the unsnapped edge
  for the clock. Take the pixel width from the plot canvas (`plotPixelWidth`), not from
  `devicePixelRatio`: under Playwright's `deviceScaleFactor` the canvas stayed at ratio 1. For a real
  ratio start Edge with `--force-device-scale-factor`.
- Check: patch `CanvasRenderingContext2D.fillRect`, collect the wick x per paint, and count the
  paints in which bars moved by different amounts. It must be 0.
- Local Replay session: mock `/mt5/symbols`, `/mt5/history` and `/replay/sessions`, open `/` and use
  `__replaySelectionTest.begin()`. With `?chartFixture=` the fixture bars replace the Replay bars.
- Where: `replayCandlePresentation.ts`, `chartPaneMetrics.ts`, `PriceChart.tsx` (`followTo`);
  `tests/chart/replayCandlePresentation.test.ts`. Added: 2026-12-22.

### An interrupted Replay burst must resume, not jump to the newest bar
- Symptom: "khi bấm replay lại có nhiều vùng gap" (2026-12-09, USDCHFm 15m at 10x): the
  replay chart showed empty-looking stretches the live chart did not. The backend bars were
  identical to live; the chart series itself skipped 8 bars at a time and the bar before
  each jump was flat (O=H=L=C = open, the animation's start state).
- Cause: the candle effect cancels the running burst animation whenever it re-runs. A
  re-run with the same bars (new array, same objects) resolved to "update-latest" and called
  `update()` with the newest bar, so Lightweight Charts appended it after the half-drawn bar
  and every bar in between was never written. The re-runs came from `useChartSeries`: its
  memo depended on the live candles, so every live tick (several per second on forex)
  rebuilt the Replay array. `replayCandleSeries` is now memoized on the Replay bars alone;
  the candle effect no longer depends on the speed either.
- Do: decide the burst with `replayPendingCandles(prev, candles, renderedCount)`: new bars
  start at `prev.length`; otherwise, while the chart shows fewer bars than `candles`, the rest
  continue as a burst from `renderedCount`. Debug by reading the live chart: walk the React
  fiber from `.tv-lightweight-charts` to the ref whose `current` has `timeScale` and
  `panes`, then compare `series.data()` times and OHLC with the API bars.
- Where: `replayCandlePresentation.ts`, `PriceChart.tsx` candle effect;
  `tests/chart/replayCandlePresentation.test.ts`. Added: 2026-12-09.

### Gate chart controls on the loading state of the series on screen
- Symptom: Go to and the range shortcuts stayed disabled over 500 fixture bars
  (`desktopOverlayRegression.spec.ts` Go to test) while the live broker had no such symbol.
- Cause: `ChartTimeToolbar` read the global `loadingAtom`, which tracks the live symbol's
  history load; fixture and Replay candles own the chart but that load kept retrying.
- Do: the chart owner (`ChartArea`) passes `loading` with the same rule as
  `shouldShowChartLoading` (ignored while fixture or Replay candles are shown). Do not read
  `loadingAtom` in components that act on the displayed series.
- Where: `ChartArea.tsx`, `ChartTimeToolbar.tsx`. Added: 2026-12-09.

### Never repaint a Replay chart with bars its burst has not drawn yet
- Symptom: 2 Horizontal + Replay playing, clicking the other pane crashed the page with
  Lightweight Charts "Cannot update oldest data" (2026-12-09).
- Cause: switching panes toggles the preview's `decorationsVisible`, which re-runs the
  repaint layout effect in `PriceChart`. It called `setData` with the whole Replay batch
  (`prevCandlesRef`) while the burst animation was still writing bars one by one; the
  burst's next `series.update()` then carried a bar older than the last one set.
- Do: any repaint while a burst runs writes `presentedReplayCandles(prev, renderedCount,
  renderedLatest)`: only the bars already shown, with the half-drawn latest bar as it is
  on screen. The burst finishes the rest.
- Where: `replayCandlePresentation.ts`, `PriceChart.tsx` repaint effect;
  `tests/chart/multiChartReplayFixes.test.ts`. Added: 2026-12-09.

### Replaying a press on lightweight-charts needs three frame-spaced moves
- Symptom: the first press on an inactive multi-chart pane was replayed on the newly
  mounted chart but did not pan it.
- Cause: lightweight-charts pans only from the third pressed move: the first move that is
  at least 5 px (Manhattan) from the press records the start, the next different move
  starts the scroll, later moves scroll. Events sent in one frame are coalesced the same
  way. It does accept untrusted events.
- Do: replay a drag with `panReplayPoints` (5 px, 6 px, then the end shifted by 6 px), one
  event group per animation frame (`paneGestureSteps` + `handOffPaneGesture`). Ignore the
  position of `pointercancel` (often 0,0). The built-in browser's `left_click_drag` sends
  instant events and does not pan even an active chart: check pans with the snapshot's
  `logicalRange` after a frame-spaced drag.
- Where: `chart/paneGestureHandoff.ts`, `ChartLayoutWorkspace.tsx` preview overlay;
  `tests/chart/multiChartReplayFixes.test.ts`, `chartLayoutWorkspace.spec.ts`. Added: 2026-12-09.

### After swapping a chart's series, supersede any queued logical range with a right offset
- Symptom: Replay moved from chart 1 to chart 2 of a 2 Horizontal layout; chart 1 went back
  to live data but showed only ~2 bars at its left edge (scroll position 119 = the maximum
  right offset). Intermittent (2 of 9 runs on production, 2026-12-09).
- Cause: `ITimeScaleApi.setVisibleLogicalRange` is lazy: it replaces the model's pending
  invalidation with `ApplyRange`, applied on the next paint. The Replay burst writes one
  range per frame in Replay index space; when the session commit ran `setData(live)` before
  that paint, the Replay range landed on the live bars (other indices) and was clamped.
  `scrollToPosition(pos, false)` pushes `ApplyRightOffset` after it, so it wins.
- Do: when a chart stops showing Replay (`plottedReplayRef` true -> false) drop
  `replayFollowRef`, skip the time-based range restore and call
  `ChartViewportController.scrollToPosition(RIGHT_OFFSET_BARS, "replay-realign")` right
  after the swap (it writes even when the offset already reads the target, unlike
  `scrollToPositionIfRevision`). A deferred realign rAF must check the session and
  `candlesRef` length it was scheduled for. Read ranges only after two rAFs when measuring.
- Where: `PriceChart.tsx` candle layout effect, `chartViewportController.ts`;
  `tests/chart/chartViewportController.test.ts`. Added: 2026-12-09.

### A layout effect that writes to the chart must depend on `ready`
- Symptom: selecting a pane while its Replay was paused showed the live quote (0.54167) in
  the price marker instead of the Replay close (0.54175) until the next Replay step.
- Cause: `PriceChart` creates the chart in a passive effect, after the candle layout
  effect's first run (no series yet, early return). Live charts got written on the next
  tick; a paused Replay never changes `candles`, so `renderedLatestCandleRef` stayed null and
  the marker fell back to `lastQuote`.
- Do: list `ready` in the deps of every effect that early-returns on a missing chart or
  series. Check with a scan: effects guarded on `chartRef`/`candleSeriesRef` without `ready`.
- Where: `PriceChart.tsx` candle effect deps. Added: 2026-12-09.

### Only components that place elements at chart coordinates may re-render per pan frame
- Symptom: production drag felt fine at 60 fps, but the dev probe showed 678 React commits
  for 336 drag frames (2 per frame) and `DrawingLayer` rendering 350 times with no drawing
  on the chart (2026-12-09).
- Cause: `useChartCtx()` subscribed every caller to the viewport version store, so
  DrawingToolbar, MobileDrawingPalette, TradeLevels, AlertOverlay (no alerts),
  DrawingPreviewLayer (no drawings), ReplaySelectionLayer (idle) and DrawingLayer all
  re-rendered on each pan frame. `ChartNavigationControls` also set a new geometry object
  on every range change while the chart was scrolled back.
- Do: `useChartCtx({ viewport: false })` for chart objects / candles / magnet points only;
  pass a condition (`drawings.length > 0`, `selection !== "idle"`) when DOM or canvas work
  exists only then. Since 2026-12-17 AlertOverlay and DrawingLayer subscribe to the viewport
  version store themselves (alerts present / a drawing selected or edited) and re-render only
  when the measured value store changes (`react-compiler.md`, "Measure chart coordinates
  outside render"); the drawing canvas has its own loop. Keep state objects identical when values did not change (`sameGeometry`). Measure with
  `?chartPerf=1` on the dev server: `react.ChartArea.update.commits`, `react.DrawingLayer.renders`.
  After the change: 140 commits (live ticks), DrawingLayer 16, React commit time 455 -> 96 ms.
- `ChartArea` and `PriceChart` rendering about once a second is the live last bar, not a fault (production, 2026-12-22: 1.2 % of
  the processor for the whole page). Locally without a backend the catalog retries add one every 4 s.
- Where: `ChartContext.tsx`, `DrawingLayer.tsx`, `ChartNavigationControls.tsx`;
  `drawingInteractions.spec.ts` ("\"+ Add text\" and its editor follow the chart").
  Added: 2026-12-09.

### Re-fit a switched chart in a microtask after commit, not in a rAF
- Symptom: switching symbol after panning back painted one frame of the new bars at the old
  logical range (707..859), then jumped to 757..909; the HTML price label sat clamped at the
  bottom and the "»" button flashed for that frame (CDP screencast, 2026-12-11).
- Cause: the layout effect ran `setData`, which queues LWC's paint in rAF. The market-change
  `reset()` was deferred with its own `requestAnimationFrame`, registered after LWC's, so LWC
  painted first with the stale range. rAF callbacks run in registration order.
- Do: defer the market-change / auto-fit write with `scheduleAfterCommit` (`afterCommit.ts`,
  a cancellable `queueMicrotask`): it runs after every layout effect of the commit and
  before any paint. Cancel with `cancelAfterCommit` where the old rAF was cancelled.
- Where: `PriceChart.tsx` (`autoFitTaskRef`), `chart/afterCommit.ts`;
  `tests/chart/afterCommit.test.ts`. Added: 2026-12-11.

### React state set from a rAF paints a frame late: `flushSync` the viewport bump
- Symptom: on every pan/zoom step the HTML price label (and drawing text buttons, navigation
  buttons) trailed the canvas price line by one frame (9 lag frames in a 40-step pan).
- Cause: `scheduleVersionBump` bumped the viewport version store inside a rAF; React renders
  that update in a later task (MessageChannel), after the browser has painted the canvas.
- Do: `flushSync(() => viewportVersion.bump())` inside the rAF, so the overlay commit lands in
  the same frame as LWC's paint. Keep the per-frame subscriber set small (see the lesson on
  components that re-render per pan frame) because this commit is now synchronous.
- Where: `PriceChart.tsx` `scheduleVersionBump`. Measure with a CDP screencast and compare
  the label's y with the price line's y per frame. Added: 2026-12-11.

### Keep per-frame values (price marker, countdown, Pine labels) out of PriceChart state
- Symptom: PriceChart (legends, pane buttons, overlays) rendered 15-20 times per interval
  switch and twice every second on an idle chart; pane buttons rendered 40-56 times per switch.
- Cause: the bar countdown was a PriceChart hook and part of the `priceMarker` state, so each
  second rendered the chart twice; `priceMarker`, Pine labels and tables were PriceChart
  state set on every viewport frame; `PaneButtons` got a new `state` object per render, so
  its `memo` never held.
- Do: values that follow the viewport go in a `createChartValueStore` (`chartValueStore.ts`)
  read with `useSyncExternalStore` by the small component that draws them
  (`CurrentPriceMarker` also owns `useCountdown`), or on the chart's canvas (Pine labels, since 2026-12-22). Set
  inside the `flushSync` bump, they still land in the canvas frame. Give `memo` a value
  comparator for object props built in render (`samePaneButtonState`).
- Where: `PriceChart.tsx`, `IndicatorLegend.tsx`, `indicators/indicatorPaneLayout.ts`.
  After: 3-7 PriceChart renders per switch, 0 pane-button renders. Added: 2026-12-12.

### The drawing canvas follows a viewport change only while the mapping moves
- Symptom: after every interval switch or viewport event the drawing canvas was cleared and
  repainted every frame for 450 ms (~27 frames), with no drawing on the chart.
- Cause: `VIEWPORT_FOLLOW_MS` forced a full repaint per frame so drawings track a viewport
  that settles over several frames.
- Do: `viewportSignature` (visible logical range, candle count and first time, two price
  coordinates) in `createRenderLoop`; a follow frame repaints only when it changed. A
  viewport event itself still repaints.
- Where: `drawing/renderer/CanvasRenderer.ts`, `DrawingLayer.tsx`;
  `tests/drawing/canvasRendererCache.test.ts` (follow frames). Added: 2026-12-12.

### A price scale moves without input: listen to "scale"
- Symptom: after a tick with a new high, or after hiding an overlay, every drawing stayed at its old pixels, at a wrong price, until
  the next pan or click (2026-12-22). Old, and never seen in a test, because drawings follow for 450 ms after any input.
- Cause: Lightweight Charts has no event for an automatic price scale; overlays listened to input, time range and size.
- Do: subscribe through `subscribeChartViewportEvents`, whose "scale" comes from `priceScaleEvents.ts`: a primitive in every pane
  compares the scales in `updateAllViews`, which the chart calls in each paint after it settled them. Project at once in that handler
  (same frame) and skip it when the overlay is on that scale already, or a pan does everything twice. Never add a
  `scheduleVersionBump` per writer: the next writer forgets it.
- In a test wait 700 ms after the last input before the change, and compare with a forced projection (`touchcancel` on the chart).
- Where: `priceScaleFollow.spec.ts`, `viewportEvents.test.ts`. Added: 2026-12-22.

### Keep pointer-driven UI state out of PriceChart's React state
- Symptom: the probe showed a full PriceChart render (and its children) each time the pointer
  crossed into another pane (2026-12-17).
- Cause: `hoveredPaneId` was `useState` in PriceChart, only to show that pane's buttons.
- Do: put pointer-driven state in a small external store (`createHoveredPaneStore` in
  `IndicatorLegend.tsx`) and let the leaf that shows it subscribe with
  `useSyncExternalStore`. Measure with `?chartPerf=1` (`react.PriceChart.renders`); note
  that dev StrictMode counts a render twice in counters bumped from the render body.
- Where: `PriceChart.tsx` hover effect, `IndicatorLegend.tsx` `PaneButtons`,
  `drawingIndicatorPane.spec.ts` perf test. Added: 2026-12-17.

### Never put per-tick data in a React context value
- Symptom: every candle tick re-rendered DrawingLayer, TradeLevels, DrawingToolbar, the mobile
  palette, the Replay picker and the tooltip, and ChartArea rebuilt its overlay layers
  (probe: DrawingLayer renders = candle updates, 2026-12-17).
- Cause: the ChartContext value carried `candles` in its `useMemo` deps, so each tick made a
  new context value for every consumer; ChartArea also passed the candles as a prop to the
  Replay layer inside the memoized `layers`.
- Do: keep the context value stable and publish the changing data through a store
  (`ctx.candlesStore`, `useChartCandles(selector)`; read `ctx.candles` at event time). Pick a
  selector that only changes when the component's output does (`lastClose`,
  `drawingMarketCandles`, `selectNoCandles` while idle). `useChartCtx` builds its value with
  `Object.create(base)`, never a spread, so the `candles` getter stays live. The same goes for
  functions in the context: `getIndicatorPoints` is one stable reader of a ref, not a memo on
  the overlay results (a new function per tick re-rendered DrawingLayer with any price-pane
  indicator). Profile with a temporary `<Profiler>` per ChartArea child plus
  `chart-benchmark-tick` events on `?chartFixture=900&chartBenchmarkProfile=phase2`.
- Where: `chart/ChartContext.tsx`, `PriceChart.tsx` (`createChartCandlesStore`),
  `drawingIndicatorPane.spec.ts` perf test (10 `chart-benchmark-tick` events, 0 DrawingLayer
  renders). Added: 2026-12-17.
