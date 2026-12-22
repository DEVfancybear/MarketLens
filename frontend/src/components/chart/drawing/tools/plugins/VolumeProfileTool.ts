/**
 * Fixed range and Anchored volume profile. Geometry measured on TradingView
 * (2026-12-22); the two differ only in the bars they cover and their defaults.
 */
import type { Drawing, DrawingDataBar, Point } from "@/types";
import { getDrawingToolManifestEntry } from "../../../../../types/drawingToolManifest";
import { resolveStudy, type ProfileStudy, type StudyLine } from "../../../../../types/studyTools";
import { drawingBars, drawingMarket, lowerBoundBar } from "../../data/drawingBars";
import { buildVolumeProfile, profileParts, type VolumeProfile } from "../../data/volumeProfile";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import { oncePerFrame } from "../../renderer/frameGeometry";
import { TOL, defaultMove, defaultMovePoints, distToRect, distToSegment, isChoosingRange, registerTool } from "../ToolRegistry";
import { formatTrimmed } from "./axisLabels";
import { boxOf, paintPointHandles, paintRangeGuide, pointHits, tracePath } from "./dataTools";
import type { XY } from "./lineGeometry";
import { applyStyle, canvasFont, themeColor } from "./shared";

type ProfileTool = "fixedVolumeProfile" | "anchoredVolumeProfile";

/** A profile over a single bar still needs room for its rows. */
const MIN_WIDTH = 24;
const TEXT_GAP = 3;
const MIN_FONT_SIZE = 8;
const MAX_FONT_SIZE = 32;
/** Width TradingView reserves for a row's text, in font sizes. */
const TEXT_EMS = 9.65;

const studyOf = (d: Drawing): ProfileStudy =>
  resolveStudy(getDrawingToolManifestEntry(d.tool).study === "anchored-profile" ? "anchored-profile" : "fixed-profile", d.study);

const computed = new WeakMap<readonly DrawingDataBar[], { key: string; detail: unknown; profile: VolumeProfile | null }>();

function profileOf(d: Drawing, toX: HitTestProjector, study: ProfileStudy): VolumeProfile | null {
  const bars = drawingBars(d, toX);
  const market = drawingMarket(toX);
  const detail = market?.profileDetail?.get(d.id);
  const { rowsLayout, rowSize, valueArea } = study;
  const developing = study.developingPoc.visible || study.developingValueArea.visible;
  const key = [rowsLayout, rowSize, valueArea, developing, market?.tickSize].join("|");
  let result = computed.get(bars);
  if (result?.key !== key || result.detail !== detail) {
    const parts = profileParts(bars, detail, market?.barIntervalSeconds);
    const options = { rowsLayout, rowSize, valueArea, developing, tickSize: market?.tickSize };
    result = { key, detail, profile: buildVolumeProfile(parts, options) };
    computed.set(bars, result);
  }
  return result.profile;
}

interface ProfileRow {
  /** Unrounded pixels, for the text. */
  top: number;
  height: number;
  y: number;
  h: number;
  up: number;
  down: number;
  inValueArea: boolean;
}

/** One horizontal level, or one that moves with the bars. */
interface ProfileLine {
  line: StudyLine;
  path: readonly XY[];
}

interface ProfileGeometry {
  study: ProfileStudy;
  profile: VolumeProfile;
  left: number;
  right: number;
  top: number;
  bottom: number;
  rows: readonly ProfileRow[];
  /** Pixels per unit of volume. */
  scale: number;
  levels: readonly ProfileLine[];
  developing: readonly ProfileLine[];
}

const rowPrice = (profile: VolumeProfile, row: number) => profile.base + row * profile.step;

/** A level through the bars: flat over each bar's width, with a step between two. */
function developingPath(
  bars: readonly DrawingDataBar[],
  prices: readonly number[],
  toX: HitTestProjector,
  toY: HitTestProjector,
): XY[] {
  const columns = bars.map((bar) => toX(bar.time));
  const path: XY[] = [];
  columns.forEach((x, index) => {
    const y = toY(prices[index]);
    if (x == null || y == null) return;
    const before = columns[index - 1];
    const after = columns[index + 1];
    const half = ((after != null ? after - x : before != null ? x - before : 0)) / 2;
    const row = Math.round(y) + 0.5;
    path.push({ x: before != null ? (before + x) / 2 : x - half, y: row }, { x: x + half, y: row });
  });
  return path;
}

