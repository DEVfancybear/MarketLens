# Indicator series, primitives and drawings

Key files: `frontend/src/components/chart/PriceChart.tsx`,
`referenceExtensionPrimitive.ts`, `services/indicatorSeriesProjection.ts`,
`chart/drawing/**`, `types/drawingToolManifest.ts`, `chartRegistry.ts`.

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

### Read bars from the chart that owns the drawing
- Symptom: the drawing coordinates editor was disabled / showed wrong times.
- Cause: it read the global candle store, which can hold another symbol/interval.
- Do: use the main chart's bars (`getMainChartBarTimes()` in `chartRegistry.ts`).

### Hover affordances go through the adapter
- Do: drawing hover visuals use the optional `DrawingAdapter.renderHoverOverlay`; do not draw
  hover state from React.

### Palette visibility comes from the manifest
- Do: `isDrawingToolListedInPalette` (`types/drawingToolManifest.ts`) decides what both
  `DrawingToolbar` and `MobileDrawingPalette` show. Do not filter tool lists locally.
- "87 drawing tools" in the READMEs = `ALL_DRAWING_TOOL_IDS` minus 5 cursors, eraser and
  measure; update the README if that count changes.

### Arrow keys must not fight a selected drawing
- Do: Left/Right scroll the chart only when no drawing is selected (check both
  `selectedDrawingIdAtom` and `selectedDrawingIdsAtom`); a selected drawing owns the arrows.
