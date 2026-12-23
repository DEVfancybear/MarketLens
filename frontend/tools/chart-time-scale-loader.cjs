// Build-time optimization for Lightweight Charts 5.4.0 (Apache-2.0).
// Only apply to these exact upstream files. An upgrade uses stock behavior
// until the data-layer invariants have been checked again.
const { createHash } = require("node:crypto");

// The built-in line/bar renderers use a visible slice of the pane items.
// Keep full data for autoscale, crosshair, plugins and dataByIndex, and
// materialize only the paint items needed for this viewport. The margin
// amortizes panning and leaves neighbours for interpolated lines.
function panePaintRows(view, rows, range, raw) {
  // The data layer explicitly marked an in-place last-bar replacement.
  // Preserve the pane's existing coordinate/colour rows, including when
  // several quotes arrive before paint. Never infer this from length alone.
  const saved = view.paintRows;
  // Curved lines sample neighbouring coordinates just outside the visible
  // range. Those coordinates can still belong to the previous viewport.
  if (raw && saved && view._internal__series._internal_options().lineType !== 2 &&
      saved.rows === rows && saved.length === rows.length &&
      !view._internal__optionsInvalidated && (!view.paintWindow || !outsidePaintWindow(view, range))) {
    return {
      map(project) {
        const items = view._internal__items;
        if (saved.includesLast && items.length) items[items.length - 1] = project(rows[rows.length - 1]);
        return items;
      },
    };
  }
  view.paintRows = raw && range ? { rows, length: rows.length, includesLast: true } : null;
  view.paintWindow = null;
  // Include the initial 900-bar market window as well as paginated history.
  if (rows.length < 512 || !range) return rows;
  const lower = (logical) => {
    let from = 0, to = rows.length;
    while (from < to) {
      const middle = (from + to) >>> 1;
      if (rows[middle]._internal_index < logical) from = middle + 1;
      else to = middle;
    }
    return from;
  };
  const start = Math.max(0, lower(range._internal_left()) - 128);
  const end = Math.min(rows.length, lower(range._internal_right() + 1) + 128);
  if (!start && end === rows.length) return rows;
  if (view.paintRows) view.paintRows.includesLast = end === rows.length;
  view.paintWindow = {
    left: start ? rows[start + 3]._internal_index : -Infinity,
    right: end < rows.length ? rows[end - 4]._internal_index : Infinity,
  };
  return rows.slice(start, end);
}

function outsidePaintWindow(view, range) {
  return range && (range._internal_left() < view.paintWindow.left ||
    range._internal_right() > view.paintWindow.right);
}

// Switching to 5,000 candles used to allocate 5,000 Maps and insert
// every indicator into every Map inside the same click. Until a native
// mutation touches an individual timestamp, the aligned series arrays
// already describe its owners. Expose a normal mutable Map on first use,
// including for whitespace, historical corrections and series removal.
class MarketPoint {
  constructor(time, index, window, weight) {
    // On a fresh numeric market this is also the axis entry. Native
    // reindexing can later wrap this same point in a different axis.
    this.time = time;
    this.originalTime = time._internal_timestamp;
    this.timeWeight = weight;
    this._internal_index = index;
    this.sourceIndex = index;
    this.owners = window;
    this.mapping = null;
  }
  get pointData() { return this; }
  get _internal_timePoint() { return this.time; }
  get _internal_mapping() {
    if (this.mapping) return this.mapping;
    const owners = this.owners;
    const mapping = new Map();
    for (const [series, column] of owners.columns) {
      const row = column.sparse
        ? column.sparse.get(this.sourceIndex)
        : column.rows[this.sourceIndex - column.start];
      if (row) mapping.set(series, row);
    }
    this.mapping = mapping;
    this.owners = null;
    owners.opened.set(this.sourceIndex, mapping);
    if (owners.opened.size === owners.length) {
      owners.columns.clear();
      owners.opened.clear();
      owners.complete = true;
    }
    return mapping;
  }
}

// Dense indicators usually cover the existing candle timeline minus a
// warm-up prefix. Verify every timestamp before writing any mappings.
// For an exact match reuse internal times instead of allocating a fresh
// object and doing a map lookup for each of the same 5,000 timestamps.
function alignedRows(points, data, series, convert, create) {
  const start = points.length - data.length;
  if (start < 0 || data.length < 512 || convert !== timestampConverter ||
      series._internal_seriesType() === "Custom") return null;
  const group = points.marketOwners;
  const bulk = group && !group.complete && group.length === points.length;
  const base = data[Symbol.for("marketlens.immutablePlot")];
  const cache = base && (series.immutablePlotCache ??= new WeakMap());
  const previous = cache?.get(base);
  let reuse = previous?.length === data.length;
  const verified = reuse && points.marketStamp && previous.marketStamp === points.marketStamp;
  // assignIndexToPointData mutates cached native rows in place. Any
  // reindex, even on another chart, conservatively requires a fresh scan.
  const unchanged = verified && previous.indexVersion === marketIndexVersion;
  for (let i = unchanged ? data.length - 1 : 0; i < data.length; i++) {
    // Only the same pair of immutable prefixes can skip timestamp
    // validation. Native reindexing can still change each row's index.
    if (!verified || i === data.length - 1) {
      const time = points[start + i].time;
      if (time._internal_timestamp !== data[i].time || time._internal_businessDay !== undefined) return null;
    }
    if (reuse && previous[i]._internal_index !== start + i) reuse = false;
  }
  // A restored immutable plot can share its entire verified prefix.
  // Never mutate the cached array: another column may still own it.
  const shared = bulk && reuse;
  const rows = shared ? previous.slice() : new Array(data.length);
  let dense = !shared || previous.allValues;
  for (let i = shared ? data.length - 1 : 0; i < data.length; i++) {
    const point = points[start + i];
    const prior = previous?.[i];
    const row = i < data.length - 1 && prior?._internal_index === start + i
      ? prior
      : create(point.time, start + i, data[i], data[i].time);
    if (!bulk) point.pointData._internal_mapping.set(series, row);
    if (row._internal_value === undefined) dense = false;
    rows[i] = row;
  }
  rows.allValues = dense;
  rows.marketStamp = points.marketStamp;
  rows.indexVersion = marketIndexVersion;
  if (bulk) {
    group.columns.set(series, { start, rows });
    for (const [index, mapping] of group.opened) {
      if (index >= start) mapping.set(series, rows[index - start]);
      else mapping.delete(series);
    }
  }
  cache?.set(base, rows);
  return rows;
}