const projectProfile = oncePerFrame((d: Drawing, toX: HitTestProjector, toY: HitTestProjector): ProfileGeometry | null => {
  if (isChoosingRange(d)) return null;
  const study = studyOf(d);
  const bars = drawingBars(d, toX);
  const profile = profileOf(d, toX, study);
  const start = bars.length ? toX(bars[0].time) : null;
  const end = bars.length ? toX(bars[bars.length - 1].time) : null;
  if (!profile || start == null || end == null) return null;
  const count = profile.up.length;
  const edges = Array.from({ length: count + 1 }, (_, row) => toY(rowPrice(profile, row)));
  const top = edges[count];
  const bottom = edges[0];
  if (top == null || bottom == null) return null;
  const left = Math.round(Math.min(start, end));
  const right = Math.max(left + MIN_WIDTH, Math.round(Math.max(start, end)));

  const rows: ProfileRow[] = [];
  for (let row = count - 1; row >= 0; row -= 1) {
    const high = edges[row + 1];
    const low = edges[row];
    if (high == null || low == null) continue;
    const y = Math.round(Math.min(high, low));
    rows.push({
      top: Math.min(high, low),
      height: Math.abs(low - high),
      y,
      h: Math.max(1, Math.round(Math.max(high, low)) - y - 1),
      up: profile.up[row],
      down: profile.down[row],
      inValueArea: row >= profile.valueAreaLow && row <= profile.valueAreaHigh,
    });
  }

  const middle = (row: number) => rowPrice(profile, row + 0.5);
  const above = (row: number) => rowPrice(profile, row + 1);
  const below = (row: number) => rowPrice(profile, row);
  const level = (line: StudyLine, price: number): ProfileLine[] => {
    const y = toY(price);
    if (!line.visible || y == null) return [];
    const row = Math.round(y) + (Math.round(line.width) % 2 ? 0.5 : 0);
    return [{ line, path: [{ x: left, y: row }, { x: right, y: row }] }];
  };
  const moving = profile.developing ?? [];
  const developing = (line: StudyLine, prices: () => number[]): ProfileLine[] =>
    line.visible ? [{ line, path: developingPath(bars, prices(), toX, toY) }] : [];
  return {
    study,
    profile,
    left,
    right,
    top: Math.min(top, bottom),
    bottom: Math.max(top, bottom),
    rows: study.histogram ? rows : [],
    scale: Math.max(0, (right - left) * study.width / 100 - 2) / profile.peak,
    levels: [
      ...level(study.valueAreaHigh, above(profile.valueAreaHigh)),
      ...level(study.valueAreaLow, below(profile.valueAreaLow)),
      ...level(study.poc, middle(profile.poc)),
    ],
    developing: [
      ...developing(study.developingPoc, () => moving.map((at) => middle(at.poc))),
      ...developing(study.developingValueArea, () => moving.map((at) => above(at.valueAreaHigh))),
      ...developing(study.developingValueArea, () => moving.map((at) => below(at.valueAreaLow))),
    ],
  };
});

/** Handles stand at the profile's corners: the highest price at its start, the lowest at its end. */
function displayPoints(d: Drawing, toX: HitTestProjector): readonly Point[] {
  const bars = drawingBars(d, toX);
  const profile = profileOf(d, toX, studyOf(d));
  if (!bars.length || !profile) return d.points;
  const high = rowPrice(profile, profile.up.length);
  const start = { time: bars[0].time, price: high };
  const [first, second] = d.points;
  if (!second) return [start];
  const after = lowerBoundBar(bars, Math.max(first.time, second.time) + 1e-6);
  const end = { time: bars[Math.max(0, after - 1)].time, price: profile.base };
  return second.time < first.time ? [end, start] : [start, end];
}

function paintRows(g: CanvasRenderingContext2D, { study, rows, scale, left, right }: ProfileGeometry) {
  const fromRight = study.placement === "right";
  /** Parts of a row, from the edge the profile stands on. */
  const paintParts = (row: ProfileRow, parts: readonly { volume: number; color: string; share?: number }[]) => {
    let filled = 0;
    let volume = 0;
    for (const part of parts) {
      volume += part.volume;
      const end = Math.round(volume * scale);
      if (end > filled) {
        g.globalAlpha = part.share ?? 1;
        g.fillStyle = part.color;
        g.fillRect(fromRight ? right - end : left + filled, row.y, end - filled, row.h);
      }
      filled = end;
    }
  };
  for (const row of rows) {
    const up = themeColor(row.inValueArea ? study.valueAreaUp : study.up);
    const down = themeColor(row.inValueArea ? study.valueAreaDown : study.down);
    if (study.volume === "total") paintParts(row, [{ volume: row.up + row.down, color: up }]);
    else if (study.volume === "up-down") paintParts(row, [{ volume: row.up, color: up }, { volume: row.down, color: down }]);
    else {
      // The difference in full, then what the two sides have in common, fading.
      const color = row.down > row.up ? down : up;
      const common = Math.min(row.up, row.down);
      paintParts(row, [
        { volume: Math.abs(row.up - row.down), color },
        { volume: common, color, share: 0.5 },
        { volume: common, color, share: 0.25 },
      ]);
    }
  }
  g.globalAlpha = 1;
}

