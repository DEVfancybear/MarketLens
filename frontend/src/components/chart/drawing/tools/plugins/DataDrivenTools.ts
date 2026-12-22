/** Phase 8 Wave D candle-snapshot-backed tools. */
import type { Drawing } from "@/types";
import type { Projector } from "../../drawingRenderer";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import {
  anchoredVwap,
  calculateVolumeProfile,
  regressionChannel,
  type VolumeProfileBin,
  type VolumeProfileMetadata,
} from "../../data/dataDrivenGeometry";
import {
  resolveVolumeProfileConfig,
  type ResolvedVolumeProfileConfig,
} from "../../../../../types/volumeProfile";
import { TOL, defaultMovePoints, distToRect, distToSegment, registerTool, type DrawingToolPlugin } from "../ToolRegistry";
import { oncePerFrame } from "../../renderer/frameGeometry";
import { paneBottom } from "./axisLabels";
import { applyStyle, canvasFont, handle } from "./shared";
import { resolveRegressionTrendConfig } from "../../../../../types/regressionTrend";
import {
  projectTwoPoints,
  raySegment,
  type Segment,
} from "./lineGeometry";

export type XY = { x: number; y: number };
/** `compute` once per drawing object; an edited drawing is a new object. */
function oncePerDrawing<T>(compute: (d: Drawing) => T): (d: Drawing) => T {
  const results = new WeakMap<Drawing, { value: T }>();
  return (d) => {
    let result = results.get(d);
    if (!result) {
      result = { value: compute(d) };
      results.set(d, result);
    }
    return result.value;
  };
}
const snapshot = (d: Drawing) => d.dataSnapshot?.samples ?? [];
function boxOf(...paths: (readonly XY[])[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let empty = true;
  for (const path of paths) {
    for (const { x, y } of path) {
      empty = false;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return empty ? null : { x: minX - TOL, y: minY - TOL, w: maxX - minX + TOL * 2, h: maxY - minY + TOL * 2 };
}
const bodyHits = (d:Drawing, points:readonly XY[], px:number, py:number):HitResult[] => {
  let distance=Infinity; for(let i=1;i<points.length;i++) distance=Math.min(distance,distToSegment(px,py,points[i-1].x,points[i-1].y,points[i].x,points[i].y));
  return distance<=TOL?[{drawing:d,target:"body",distance}]:[];
};
const anchorHits=(d:Drawing,px:number,py:number,toX:HitTestProjector,toY:HitTestProjector):HitResult[]=>d.points.flatMap((point,index)=>{const x=toX(point.time),y=toY(point.price);if(x==null||y==null)return[];const distance=Math.hypot(px-x,py-y);return distance<=24?[{drawing:d,target:index===0?"p1":index===1?"p2":"body",anchorIndex:index,distance} as HitResult]:[];});
/**
 * Line through a regression's first and last value that can be placed on the
 * chart. The values are linear, so the ones between them are never projected.
 */
function regressionSegment(
  d: Drawing,
  values: readonly number[],
  toX: HitTestProjector,
  toY: HitTestProjector,
): Segment | null {
  const data = snapshot(d);
  if (!data.length || !d.points[0]) return null;
  const start = d.points[0].time;
  const end = d.points[1]?.time ?? start;
  const project = (index: number): XY | null => {
    const ratio = index / (values.length - 1);
    const time = d.points[1]
      // Regression values are ordered chronologically, while anchors retain
      // creation order. Project the values over the *current* chronological
      // anchor range so coordinate edits and handle drags move/resize the
      // rendered channel without reversing its source-series slope when the
      // drawing was created right-to-left.
      ? Math.min(start, end) + Math.abs(end - start) * ratio
      : (data[index]?.time ?? start);
    const x = toX(time);
    const y = toY(values[index]);
    return x == null || y == null ? null : { x, y };
  };
  let first = 0;
  let last = values.length - 1;
  let a: XY | null = null;
  let b: XY | null = null;
  while (first < last && !(a = project(first))) first += 1;
  while (last > first && !(b = project(last))) last -= 1;
  return a && b ? { a, b } : null;
}

function drawPath(g: CanvasRenderingContext2D, points: readonly XY[]) {
  if (!points.length) return;
  g.beginPath();
  g.moveTo(points[0].x, points[0].y);
  for (const point of points.slice(1)) g.lineTo(point.x, point.y);
  g.stroke();
}

function anchors(
  g: CanvasRenderingContext2D,
  d: Drawing,
  proj: Projector,
  selected: boolean,
) {
  if (!selected) return;
  for (const point of d.points) {
    const x = proj.toX(point.time);
    const y = proj.toY(point.price);
    if (x != null && y != null) handle(g, x, y, d.color);
  }
}


/** One VWAP sample with its ±1 standard deviation band. */
interface VwapPoint {
  time: number;
  value: number;
  upper: number;
  lower: number;
}

type VwapBar = { time: number; high: number; low: number; close: number; volume?: number };

/** Last series computed from live candles, reused by hit testing and bounds. */
const liveVwapSeries = new WeakMap<Drawing, {
  candles: readonly VwapBar[] | undefined;
  series: readonly VwapPoint[];
}>();
const snapshotVwapSeries = oncePerDrawing((d) => anchoredVwapSeries(d));
const paintedVwapSeries = (d: Drawing) => liveVwapSeries.get(d)?.series ?? snapshotVwapSeries(d);

/**
 * TradingView's Anchored VWAP: hlc3 weighted by volume from the anchor bar to
 * the latest bar, with a band at ±1 volume-weighted standard deviation. Live
 * chart candles are used whenever they cover the anchor, so the line keeps
 * growing with new bars; otherwise the creation snapshot is used.
 */
export function anchoredVwapSeries(d: Drawing, candles?: readonly VwapBar[]): VwapPoint[] {
  const anchor = d.points[0];
  if (!anchor) return [];
  let bars: readonly VwapBar[] = snapshot(d);
  if (candles && candles.length && candles[0].time <= anchor.time && candles.some((bar) => bar.volume != null)) {
    let low = 0;
    let high = candles.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (candles[mid].time < anchor.time) low = mid + 1;
      else high = mid;
    }
    bars = candles.slice(low);
  }
  const vwap = anchoredVwap(bars.map((bar) => ({ ...bar, open: bar.close, volume: bar.volume ?? 0 })));
  let volumeSum = 0;
  let squareSum = 0;
  return bars.map((bar, index) => {
    const volume = Math.max(0, bar.volume ?? 0);
    const price = (bar.high + bar.low + bar.close) / 3;
    volumeSum += volume;
    squareSum += price * price * volume;
    const value = vwap[index].value;
    const deviation = volumeSum ? Math.sqrt(Math.max(0, squareSum / volumeSum - value * value)) : 0;
    return { time: bar.time, value, upper: value + deviation, lower: value - deviation };
  });
}

const projectVwapLines = oncePerFrame((series: readonly VwapPoint[], toX: HitTestProjector, toY: HitTestProjector) => {
  const vwap: XY[] = [];
  const upper: XY[] = [];
  const lower: XY[] = [];
  for (const point of series) {
    const x = toX(point.time);
    const y = toY(point.value);
    const yUp = toY(point.upper);
    const yDown = toY(point.lower);
    if (x == null || y == null || yUp == null || yDown == null) continue;
    vwap.push({ x, y });
    upper.push({ x, y: yUp });
    lower.push({ x, y: yDown });
  }
  return { vwap, upper, lower };
});

function projectedAnchoredVwap(
  d: Drawing,
  toX: HitTestProjector,
  toY: HitTestProjector,
): XY[] {
  return projectVwapLines(paintedVwapSeries(d), toX, toY).vwap;
}

const VWAP_BAND_COLOR = "#4caf50";

export interface RegressionTrendProjectedGeometry {
  base: Segment | null;
  upper: Segment | null;
  lower: Segment | null;
  pearson: {
    text: string;
    x: number;
    y: number;
    left: number;
    top: number;
    right: number;
    bottom: number;
  } | null;
  anchorPoints: XY[];
}

const regressionOf = oncePerDrawing((d) => regressionChannel(snapshot(d), d));

/** One projection is consumed by Regression Trend render, hit-test, and bounds. */
export const projectRegressionTrendGeometry = oncePerFrame((
  d: Drawing,
  toX: HitTestProjector,
  toY: HitTestProjector,
): RegressionTrendProjectedGeometry => {
  const regression = regressionOf(d);
  const rawBase = regressionSegment(d, regression.values, toX, toY);
  const rawUpper = regressionSegment(d, regression.upperValues, toX, toY);
  const rawLower = regressionSegment(d, regression.lowerValues, toX, toY);
  const extend = (segment: Segment | null) =>
    segment && regression.config.regressionExtendLines
      // TradingView's Regression Trend "Extend lines" extends from the last
      // chronological sample to the right, not in both directions.
      ? raySegment(segment)
      : segment;
  const labelText = String(regression.correlation);
  const labelWidth = labelText.length * 6.5;
  const labelAnchor = rawLower?.a ?? rawBase?.a ?? { x: 0, y: 0 };
  const labelX = labelAnchor.x - labelWidth / 2;
  const labelY = labelAnchor.y + 16;
  // Regression handles are time-only. Their vertical position follows the
  // calculated base line instead of the arbitrary pointer price captured when
  // the two time anchors were placed.
  const anchorPoints = rawBase
    ? d.points[1]?.time < d.points[0].time
      // Keep hit target p1 attached to point[0] even though the source values
      // are always rendered in chronological order.
      ? [rawBase.b, rawBase.a]
      : [rawBase.a, rawBase.b]
    : [];
  return {
    base: regression.config.regressionShowBaseLine ? extend(rawBase) : null,
    upper:
      regression.config.regressionUseUpperDeviation &&
      regression.config.regressionShowUpperLine
        ? extend(rawUpper)
        : null,
    lower:
      regression.config.regressionUseLowerDeviation &&
      regression.config.regressionShowLowerLine
        ? extend(rawLower)
        : null,
    pearson:
      regression.config.regressionShowPearsonR && rawBase
        ? {
            text: labelText,
            x: labelX,
            y: labelY,
            left: labelX,
            top: labelY - 12,
            right: labelX + labelWidth,
            bottom: labelY + 2,
          }
        : null,
    anchorPoints,
  };
});

const anchoredVwapTool: DrawingToolPlugin = {
  tool: "anchoredVWAP",
  readsCandleValues: true, // VWAP from live close/volume
  minPoints: 1,
  render(g, d, proj, selected) {
    const candles = proj.market?.candles;
    let live = liveVwapSeries.get(d);
    if (!live || live.candles !== candles) {
      live = { candles, series: anchoredVwapSeries(d, candles) };
      liveVwapSeries.set(d, live);
    }
    const { series } = live;
    const { vwap, upper, lower } = projectVwapLines(series, proj.toX, proj.toY);
    if (!vwap.length) return;
    g.save();
    g.setLineDash([]);
    // Band fill (95 % transparent) and the ±1σ lines, then the VWAP on top.
    g.fillStyle = VWAP_BAND_COLOR;
    g.globalAlpha = 0.05;
    g.beginPath();
    upper.forEach((point, index) => (index ? g.lineTo(point.x, point.y) : g.moveTo(point.x, point.y)));
    for (let index = lower.length - 1; index >= 0; index -= 1) g.lineTo(lower[index].x, lower[index].y);
    g.closePath();
    g.fill();
    g.globalAlpha = 1;
    g.lineWidth = 1;
    g.strokeStyle = VWAP_BAND_COLOR;
    drawPath(g, upper);
    drawPath(g, lower);
    g.strokeStyle = d.color;
    g.lineWidth = d.lineWidth;
    drawPath(g, vwap);
    anchors(g, d, proj, selected);
    g.restore();
  },
  hitTest(d, px, py, toX, toY) {
    const path = projectedAnchoredVwap(d, toX, toY);
    return [
      ...anchorHits(d, px, py, toX, toY),
      ...bodyHits(d, path, px, py),
    ];
  },
  movePoints: defaultMovePoints,
  boundingBox(d, toX, toY) {
    const lines = projectVwapLines(paintedVwapSeries(d), toX, toY);
    return boxOf(lines.vwap, lines.upper, lines.lower);
  },
};

/**
 * What TradingView shows while the bar range of a data-driven tool is being
 * chosen: a thin grey line down the pane at both ends, and for most tools one
 * between the points. The data itself is computed on the last click.
 */
function paintRangeGuide(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, joined: boolean) {
  const range = projectTwoPoints(d, proj.toX, proj.toY);
  if (!range) return;
  g.save();
  g.strokeStyle = "#808080";
  g.lineWidth = 1;
  g.setLineDash([]);
  for (const x of [range.a.x, range.b.x]) {
    const column = Math.round(x) + 0.5;
    drawPath(g, [{ x: column, y: 0 }, { x: column, y: paneBottom(proj) }]);
  }
  if (joined) drawPath(g, [range.a, range.b]);
  g.restore();
}

const regressionTrendTool: DrawingToolPlugin = {
  tool: "regressionTrend",
  minPoints: 2,
  previewHandles: ["live"],
  render(g, d, proj, selected) {
    const geometry = projectRegressionTrendGeometry(d, proj.toX, proj.toY);
    const config = resolveRegressionTrendConfig(d);
    if (d._creation) return paintRangeGuide(g, d, proj, true);
    const band = (edge: { a: { x: number; y: number }; b: { x: number; y: number } } | null, color: string) => {
      if (!edge || !geometry.base) return;
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(geometry.base.a.x, geometry.base.a.y);
      g.lineTo(geometry.base.b.x, geometry.base.b.y);
      g.lineTo(edge.b.x, edge.b.y);
      g.lineTo(edge.a.x, edge.a.y);
      g.closePath();
      g.fill();
    };
    g.save();
    g.lineWidth = d.lineWidth;
    g.globalAlpha = d.opacity ?? 0.2;
    band(geometry.upper, config.regressionUpColor);
    band(geometry.lower, d.color);
    g.globalAlpha = 1;
    g.strokeStyle = config.regressionUpColor;
    g.setLineDash([]);
    if (geometry.upper) drawPath(g, [geometry.upper.a, geometry.upper.b]);
    g.strokeStyle = config.regressionDownColor;
    if (geometry.lower) drawPath(g, [geometry.lower.a, geometry.lower.b]);
    g.strokeStyle = d.color;
    applyStyle(g, d.lineStyle ?? "dashed");
    if (geometry.base) drawPath(g, [geometry.base.a, geometry.base.b]);
    g.setLineDash([]);
    if (geometry.pearson) {
      g.font = canvasFont(12);
      g.fillStyle = d.textColor || config.regressionUpColor;
      g.fillText(
        geometry.pearson.text,
        geometry.pearson.x,
        geometry.pearson.y,
      );
    }
    if (selected) {
      for (const point of geometry.anchorPoints) {
        handle(g, point.x, point.y, d.color);
      }
    }
    g.restore();
  },
  hitTest(d, px, py, toX, toY) {
    const geometry = projectRegressionTrendGeometry(d, toX, toY);
    const pearsonDistance = geometry.pearson
      ? distToRect(
          px,
          py,
          geometry.pearson.left,
          geometry.pearson.top,
          geometry.pearson.right,
          geometry.pearson.bottom,
        )
      : Infinity;
    const regressionAnchorHits = geometry.anchorPoints.flatMap((point, index) => {
      const distance = Math.hypot(px - point.x, py - point.y);
      return distance <= 24
        ? [{
            drawing: d,
            target: index === 0 ? "p1" as const : "p2" as const,
            anchorIndex: index,
            distance,
          }]
        : [];
    });
    return [
      ...regressionAnchorHits,
      ...(geometry.base
        ? bodyHits(d, [geometry.base.a, geometry.base.b], px, py)
        : []),
      ...(geometry.upper
        ? bodyHits(d, [geometry.upper.a, geometry.upper.b], px, py)
        : []),
      ...(geometry.lower
        ? bodyHits(d, [geometry.lower.a, geometry.lower.b], px, py)
        : []),
      ...(pearsonDistance <= TOL
        ? [{ drawing: d, target: "body" as const, distance: pearsonDistance }]
        : []),
    ];
  },
  movePoints: defaultMovePoints,
  boundingBox(d, toX, toY) {
    const geometry = projectRegressionTrendGeometry(d, toX, toY);
    const linePoints = [geometry.base, geometry.upper, geometry.lower].flatMap(
      (segment) => (segment ? [segment.a, segment.b] : []),
    );
    const labelPoints = geometry.pearson
      ? [
          { x: geometry.pearson.left, y: geometry.pearson.top },
          { x: geometry.pearson.right, y: geometry.pearson.bottom },
        ]
      : [];
    return boxOf(linePoints, labelPoints, geometry.anchorPoints);
  },
};

export interface VolumeProfileProjectedRow {
  x: number;
  y: number;
  w: number;
  h: number;
  displayVolume: number;
  bin: VolumeProfileBin;
}

export interface VolumeProfileProjectedLine {
  kind: "poc" | "vah" | "val";
  x1: number;
  x2: number;
  y: number;
}

export interface VolumeProfileProjectedGeometry {
  rows: VolumeProfileProjectedRow[];
  lines: VolumeProfileProjectedLine[];
  metadata: VolumeProfileMetadata;
  config: ResolvedVolumeProfileConfig;
  anchorPoints: XY[];
  box: { left: number; right: number; width: number } | null;
}

const EMPTY_VOLUME_PROFILE_METADATA: VolumeProfileMetadata = {
  source: null,
  observationCount: 0,
  profileLow: null,
  profileHigh: null,
  totalVolume: 0,
  valueAreaPercent: 70,
  targetValueAreaVolume: 0,
  valueAreaVolume: 0,
  pointOfControlIndex: null,
  pointOfControlPrice: null,
  valueAreaLowIndex: null,
  valueAreaHighIndex: null,
  valueAreaLow: null,
  valueAreaHigh: null,
};

function projectedProfileLine(
  kind: VolumeProfileProjectedLine["kind"],
  price: number | null,
  left: number,
  right: number,
  toY: HitTestProjector,
): VolumeProfileProjectedLine | null {
  if (price == null) return null;
  const y = toY(price);
  return y == null ? null : { kind, x1: left, x2: right, y };
}

const volumeProfileOf = oncePerDrawing((d) => {
  const config = resolveVolumeProfileConfig(d);
  const result = calculateVolumeProfile(
    snapshot(d),
    config.volumeProfileRows,
    config.volumeProfileValueAreaPercent,
  );
  return { config, result };
});

/** Shared volume-profile projection used by render, hit-test, and bounds. */
export function projectVolumeProfileGeometry(
  d: Drawing,
  toX: HitTestProjector,
  toY: HitTestProjector,
  anchored = d.tool === "anchoredVolumeProfile",
): VolumeProfileProjectedGeometry {
  return (anchored ? projectAnchoredProfile : projectFixedProfile)(d, toX, toY);
}

const volumeProfileProjection = (anchored: boolean) => oncePerFrame((
  d: Drawing,
  toX: HitTestProjector,
  toY: HitTestProjector,
): VolumeProfileProjectedGeometry => {
  const data = snapshot(d);
  const { config, result } = volumeProfileOf(d);
  const anchorPoints = d.points.flatMap((point) => {
    const x = toX(point.time), y = toY(point.price);
    return x == null || y == null ? [] : [{ x, y }];
  });
  if (!data.length || !d.points[0]) {
    return {
      rows: [],
      lines: [],
      metadata: {
        ...EMPTY_VOLUME_PROFILE_METADATA,
        valueAreaPercent: config.volumeProfileValueAreaPercent,
      },
      config,
      anchorPoints,
      box: null,
    };
  }

  const start = toX(d.points[0].time);
  const anchoredEndTime = Math.max(
    d.points[0].time + 1,
    data[data.length - 1].time,
  );
  const end = toX(
    anchored
      ? anchoredEndTime
      : (d.points[1]?.time ?? d.points[0].time),
  );
  if (start == null || end == null || !result.bins.length) {
    return {
      rows: [],
      lines: [],
      metadata: result.metadata,
      config,
      anchorPoints,
      box: null,
    };
  }

  const rawWidth = Math.abs(end - start);
  const width = Math.max(24, rawWidth);
  const left = Math.min(start, end);
  const right = left + width;
  const histogramWidth = width * config.volumeProfileWidthPercent / 100;
  const displayedVolume = (bin: VolumeProfileBin) => {
    if (config.volumeProfileVolumeMode === "delta") {
      return Math.abs(bin.upVolume - bin.downVolume);
    }
    return bin.volume;
  };
  const max = Math.max(...result.bins.map(displayedVolume), 1);
  const rows = config.volumeProfileShowHistogram
    ? result.bins.flatMap((bin) => {
        const y1 = toY(bin.low), y2 = toY(bin.high);
        if (y1 == null || y2 == null) return [];
        const displayVolume = displayedVolume(bin);
        const rowWidth = histogramWidth * displayVolume / max;
        return [{
          x: config.volumeProfilePlacement === "right"
            ? right - rowWidth
            : left,
          y: Math.min(y1, y2),
          w: rowWidth,
          h: Math.max(1, Math.abs(y2 - y1)),
          displayVolume,
          bin,
        }];
      })
    : [];

  const lines = [
    config.volumeProfileShowPointOfControl
      ? projectedProfileLine(
          "poc",
          result.metadata.pointOfControlPrice,
          left,
          right,
          toY,
        )
      : null,
    config.volumeProfileShowValueAreaHigh
      ? projectedProfileLine(
          "vah",
          result.metadata.valueAreaHigh,
          left,
          right,
          toY,
        )
      : null,
    config.volumeProfileShowValueAreaLow
      ? projectedProfileLine(
          "val",
          result.metadata.valueAreaLow,
          left,
          right,
          toY,
        )
      : null,
  ].flatMap((line) => line ? [line] : []);

  return {
    rows,
    lines,
    metadata: result.metadata,
    config,
    anchorPoints,
    box: { left, right, width },
  };
});
const projectAnchoredProfile = volumeProfileProjection(true);
const projectFixedProfile = volumeProfileProjection(false);

/** TradingView's down-volume row colour (up rows use the fill colour). */
const VOLUME_PROFILE_DOWN_COLOR = "#ec407a";

function renderVolumeProfileRows(
  g: CanvasRenderingContext2D,
  d: Drawing,
  geometry: VolumeProfileProjectedGeometry,
) {
  // Payloads saved before 2026-12-03 carry a partial fill opacity; new ones 1.
  const opacity = d.opacity ?? 1;
  const upColor = d.fillColor || "#26c6da";
  // Background of the profile range (TradingView: up colour at 5 %).
  const { profileLow, profileHigh } = geometry.metadata;
  if (geometry.box && profileLow != null && profileHigh != null) {
    const top = geometry.rows.length ? Math.min(...geometry.rows.map((row) => row.y)) : null;
    const bottom = geometry.rows.length ? Math.max(...geometry.rows.map((row) => row.y + row.h)) : null;
    if (top != null && bottom != null) {
      g.fillStyle = upColor;
      g.globalAlpha = 0.05;
      g.fillRect(geometry.box.left, top, geometry.box.width, bottom - top);
    }
  }
  for (const row of geometry.rows) {
    if (row.w <= 0) continue;
    const valueAreaAlpha = row.bin.isValueArea ? 0.75 : 0.5;
    g.globalAlpha = opacity * valueAreaAlpha;
    if (geometry.config.volumeProfileVolumeMode === "up-down") {
      const upRatio = row.bin.volume
        ? row.bin.upVolume / row.bin.volume
        : 0;
      const upWidth = row.w * upRatio;
      // Up volume sits next to the profile's base edge, down volume after it.
      const fromRight = geometry.config.volumeProfilePlacement === "right";
      g.fillStyle = upColor;
      g.fillRect(fromRight ? row.x + row.w - upWidth : row.x, row.y, upWidth, row.h);
      g.fillStyle = VOLUME_PROFILE_DOWN_COLOR;
      g.fillRect(fromRight ? row.x : row.x + upWidth, row.y, row.w - upWidth, row.h);
    } else {
      g.fillStyle =
        geometry.config.volumeProfileVolumeMode === "delta" && row.bin.downVolume > row.bin.upVolume
          ? VOLUME_PROFILE_DOWN_COLOR
          : upColor;
      g.fillRect(row.x, row.y, row.w, row.h);
    }
  }
  g.globalAlpha = 1;
}

function renderVolumeProfileLines(
  g: CanvasRenderingContext2D,
  d: Drawing,
  lines: readonly VolumeProfileProjectedLine[],
) {
  g.globalAlpha = 1;
  g.strokeStyle = d.color;
  g.lineWidth = Math.max(1, d.lineWidth);
  for (const line of lines) {
    g.setLineDash(line.kind === "poc" ? [] : [4, 3]);
    g.beginPath();
    g.moveTo(line.x1, line.y);
    g.lineTo(line.x2, line.y);
    g.stroke();
  }
  g.setLineDash([]);
}

function profileTool(
  tool: "fixedVolumeProfile" | "anchoredVolumeProfile",
): DrawingToolPlugin {
  const anchored = tool === "anchoredVolumeProfile";
  return {
    tool,
    minPoints: anchored ? 1 : 2,
    previewHandles: ["live"],
    render(g, d, proj, selected) {
      if (d._creation && !anchored) return paintRangeGuide(g, d, proj, true);
      const geometry = projectVolumeProfileGeometry(
        d,
        proj.toX,
        proj.toY,
        anchored,
      );
      if (!geometry.rows.length && !geometry.lines.length && !selected) return;
      g.save();
      renderVolumeProfileRows(g, d, geometry);
      renderVolumeProfileLines(g, d, geometry.lines);
      anchors(g, d, proj, selected);
      g.restore();
    },
    hitTest(d, px, py, toX, toY) {
      const geometry = projectVolumeProfileGeometry(d, toX, toY, anchored);
      let distance = Infinity;
      for (const row of geometry.rows) {
        if (row.w > 0) distance = Math.min(distance, distToRect(px, py, row.x, row.y, row.x + row.w, row.y + row.h));
      }
      for (const line of geometry.lines) {
        distance = Math.min(distance, distToSegment(px, py, line.x1, line.y, line.x2, line.y));
      }
      return [
        ...anchorHits(d, px, py, toX, toY),
        ...(distance <= TOL ? [{ drawing: d, target: "body" as const, distance }] : []),
      ];
    },
    movePoints: defaultMovePoints,
    boundingBox(d, toX, toY) {
      const geometry = projectVolumeProfileGeometry(d, toX, toY, anchored);
      const rowPoints = geometry.rows.flatMap((row) => [
        { x: row.x, y: row.y },
        { x: row.x + row.w, y: row.y + row.h },
      ]);
      const linePoints = geometry.lines.flatMap((line) => [
        { x: line.x1, y: line.y },
        { x: line.x2, y: line.y },
      ]);
      return boxOf(rowPoints, linePoints, geometry.anchorPoints);
    },
  };
}

/**
 * Bars pattern (TradingView, 2026-12-03): the bars between the two anchors are
 * copied as HL bars in one colour, at their own price scale (no stretching),
 * shifted so the pattern's top sits at the first anchor's price. Time is laid
 * out across the anchors.
 * Ghost feed: ghost candles (up #ACE5DC / down #FAA1A4 bodies, #089981 /
 * #F23645 borders, #808080 wicks) along the anchors, normalised to their
 * price span, with a grey guide path.
 */
type PatternPoint = { x: number; y: number; open: number; high: number; low: number; sample: { open: number; close: number } };

const patternProjection = (ghost: boolean) => oncePerFrame((d: Drawing, toX: HitTestProjector, toY: HitTestProjector): PatternPoint[] => {
  const data = snapshot(d);
  const segment = projectTwoPoints(d, toX, toY);
  if (!data.length || !segment || !d.points[0]) return [];
  const low = Math.min(...data.map((sample) => sample.low));
  const high = Math.max(...data.map((sample) => sample.high));
  const span = Math.max(high - low, Number.EPSILON);
  const offset = d.points[0].price - high;
  const mapPrice = ghost
    ? (value: number) => segment.a.y + (segment.b.y - segment.a.y) * (1 - (value - low) / span)
    : (value: number) => toY(value + offset);
  return data.flatMap((sample, index) => {
    const ratio = data.length === 1 ? 0 : index / (data.length - 1);
    const x = segment.a.x + (segment.b.x - segment.a.x) * ratio;
    const y = mapPrice(sample.close);
    const open = mapPrice(sample.open);
    const top = mapPrice(sample.high);
    const bottom = mapPrice(sample.low);
    if (y == null || open == null || top == null || bottom == null) return [];
    return [{ x, y, open, high: top, low: bottom, sample }];
  });
});
const patternProjections = { ghost: patternProjection(true), bars: patternProjection(false) };
const patternPoints = (d: Drawing, toX: HitTestProjector, toY: HitTestProjector, ghost: boolean) =>
  patternProjections[ghost ? "ghost" : "bars"](d, toX, toY);
function barBodyWidth(points: readonly XY[]) { return points.length ? Math.max(1,Math.abs((points.at(-1)!.x-points[0].x)/points.length)*.65) : 1; }
function barsPatternHits(d: Drawing, points: readonly PatternPoint[], px: number, py: number, ghost: boolean): HitResult[] {
  const width = barBodyWidth(points);
  let distance = Infinity;
  for (const point of points) {
    distance = Math.min(distance, distToSegment(px, py, point.x, point.high, point.x, point.low));
    if (ghost) distance = Math.min(distance, distToRect(px, py, point.x - width / 2, Math.min(point.open, point.y), point.x + width / 2, Math.max(point.open, point.y)));
  }
  return distance <= TOL ? [{ drawing: d, target: "body", distance }] : [];
}
function patternTool(tool: "barsPattern" | "ghostFeed"): DrawingToolPlugin {
  const ghost = tool === "ghostFeed";
  return {
    tool,
    minPoints: 2,
    previewHandles: [ghost ? "placed" : "none"],
    render(g, d, proj, selected) {
      if (d._creation && !ghost) return paintRangeGuide(g, d, proj, false);
      const points = patternPoints(d, proj.toX, proj.toY, ghost);
      if (!points.length) return;
      g.save();
      g.setLineDash([]);
      if (ghost) {
        g.strokeStyle = d.color;
        g.lineWidth = d.lineWidth;
        drawPath(g, points.map((point) => ({ x: point.x, y: point.y })));
        const body = barBodyWidth(points);
        g.globalAlpha = 1 - (d.opacity ?? 0.5) * 0.5;
        for (const point of points) {
          const up = point.sample.close >= point.sample.open;
          g.strokeStyle = "#808080";
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(point.x, point.high);
          g.lineTo(point.x, point.low);
          g.stroke();
          const top = Math.min(point.open, point.y);
          const height = Math.max(1, Math.abs(point.y - point.open));
          g.fillStyle = up ? "#ace5dc" : "#faa1a4";
          g.fillRect(point.x - body / 2, top, body, height);
          g.strokeStyle = up ? "#089981" : "#f23645";
          g.strokeRect(point.x - body / 2, top, body, height);
        }
      } else {
        // HL bars: one vertical stroke from high to low per copied bar.
        g.strokeStyle = d.color;
        g.lineWidth = Math.max(1, d.lineWidth);
        g.beginPath();
        for (const point of points) {
          g.moveTo(point.x, point.high);
          g.lineTo(point.x, point.low);
        }
        g.stroke();
      }
      g.globalAlpha = 1;
      anchors(g, d, proj, selected);
      g.restore();
    },
    hitTest(d, px, py, toX, toY) {
      const points = patternPoints(d, toX, toY, ghost);
      return [...anchorHits(d, px, py, toX, toY), ...barsPatternHits(d, points, px, py, ghost)];
    },
    movePoints: defaultMovePoints,
    boundingBox(d, toX, toY) {
      const points = patternPoints(d, toX, toY, ghost);
      const width = barBodyWidth(points);
      return boxOf(points.flatMap((point) => [{ x: point.x - width / 2, y: point.high }, { x: point.x + width / 2, y: point.low }]));
    },
  };
}

registerTool(anchoredVwapTool);registerTool(regressionTrendTool);
registerTool(profileTool("fixedVolumeProfile"));registerTool(profileTool("anchoredVolumeProfile"));
registerTool(patternTool("barsPattern"));registerTool(patternTool("ghostFeed"));