// When restoring a market, short drawings and discontinuous plots can
// touch hundreds of times. Store their own rows without opening a full
// owner map (including every dense line) for each of those timestamps.
// Replacements are safe only with a candle owner for every index.
function sparseMarketRows(points, byTime, data, series, convert, create) {
  const group = points.marketOwners;
  if (!group || group.complete || convert !== timestampConverter ||
      series._internal_seriesType() === "Custom") return null;
  const sparse = new Map();
  const rows = new Array(data.length);
  let last = -1;
  for (let i = 0; i < data.length; i++) {
    const item = data[i];
    const point = byTime.get(item.time);
    if (!point || point.sourceIndex <= last || points[point.sourceIndex]?.pointData !== point) return null;
    last = point.sourceIndex;
    const row = create(point._internal_timePoint, last, item, item.time);
    sparse.set(last, row);
    rows[i] = row;
  }
  if (rows.length) group.columns.set(series, { sparse });
  else group.columns.delete(series);
  for (const [index, mapping] of group.opened) {
    const row = sparse.get(index);
    if (row) mapping.set(series, row);
    else mapping.delete(series);
  }
  return rows;
}

// Unopened points are backed by the complete candle column. An individual
// pop or historical update can change ownership only on an opened point.
function candleOwner(points) {
  const group = points.marketOwners;
  if (!group || group.complete || group.length !== points.length) return null;
  for (const owners of group.opened.values()) {
    if (!owners.has(group.candles)) return null;
  }
  return group.candles;
}

// Replacing a plot on a candle-owned axis cannot orphan a timestamp.
// For all other axes check even whitespace owners before committing.
function replaceAlignedPlot(points, byTime, data, series, behavior, create, previous) {
  const anchor = candleOwner(points);
  if (anchor && anchor !== series) {
    const convert = data.length ? behavior.createConverterToInternalObj(data) : timestampConverter;
    return alignedRows(points, data, series, convert, create) ||
      sparseMarketRows(points, byTime, data, series, convert, create);
  }
  if (!data[Symbol.for("marketlens.immutablePlot")]) return null;
  // Newly attached and retired plots have no owners. Checking every
  // omitted time would materialize all the lazy Maps for a short plot.
  if (previous !== undefined) {
    const start = points.length - data.length;
    for (let i = 0; i < start; i++) {
      if (points[i].pointData._internal_mapping.has(series)) return null;
    }
  }
  return alignedRows(points, data, series, behavior.createConverterToInternalObj(data), create);
}

// The suffix has already been verified. Shift contiguous columns directly
// instead of instantiating a Map of all indicators on every old candle.
function shiftMarketColumns(group, offset) {
  marketIndexVersion++;
  for (const [series, column] of group.columns) {
    if (series === group.candles) continue;
    if (column.sparse) {
      const shifted = new Map();
      for (const [index, row] of column.sparse) {
        row._internal_index = index + offset;
        shifted.set(index + offset, row);
      }
      column.sparse = shifted;
    } else {
      column.start += offset;
      for (let i = 0; i < column.rows.length; i++) column.rows[i]._internal_index = column.start + i;
    }
  }
  const opened = new Map();
  for (const [index, mapping] of group.opened) {
    for (const row of mapping.values()) row._internal_index = index + offset;
    opened.set(index + offset, mapping);
  }
  group.opened = opened;
  group.length += offset;
  group.ticks = null;
}

// Catching up a cached interval can append its first live minute in the
// same commit as a full indicator publication. The old indexes still
// match. Keep the new candle's live owner map open for subsequent writes.
// An insertion in the middle or a plot-only timestamp needs native cleanup.
function insertMarketPoint(axis, byTime, series, index, point) {
  const group = axis.marketOwners;
  axis.marketStamp = undefined;
  if (!group || group.complete || group.candles !== series ||
      index !== axis.length || group.length !== index ||
      point.originalTime !== point.time._internal_timestamp ||
      byTime.get(point.originalTime) !== point.pointData) {
    axis.marketOwners = undefined;
    axis.splice(index, 0, point);
    return;
  }
  const appended = new MarketPoint(point.time, index, group, point.timeWeight);
  appended.mapping = point.pointData._internal_mapping;
  appended.owners = null;
  group.opened.set(index, appended.mapping);
  group.length++;
  byTime.set(point.originalTime, appended);
  axis.push(appended);
}

// Only detach a complete numeric window at the point where the library
// would discard all its owners. No plot, candle or reopened Map may
// survive in the idle axis. A native splice drops marketOwners.
function retireAxis(series, data, axis, byTime, behavior) {
  const group = axis.marketOwners;
  if (!group || !axis.marketStamp || group.complete || !data[Symbol.for("marketlens.replaceMarket")] ||
      !data.length || axis[0].originalTime === data[0].time ||
      byTime.size !== group.length || axis.length !== group.length ||
      group.opened.size > 64 || group.zone !== behavior.timeZone) {
    byTime.clear();
    return byTime;
  }
  for (const index of group.opened.keys()) {
    axis[index].mapping = null;
    axis[index].owners = group;
  }
  group.opened.clear();
  group.columns.clear();
  // The next full axis update clears the library's weight map. Its
  // per-weight arrays are immutable until a splice on the active axis.
  if (group.ticks) group.ticks = new Map(group.ticks);
  const idle = series.idleAxes ??= new Map();
  if (idle.size >= 3) idle.delete(idle.keys().next().value);
  idle.set(axis.marketStamp, { axis, byTime });
  return new Map();
}

