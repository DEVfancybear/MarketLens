import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  finiteIndicatorSeriesData,
  indicatorSeriesDataForCandles,
  indicatorSeriesDataThroughCutoff,
  projectIndicatorPoints,
} from "../../src/services/indicatorSeriesProjection";
import type { Candle, IndicatorSeries, LinePoint } from "../../src/types";

const candles: Candle[] = [
  { time: 100, open: 1, high: 2, low: 0.5, close: 1.5, volume: 1 },
  { time: 200, open: 2, high: 3, low: 1.5, close: 2.5, volume: 1 },
  { time: 300, open: 3, high: 4, low: 2.5, close: 3.5, volume: 1 },
];

describe("indicator series viewport projection", () => {
  it("reuses an immutable result across switches and refreshes changed line breaks", () => {
    const data = [{ time: 100, value: 1, base: 0, color: "red" }, { time: 200, value: 2 }];
    const points = projectIndicatorPoints(data);
    assert.deepEqual(points, data);
    assert.notEqual(points[0], data[0]);
    projectIndicatorPoints([{ time: 300, value: 7 }]);
    assert.equal(projectIndicatorPoints(data), points);
    const broken = projectIndicatorPoints(data, new Set([200]));
    assert.equal(broken[1].runStart, true);
    assert.equal(points[1].runStart, undefined);
    assert.equal(projectIndicatorPoints(data)[1].runStart, undefined);
  });
  it("shares one candle-time index across sparse outputs without leaking across windows", () => {
    let reads = 0;
    const bars = Array.from({ length: 1000 }, (_, i) => ({
      ...candles[0],
      get time() { reads++; return i + 1; },
    }));
    for (let i = 0; i < 100; i++) {
      const data = [{ time: 900 + i, value: i }];
      const series: IndicatorSeries = { key: String(i), color: "#abc", type: "line", data };
      assert.equal(indicatorSeriesDataForCandles(series, bars), data);
      assert.deepEqual(indicatorSeriesDataForCandles(series, candles), []);
    }
    assert.ok(reads <= bars.length, `scanned ${reads} candle times`);
  });

  it("drops null and non-finite runtime points before native chart writes", () => {
    const valid = { time: 100, value: 70 };
    const runtimePoints = [
      valid,
      { time: 200, value: null },
      { time: 300, value: Number.NaN },
      { time: Number.POSITIVE_INFINITY, value: 71 },
      { time: 400, value: 72 },
    ] as unknown as LinePoint[];

    const finite = finiteIndicatorSeriesData(runtimePoints);
    assert.deepEqual(finite, [
      valid,
      { time: 400, value: 72 },
    ]);
    assert.equal(
      finiteIndicatorSeriesData(runtimePoints),
      finite,
      "invalid immutable snapshots should reuse one sanitized projection",
    );
  });

  it("preserves valid indicator data by reference", () => {
    const points: LinePoint[] = [
      { time: 100, value: 70 },
      { time: 200, value: 72 },
    ];

    assert.equal(finiteIndicatorSeriesData(points), points);
  });

  it("sanitizes dynamic baseline data on the common projection path", () => {
    const series: IndicatorSeries = {
      key: "Warm-up fill",
      color: "rgba(255,0,255,0.1)",
      type: "baselineFill",
      data: [
        { time: 100, value: 70 },
        { time: 200, value: null },
        { time: 300, value: 72 },
      ] as unknown as LinePoint[],
    };

    assert.deepEqual(indicatorSeriesDataForCandles(series, candles), [
      { time: 100, value: 70 },
      { time: 300, value: 72 },
    ]);
  });

  it("extends marked reference lines to the current candle range", () => {
    const series: IndicatorSeries = {
      key: "High",
      color: "#fff",
      type: "line",
      extendToVisibleRange: true,
      data: [
        { time: 10, value: 70 },
        { time: 20, value: 70 },
      ],
    };

    assert.deepEqual(indicatorSeriesDataForCandles(series, candles), [
      { time: 100, value: 70 },
      { time: 300, value: 70 },
    ]);
  });

  it("does not extend dynamic plots or line-break helper segments", () => {
    const series: IndicatorSeries = {
      key: "Oversold color:1",
      color: "#ef4444",
      type: "line",
      statusLineVisible: false,
      lastValueVisible: false,
      data: [
        { time: 100, value: 29 },
        { time: 200, value: 18 },
      ],
    };

    assert.deepEqual(indicatorSeriesDataForCandles(series, candles), series.data);
  });

  it("never projects reference lines past the last candle", () => {
    const series: IndicatorSeries = {
      key: "Background color",
      color: "rgba(255,0,255,0.1)",
      type: "baselineFill",
      baseValue: 30,
      extendToVisibleRange: true,
      data: [
        { time: 100, value: 70 },
        { time: 300, value: 70 },
      ],
    };

    // Future points would add time-scale slots and allow endless right
    // scrolling; the whitespace is painted by ReferenceExtensionPrimitive.
    assert.deepEqual(indicatorSeriesDataForCandles(series, candles), [
      { time: 100, value: 70 },
      { time: 300, value: 70 },
    ]);
  });

  it("anchors reference lines to the first and last candle", () => {
    const series: IndicatorSeries = {
      key: "High",
      color: "#ffffff",
      type: "line",
      extendToVisibleRange: true,
      data: [{ time: 300, value: 70 }],
    };

    // Independent of the viewport, so panning never exposes a gap.
    assert.deepEqual(indicatorSeriesDataForCandles(series, candles), [
      { time: 100, value: 70 },
      { time: 300, value: 70 },
    ]);
  });

  it("clips a crossing future extension at the replay cutoff", () => {
    assert.deepEqual(
      indicatorSeriesDataThroughCutoff(
        [
          { time: 100, value: 70 },
          { time: 600, value: 70 },
        ],
        300,
      ),
      [
        { time: 100, value: 70 },
        { time: 300, value: 70 },
      ],
    );
  });

  it("drops indicator geometry that exists only after the replay cutoff", () => {
    assert.deepEqual(
      indicatorSeriesDataThroughCutoff(
        [
          { time: 400, value: 70 },
          { time: 600, value: 70 },
        ],
        300,
      ),
      [],
    );
  });

  it("does not synthesize a boundary sample for discrete histograms", () => {
    assert.deepEqual(
      indicatorSeriesDataThroughCutoff(
        [
          { time: 100, value: 7 },
          { time: 600, value: 9 },
        ],
        300,
        false,
      ),
      [{ time: 100, value: 7 }],
    );
  });

  it("keeps indicator values only on the chart's own bars", () => {
    const series: IndicatorSeries = {
      key: "RSI",
      color: "#7e57c2",
      type: "line",
      data: [
        { time: 50, value: 40 },
        ...candles.map((candle, index) => ({ time: candle.time, value: 50 + index })),
        { time: candles[candles.length - 1].time + 999, value: 70 },
      ],
    };
    assert.deepEqual(
      indicatorSeriesDataForCandles(series, candles).map((point) => point.time),
      candles.map((candle) => candle.time),
      "warm-up and foreign-feed points never add time-scale slots",
    );
  });
});
