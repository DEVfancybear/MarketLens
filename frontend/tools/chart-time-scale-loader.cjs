// Build-time optimization for Lightweight Charts 5.3.0 (Apache-2.0).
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
  constructor(time, index, window) {
    this._internal_timePoint = time;
    this._internal_index = index;
    this.sourceIndex = index;
    this.owners = window;
    this.mapping = null;
  }
  get _internal_mapping() {
    if (this.mapping) return this.mapping;
    const owners = this.owners;
    const mapping = new Map();
    for (const [series, column] of owners.columns) {
      const row = column.rows[this.sourceIndex - column.start];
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
  let bulk = group && !group.complete && group.length === points.length;
  for (let i = 0; i < data.length; i++) {
    const { time, pointData } = points[start + i];
    if (time._internal_timestamp !== data[i].time || time._internal_businessDay !== undefined) return null;
    // The native library can append or pop individual time points.
    if (bulk && (pointData.sourceIndex !== start + i ||
        (pointData.owners !== group && !group.opened.has(start + i)))) bulk = false;
  }
  // Only PriceChart supplies immutable prefixes. Native pagination can
  // reindex rows, and a live quote can change the final value at any time.
  const base = data[Symbol.for("marketlens.immutablePlot")];
  const cache = base && (series.immutablePlotCache ??= new WeakMap());
  const previous = cache?.get(base);
  const rows = new Array(data.length);
  for (let i = 0; i < data.length; i++) {
    const point = points[start + i];
    const prior = previous?.[i];
    const row = i < data.length - 1 && prior?._internal_index === start + i
      ? prior
      : create(point.time, start + i, data[i], data[i].time);
    if (!bulk) point.pointData._internal_mapping.set(series, row);
    rows[i] = row;
  }
  if (bulk) {
    group.columns.set(series, { start, rows });
    for (const [index, mapping] of group.opened) {
      if (index >= start) mapping.set(series, rows[index - start]);
    }
  }
  cache?.set(base, rows);
  return rows;
}

// A paginated indicator can grow over an existing candle timeline. Avoid
// deleting then reinserting thousands of Map entries on the main thread.
// Check even whitespace owners before committing anything. If the new
// suffix omits any old time, the normal orphan cleanup must run instead.
function replaceAlignedPlot(points, data, series, convert, create) {
  if (!data[Symbol.for("marketlens.immutablePlot")]) return null;
  const start = points.length - data.length;
  for (let i = 0; i < start; i++) {
    if (points[i].pointData._internal_mapping.has(series)) return null;
  }
  return alignedRows(points, data, series, convert, create);
}

// The chart replaces all series together. For a different first timestamp,
// every index is new. Build the ordered numeric axis in one pass instead
// of sorting it again and walking every owner to assign the same index.
// For pagination the old axis must match the entire suffix before we
// retain its owners. A gap, extra time or replay edit takes the stock path.
function marketTimeline(points, byTime, data, series, behavior, create, emptyPoint, reindex) {
  const prepend = reindex && data[Symbol.for("marketlens.prependHistory")];
  const base = reindex ? prepend : data[Symbol.for("marketlens.replaceMarket")]?.base;
  if (!base || data.length < 500 || series._internal_seriesType() !== "Candlestick" ||
      behavior.createConverterToInternalObj(data) !== timestampConverter ||
      points[0]?.time._internal_timestamp === data[0].time) return null;
  const offset = data.length - points.length;
  if (prepend && (!points.length || offset <= 0 || points.length !== byTime.size)) return null;
  let sharedPrefix = base.length === data.length;
  for (let i = 0; i < data.length; i++) {
    if (!Number.isFinite(data[i].time) || data[i].time !== base[i]?.time ||
        (i && data[i - 1].time >= data[i].time)) return null;
    if (i < data.length - 1 && data[i] !== base[i]) sharedPrefix = false;
    if (prepend && i >= offset) {
      const old = points[i - offset];
      if (old.originalTime !== data[i].time || old.time._internal_timestamp !== data[i].time ||
          !old.pointData._internal_mapping.has(series)) return null;
    }
  }
  const cache = series.marketHistory ??= new WeakMap();
  const saved = cache.get(base);
  const weights = saved?.zone === behavior.timeZone ? saved?.weights : null;
  const rows = new Array(data.length);
  const axis = new Array(data.length);
  const group = prepend ? null : {
    length: data.length, columns: new Map(), opened: new Map(), complete: false,
  };
  if (group) {
    axis.marketOwners = group;
    group.columns.set(series, { start: 0, rows });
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
    const pointData = old ? old.pointData : group ? new MarketPoint(time, i, group) : emptyPoint(time);
    if (old) reindex(pointData, i);
    else {
      pointData._internal_index = i;
      byTime.set(item.time, pointData);
    }
    rows[i] = reuse ? prior : create(time, i, item, item.time);
    if (!group) pointData._internal_mapping.set(series, rows[i]);
    axis[i] = { timeWeight: weights ? weights[i] : 0, time, pointData, originalTime: item.time };
  }
  // The zoned behavior must see the current axis even on a warm hit:
  // it uses that reference for labels and subsequent time zone changes.
  behavior.fillWeightsForPoints(axis, weights ? axis.length : 0);
  cache.set(base, {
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
    reset.applied = true;
    return response;
  }
  replaceSeriesRows`;
}

module.exports = function chartTimeScaleLoader(source) {
  const hash = createHash("sha256").update(source).digest("hex");
  const helpers = `\n${panePaintRows}\n${outsidePaintWindow}\n${MarketPoint}\n${alignedRows}\n${replaceAlignedPlot}\n${marketTimeline}\n${plotTimeProjector}\n`;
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
  if (hash === "3eeaa53960ad770abea0521b8d26963dfce1fc8059ce26423aa382c1852bcf96") {
    return (source + helpers).replace("let isTimeScaleAffected = false;", "let isTimeScaleAffected = false; const orphans = [];")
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
        const aligned = prepended?.rows || (data.length >= 512 &&
          replaceAlignedPlot(this._private__sortedTimePoints, data, series,
            this._private__horzScaleBehavior.createConverterToInternalObj(data), getSeriesPlotRowCreator(series._internal_seriesType())));
        if (!aligned && prevSeriesRows !== undefined) {`)
      .replace(/let seriesRows = \[\];\s+if \(data.length !== 0\) \{/,
        `const fast = prepended || isTimeScaleAffected && data.length && marketTimeline(this._private__sortedTimePoints,
            this._private__pointDataByTimePoint, data, series, this._private__horzScaleBehavior,
            getSeriesPlotRowCreator(series._internal_seriesType()), createEmptyTimePointData);
        let seriesRows = fast?.rows || aligned || []; if (!fast && !aligned && data.length !== 0) {`)
      .replace(/let firstChangedPointIndex = -1;\s+if \(isTimeScaleAffected\) \{/,
        "let firstChangedPointIndex = -1; if (fast) {this._private__sortedTimePoints=fast.axis;firstChangedPointIndex=0;} else if (isTimeScaleAffected) {")
      .replace("seriesRows = data.map((item, index) => {",
        "seriesRows = (!isTimeScaleAffected && alignedRows(this._private__sortedTimePoints, data, series, timeConverter, createPlotRow)) || data.map((item, index) => {")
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
  if (hash === "f1405061a5dbab4d1faf8164e0351c5fcc4aa7d8d52f07c3874bef670e50660c") {
    // Same test in the minified production export.
    const minifiedHelpers = helpers.replaceAll("_internal_index", "$n")
      .replaceAll("timestampConverter", "dn").replaceAll("_internal_seriesType", "Sh")
      .replaceAll("_internal_timestamp", "Rf").replaceAll("_internal_businessDay", "Df")
      .replaceAll("_internal_timePoint", "Na").replaceAll("_internal_time", "wt")
      .replaceAll("_internal_mapping", "hg")
      .replaceAll("_internal__series._internal_options()", "le.N()")
      .replaceAll("_internal__items", "Ig").replaceAll("_internal__optionsInvalidated", "Dg")
      .replaceAll("_internal_left", "Fa").replaceAll("_internal_right", "bi");
    return (source + minifiedHelpers).replace("dg(t,i){let n=0!==this.og.size", "dg(t,i){const orphans=[];let n=0!==this.og.size")
      .replace("timeToCoordinate(t){const i=this.timeToIndex(t,!1);",
        "plotTimeProjector(){return plotTimeProjector(this,i=>this.na.en(i),i=>this.na.jt(i))}timeToCoordinate(t){const i=this.timeToIndex(t,!1);")
      .replace("priceToCoordinate(t){const i=this.le.Lt();",
        "plotPriceProjector(){const i=this.le.Lt(),s=this.le.Ft();return i===null?()=>null:t=>s.Nt(t,i.Wt)}priceToCoordinate(t){const i=this.le.Lt();")
      .replace("dg(t,i){const orphans=[];", marketResetMethod("dg", "_g", "ug", "q_", "ce") + "(t,i){const orphans=[];")
      .replace("class Te extends ke{", "$&Tt(){const o=this.le.N();return o.lineVisible||o.pointMarkersVisible?super.Tt():null}")
      .replace("const e=this._g.get(t);if(void 0!==e)",
        "const e=this._g.get(t),prepended=i.length>this.cg.length&&marketTimeline(this.cg,this.og,i,t,this.yu,ps(t.Sh()),vs,gs),aligned=prepended?.rows||i.length>=512&&replaceAlignedPlot(this.cg,i,t,this.yu.createConverterToInternalObj(i),ps(t.Sh()));if(!aligned&&void 0!==e)")
      .replace("let r=[];if(0!==i.length){const n=i.map(t=>t.time)",
        "const fast=prepended||s&&i.length&&marketTimeline(this.cg,this.og,i,t,this.yu,ps(t.Sh()),vs);let r=fast?.rows||aligned||[];if(!fast&&!aligned&&0!==i.length){const n=i.map(t=>t.time)")
      .replace("this.pg(t,r);let h=-1;if(s){const t=[];", "this.pg(t,r);let h=-1;if(fast){this.cg=fast.axis;h=0}else if(s){const t=[];")
      .replace("l=t.dl();r=i.map((i,r)=>", "l=t.dl();r=(!s&&alignedRows(this.cg,i,t,e,h))||i.map((i,r)=>")
      .replace("i.pointData.hg.delete(t)&&(s=!0);",
        "{const m=i.pointData.hg;if(!m.delete(t))continue;if(!m.size)orphans.push(i);else if(!s&&i.originalTime!==m.values().next().value.th)s=!0;}")
      .replace("n&&this.fg(),this.pg(t,r);",
        "if(n)for(const p of orphans){const m=p.pointData.hg;if(!m.size){this.og.delete(this.yu.key(p.time));s=!0}else if(!s&&p.originalTime!==m.values().next().value.th)s=!0}this.pg(t,r);")
      .replace("gs(e.pointData,n)}if(-1===i", "s.pointData!==e.pointData&&gs(e.pointData,n)}if(-1===i")
      .replaceAll("const t=this.le.xa();this.Ig=this.le.$a().Eh().map",
        "const t=this.le.xa(),raw=this.le.$a()===this.le.Un();this.Ig=this.le.$a().Eh().map")
      .replaceAll(/this\.le\.\$a\(\)\.Eh\(\)\.map\(i=>(?=\{let n|this\.Bb)/g,
        "panePaintRows(this,this.le.$a().Eh(),this.oe.Et().Ae(),raw).map(i=>")
      .replace("this.kh=t.map(t=>t.$n)}zh(){return this.kh}",
        "this.kh=null}zh(){return this.kh??=this.Ch.map(t=>t.$n)}")
      .replace("const d={Ba:cs(u),wg:n}", "const d={Ba:cs(u),wg:n,forming:c&&cs(u)}")
      .replace("ht(t,i){this.qt.ht(t),this.ma.clear();",
        "ht(t,i){if(!i?.forming)this.Kh.paintRows=null;this.qt.ht(t),this.ma.clear();")
      .replaceAll(/this\.Bb\(i\.\$n,([in]),t\)/g, "this.Bb(i.$n,$1,t,raw?{Wt:i}:void 0)")
      .replaceAll("Bb(t,i,n){return{...this.", "Bb(t,i,n,precomputed){return{...this.")
      .replaceAll("...n.xh(t)}}", "...n.xh(t,precomputed)}}")
      .replace("...t.xh(i.$n),qg:", "...t.xh(i.$n,raw?{Wt:i}:void 0),qg:")
      .replace("this.Rg&&(this.Fg(),this.Rg=!1",
        "(this.Rg||this.paintWindow&&this.Tg&&outsidePaintWindow(this,t.Ae()))&&(this.Fg(),this.Rg=!1,this.Dg=!1");
  }
  return source;
};
