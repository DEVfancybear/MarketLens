/** Anchored VWAP: the volume-weighted average price from one bar on, with its bands. */
import type { Drawing, DrawingDataBar, Point } from "@/types";
import { resolveStudy, type StudyLine, type VwapStudy } from "../../../../../types/studyTools";
import { anchoredVwap, type VwapPoint } from "../../data/anchoredVwap";
import { drawingBars, drawingMarket, lowerBoundBar } from "../../data/drawingBars";
import type { HitTestProjector } from "../../hittest/HitTestEngine";
import { oncePerFrame } from "../../renderer/frameGeometry";
import { defaultMovePoints, isChoosingRange, registerTool } from "../ToolRegistry";
import { drawPriceAxisValueLabel, paneBottom } from "./axisLabels";
import { bodyHits, boxOf, drawPath, paintPointHandles, paintRangeGuide, pointHits, tracePath } from "./dataTools";
import type { XY } from "./lineGeometry";
import { applyStyle, selectionMark, themeColor } from "./shared";

/** Space between the marks on the lines of a selected VWAP, px. */
const MARK_GAP = 120;

const studyOf = (d: Drawing) => resolveStudy("anchored-vwap", d.study);

const computed = new WeakMap<readonly DrawingDataBar[], { source: string; bandMode: string; points: readonly VwapPoint[] }>();
function vwapPoints(d: Drawing, toX: HitTestProjector, study: VwapStudy): readonly VwapPoint[] {
  const bars = drawingBars(d, toX);
  let result = computed.get(bars);
  if (result?.source !== study.source || result.bandMode !== study.bandMode) {
    result = { source: study.source, bandMode: study.bandMode, points: anchoredVwap(bars, study) };
    computed.set(bars, result);
  }
  return result.points;
}

/** The lines the user left on, each `offset` band steps away from the VWAP. */
function visibleLines(d: Drawing, study: VwapStudy): { offset: number; line: StudyLine }[] {
  const lines = [
    { on: study.band1, offset: -study.multiplier1, line: study.lower1 },
    { on: study.band1, offset: study.multiplier1, line: study.upper1 },
    { on: study.band2, offset: -study.multiplier2, line: study.lower2 },
    { on: study.band2, offset: study.multiplier2, line: study.upper2 },
    { on: study.band3, offset: -study.multiplier3, line: study.lower3 },
    { on: study.band3, offset: study.multiplier3, line: study.upper3 },
  ].filter(({ on, line }) => on && line.visible);
  const stroke = { visible: true, color: d.color, width: d.lineWidth, style: d.lineStyle ?? "solid" };
  return [...lines, { offset: 0, line: stroke }];
}

const projectVwap = oncePerFrame((d: Drawing, toX: HitTestProjector, toY: HitTestProjector) => {
  const study = studyOf(d);
  const points = isChoosingRange(d) ? [] : vwapPoints(d, toX, study);
  const columns = points.map((point) => toX(point.time));
  const pathAt = (offset: number): (XY | null)[] => points.map((point, index) => {
    const x = columns[index];
    const y = toY(point.value + point.band * offset);
    return x == null || y == null ? null : { x, y };
  });
  const placed = (path: readonly (XY | null)[]) => path.filter((point): point is XY => point !== null);
  return {
    study,
    points,
    lines: visibleLines(d, study).map(({ offset, line }) => {
      const byBar = pathAt(offset);
      return { line, byBar, path: placed(byBar) };
    }),
    fill: study.band1 && study.background1.visible
      ? [...placed(pathAt(study.multiplier1)), ...placed(pathAt(-study.multiplier1)).reverse()]
      : [],
  };
});

const displayPoints = (d: Drawing, toX: HitTestProjector): readonly Point[] => {
  const first = vwapPoints(d, toX, studyOf(d))[0];
  return first ? [{ time: first.time, price: first.value }] : d.points;
};

/** Marks sit on the same bars whatever the anchor, and at least `MARK_GAP` apart. */
function paintMarks(g: CanvasRenderingContext2D, d: Drawing, toX: HitTestProjector, lines: ReturnType<typeof projectVwap>["lines"]) {
  const bars = drawingBars(d, toX);
  const spacing = bars.length > 1 ? Math.abs((toX(bars[1].time) ?? 0) - (toX(bars[0].time) ?? 0)) : 0;
  if (!spacing) return;
  const every = Math.max(1, Math.floor(MARK_GAP / spacing));
  const first = lowerBoundBar(drawingMarket(toX)?.candles ?? [], bars[0].time);
  for (const { byBar } of lines) {
    for (let index = (every - first % every) % every; index < byBar.length; index += every) {
      const point = byBar[index];
      if (point) selectionMark(g, point.x, point.y);
    }
  }
}

registerTool({
  tool: "anchoredVWAP",
  readsCandleValues: true,
  minPoints: 1,
  displayPoints,
  render(g, d, proj, selected) {
    if (isChoosingRange(d)) return paintRangeGuide(g, d, proj, false);
    const { study, points, lines, fill } = projectVwap(d, proj.toX, proj.toY);
    g.save();
    g.lineJoin = "round";
    if (fill.length) {
      g.fillStyle = themeColor(study.background1.color);
      g.beginPath();
      tracePath(g, fill);
      g.closePath();
      g.fill();
    }
    for (const { line, path } of lines) {
      g.strokeStyle = themeColor(line.color);
      g.lineWidth = line.width;
      applyStyle(g, line.style);
      g.lineCap = line.style === "solid" ? "round" : "butt";
      drawPath(g, path);
    }
    g.restore();
    const last = points.at(-1);
    const y = last && proj.toY(last.value);
    if (study.priceLabel && last && y != null && y >= 0 && y <= paneBottom(proj)) {
      drawPriceAxisValueLabel(g, d, last.value, d.color, proj, y);
    }
    if (selected) {
      paintMarks(g, d, proj.toX, lines);
      paintPointHandles(g, displayPoints(d, proj.toX), proj);
    }
  },
  hitTest(d, px, py, toX, toY) {
    return [
      ...pointHits(d, displayPoints(d, toX), px, py, toX, toY),
      ...projectVwap(d, toX, toY).lines.flatMap(({ path }) => bodyHits(d, path, px, py)),
    ];
  },
  movePoints: defaultMovePoints,
  boundingBox(d, toX, toY) {
    const { lines, fill } = projectVwap(d, toX, toY);
    return boxOf(...lines.map(({ path }) => path), fill);
  },
});