// The chart replaces all series together. For a different first timestamp,
// every index is new. Build the ordered numeric axis in one pass instead
// of sorting it again and walking every owner to assign the same index.
// For pagination the old axis must match the entire suffix before we
// retain its owners. A gap, extra time or replay edit takes the stock path.
function marketTimeline(points, byTime, data, series, behavior, create, emptyPoint, reindex) {
  const initial = !points.length && !byTime.size;
  const history = reindex && data[Symbol.for("marketlens.prependHistory")];
  const prepend = !initial && history;
  const base = reindex && !initial ? history : history || data[Symbol.for("marketlens.replaceMarket")]?.base;
  if (!base || data.length < 500 || series._internal_seriesType() !== "Candlestick" ||
      behavior.createConverterToInternalObj(data) !== timestampConverter ||
      points[0]?.time._internal_timestamp === data[0].time) return null;
  const offset = data.length - points.length;
  if (prepend && (!points.length || offset <= 0 || points.length !== byTime.size)) return null;
  const retained = prepend && candleOwner(points) === series ? points.marketOwners : null;
  let sharedPrefix = base.length === data.length;
  for (let i = 0; i < data.length; i++) {
    if (!Number.isFinite(data[i].time) || data[i].time !== base[i]?.time ||
        (i && data[i - 1].time >= data[i].time)) return null;
    if (i < data.length - 1 && data[i] !== base[i]) sharedPrefix = false;
    if (prepend && i >= offset) {
      const old = points[i - offset];
      if (old.originalTime !== data[i].time || old.time._internal_timestamp !== data[i].time ||
          (!retained && !old.pointData._internal_mapping.has(series))) return null;
    }
  }
  const cache = series.marketHistory ??= new WeakMap();
  const saved = cache.get(base);
  const weights = saved?.zone === behavior.timeZone ? saved?.weights : null;
  const idle = saved && series.idleAxes?.get(saved.stamp);
  if (idle) series.idleAxes.delete(saved.stamp);
  if (idle && !prepend && sharedPrefix && weights && saved.rows &&
      idle.axis.marketOwners.zone === behavior.timeZone) {
    const { axis } = idle;
    const last = data.length - 1;
    const rows = saved.rows.slice();
    rows[last] = create(axis[last].time, last, data[last], data[last].time);
    rows.allValues = saved.rows.allValues && rows[last]._internal_value !== undefined;
    axis.marketOwners.columns.set(series, { start: 0, rows, base });
    behavior.fillWeightsForPoints(axis, axis.length);
    return { rows, axis, byTime: idle.byTime };
  }
  const rows = new Array(data.length);
  rows.allValues = true;
  const axis = new Array(data.length);
  // The stamp belongs to one fully validated immutable time window. An
  // in-place native splice discards it and disables bulk owner writes.
  axis.marketStamp = saved?.stamp ?? {};
  const keepWeights = retained && retained.zone === behavior.timeZone && !weights;
  const previous = retained?.columns.get(series);
  // A prepend consumes the active axis. Transfer its unchanged closed
  // rows, including the OHLC tuples. Drop the old window's row cache
  // before changing indexes so a later warm restore can't see shifted rows.
  if (previous?.base) {
    const entry = cache.get(previous.base);
    if (entry) entry.rows = undefined;
  }
  if (retained) shiftMarketColumns(retained, offset);
  const group = prepend ? retained : {
    candles: series, length: data.length, columns: new Map(), opened: new Map(), complete: false,
  };
  if (group) {
    group.zone = behavior.timeZone;
    axis.marketOwners = group;
    group.columns.set(series, { start: 0, rows, base: sharedPrefix ? base : undefined });
  }
  for (let i = 0; i < data.length; i++) {
    const item = data[i];
    const old = prepend && i >= offset ? points[i - offset] : null;
    // The chart owns this immutable prefix. Previous mappings cannot be
    // reused (their indicators have been retired), but the native OHLC
    // rows can, provided pagination didn't change their logical indexes.
    // The final candle is always taken from the incoming publication.
    const prior = saved?.rows?.[i];
    const reuse = i < data.length - 1 && item === base[i] &&
      prior?._internal_index === i && prior._internal_time._internal_timestamp === item.time;
    const time = old ? old.time : reuse ? prior._internal_time : timestampConverter(item.time);
    const weight = weights ? weights[i] : 0;
    const pointData = old ? old.pointData : group ? new MarketPoint(time, i, group, weight) : emptyPoint(time);
    if (old && retained) {
      pointData._internal_index = pointData.sourceIndex = i;
      if (!keepWeights) pointData.timeWeight = weight;
    } else if (old) reindex(pointData, i);
    else {
      pointData._internal_index = i;
      byTime.set(item.time, pointData);
    }
    const oldIndex = i - offset;
    if (old && previous?.base && !pointData.mapping && oldIndex < previous.base.length - 1 &&
        previous.base[oldIndex] === item && previous.rows[oldIndex]?._internal_index === oldIndex) {
      rows[i] = previous.rows[oldIndex];
      rows[i]._internal_index = i;
    } else {
      rows[i] = reuse ? prior : create(time, i, item, item.time);
    }
    if (rows[i]._internal_value === undefined) rows.allValues = false;
    if (!group) pointData._internal_mapping.set(series, rows[i]);
    else if (old && pointData.mapping) pointData.mapping.set(series, rows[i]);
    axis[i] = group ? pointData : { timeWeight: weight, time, pointData, originalTime: item.time };
  }
  // The zoned behavior must see the current axis even on a warm hit:
  // it uses that reference for labels and subsequent time zone changes.
  // Only the first old candle acquired a different predecessor. Keep
  // the full axis for the average step used at index 0 and for labels.
  // The stock behavior ignores the optional end and computes all weights.
  behavior.fillWeightsForPoints(axis, weights ? axis.length : 0, keepWeights ? offset + 1 : axis.length);
  cache.set(base, {
    stamp: axis.marketStamp,
    zone: behavior.timeZone,
    weights: weights ?? axis.map(point => point.timeWeight),
    rows: sharedPrefix ? rows : undefined,
  });
  return { rows, axis };
}

