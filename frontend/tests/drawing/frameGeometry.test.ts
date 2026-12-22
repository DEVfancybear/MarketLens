import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing } from "../../src/types/drawing";
import { readGannConfig, resolveGannConfig, type GannFamily } from "../../src/types/gann";
import { resolveRegressionTrendConfig } from "../../src/types/regressionTrend";
import { oncePerFrame, withGeometryFrame } from "../../src/components/chart/drawing/renderer/frameGeometry";
import { regressionChannel } from "../../src/components/chart/drawing/data/dataDrivenGeometry";
import { projectRegressionTrendGeometry } from "../../src/components/chart/drawing/tools/plugins/DataDrivenTools";
import { formatAxisPrice, formatAxisTime, formatTrimmed } from "../../src/components/chart/drawing/tools/plugins/axisLabels";
import { formatLabelDateTime } from "../../src/components/chart/drawing/tools/plugins/measureLabels";

test("a projection runs once per drawing and paint, for that paint's coordinates only", () => {
  let runs = 0;
  const project = oncePerFrame((source: { time: number }, toX) => {
    runs += 1;
    return { x: toX(source.time) };
  });
  const source = { time: 5 };
  const toX = (time: number) => time * 2;
  const toY = (price: number) => price;
  const paneX = (time: number) => time * 3;

  const first = withGeometryFrame(toX, toY, () => {
    const result = project(source, toX, toY);
    assert.equal(project(source, toX, toY), result);
    assert.deepEqual(project({ time: 6 }, toX, toY), { x: 12 });
    assert.deepEqual(project(source, paneX, toY), { x: 15 }, "another pane has its own coordinates");
    return result;
  });
  assert.equal(runs, 3);
  withGeometryFrame(toX, toY, () => assert.notEqual(project(source, toX, toY), first, "the chart moved"));
  assert.notEqual(project(source, toX, toY), project(source, toX, toY), "nothing is kept outside a paint");
});

test("a failed paint closes its frame", () => {
  const project = oncePerFrame((source: object) => ({ source }));
  const toX = (time: number) => time;
  const source = {};
  assert.throws(() => withGeometryFrame(toX, toX, () => {
    project(source, toX, toX);
    throw new Error("canvas lost");
  }), /canvas lost/);
  assert.notEqual(project(source, toX, toX), project(source, toX, toX));
});

test("readGannConfig equals resolveGannConfig for every family and payload", () => {
  const families: GannFamily[] = ["fan", "box", "square"];
  for (const family of families) {
    for (const value of [undefined, null, {}, resolveGannConfig(undefined, family), { reverse: true, levels: [] }]) {
      assert.deepEqual(readGannConfig(value, family), resolveGannConfig(value, family), family);
    }
    const payload = structuredClone(resolveGannConfig(undefined, family));
    assert.equal(readGannConfig(payload, family), readGannConfig(payload, family));
  }
});

test("the regression line projected from its ends matches every bar of the channel", () => {
  const samples = Array.from({ length: 40 }, (_, index) => {
    const close = 100 + index * 0.4 + Math.sin(index) * 3;
    return { time: 1_000 + index * 60, open: close, high: close + 1, low: close - 1, close, volume: 1 };
  });
  const drawing = {
    id: "regression", tool: "regressionTrend", color: "#2962ff", lineWidth: 1, visible: true,
    points: [{ time: samples[0].time, price: 100 }, { time: samples[39].time, price: 110 }],
    dataSnapshot: { version: 1, detail: "regression", symbol: "TEST", interval: "1m", capturedAt: 0, samples },
  } as unknown as Drawing;
  const toX = (time: number) => (time - 1_000) / 6;
  const toY = (price: number) => 1_000 - price * 4;
  const geometry = projectRegressionTrendGeometry(drawing, toX, toY);
  const channel = regressionChannel(samples, resolveRegressionTrendConfig(drawing));
  assert.ok(geometry?.base);
  for (const [index, sample] of samples.entries()) {
    const { a, b } = geometry.base!;
    const share = (toX(sample.time) - a.x) / (b.x - a.x);
    assert.ok(Math.abs(a.y + (b.y - a.y) * share - toY(channel.values[index])) < 1e-6, `bar ${index}`);
  }
});

test("cached label formatters print what the locale methods print", () => {
  for (const value of [0, -1.5, 1234.56789, 0.00001234, 47_819.5, 1e9]) {
    for (const digits of [0, 2, 8]) {
      assert.equal(formatTrimmed(value, digits, "en-US"), value.toLocaleString("en-US", { maximumFractionDigits: digits }));
      assert.equal(formatTrimmed(value, digits), value.toLocaleString(undefined, { maximumFractionDigits: digits }));
    }
  }
  assert.equal(formatAxisPrice(1234.5, {}), "1,234.5");
  // The same second in two zones, asked twice: the cache is keyed by both.
  for (let pass = 0; pass < 2; pass++) {
    assert.equal(formatAxisTime(1_796_252_460), "Wed 02 Dec '26 23:01");
    assert.equal(formatAxisTime(1_796_252_460, "Asia/Ho_Chi_Minh"), "Thu 03 Dec '26 06:01");
    assert.equal(formatLabelDateTime(1_796_252_460), "2026-12-02 23:01");
    assert.equal(formatLabelDateTime(1_796_252_460, "Asia/Ho_Chi_Minh"), "2026-12-03 06:01");
  }
});
