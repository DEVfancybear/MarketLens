/**
 * Sine line (TradingView, measured 2026-12-22): one wave over the whole pane
 * whose extremes are the two points, half a period apart. No fill and no guide.
 */
import { TOL, defaultMovePoints, registerTool, type DrawingToolPlugin } from "../ToolRegistry";
import { paneRight } from "./axisLabels";
import { fullViewportBounds, projectTwoPoints, twoPointAnchorHits, type Segment } from "./lineGeometry";
import { repeats } from "./repeatingGeometry";
import { applyStyle, handles } from "./shared";

/** TradingView draws half a period as this many straight pieces, none under 1 px. */
const PIECES_PER_HALF_PERIOD = 30;

function waveY({ a, b }: Segment, x: number): number {
  const middle = (a.y + b.y) / 2;
  return middle + (a.y - middle) * Math.cos((Math.PI * (x - a.x)) / (b.x - a.x));
}

const sineLine: DrawingToolPlugin = {
  tool: "sineLine",
  minPoints: 2,
  render(g, d, proj, selected) {
    const wave = projectTwoPoints(d, proj.toX, proj.toY);
    if (!wave) return;
    const { a, b } = wave;
    const halfPeriod = Math.abs(b.x - a.x);
    g.save();
    if (repeats(halfPeriod)) {
      const period = halfPeriod * 2;
      const step = Math.max(1, halfPeriod / PIECES_PER_HALF_PERIOD);
      const right = paneRight(proj);
      // From an extreme of point 1 left of the pane: the dashes start there.
      const left = a.x - Math.ceil(a.x / period) * period;
      g.beginPath();
      g.moveTo(left, a.y);
      for (let x = left + 1; ; x += step) {
        g.lineTo(x, waveY(wave, x));
        if (x >= right) break;
      }
      applyStyle(g, d.lineStyle);
      g.stroke();
    }
    if (selected) handles(g, [a, b]);
    g.restore();
  },
  hitTest(d, px, py, toX, toY) {
    const wave = projectTwoPoints(d, toX, toY);
    if (!wave) return [];
    const anchors = twoPointAnchorHits(d, wave, px, py);
    if (!repeats(wave.b.x - wave.a.x)) return anchors;
    // TradingView measures straight up and down from the middle of the line: a
    // thicker one is not easier to hit, so its half width is taken back here.
    const distance = Math.abs(py - waveY(wave, px)) + d.lineWidth / 2;
    return distance < TOL ? [...anchors, { drawing: d, target: "body", distance }] : anchors;
  },
  movePoints: defaultMovePoints,
  boundingBox: fullViewportBounds,
};

registerTool(sineLine);