// Numeric plots usually advance one bar at a time. Check the exact time
// at the next index before skipping the library's binary search.
function plotTimeProjector(api, at, project) {
  let next = -1;
  return time => {
    const index = next >= 0 && typeof time === "number" && at(next)?.originalTime === time
      ? next : api.timeToIndex(time, false);
    next = index === null ? -1 : index + 1;
    return index === null ? null : project(index);
  };
}

// Only PriceChart owns every series on its chart. On a market switch all
// indicator rows expire together. Keep the candle entry so the upstream
// single-series path rebuilds the axis once, then publish empty rows for
// the retired plots even if the new timeline has exactly the old keys.
function marketResetMethod(method, rows, lastTime, changes, dataKey) {
  return `${method}(series, data) {
    const reset = data[Symbol.for("marketlens.replaceMarket")];
    const entries = this.${rows};
    if (!reset || entries.size < 2 || !entries.has(series)) return this.replaceSeriesRows(series, data);
    const retired = [];
    for (const previous of entries.keys()) {
      if (previous === series) continue;
      retired.push(previous);
      entries.delete(previous);
      this.${lastTime}.delete(previous);
    }
    const response = this.replaceSeriesRows(series, data);
    for (const previous of retired) response.${changes}.set(previous, { ${dataKey}: [] });
    response.marketReset = true;
    reset.applied = true;
    return response;
  }
  replaceSeriesRows`;
}

// Only the chart owner opts in. Keep series data, timestamps and animation
// state synchronous. Recalculate scales, crosshair and pane views after
// the last plot instead of recalculating every pane after every plot.
function batchMethod(model, recalculate) {
  return `batchIndicatorWrites(write) {
    if (this.indicatorBatch) return write();
    const batch = this.indicatorBatch = { dirty: false };
    try {
      return write();
    } finally {
      this.indicatorBatch = null;
      if (batch.dirty) this.${model}.${recalculate}();
    }
  }`;
}

// Labels and marks ask for room in px over and under the prices. Upstream gives them
// all of it: in a low pane nothing is left for the bars, which become a flat line. The
// rule of TradingView's price scale (read 2026-12-23): together they get no more than
// 70% of what the scale's own margins leave, each its share.
function pixelMarginShare(height, { top, bottom }, above, below) {
  const room = 0.7 * Math.max(0, height * (1 - top - bottom));
  return above + below > room ? room / (above + below) : 1;
}