/** "1.17 M", "955 K": two decimals at most. */
function volumeText(volume: number): string {
  for (const [size, unit] of [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]] as const) {
    if (volume >= size) return `${formatTrimmed(volume / size, 2, "en-US")} ${unit}`;
  }
  return formatTrimmed(volume, 2, "en-US");
}

function paintValues(g: CanvasRenderingContext2D, geometry: ProfileGeometry) {
  const { study, rows, left, right, bottom, profile } = geometry;
  const pitch = rows.length ? rows[0].height : 0;
  const size = Math.min(MAX_FONT_SIZE, Math.round(pitch * 0.6), Math.floor((right - left - TEXT_GAP * 2) / TEXT_EMS));
  if (size < MIN_FONT_SIZE) return;
  const fromRight = study.placement === "right";
  const textOf = (up: number, down: number) => {
    if (study.volume === "total") return volumeText(up + down);
    if (study.volume === "delta") return volumeText(Math.abs(up - down));
    const sides = [volumeText(up), volumeText(down)];
    return (fromRight ? sides.reverse() : sides).join(" × ");
  };
  g.font = canvasFont(size);
  g.fillStyle = themeColor(study.values.color);
  g.textBaseline = "alphabetic";
  g.textAlign = fromRight ? "right" : "left";
  const x = fromRight ? right - TEXT_GAP : left + TEXT_GAP;
  for (const row of rows) g.fillText(textOf(row.up, row.down), x, row.top + row.height * 0.7);
  if (study.volume === "delta") return;
  const sum = (side: Float64Array) => side.reduce((total, volume) => total + volume, 0);
  g.fillText(textOf(sum(profile.up), sum(profile.down)), x, bottom + pitch * 0.7);
}

function paintLines(g: CanvasRenderingContext2D, lines: readonly ProfileLine[]) {
  for (const { line, path } of lines) {
    g.strokeStyle = themeColor(line.color);
    g.lineWidth = line.width;
    applyStyle(g, line.style);
    g.beginPath();
    tracePath(g, path);
    g.stroke();
  }
}

function bodyHitsOf(d: Drawing, geometry: ProfileGeometry, px: number, py: number): HitResult[] {
  const { rows, scale, left, right, study, levels } = geometry;
  let row = Infinity;
  for (const { y, h, up, down } of rows) {
    const width = (up + down) * scale;
    if (width <= 0) continue;
    const from = study.placement === "right" ? right - width : left;
    row = Math.min(row, distToRect(px, py, from, y, from + width, y + h));
  }
  let line = Infinity;
  for (const { path: [a, b] } of levels) line = Math.min(line, distToSegment(px, py, a.x, a.y, b.x, b.y));
  return [
    // The rows only move sideways, which their cursor says.
    ...(row <= TOL ? [{ drawing: d, target: "body", distance: row, cursor: "ew-resize" } as const] : []),
    ...(line <= TOL ? [{ drawing: d, target: "body", distance: line } as const] : []),
  ];
}

function profileTool(tool: ProfileTool, minPoints: 1 | 2) {
  registerTool({
    tool,
    minPoints,
    previewPoints: 1,
    previewHandles: ["live"],
    readsCandleValues: true,
    displayPoints,
    render(g, d, proj, selected) {
      if (isChoosingRange(d)) {
        paintRangeGuide(g, d, proj, true);
        if (selected) paintPointHandles(g, d.points, proj);
        return;
      }
      const geometry = projectProfile(d, proj.toX, proj.toY);
      if (geometry) {
        g.save();
        paintLines(g, geometry.developing);
        paintLines(g, geometry.levels);
        g.fillStyle = themeColor(geometry.study.box);
        const top = Math.round(geometry.top);
        g.fillRect(geometry.left, top, geometry.right - geometry.left, Math.round(geometry.bottom) - top);
        paintRows(g, geometry);
        if (geometry.study.values.visible) paintValues(g, geometry);
        g.restore();
      }
      if (selected) paintPointHandles(g, displayPoints(d, proj.toX), proj);
    },
    hitTest(d, px, py, toX, toY) {
      const geometry = projectProfile(d, toX, toY);
      return [
        ...pointHits(d, displayPoints(d, toX), px, py, toX, toY),
        ...(geometry ? bodyHitsOf(d, geometry, px, py) : []),
      ];
    },
    movePoints: defaultMovePoints,
    // The prices follow from the bars: a drag only changes the time.
    move: (points, pointer, dragStart, context) =>
      defaultMove(points, pointer, dragStart, context).map((point, index) => ({ ...point, price: points[index].price })),
    boundingBox(d, toX, toY) {
      const geometry = projectProfile(d, toX, toY);
      if (!geometry) return null;
      const { left, right, top, bottom, levels, developing } = geometry;
      return boxOf([{ x: left, y: top }, { x: right, y: bottom }], ...[...levels, ...developing].map(({ path }) => path));
    },
  });
}

profileTool("fixedVolumeProfile", 2);
profileTool("anchoredVolumeProfile", 1);
