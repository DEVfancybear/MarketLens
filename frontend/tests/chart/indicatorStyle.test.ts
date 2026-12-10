import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatStatusLineValue,
  indicatorStatusLineValues,
  STATUS_LINE_NA_TEXT,
  statusLineBarTime,
} from "../../src/services/indicatorStyle";
import type { IndicatorResult } from "../../src/types";

// Expected texts were read from the TradingView status line (OANDA:AUDJPY,
// pricescale 1000) on 2026-12-10.
describe("indicator status line", () => {
  it("formats values like the TradingView status line", () => {
    const price = { valueFormat: undefined, precision: undefined };
    assert.equal(formatStatusLineValue(131.07712, price, 3), "131.077");
    assert.equal(formatStatusLineValue(50, price, 3), "50.000");
    assert.equal(formatStatusLineValue(0.000123456, price, 3), "0.000");
    assert.equal(formatStatusLineValue(123456.789, price, 3), "123,456.789");
    assert.equal(formatStatusLineValue(Number.NaN, price, 3), STATUS_LINE_NA_TEXT);
    const precisionOne = { valueFormat: undefined, precision: 1 };
    assert.equal(formatStatusLineValue(106.172, precisionOne, 3), "106.2");
    assert.equal(formatStatusLineValue(12345.678, precisionOne, 3), "12,345.7");
    const volume = { valueFormat: "volume" as const, precision: undefined };
    assert.equal(formatStatusLineValue(892, volume, 3), "892");
    assert.equal(formatStatusLineValue(999.4, volume, 3), "999");
    assert.equal(formatStatusLineValue(0.5, volume, 3), "1");
    assert.equal(formatStatusLineValue(12345.678, volume, 3), "12.35 K");
    assert.equal(formatStatusLineValue(892 * 1234.5, volume, 3), "1.1 M");
    const percent = { valueFormat: "percent" as const, precision: undefined };
    assert.equal(formatStatusLineValue(12.3456, percent, 3), "12.35%");
    assert.equal(formatStatusLineValue(106.172, percent, 3), "106.17%");
  });

  const result: IndicatorResult = {
    id: "probe",
    series: [
      { key: "RSI", color: "#ffffff", type: "line", data: [{ time: 1, value: 45 }, { time: 2, value: 55, color: "#00ff00" }] },
      { key: "Level", color: "#888888", type: "line", statusLineVisible: false, data: [{ time: 1, value: 50 }, { time: 2, value: 50 }] },
      { key: "Const", color: "#2962ff", type: "line", data: [{ time: 1, value: 50 }, { time: 2, value: 50 }] },
      { key: "Break:1", statusLineKey: "Break", color: "#ef4444", type: "line", data: [{ time: 1, value: 25 }] },
      { key: "Break:2", statusLineKey: "Break", color: "#ef4444", type: "line", data: [{ time: 3, value: 20 }] },
      { key: "Fill", color: "#000000", type: "baselineFill", data: [{ time: 1, value: 1 }] },
    ],
  };

  it("shows one value per output at the bar, na as the empty-set sign", () => {
    assert.deepEqual(indicatorStatusLineValues(result, 2, 1), [
      { key: "RSI", text: "55.0", color: "#00ff00" },
      { key: "Const", text: "50.0", color: "#2962ff" },
      { key: "Break", text: STATUS_LINE_NA_TEXT, color: "#ef4444" },
    ]);
    assert.deepEqual(
      indicatorStatusLineValues(result, 3, 0).map((value) => value.text),
      [STATUS_LINE_NA_TEXT, STATUS_LINE_NA_TEXT, "20"],
    );
  });

  it("follows the crosshair bar of this chart, else the latest bar", () => {
    const candles = [1, 2, 3].map((time) => ({ time, open: 1, high: 1, low: 1, close: 1, volume: 0 }));
    assert.equal(statusLineBarTime(candles, 2), 2);
    assert.equal(statusLineBarTime(candles, null), 3);
    assert.equal(statusLineBarTime(candles, 99), 3);
    assert.equal(statusLineBarTime([], 2), null);
  });
});