module.exports = function chartTimeScaleLoader(source) {
  const hash = createHash("sha256").update(source).digest("hex");
  // fancy-canvas 2.1.0. A pane resize writes CSS dimensions then immediately
  // calls getClientRects for both canvas layers on every pane and scale.
  // For an integral device span n, round(origin + n) - round(origin) === n.
  // Use the just-assigned dimensions only on this resize path. Keep native
  // measurement for fractional spans, DPR changes and observer notifications.
  if (hash === "536a105163a935358f09f0ade2e11365a5d4b4db407590a0e0cb6804211b9c7d") {
    return source.replace(
      "this._invalidateBitmapSize();",
      `const view = canvasElementWindow(this.canvasElement);
        const ratio = this._devicePixelRatioObservable?.value ?? view?.devicePixelRatio;
        const width = this._canvasElementClientSize.width * ratio;
        const height = this._canvasElementClientSize.height * ratio;
        if (Number.isInteger(width) && Number.isInteger(height)) {
            this._suggestNewBitmapSize(size({ width, height }));
        } else {
            this._invalidateBitmapSize();
        }`,
    );
  }
  const helpers = [
    "\nlet marketIndexVersion = 0;", panePaintRows, outsidePaintWindow, MarketPoint,
    alignedRows, sparseMarketRows, candleOwner, replaceAlignedPlot, shiftMarketColumns,
    insertMarketPoint, retireAxis, marketTimeline, plotTimeProjector, pixelMarginShare,
  ].join("\n") + "\n";
  // In DataLayer.setSeriesData, deleting a series from a shared point marks
  // the time scale dirty even when another series still owns every bar.
  // Collect possible orphans during removal. Only those points need cleanup
  // after insertion, avoiding two more full scans per plot. Existing shared
  // points retain their index. Check originalTime if the first owner changes.
  // New keys and the single-series clear() still force the upstream rebuild.
  //
  // In line and bar views use SeriesBarColorer's precomputedBars argument.
  // Looking each row up by index while mapping the very same rows costs a
  // binary search per point on every invalidation. Conflated rows are not
  // necessarily the source rows, so keep their original lookup.
  // A full raw rebuild already applied current styles to every row, so
  // consume an accompanying options invalidation in that same pass.
  // The fulfilled index list is only read when ignoreWhitespaceIndices
  // is enabled. Invalidate on write and build lazily for that mode.
  if (hash === "9a672a656d2cb5d840a21ffd716edca0c8ca2837ce6d231dc2e8f6364b385ebb") {
    return (source + helpers).replace("let isTimeScaleAffected = false;", "let isTimeScaleAffected = false; const orphans = [];")
      // A drawing locks and restores gestures at each placement. Keep the
      // widget's wheel subscription and model merge, but gesture flags alone
      // change no pixels. A mixed patch must still fully invalidate the chart.
      .replace("this._private__panes.forEach((p) => p._internal_applyScaleOptions(options));",
        "if (options.handleScale && options.handleScroll && Object.keys(options).length === 2) return; $&")
      // Layout sets every pane height, then the common width. Reconcile
      // once at the end. A real resize still requests a follow-up paint.
      .replace("let accumulatedHeight = 0;", "$& let resized = false;")
      .replace("this._private__model._internal_setPaneHeight(paneWidget._internal_state(), paneHeight);",
        "const pane = paneWidget._internal_state(); resized ||= pane._internal_height() !== paneHeight || pane._internal_width() !== paneWidth; pane._internal_setHeight(paneHeight);")
      .replace("this._private__model._internal_setWidth(paneWidth);",
        "this._private__model._internal_setWidth(paneWidth, !resized);")
      .replace("_internal_setWidth(width) {\n        this._private__width = width;\n        this._private__timeScale",
        "_internal_setWidth(width, painting) {\n        this._private__width = width;\n        this._private__timeScale")
      .replace("pane._internal_setWidth(width));\n        this._internal_recalculateAllPanes();",
        "pane._internal_setWidth(width));\n        this._internal_recalculateAllPanes(painting);")
      // A time-scale reset is already inside a light/full draw. Suppress
      // only its own redundant light invalidations, never user callbacks.
      .replace("_internal_recalculateAllPanes() {\n        this._private__panes.forEach((p) => p._internal_recalculate());",
        "_internal_recalculateAllPanes(painting) {\n        this._private__panes.forEach((p) => p._internal_recalculate(painting));")
      .replace("_internal_recalculate() {", "_internal_recalculate(painting) {")
      .replace("this._internal_updateAllSources();\n        this._private__model._internal_lightUpdate();",
        "this._internal_updateAllSources();\n        if (!painting) this._private__model._internal_lightUpdate();")
      .replace("_internal_setRightOffset(offset) {\n        this._private__visibleRangeInvalidated",
        "_internal_setRightOffset(offset, painting) {\n        this._private__visibleRangeInvalidated")
      .replace("_internal_setBarSpacing(newBarSpacing) {", "_internal_setBarSpacing(newBarSpacing, painting) {")
      // Upstream multiplies by 1 + scale / 10: a step in and a step out leave
      // 1.1 * 0.9 = 0.99 of the view. Powers of one factor undo each other, also
      // for the fractional steps of a trackpad and a pinch.
      .replace("barSpacing + scale * (barSpacing / 10)", "barSpacing * Math.pow(1.1, scale)")
      .replaceAll("this._private__correctOffset();\n        this._private__model._internal_recalculateAllPanes();\n        this._private__model._internal_lightUpdate();",
        "this._private__correctOffset();\n        this._private__model._internal_recalculateAllPanes(painting);\n        if (!painting) this._private__model._internal_lightUpdate();")
      .replace("this._internal_setBarSpacing(this._private__options.barSpacing);",
        "this._internal_setBarSpacing(this._private__options.barSpacing, true);")
      .replace("this._internal_setRightOffset(newOffset);", "this._internal_setRightOffset(newOffset, true);")
      .replace("_private__sendUpdateToChart(update) {",
        batchMethod("_private__chartWidget._internal_model()", "_internal_recalculateAllPanes") +
        "_private__sendUpdateToChart(update) { const batch = this.indicatorBatch; if (batch) batch.dirty = true;")
      .replace("_internal_setData(data, updateInfo) {", "_internal_setData(data, updateInfo, deferPanes) {")
      .replace("const sourcePane = this._internal_model()._internal_paneForSource(this);\n        this._internal_model()._internal_recalculatePane(sourcePane);",
        "if (deferPanes) return; $&")
      // A prepend publishes all reindexed plots in a single response.
      // The final model refresh covers them just as it does a market reset.
      .replace("series._internal_setData(value._internal_data, value._internal_info)",
        "series._internal_setData(value._internal_data, value._internal_info, batch || update.marketReset || update._internal_timeScale._internal_points?.marketOwners)")
      .replace("model._internal_timeScale()._internal_recalculateIndicesWithData();\n        model._internal_recalculateAllPanes();",
        "model._internal_timeScale()._internal_recalculateIndicesWithData(); if (!batch) model._internal_recalculateAllPanes();")
      // Capture the first visible value once per synchronous primitive draw.
      .replace("    priceToCoordinate(price) {", `
    plotPriceProjector() {
        const first = this._internal__series._internal_firstValue();
        if (first === null) return () => null;
        const scale = this._internal__series._internal_priceScale();
        return price => scale._internal_priceToCoordinate(price, first._internal_value);
    }
    priceToCoordinate(price) {`)
      .replace("    _internal_setSeriesData(series, data) {",
        marketResetMethod("_internal_setSeriesData", "_private__seriesRowsBySeries",
          "_private__seriesLastTimePoint", "_internal_series", "_internal_data") + "(series, data) {")
      .replace("    timeToCoordinate(time) {", `
    plotTimeProjector() {
        const scale = this._private__timeScale;
        return plotTimeProjector(this, i => scale._internal_indexToTimeScalePoint(i), i => scale._internal_indexToCoordinate(i));
    }
    timeToCoordinate(time) {`)
      .replaceAll(/this\._internal_height\(\) \+ this\._private__margin(Above|Below)/g, "$& * this._private__marginShare()")
      .replace("    _private__topMarginPx() {", `
    _private__marginShare() {
        return this.marginShare ??= pixelMarginShare(this._internal_height(), this._private__options.scaleMargins,
            this._private__marginAbove, this._private__marginBelow);
    }
$&`)
      .replace("this._private__internalHeightCache = null;\n    }", "this._private__internalHeightCache = this.marginShare = null;\n    }")
      // Primitive-only plots use a hidden LineSeries for scale/legend data.
      // Its hit test still builds the native coordinates on demand.
      .replace("class SeriesLinePaneView extends LineHitTestPaneViewBase {", `$&
    _internal_renderer() {
        const options = this._internal__series._internal_options();
        return options.lineVisible || options.pointMarkersVisible ? super._internal_renderer() : null;
    }`)
      .replace("if (prevSeriesRows !== undefined) {", `const prepended = data.length > this._private__sortedTimePoints.length &&
          marketTimeline(this._private__sortedTimePoints, this._private__pointDataByTimePoint,
            data, series, this._private__horzScaleBehavior, getSeriesPlotRowCreator(series._internal_seriesType()),
            createEmptyTimePointData, assignIndexToPointData);
        const aligned = prepended?.rows || replaceAlignedPlot(this._private__sortedTimePoints,
          this._private__pointDataByTimePoint, data, series, this._private__horzScaleBehavior,
          getSeriesPlotRowCreator(series._internal_seriesType()), prevSeriesRows);
        if (!aligned && prevSeriesRows !== undefined) {`)
      .replace(/let seriesRows = \[\];\s+if \(data.length !== 0\) \{/,
        `const fast = prepended || isTimeScaleAffected && data.length && marketTimeline(this._private__sortedTimePoints,
            this._private__pointDataByTimePoint, data, series, this._private__horzScaleBehavior,
            getSeriesPlotRowCreator(series._internal_seriesType()), createEmptyTimePointData);
        let seriesRows = fast?.rows || aligned || []; if (!fast && !aligned && data.length !== 0) {`)
      .replace("this._private__pointDataByTimePoint.clear();\n            }\n            else {",
        "this._private__pointDataByTimePoint = retireAxis(series, data, this._private__sortedTimePoints, this._private__pointDataByTimePoint, this._private__horzScaleBehavior);\n            }\n            else {")
      .replace(/let firstChangedPointIndex = -1;\s+if \(isTimeScaleAffected\) \{/,
        "let firstChangedPointIndex = -1; if (fast) {this._private__sortedTimePoints=fast.axis;if(fast.byTime)this._private__pointDataByTimePoint=fast.byTime;firstChangedPointIndex=0;} else if (isTimeScaleAffected) {")
      // Preserve the private copy for native append, pop and correction.
      .replace("seriesRows.filter(isSeriesPlotRow)", "seriesRows.allValues ? seriesRows.slice() : seriesRows.filter(isSeriesPlotRow)")
      .replace("function assignIndexToPointData(pointData, index) {", "$& marketIndexVersion++;")
      .replace("this._private__removeMarksSinceIndex(firstChangedPointIndex);",
        `const group = newPoints.marketOwners;
        if (group && firstChangedPointIndex === 0) {
          if (group.ticks && group.ticks !== this._private__marksByWeight) {
            this._private__marksByWeight = group.ticks;
            this._private__cache = null;
            return;
          }
          group.ticks = this._private__marksByWeight;
        }
        $&`)
      .replace("this._private__sortedTimePoints.splice(insertIndex, 0, newPoint);",
        "insertMarketPoint(this._private__sortedTimePoints, this._private__pointDataByTimePoint, series, insertIndex, newPoint);")
      .replaceAll("this._private__sortedTimePoints.splice(",
        "this._private__sortedTimePoints.marketStamp = this._private__sortedTimePoints.marketOwners = undefined; this._private__sortedTimePoints.splice(")
      .replace("seriesRows = data.map((item, index) => {",
        "seriesRows = (!isTimeScaleAffected && (alignedRows(this._private__sortedTimePoints, data, series, timeConverter, createPlotRow) || (prevSeriesRows === undefined && sparseMarketRows(this._private__sortedTimePoints, this._private__pointDataByTimePoint, data, series, timeConverter, createPlotRow)))) || data.map((item, index) => {")
      .replace(/if \(point\.pointData\._internal_mapping\.delete\(series\)\) \{\s+isTimeScaleAffected = true;\s+\}/,
        `const owners = point.pointData._internal_mapping;
        if (!owners.delete(series)) continue;
        if (!owners.size) orphans.push(point);
        else if (!isTimeScaleAffected && point.originalTime !== owners.values().next().value._internal_originalTime)
            isTimeScaleAffected = true;`)
      .replace("this._private__cleanupPointsData();", `for (const point of orphans) {
        const owners = point.pointData._internal_mapping;
        if (!owners.size) {
            this._private__pointDataByTimePoint.delete(this._private__horzScaleBehavior.key(point.time));
            isTimeScaleAffected = true;
        } else if (!isTimeScaleAffected && point.originalTime !== owners.values().next().value._internal_originalTime)
            isTimeScaleAffected = true;
      }`)
      .replace("assignIndexToPointData(newPoint.pointData, index);",
        "if (oldPoint.pointData !== newPoint.pointData) assignIndexToPointData(newPoint.pointData, index);")
      .replaceAll("this._internal__series._internal_conflatedBars()._internal_rows().map(",
        "panePaintRows(this, this._internal__series._internal_conflatedBars()._internal_rows(), this._internal__model._internal_timeScale()._internal_visibleStrictRange(), raw).map(")
      .replace("this._private__indices = plotRows.map((plotRow) => plotRow._internal_index);",
        "this._private__indices = null;")
      .replace("return this._private__indices;",
        "return this._private__indices ??= this._private__items.map(row => row._internal_index);")
      .replace("_internal_historicalUpdate: historicalUpdate,", "_internal_historicalUpdate: historicalUpdate, forming: isLastBarUpdate && isSeriesPlotRow(plotRow),")
      .replace("this._private__data._internal_setData(data);",
        "if (!updateInfo?.forming) this._private__paneView.paintRows = null; this._private__data._internal_setData(data);")
      .replace("if (this._internal__dataInvalidated) {",
        "if (this._internal__dataInvalidated || (this.paintWindow && this._internal__invalidated && outsidePaintWindow(this, timeScale._internal_visibleStrictRange()))) {")
      .replaceAll("const colorer = this._internal__series._internal_barColorer();",
        "const colorer = this._internal__series._internal_barColorer(), raw = this._internal__series._internal_conflatedBars() === this._internal__series._internal_bars();")
      .replaceAll(/_internal__createRawItem\(row\._internal_index, (value|row), colorer\)/g,
        "_internal__createRawItem(row._internal_index, $1, colorer, raw ? { _internal_value: row } : undefined)")
      .replaceAll(/_internal__createRawItem\(time, (price|bar), colorer\)/g,
        "_internal__createRawItem(time, $1, colorer, precomputed)")
      .replaceAll("colorer._internal_barStyle(time)", "colorer._internal_barStyle(time, precomputed)")
      .replace("...colorer._internal_barStyle(row._internal_index),",
        "...colorer._internal_barStyle(row._internal_index, raw ? { _internal_value: row } : undefined),")
      .replace("this._internal__fillRawPoints();",
        "this._internal__fillRawPoints(); this._internal__optionsInvalidated = false;");
  }
  if (hash === "c2887464fcda0e3208d65b8255e18cc69f140adf85e72a9daf2df1357f76f3f5") {
    // Same test in the minified production export.
    const minifiedHelpers = helpers.replaceAll("_internal_index", "$n")
      .replaceAll("timestampConverter", "fn").replaceAll("_internal_seriesType", "Sh")
      .replaceAll("_internal_timestamp", "Bf").replaceAll("_internal_businessDay", "Af")
      .replaceAll("_internal_timePoint", "Ua").replaceAll("_internal_time", "wt")
      .replaceAll("_internal_mapping", "fg")
      .replaceAll("_internal_value", "Wt")
      .replaceAll("_internal__series._internal_options()", "le.N()")
      .replaceAll("_internal__items", "Ng").replaceAll("_internal__optionsInvalidated", "zg")
      .replaceAll("_internal_left", "$a").replaceAll("_internal_right", "bi");
    return (source + minifiedHelpers).replace("bg(t,i){let n=0!==this.mg.size", "bg(t,i){const orphans=[];let n=0!==this.mg.size")
      .replace("mr(t){p(this.yn,t),this.Md.forEach(i=>i.z_(t))",
        "mr(t){p(this.yn,t);if(t.handleScale&&t.handleScroll&&Object.keys(t).length===2)return;this.Md.forEach(i=>i.z_(t))")
      .replace("let w=0;const M=window.devicePixelRatio", "let w=0,resized=false;const M=window.devicePixelRatio")
      .replace("e.Av()&&this.sn.Fd(e.Av(),l)", "e.Av()&&(resized ||= e.Av().$t()!==l||e.Av().nn()!==r,e.Av().jo(l))")
      .replace("this.sn.U_(r),this.vM", "this.sn.U_(r,!resized),this.vM")
      .replace("U_(t){this.T_=t,this.ha.U_", "U_(t,painting){this.T_=t,this.ha.U_")
      .replace("this.Md.forEach(i=>i.U_(t)),this.Nc()", "this.Md.forEach(i=>i.U_(t)),this.Nc(painting)")
      .replace("Nc(){this.Md.forEach(t=>t.uu())", "Nc(painting){this.Md.forEach(t=>t.uu(painting))")
      .replace("uu(){this.X_(this.A_)", "uu(painting){this.X_(this.A_)")
      .replace("this.j_(),this.sn.wr()}Dt()", "this.j_(),painting||this.sn.wr()}Dt()")
      .replace("gs(t){this.Qu=!0,this.uc=t", "gs(t,painting){this.Qu=!0,this.uc=t")
      .replace("Ms(t){const i=this.cc;", "Ms(t,painting){const i=this.cc;")
      .replace("e=s+i*(s/10);this.Ms(e)", "e=s*Math.pow(1.1,i);this.Ms(e)")
      .replaceAll("this.Ic(),this.sn.Nc(),this.sn.wr()", "this.Ic(),this.sn.Nc(painting),painting||this.sn.wr()")
      .replace("this.Ms(this.yn.barSpacing),t=", "this.Ms(this.yn.barSpacing,!0),t=")
      .replace("this.yn.rightOffset,this.gs(t)}Yc", "this.yn.rightOffset,this.gs(t,!0)}Yc")
      .replace("Ib(t){const i=this.fv.Qt();",
        batchMethod("fv.Qt()", "Nc") + "Ib(t){const i=this.fv.Qt(),batch=this.indicatorBatch;if(batch)batch.dirty=true;")
      .replace("t.Z_.forEach((t,i)=>i.ht(t.ce,t.Bg)),i.At().mc(),i.Nc()",
        "t.Z_.forEach((value,plot)=>plot.ht(value.ce,value.Bg,batch||t.marketReset||t.At.Ag?.marketOwners)),i.At().mc(),batch||i.Nc()")
      .replace("const s=this.Qt().Ks(this);this.Qt().za(s),this.Qt().Ba(this),this.Qt().Aa(),this.Qt().wr()}La()",
        "if(deferPanes)return;$&")
      .replace("timeToCoordinate(t){const i=this.timeToIndex(t,!1);",
        "plotTimeProjector(){return plotTimeProjector(this,i=>this.ha.en(i),i=>this.ha.jt(i))}timeToCoordinate(t){const i=this.timeToIndex(t,!1);")
      .replace("priceToCoordinate(t){const i=this.le.Lt();",
        "plotPriceProjector(){const i=this.le.Lt(),s=this.le.Ft();return i===null?()=>null:t=>s.Nt(t,i.Wt)}priceToCoordinate(t){const i=this.le.Lt();")
      .replace("bg(t,i){const orphans=[];", marketResetMethod("bg", "wg", "Mg", "Z_", "ce") + "(t,i){const orphans=[];")
      .replaceAll(/this\.\$t\(\)\+this\.[mw]o\b/g, "$&*this.heightShare()")
      .replace("Yo(){return this.Wo()", "heightShare(){return this.marginShare??=pixelMarginShare(this.$t(),this.yn.scaleMargins,this.mo,this.wo)}$&")
      .replace("Oo(){this.uo=null}", "Oo(){this.uo=this.marginShare=null}")
      .replace("class Re extends Te{", "$&Tt(){const o=this.le.N();return o.lineVisible||o.pointMarkersVisible?super.Tt():null}")
      .replace("const e=this.wg.get(t);if(void 0!==e)",
        "const e=this.wg.get(t),prepended=i.length>this.gg.length&&marketTimeline(this.gg,this.mg,i,t,this.Tu,vs(t.Sh()),ms,bs),aligned=prepended?.rows||replaceAlignedPlot(this.gg,this.mg,i,t,this.Tu,vs(t.Sh()),e);if(!aligned&&void 0!==e)")
      .replace("this.wg.set(t,i.filter(ds))", "this.wg.set(t,i.allValues?i.slice():i.filter(ds))")
      .replace("function bs(t,i){t.$n=i,", "function bs(t,i){marketIndexVersion++;t.$n=i,")
      .replace("Ou(t,i){this.zu(i),this.Ls=null;",
        "Ou(t,i){const group=t.marketOwners;if(group&&i===0){if(group.ticks&&group.ticks!==this.Au){this.Au=group.ticks;this.Ls=null;return}group.ticks=this.Au}this.zu(i),this.Ls=null;")
      .replace("this.gg.splice(p,0,f)", "insertMarketPoint(this.gg,this.mg,t,p,f)")
      .replaceAll("this.gg.splice(", "this.gg.marketStamp=this.gg.marketOwners=void 0,this.gg.splice(")
      .replace("let r=[];if(0!==i.length){const n=i.map(t=>t.time)",
        "const fast=prepended||s&&i.length&&marketTimeline(this.gg,this.mg,i,t,this.Tu,vs(t.Sh()),ms);let r=fast?.rows||aligned||[];if(!fast&&!aligned&&0!==i.length){const n=i.map(t=>t.time)")
      .replace("s=!0,this.mg.clear();else for", "s=!0,this.mg=retireAxis(t,i,this.gg,this.mg,this.Tu);else for")
      .replace("this.xg(t,r);let h=-1;if(s){const t=[];", "this.xg(t,r);let h=-1;if(fast){this.gg=fast.axis;if(fast.byTime)this.mg=fast.byTime;h=0}else if(s){const t=[];")
      .replace("l=t.pl();r=i.map((i,r)=>", "l=t.pl();r=(!s&&(alignedRows(this.gg,i,t,e,h)||(!this.wg.has(t)&&sparseMarketRows(this.gg,this.mg,i,t,e,h))))||i.map((i,r)=>")
      .replace("i.pointData.fg.delete(t)&&(s=!0);",
        "{const m=i.pointData.fg;if(!m.delete(t))continue;if(!m.size)orphans.push(i);else if(!s&&i.originalTime!==m.values().next().value.th)s=!0;}")
      .replace("n&&this.Sg(),this.xg(t,r);",
        "if(n)for(const p of orphans){const m=p.pointData.fg;if(!m.size){this.mg.delete(this.Tu.key(p.time));s=!0}else if(!s&&p.originalTime!==m.values().next().value.th)s=!0}this.xg(t,r);")
      .replace("bs(e.pointData,n)}if(-1===i", "s.pointData!==e.pointData&&bs(e.pointData,n)}if(-1===i")
      .replaceAll("const t=this.le.ka();this.Ng=this.le.Ka().Ah().map",
        "const t=this.le.ka(),raw=this.le.Ka()===this.le.Un();this.Ng=this.le.Ka().Ah().map")
      .replaceAll(/this\.le\.Ka\(\)\.Ah\(\)\.map\(i=>(?=\{let n|this\.Hb)/g,
        "panePaintRows(this,this.le.Ka().Ah(),this.oe.At().Ee(),raw).map(i=>")
      .replace("this.kh=t.map(t=>t.$n)}Oh(){return this.kh}",
        "this.kh=null}Oh(){return this.kh??=this.Ch.map(t=>t.$n)}")
      .replace("const d={Oa:ds(u),Pg:n}", "const d={Oa:ds(u),Pg:n,forming:c&&ds(u)}")
      .replace("ht(t,i){this.qt.ht(t),this.ba.clear();",
        "ht(t,i,deferPanes){if(!i?.forming)this.Kh.paintRows=null;this.qt.ht(t),this.ba.clear();")
      .replaceAll(/this\.Hb\(i\.\$n,([in]),t\)/g, "this.Hb(i.$n,$1,t,raw?{Wt:i}:void 0)")
      .replaceAll("Hb(t,i,n){return{...this.", "Hb(t,i,n,precomputed){return{...this.")
      .replaceAll("...n.xh(t)}}", "...n.xh(t,precomputed)}}")
      .replace("...t.xh(i.$n),tb:", "...t.xh(i.$n,raw?{Wt:i}:void 0),tb:")
      .replace("this.Og&&(this.Kg(),this.Og=!1",
        "(this.Og||this.paintWindow&&this.Lg&&outsidePaintWindow(this,t.Ee()))&&(this.Kg(),this.Og=!1,this.zg=!1");
  }
  return source;
};
