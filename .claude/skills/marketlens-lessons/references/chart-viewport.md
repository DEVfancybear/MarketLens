# Chart viewport, zoom and scroll

Key files: `frontend/src/components/chart/PriceChart.tsx`,
`chartViewportController.ts`, `chartRegistry.ts`, `ChartNavigationControls.tsx`,
`hooks/useHotkeys.ts`, `hooks/useMarketData.ts`. Tests: `tests/browser/chartViewportSync.spec.ts`,
`chartZoomAnchor.spec.ts`, `tests/chart/chartViewportController.test.ts`.

## lightweight-charts facts you will need (5.3.0 since 2026-12-04)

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
  `viewport.scrollToPositionIfRevision(position, "history-prepend", revision)`. Fall back to
  `logicalRangeAfterDataReplacement` only for non-prepend replacements.
- Where: `PriceChart.tsx` (data replacement effect). Added: 2026-12-02.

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

### Fit the loaded bars while a date range pages older history
- Symptom: on production 5Y/All showed a few bars squeezed right with empty space on the
  left for seconds (slow MT5 `before=` pages).
- Cause: the interval switch keeps the previous bar spacing; the range was applied only
  after every page arrived.
- Do: while the shortcut is in its "loading" phase, the step-2 effect applies the range to the
  loaded bars on every page (start clamps to the first bar); "ready" applies the exact range.
  Keep both in that one effect: a separate rAF scheduled from step 1 raced the history-prepend
  restore and once left the chart on the interim view.
- Where: `ChartTimeToolbar.tsx` step 2. Added: 2026-12-04.

### Find daily bars by calendar date, not by instant
- Symptom: YTD on 1D started on the Dec 31 bar; Go to a date on 1D could land a day early.
- Cause: MT5 stamps daily/weekly/monthly bars at 00:00 of the data zone (UTC), while range
  starts and picked dates are midnight in the exchange/chart zone (UTC+7 = 17:00 UTC the day
  before), which falls inside the previous day's bar.
- Do: pass targets through `barLookupTime(time, intervalSec, targetZone, dataZone)` before
  `barIndexAtTime`; it maps the calendar date to the data-zone midnight for intervals of 1D+.
- Where: `chartTimeNavigation.ts`, `ChartTimeToolbar.tsx`; test "daily bars are found by the
  calendar date of the target". Added: 2026-12-04.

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

### Replay playback glides the view; it never jumps a whole bar or re-sends the series
- Symptom: "nến chạy khi bấm replay không mượt, cảm giác lag" (2026-12-09). Measured on
  production: 60 fps, no long frames at 1x and 10x, so not CPU. Every update the chart jumped
  left by one whole bar, the new bar's cubic ease-out finished ~90% of its move in the first
  third of the period and then sat still, and at >= 1x the burst path called `setData(prev)`
  with every revealed bar once per second.
- Cause: Lightweight Charts keeps the right offset when a bar is appended while the newest bar
  is visible (`scrollPosition()` unchanged), i.e. it shifts the view a full bar in one frame.
- Do: append through `appendReplayCandle` in `PriceChart` (read `scrollPosition()` before and
  after `update()`; if unchanged, `viewport.glideToPosition(max(after - 1, target -
  REPLAY_GLIDE_MAX_LAG_BARS), target, duration)` with `target = activeGlideTarget() ?? after`).
  The start is capped at 2 bars behind: a hidden/throttled tab runs no frames, and an uncapped
  restart from `after - 1` piled up lag until the newest bars left the right edge. The glide is linear, runs through `ChartViewportController`, and ends on
  any other write or real input (revision check). Catch up bars an interrupted burst never
  reached with `update()`; `setData` only when the chart does not hold the prefix. Animation
  length is 96% of the clock tick divided by the CHART bars that tick revealed
  (`replayCandleAnimationDuration(replayBurst.length)`), not by speed: at 10x a 1m chart gets
  10 bars per tick but a 5m chart only 2, and the speed-based 96 ms rushed both 5m bars and
  then stood still for 0.8 s ("rung chart mạnh" at 10x M5, 2026-12-09).
  Run the whole burst on ONE clock (`replayBurstClock(elapsed, step, steps)`): per-step clocks
  restarted on the frame after each step ended, so ten 96 ms steps took ~1.1 s, the next batch
  arrived before the burst ended, and the re-run snapped the half-drawn bar to its final shape
  and popped the missing bars in at once, a jerk every second ("vẫn giật chart rung", after
  676aef7). A batch landing mid-burst now continues from the screen: the half-drawn bar
  finishes as the first step, leftover and new bars share the next 960 ms.
- Where: `chartViewportController.ts` (`glideToPosition`, `cancelGlide`), `PriceChart.tsx`
  candle effect, `replayCandlePresentation.ts`; `tests/chart/chartViewportController.test.ts`.
  Added: 2026-12-09.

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
